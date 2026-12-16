from __future__ import annotations

import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

from app.config import settings

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"

INTEGRATION_SCOPES = {
    "google_sheets": {"https://www.googleapis.com/auth/spreadsheets"},
    "gmail_send": {"https://www.googleapis.com/auth/gmail.send"},
    "gmail_support": {
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.send",
    },
}

SERVICE_INTEGRATIONS = {
    "lead-management": {"google_sheets", "gmail_send"},
    "ai-support-triage": {"google_sheets", "gmail_support"},
    "product-listing-engine": {"google_sheets"},
    "review-mining": {"gmail_send"},
    "price-monitoring": {"google_sheets"},
}


def require_google_oauth_configured() -> None:
    if not all([
        settings.google_oauth_client_id,
        settings.google_oauth_client_secret,
        settings.google_oauth_redirect_uri,
    ]):
        raise HTTPException(status_code=503, detail="Google automation OAuth is not configured.")
    if not settings.token_encryption_key:
        raise HTTPException(status_code=503, detail="OAuth token encryption is not configured.")


def build_authorization_url(
    *,
    state: str,
    code_verifier: str,
    integration_kind: str,
) -> str:
    require_google_oauth_configured()
    scope = " ".join([
        "openid",
        "email",
        "profile",
        *sorted(INTEGRATION_SCOPES[integration_kind]),
    ])
    code_challenge = base64.urlsafe_b64encode(
        hashlib.sha256(code_verifier.encode("ascii")).digest()
    ).decode("ascii").rstrip("=")
    params = {
        "client_id": settings.google_oauth_client_id,
        "redirect_uri": settings.google_oauth_redirect_uri,
        "response_type": "code",
        "scope": scope,
        "state": state,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
    }
    return GOOGLE_AUTH_URL + "?" + urlencode(params)


async def exchange_code(code: str, code_verifier: str) -> dict:
    require_google_oauth_configured()
    payload = {
        "code": code,
        "client_id": settings.google_oauth_client_id,
        "client_secret": settings.google_oauth_client_secret,
        "redirect_uri": settings.google_oauth_redirect_uri,
        "grant_type": "authorization_code",
        "code_verifier": code_verifier,
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(GOOGLE_TOKEN_URL, data=payload)
    if response.is_error:
        raise HTTPException(status_code=400, detail="Google did not accept the authorization code.")
    return response.json()


async def refresh_access_token(refresh_token: str) -> dict:
    require_google_oauth_configured()
    payload = {
        "client_id": settings.google_oauth_client_id,
        "client_secret": settings.google_oauth_client_secret,
        "refresh_token": refresh_token,
        "grant_type": "refresh_token",
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(GOOGLE_TOKEN_URL, data=payload)
    if response.status_code in (400, 401):
        raise HTTPException(status_code=409, detail="Google authorization has expired. Reconnect this account.")
    if response.is_error:
        raise HTTPException(status_code=502, detail="Google token refresh failed.")
    return response.json()


async def fetch_google_account(access_token: str) -> dict:
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": "Bearer " + access_token},
        )
    if response.is_error:
        raise HTTPException(status_code=400, detail="Could not verify the Google account.")
    account = response.json()
    if not account.get("email"):
        raise HTTPException(status_code=400, detail="Google did not return an account email.")
    if account.get("email_verified") is False:
        raise HTTPException(status_code=403, detail="The Google account email is not verified.")
    return account


def token_expiry(token_response: dict) -> datetime:
    expires_in = max(60, int(token_response.get("expires_in", 3600)))
    return datetime.now(timezone.utc) + timedelta(seconds=expires_in)


def required_scope_granted(token_response: dict, integration_kind: str) -> bool:
    scopes = set((token_response.get("scope") or "").split())
    return INTEGRATION_SCOPES[integration_kind].issubset(scopes)
