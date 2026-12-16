from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

from app.config import settings

SLACK_AUTHORIZE_URL = "https://slack.com/oauth/v2/authorize"
SLACK_ACCESS_URL = "https://slack.com/api/oauth.v2.access"
SLACK_REVOKE_URL = "https://slack.com/api/auth.revoke"
SLACK_POST_MESSAGE_URL = "https://slack.com/api/chat.postMessage"

SLACK_SCOPE = "chat:write"
SLACK_SERVICES = {
    "lead-management",
    "ai-support-triage",
    "price-monitoring",
}


def require_slack_configured() -> None:
    if not settings.slack_client_id or not settings.slack_client_secret:
        raise HTTPException(status_code=503, detail="Slack OAuth is not configured.")
    if not settings.token_encryption_key:
        raise HTTPException(status_code=503, detail="OAuth token encryption is not configured.")


def build_slack_authorization_url(state: str) -> str:
    require_slack_configured()
    return SLACK_AUTHORIZE_URL + "?" + urlencode({
        "client_id": settings.slack_client_id,
        "scope": SLACK_SCOPE,
        "redirect_uri": settings.slack_oauth_redirect_uri,
        "state": state,
    })


async def exchange_slack_code(code: str) -> dict:
    require_slack_configured()
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(
            SLACK_ACCESS_URL,
            data={
                "client_id": settings.slack_client_id,
                "client_secret": settings.slack_client_secret,
                "code": code,
                "redirect_uri": settings.slack_oauth_redirect_uri,
            },
        )
    if response.is_error:
        raise HTTPException(status_code=400, detail="Slack did not accept the authorization code.")
    payload = response.json()
    if not payload.get("ok") or not payload.get("access_token") or payload.get("token_type") != "bot":
        raise HTTPException(status_code=400, detail="Slack did not return an authorized bot token.")
    granted = set((payload.get("scope") or "").split(","))
    if SLACK_SCOPE not in granted:
        raise HTTPException(status_code=403, detail="Slack did not grant chat:write.")
    return payload


async def refresh_slack_token(refresh_token: str) -> dict:
    require_slack_configured()
    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.post(
            SLACK_ACCESS_URL,
            data={
                "client_id": settings.slack_client_id,
                "client_secret": settings.slack_client_secret,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            },
        )
    if response.is_error:
        raise HTTPException(status_code=502, detail="Slack token refresh failed.")
    payload = response.json()
    if not payload.get("ok") or not payload.get("access_token"):
        raise HTTPException(status_code=409, detail="Slack authorization expired. Reconnect the workspace.")
    return payload


async def revoke_slack_token(access_token: str) -> bool:
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.post(
            SLACK_REVOKE_URL,
            headers={"Authorization": "Bearer " + access_token},
        )
    if response.is_error:
        return False
    return bool(response.json().get("ok"))


def slack_expiry(token_response: dict) -> datetime:
    expires_in = token_response.get("expires_in")
    if expires_in is None:
        # Slack bot tokens without token rotation enabled are long-lived.
        return datetime.now(timezone.utc) + timedelta(days=3650)
    return datetime.now(timezone.utc) + timedelta(seconds=max(60, int(expires_in)))


async def post_slack_message(access_token: str, channel: str, text: str) -> dict:
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            SLACK_POST_MESSAGE_URL,
            headers={"Authorization": "Bearer " + access_token},
            json={"channel": channel, "text": text},
        )
    if response.is_error:
        raise HTTPException(status_code=502, detail="Slack message request failed.")
    payload = response.json()
    if not payload.get("ok"):
        if payload.get("error") in {"token_expired", "invalid_auth", "token_revoked"}:
            raise HTTPException(status_code=409, detail="Slack authorization expired or was revoked.")
        raise HTTPException(status_code=502, detail="Slack could not post the message. Check channel access and bot membership.")
    return payload
