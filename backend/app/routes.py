from __future__ import annotations

import asyncio
import base64
import secrets
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Any
from urllib.parse import quote, urlencode
from uuid import UUID
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, field_validator

from app.auth import get_current_organization, require_org_admin
from app.config import settings
from app.crypto import decrypt_secret, encrypt_secret, hash_token
from app.google_oauth import (
    INTEGRATION_SCOPES,
    SERVICE_INTEGRATIONS,
    build_authorization_url,
    exchange_code,
    fetch_google_account,
    required_scope_granted,
    token_expiry,
)
from app.supabase_rest import call_rpc, delete_rows, insert_rows, patch_rows, select_rows
from app.workflow_auth import get_workflow_deployment
from app.rate_limit import limiter
from app.slack_oauth import (
    SLACK_SERVICES,
    build_slack_authorization_url,
    exchange_slack_code,
    post_slack_message,
    refresh_slack_token,
    revoke_slack_token,
    slack_expiry,
)

router = APIRouter(prefix="/api/v1", tags=["client portal"])
oauth_router = APIRouter(tags=["Google OAuth"])
internal_router = APIRouter(prefix="/internal", tags=["n8n internal"])
admin_router = APIRouter(prefix="/admin", tags=["Triggrr admin"])

GOOGLE_API = "https://sheets.googleapis.com/v4"
GMAIL_API = "https://gmail.googleapis.com/gmail/v1"

# Slack refresh tokens are single-use when token rotation is enabled.
# Batch 1 runs one FastAPI worker; this lock prevents concurrent refreshes
# for the same workspace inside that process.
_SLACK_REFRESH_LOCKS: dict[str, asyncio.Lock] = {}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _record_audit(
    organization_id: str,
    actor_id: str | None,
    action: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    await insert_rows(
        "audit_logs",
        {
            "organization_id": organization_id,
            "actor_user_id": actor_id,
            "action": action,
            "metadata": metadata or {},
        },
    )


@router.get("/me")
async def get_me(context: dict[str, Any] = Depends(get_current_organization)):
    user = context["user"]
    return {
        "user": {
            "id": user["id"],
            "email": user.get("email"),
            "full_name": (user.get("user_metadata") or {}).get("full_name"),
        },
        "organization": context["organization"],
        "role": context["role"],
    }


async def _load_services(organization_id: str) -> list[dict[str, Any]]:
    return await select_rows(
        "client_services",
        {
            "select": "id,status,trial_started_at,trial_ends_at,usage_limit,usage_count,usage_reserved,service:services(id,slug,name,description)",
            "organization_id": "eq." + organization_id,
            "order": "created_at.desc",
        },
        limit=100,
    )


@router.get("/dashboard")
async def get_dashboard(context: dict[str, Any] = Depends(get_current_organization)):
    org = context["organization"]
    services = await _load_services(org["id"])
    integrations = await select_rows(
        "integration_connections",
        {
            "select": "id,provider,account_email,account_label,status,granted_scopes,connected_at",
            "organization_id": "eq." + org["id"],
            "order": "connected_at.desc",
        },
        limit=50,
    )
    activity = await select_rows(
        "usage_events",
        {
            "select": "id,event_type,outcome,created_at,metadata",
            "organization_id": "eq." + org["id"],
            "order": "created_at.desc",
        },
        limit=5,
    )
    active = [item for item in services if item.get("status") in {"active", "trialing"}]
    total = sum(int(item.get("usage_count") or 0) for item in services)
    trials = [
        item for item in active
        if item.get("status") == "trialing" and item.get("trial_ends_at")
    ]
    next_trial = min((item["trial_ends_at"] for item in trials), default=None)
    status = "Trial active" if next_trial else (
        "Paid / active" if any(item.get("status") == "active" for item in active) else "No active trial"
    )
    return {
        "organization": org,
        "summary": {
            "active_services": len(active),
            "total_executions": total,
            "trial_status": status,
            "trial_ends_at": next_trial,
            "connected_integrations": sum(1 for row in integrations if row.get("status") == "connected"),
        },
        "services": services,
        "integrations": integrations,
        "recent_activity": activity,
    }


@router.get("/services")
async def get_services(context: dict[str, Any] = Depends(get_current_organization)):
    return {"items": await _load_services(context["organization"]["id"])}


@router.get("/integrations")
async def get_integrations(context: dict[str, Any] = Depends(get_current_organization)):
    items = await select_rows(
        "integration_connections",
        {
            "select": "id,provider,account_email,account_label,status,granted_scopes,connected_at",
            "organization_id": "eq." + context["organization"]["id"],
            "order": "connected_at.desc",
        },
        limit=100,
    )
    return {"items": items}


class GoogleOAuthStartRequest(BaseModel):
    integration_kind: str
    service_slug: str = Field(min_length=1, max_length=100)

    @field_validator("integration_kind")
    @classmethod
    def validate_kind(cls, value: str) -> str:
        if value not in INTEGRATION_SCOPES:
            raise ValueError("Unsupported Google integration.")
        return value


@router.post("/oauth/google/start")
@limiter.limit("6/minute")
async def start_google_oauth(
    request: Request,
    body: GoogleOAuthStartRequest,
    context: dict[str, Any] = Depends(require_org_admin),
):
    org = context["organization"]
    eligible = await _load_services(org["id"])
    target = next(
        (
            item for item in eligible
            if item.get("service", {}).get("slug") == body.service_slug
        ),
        None,
    )
    if not target or target.get("status") not in {"active", "trialing"}:
        raise HTTPException(status_code=403, detail="This service is not active for your organization.")
    if target.get("status") == "trialing":
        if not target.get("trial_ends_at"):
            raise HTTPException(status_code=403, detail="The service trial is not configured.")
        trial_end = datetime.fromisoformat(target["trial_ends_at"].replace("Z", "+00:00"))
        if trial_end <= datetime.now(timezone.utc):
            raise HTTPException(status_code=403, detail="The service trial has expired.")
    usage_limit = target.get("usage_limit")
    if usage_limit is not None and (
        int(target.get("usage_count") or 0) + int(target.get("usage_reserved") or 0)
    ) >= int(usage_limit):
        raise HTTPException(status_code=403, detail="The service usage limit has been reached.")
    if body.integration_kind not in SERVICE_INTEGRATIONS.get(body.service_slug, set()):
        raise HTTPException(status_code=403, detail="This integration is not approved for the selected service.")

    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    requested_scopes = [
        "openid",
        "email",
        "profile",
        *sorted(INTEGRATION_SCOPES[body.integration_kind]),
    ]
    from datetime import timedelta
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    await insert_rows(
        "oauth_attempts",
        {
            "organization_id": org["id"],
            "user_id": context["user"]["id"],
            "provider": "google",
            "state_hash": hash_token(state),
            "requested_scopes": requested_scopes,
            "integration_kind": body.integration_kind,
            "service_slug": body.service_slug,
            "code_verifier_ciphertext": encrypt_secret(verifier),
            "expires_at": expires_at.isoformat(),
        },
    )
    authorization_url = build_authorization_url(
        state=state,
        code_verifier=verifier,
        integration_kind=body.integration_kind,
    )
    return {"authorization_url": authorization_url}


class SlackOAuthStartRequest(BaseModel):
    integration_kind: Literal["slack_chat"]
    service_slug: str = Field(min_length=1, max_length=100)


@router.post("/oauth/slack/start")
@limiter.limit("6/minute")
async def start_slack_oauth(
    request: Request,
    body: SlackOAuthStartRequest,
    context: dict[str, Any] = Depends(require_org_admin),
):
    org = context["organization"]
    if body.integration_kind != "slack_chat" or body.service_slug not in SLACK_SERVICES:
        raise HTTPException(status_code=403, detail="Slack is not approved for this service.")
    eligible = await _load_services(org["id"])
    target = next(
        (item for item in eligible if item.get("service", {}).get("slug") == body.service_slug),
        None,
    )
    if not target or target.get("status") not in {"active", "trialing"}:
        raise HTTPException(status_code=403, detail="This service is not active for your organization.")
    if target.get("status") == "trialing":
        trial_end = target.get("trial_ends_at")
        if not trial_end or datetime.fromisoformat(trial_end.replace("Z", "+00:00")) <= datetime.now(timezone.utc):
            raise HTTPException(status_code=403, detail="The service trial has expired.")
    usage_limit = target.get("usage_limit")
    if usage_limit is not None and (
        int(target.get("usage_count") or 0) + int(target.get("usage_reserved") or 0)
    ) >= int(usage_limit):
        raise HTTPException(status_code=403, detail="The service usage limit has been reached.")

    state = secrets.token_urlsafe(32)
    from datetime import timedelta
    await insert_rows(
        "oauth_attempts",
        {
            "organization_id": org["id"],
            "user_id": context["user"]["id"],
            "provider": "slack",
            "state_hash": hash_token(state),
            "requested_scopes": ["chat:write"],
            "integration_kind": "slack_chat",
            "service_slug": body.service_slug,
            "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat(),
        },
    )
    return {"authorization_url": build_slack_authorization_url(state)}


@oauth_router.get("/oauth/google/callback")
@limiter.limit("20/minute")
async def google_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    frontend = settings.frontend_url.rstrip("/")
    if error or not code or not state:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)

    state_hash = hash_token(state)
    attempts = await select_rows(
        "oauth_attempts",
        {"select": "*", "state_hash": "eq." + state_hash, "consumed_at": "is.null"},
        limit=1,
    )
    if not attempts:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)
    attempt = attempts[0]
    membership = await select_rows(
        "organization_members",
        {
            "select": "id",
            "organization_id": "eq." + attempt["organization_id"],
            "user_id": "eq." + attempt["user_id"],
        },
        limit=1,
    )
    if not membership:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)
    active_org = await select_rows(
        "organizations",
        {
            "select": "id",
            "id": "eq." + attempt["organization_id"],
            "status": "eq.active",
        },
        limit=1,
    )
    if not active_org:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)
    expiry = datetime.fromisoformat(attempt["expires_at"].replace("Z", "+00:00"))
    if expiry <= datetime.now(timezone.utc):
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)

    consumed = await patch_rows(
        "oauth_attempts",
        {
            "state_hash": "eq." + state_hash,
            "consumed_at": "is.null",
            "expires_at": "gt." + _now_iso(),
        },
        {"consumed_at": _now_iso()},
    )
    if not consumed:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)

    try:
        from app.crypto import decrypt_secret
        verifier = decrypt_secret(attempt.get("code_verifier_ciphertext"))
        if not verifier:
            raise HTTPException(status_code=400, detail="OAuth state is incomplete.")
        token_response = await exchange_code(code, verifier)
        integration_kind = attempt["integration_kind"]
        if not required_scope_granted(token_response, integration_kind):
            raise HTTPException(status_code=403, detail="Google did not grant the required application permission.")
        account = await fetch_google_account(token_response["access_token"])
        account_email = account["email"].lower()

        existing = await select_rows(
            "integration_connections",
            {
                "select": "id",
                "organization_id": "eq." + attempt["organization_id"],
                "provider": "eq." + integration_kind,
                "account_email": "eq." + account_email,
            },
            limit=1,
        )
        existing_secret = []
        if existing:
            existing_secret = await select_rows(
                "integration_secrets",
                {
                    "select": "refresh_token_ciphertext",
                    "integration_connection_id": "eq." + existing[0]["id"],
                },
                limit=1,
            )

        refresh_token = token_response.get("refresh_token")
        if not refresh_token and existing_secret:
            refresh_token_ciphertext = existing_secret[0].get("refresh_token_ciphertext")
        else:
            refresh_token_ciphertext = encrypt_secret(refresh_token)

        if not refresh_token_ciphertext:
            raise HTTPException(
                status_code=400,
                detail="Google did not provide offline access. Remove Triggrr access from your Google account and reconnect.",
            )

        scopes = (token_response.get("scope") or "").split()
        connection_payload = {
            "organization_id": attempt["organization_id"],
            "provider": integration_kind,
            "account_email": account_email,
            "status": "connected",
            "granted_scopes": scopes,
            "connected_at": _now_iso(),
            "updated_at": _now_iso(),
        }
        if existing:
            connection_rows = await patch_rows(
                "integration_connections",
                {"id": "eq." + existing[0]["id"]},
                connection_payload,
            )
            connection_id = existing[0]["id"]
        else:
            connection_rows = await insert_rows("integration_connections", connection_payload)
            if not connection_rows:
                raise HTTPException(status_code=502, detail="Could not save the Google connection.")
            connection_id = connection_rows[0]["id"]

        secret_payload = {
            "integration_connection_id": connection_id,
            "access_token_ciphertext": encrypt_secret(token_response["access_token"]),
            "refresh_token_ciphertext": refresh_token_ciphertext,
            "access_token_expires_at": token_expiry(token_response).isoformat(),
            "token_type": token_response.get("token_type", "Bearer"),
            "updated_at": _now_iso(),
        }
        await insert_rows(
            "integration_secrets",
            secret_payload,
            on_conflict="integration_connection_id",
        )
        await _record_audit(
            attempt["organization_id"],
            attempt["user_id"],
            "google_integration_connected",
            {"integration_kind": integration_kind, "account_email": account_email},
        )
        return RedirectResponse(frontend + "/portal/integrations?oauth=connected", status_code=303)
    except Exception:
        # Never put provider tokens or callback details in redirects or logs.
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)


@router.delete("/integrations/{connection_id}")
@limiter.limit("10/minute")
async def disconnect_integration(
    request: Request,
    connection_id: UUID,
    context: dict[str, Any] = Depends(require_org_admin),
):
    connections = await select_rows(
        "integration_connections",
        {
            "select": "id,provider,account_email,status",
            "id": "eq." + str(connection_id),
            "organization_id": "eq." + context["organization"]["id"],
        },
        limit=1,
    )
    if not connections:
        raise HTTPException(status_code=404, detail="Integration connection not found.")
    connection = connections[0]
    secrets_rows = await select_rows(
        "integration_secrets",
        {
            "select": "refresh_token_ciphertext,access_token_ciphertext",
            "integration_connection_id": "eq." + str(connection_id),
        },
        limit=1,
    )

    provider_revocation_confirmed = False
    if secrets_rows:
        refresh_token = decrypt_secret(secrets_rows[0].get("refresh_token_ciphertext"))
        access_token = decrypt_secret(secrets_rows[0].get("access_token_ciphertext"))
        if connection["provider"] == "slack_chat":
            token_to_revoke = access_token
        else:
            token_to_revoke = refresh_token or access_token
        if token_to_revoke:
            try:
                if connection["provider"] == "slack_chat":
                    provider_revocation_confirmed = await revoke_slack_token(token_to_revoke)
                else:
                    async with httpx.AsyncClient(timeout=10.0) as client:
                        response = await client.post(
                            "https://oauth2.googleapis.com/revoke",
                            data={"token": token_to_revoke},
                            headers={"Content-Type": "application/x-www-form-urlencoded"},
                        )
                    provider_revocation_confirmed = response.status_code == 200
            except (httpx.HTTPError, HTTPException):
                provider_revocation_confirmed = False

    await delete_rows(
        "integration_secrets",
        {"integration_connection_id": "eq." + str(connection_id)},
    )
    await patch_rows(
        "integration_connections",
        {"id": "eq." + str(connection_id), "organization_id": "eq." + context["organization"]["id"]},
        {"status": "revoked", "updated_at": _now_iso()},
    )
    await _record_audit(
        context["organization"]["id"],
        context["user"]["id"],
        "google_integration_disconnected",
        {"integration_kind": connection["provider"], "account_email": connection.get("account_email")},
    )
    return {
        "disconnected": True,
        "provider_revocation_confirmed": provider_revocation_confirmed,
        "message": "Triggrr has disabled this connection and removed its stored tokens.",
    }


@oauth_router.get("/oauth/slack/callback")
@limiter.limit("20/minute")
async def slack_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    frontend = settings.frontend_url.rstrip("/")
    if error or not code or not state:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)

    state_hash = hash_token(state)
    attempts = await select_rows(
        "oauth_attempts",
        {
            "select": "*",
            "provider": "eq.slack",
            "state_hash": "eq." + state_hash,
            "consumed_at": "is.null",
        },
        limit=1,
    )
    if not attempts:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)
    attempt = attempts[0]
    membership = await select_rows(
        "organization_members",
        {
            "select": "id",
            "organization_id": "eq." + attempt["organization_id"],
            "user_id": "eq." + attempt["user_id"],
        },
        limit=1,
    )
    active_org = await select_rows(
        "organizations",
        {
            "select": "id",
            "id": "eq." + attempt["organization_id"],
            "status": "eq.active",
        },
        limit=1,
    )
    expires = datetime.fromisoformat(attempt["expires_at"].replace("Z", "+00:00"))
    if not membership or not active_org or expires <= datetime.now(timezone.utc):
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)

    consumed = await patch_rows(
        "oauth_attempts",
        {
            "state_hash": "eq." + state_hash,
            "provider": "eq.slack",
            "consumed_at": "is.null",
            "expires_at": "gt." + _now_iso(),
        },
        {"consumed_at": _now_iso()},
    )
    if not consumed:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)

    try:
        token_response = await exchange_slack_code(code)
        team = token_response.get("team") or {}
        team_id = team.get("id")
        team_name = team.get("name") or team_id
        if not team_id:
            raise HTTPException(status_code=400, detail="Slack did not return a workspace identifier.")

        existing = await select_rows(
            "integration_connections",
            {
                "select": "id",
                "organization_id": "eq." + attempt["organization_id"],
                "provider": "eq.slack_chat",
                "account_label": "eq." + str(team_name) + " (" + str(team_id) + ")",
            },
            limit=1,
        )
        account_label = str(team_name) + " (" + str(team_id) + ")"
        connection_payload = {
            "organization_id": attempt["organization_id"],
            "provider": "slack_chat",
            "account_label": account_label,
            "status": "connected",
            "granted_scopes": (token_response.get("scope") or "").split(","),
            "connected_at": _now_iso(),
            "updated_at": _now_iso(),
        }
        if existing:
            await patch_rows(
                "integration_connections",
                {"id": "eq." + existing[0]["id"]},
                connection_payload,
            )
            connection_id = existing[0]["id"]
        else:
            rows = await insert_rows("integration_connections", connection_payload)
            if not rows:
                raise HTTPException(status_code=502, detail="Could not save the Slack workspace.")
            connection_id = rows[0]["id"]

        refresh_token = token_response.get("refresh_token")
        token_payload = {
            "integration_connection_id": connection_id,
            "access_token_ciphertext": encrypt_secret(token_response["access_token"]),
            "refresh_token_ciphertext": encrypt_secret(refresh_token),
            "access_token_expires_at": slack_expiry(token_response).isoformat(),
            "token_type": "Bearer",
            "updated_at": _now_iso(),
        }
        await insert_rows(
            "integration_secrets",
            token_payload,
            on_conflict="integration_connection_id",
        )
        await _record_audit(
            attempt["organization_id"],
            attempt["user_id"],
            "slack_integration_connected",
            {"workspace": account_label},
        )
        return RedirectResponse(frontend + "/portal/integrations?oauth=connected", status_code=303)
    except Exception:
        return RedirectResponse(frontend + "/portal/integrations?oauth=error", status_code=303)


class WorkflowProvisionRequest(BaseModel):
    organization_id: UUID
    client_service_id: UUID
    n8n_workflow_id: str = Field(min_length=1, max_length=128)


async def _require_admin_key(
    supplied_key: str | None = Header(default=None, alias="X-Triggrr-Admin-Key"),
) -> None:
    if not settings.triggrr_admin_api_key:
        raise HTTPException(status_code=503, detail="Triggrr admin API is not configured.")
    if not supplied_key or not secrets.compare_digest(supplied_key, settings.triggrr_admin_api_key):
        raise HTTPException(status_code=401, detail="Invalid admin API key.")


@admin_router.post("/deployments", dependencies=[Depends(_require_admin_key)])
async def provision_workflow_deployment(body: WorkflowProvisionRequest):
    organizations = await select_rows(
        "organizations",
        {"select": "id", "id": "eq." + str(body.organization_id), "status": "eq.active"},
        limit=1,
    )
    if not organizations:
        raise HTTPException(status_code=404, detail="Active client organization was not found.")
    services = await select_rows(
        "client_services",
        {
            "select": "id,organization_id,status,trial_ends_at,service:services(slug,name)",
            "id": "eq." + str(body.client_service_id),
            "organization_id": "eq." + str(body.organization_id),
        },
        limit=1,
    )
    if not services:
        raise HTTPException(status_code=404, detail="Client service assignment was not found.")
    if services[0]["status"] not in {"active", "trialing"}:
        raise HTTPException(status_code=409, detail="The client service is not active.")
    if services[0]["status"] == "trialing":
        trial_end = services[0].get("trial_ends_at")
        if not trial_end or datetime.fromisoformat(trial_end.replace("Z", "+00:00")) <= datetime.now(timezone.utc):
            raise HTTPException(status_code=409, detail="The client service trial has expired.")

    workflow_token = secrets.token_urlsafe(48)
    existing = await select_rows(
        "automation_deployments",
        {"select": "id", "client_service_id": "eq." + str(body.client_service_id)},
        limit=1,
    )
    payload = {
        "organization_id": str(body.organization_id),
        "client_service_id": str(body.client_service_id),
        "n8n_workflow_id": body.n8n_workflow_id,
        "workflow_token_hash": hash_token(workflow_token),
        "workflow_token_prefix": workflow_token[:8],
        "status": "active",
        "deployed_at": _now_iso(),
        "updated_at": _now_iso(),
    }
    if existing:
        rows = await patch_rows(
            "automation_deployments",
            {"id": "eq." + existing[0]["id"]},
            payload,
        )
        deployment_id = existing[0]["id"]
    else:
        rows = await insert_rows("automation_deployments", payload)
        if not rows:
            raise HTTPException(status_code=502, detail="Could not create workflow deployment.")
        deployment_id = rows[0]["id"]
    # The raw token is returned once. It is never stored in Supabase.
    return {
        "deployment_id": deployment_id,
        "workflow_token": workflow_token,
        "header_name": "X-Triggrr-Workflow-Token",
        "workflow_id": body.n8n_workflow_id,
        "instruction": "Store this token in an n8n Header Auth credential. It cannot be retrieved later; rotate the token to replace it.",
    }


async def _get_reservation_for_deployment(
    reservation_id: UUID,
    deployment: dict[str, Any],
    *,
    require_active: bool = True,
) -> dict[str, Any]:
    rows = await select_rows(
        "usage_reservations",
        {
            "select": "id,client_service_id,status,expires_at",
            "id": "eq." + str(reservation_id),
            "client_service_id": "eq." + deployment["client_service_id"],
        },
        limit=1,
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Reservation not found for this workflow.")
    if rows[0].get("status") != "reserved":
        raise HTTPException(status_code=409, detail="This workflow reservation is no longer active.")
    if require_active:
        expiry = datetime.fromisoformat(rows[0]["expires_at"].replace("Z", "+00:00"))
        if expiry <= datetime.now(timezone.utc):
            raise HTTPException(status_code=409, detail="This workflow reservation has expired.")
    return rows[0]


class WorkflowExecutionRequest(BaseModel):
    idempotency_key: str = Field(min_length=8, max_length=160)


class WorkflowReservationRequest(BaseModel):
    reservation_id: UUID


@internal_router.post("/executions/authorize")
async def authorize_workflow_execution(
    body: WorkflowExecutionRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    service_slug = deployment["client_service"]["service"]["slug"]
    result = await call_rpc(
        "authorize_service_execution",
        {
            "p_organization_id": deployment["organization_id"],
            "p_service_slug": service_slug,
            "p_idempotency_key": body.idempotency_key,
        },
    )
    return result


@internal_router.post("/executions/commit")
async def commit_workflow_execution(
    body: WorkflowReservationRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    await _get_reservation_for_deployment(body.reservation_id, deployment, require_active=False)
    result = await call_rpc("commit_service_usage", {"p_reservation_id": str(body.reservation_id)})
    return result


@internal_router.post("/executions/release")
async def release_workflow_execution(
    body: WorkflowReservationRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    await _get_reservation_for_deployment(body.reservation_id, deployment, require_active=False)
    result = await call_rpc("release_service_usage", {"p_reservation_id": str(body.reservation_id)})
    return result


async def _integration_access(
    connection_id: UUID,
    deployment: dict[str, Any],
    required_provider: str,
    reservation_id: UUID,
) -> tuple[dict[str, Any], str]:
    await _get_reservation_for_deployment(reservation_id, deployment)
    service_slug = deployment["client_service"]["service"]["slug"]
    if required_provider not in SERVICE_INTEGRATIONS.get(service_slug, set()):
        raise HTTPException(status_code=403, detail="This Google integration is not enabled for the workflow service.")
    connections = await select_rows(
        "integration_connections",
        {
            "select": "id,organization_id,provider,account_email,status,granted_scopes",
            "id": "eq." + str(connection_id),
            "organization_id": "eq." + deployment["organization_id"],
            "provider": "eq." + required_provider,
            "status": "eq.connected",
        },
        limit=1,
    )
    if not connections:
        raise HTTPException(status_code=404, detail="The requested connected Google account was not found.")
    connection = connections[0]
    required_scopes = INTEGRATION_SCOPES[required_provider]
    if not required_scopes.issubset(set(connection.get("granted_scopes") or [])):
        raise HTTPException(status_code=403, detail="The connected Google account has not granted the required scope.")

    secrets_rows = await select_rows(
        "integration_secrets",
        {
            "select": "access_token_ciphertext,refresh_token_ciphertext,access_token_expires_at,token_type",
            "integration_connection_id": "eq." + str(connection_id),
        },
        limit=1,
    )
    if not secrets_rows:
        raise HTTPException(status_code=409, detail="Google credentials are unavailable. Reconnect the account.")

    from app.crypto import decrypt_secret, encrypt_secret
    secret_row = secrets_rows[0]
    from datetime import timedelta
    expires_at = datetime.fromisoformat(secret_row["access_token_expires_at"].replace("Z", "+00:00"))
    if expires_at <= datetime.now(timezone.utc).replace(microsecond=0) + timedelta(seconds=120):
        refresh_token = decrypt_secret(secret_row.get("refresh_token_ciphertext"))
        if not refresh_token:
            await patch_rows(
                "integration_connections",
                {"id": "eq." + str(connection_id)},
                {"status": "reauthorization_required", "updated_at": _now_iso()},
            )
            raise HTTPException(status_code=409, detail="Google authorization expired. Reconnect the account.")
        from app.google_oauth import refresh_access_token, token_expiry
        try:
            refreshed = await refresh_access_token(refresh_token)
        except HTTPException as exc:
            if exc.status_code == 409:
                await patch_rows(
                    "integration_connections",
                    {"id": "eq." + str(connection_id)},
                    {"status": "reauthorization_required", "updated_at": _now_iso()},
                )
            raise
        access_token = refreshed["access_token"]
        new_refresh = refreshed.get("refresh_token") or refresh_token
        await patch_rows(
            "integration_secrets",
            {"integration_connection_id": "eq." + str(connection_id)},
            {
                "access_token_ciphertext": encrypt_secret(access_token),
                "refresh_token_ciphertext": encrypt_secret(new_refresh),
                "access_token_expires_at": token_expiry(refreshed).isoformat(),
                "token_type": refreshed.get("token_type", "Bearer"),
                "updated_at": _now_iso(),
            },
        )
    else:
        access_token = decrypt_secret(secret_row.get("access_token_ciphertext"))
    if not access_token:
        raise HTTPException(status_code=409, detail="Google access token is unavailable. Reconnect the account.")
    return connection, access_token


async def _slack_access(
    connection_id: UUID,
    deployment: dict[str, Any],
    reservation_id: UUID,
) -> tuple[dict[str, Any], str]:
    await _get_reservation_for_deployment(reservation_id, deployment)
    service_slug = deployment["client_service"]["service"]["slug"]
    if service_slug not in SLACK_SERVICES:
        raise HTTPException(status_code=403, detail="Slack is not enabled for this workflow service.")

    connections = await select_rows(
        "integration_connections",
        {
            "select": "id,organization_id,provider,account_label,status,granted_scopes",
            "id": "eq." + str(connection_id),
            "organization_id": "eq." + deployment["organization_id"],
            "provider": "eq.slack_chat",
            "status": "eq.connected",
        },
        limit=1,
    )
    if not connections:
        raise HTTPException(status_code=404, detail="The Slack workspace is not connected.")
    connection = connections[0]
    if "chat:write" not in (connection.get("granted_scopes") or []):
        raise HTTPException(status_code=403, detail="The Slack installation has not granted chat:write.")

    lock = _SLACK_REFRESH_LOCKS.setdefault(str(connection_id), asyncio.Lock())
    async with lock:
        # Re-read after acquiring the lock: another request may already have
        # refreshed and rotated the one-time Slack refresh token.
        secrets_rows = await select_rows(
            "integration_secrets",
            {
                "select": "access_token_ciphertext,refresh_token_ciphertext,access_token_expires_at",
                "integration_connection_id": "eq." + str(connection_id),
            },
            limit=1,
        )
        if not secrets_rows:
            raise HTTPException(status_code=409, detail="Slack credentials are unavailable. Reconnect the workspace.")

        secret_row = secrets_rows[0]
        from datetime import timedelta
        expires_at = datetime.fromisoformat(secret_row["access_token_expires_at"].replace("Z", "+00:00"))
        if expires_at <= datetime.now(timezone.utc) + timedelta(minutes=2):
            refresh_token = decrypt_secret(secret_row.get("refresh_token_ciphertext"))
            if not refresh_token:
                await patch_rows(
                    "integration_connections",
                    {"id": "eq." + str(connection_id)},
                    {"status": "reauthorization_required", "updated_at": _now_iso()},
                )
                raise HTTPException(status_code=409, detail="Slack authorization expired. Reconnect the workspace.")
            try:
                refreshed = await refresh_slack_token(refresh_token)
            except HTTPException:
                await patch_rows(
                    "integration_connections",
                    {"id": "eq." + str(connection_id)},
                    {"status": "reauthorization_required", "updated_at": _now_iso()},
                )
                raise
            access_token = refreshed["access_token"]
            new_refresh = refreshed.get("refresh_token") or refresh_token
            await patch_rows(
                "integration_secrets",
                {"integration_connection_id": "eq." + str(connection_id)},
                {
                    "access_token_ciphertext": encrypt_secret(access_token),
                    "refresh_token_ciphertext": encrypt_secret(new_refresh),
                    "access_token_expires_at": slack_expiry(refreshed).isoformat(),
                    "updated_at": _now_iso(),
                },
            )
        else:
            access_token = decrypt_secret(secret_row.get("access_token_ciphertext"))

    if not access_token:
        raise HTTPException(status_code=409, detail="Slack access token is unavailable. Reconnect the workspace.")
    return connection, access_token


class SlackPostMessageRequest(BaseModel):
    connection_id: UUID
    reservation_id: UUID
    channel_id: str = Field(min_length=2, max_length=128)
    text: str = Field(min_length=1, max_length=40000)


@internal_router.post("/slack/chat/post")
async def slack_chat_post(
    body: SlackPostMessageRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    _, access_token = await _slack_access(
        body.connection_id,
        deployment,
        body.reservation_id,
    )
    result = await post_slack_message(access_token, body.channel_id, body.text)
    return {
        "ok": True,
        "channel": result.get("channel"),
        "ts": result.get("ts"),
    }


class SheetsReadRequest(BaseModel):
    connection_id: UUID
    reservation_id: UUID
    spreadsheet_id: str = Field(min_length=5, max_length=256)
    range: str = Field(min_length=1, max_length=512)


class SheetsAppendRequest(SheetsReadRequest):
    values: list[list[Any]]
    value_input_option: str = Field(default="USER_ENTERED", pattern="^(RAW|USER_ENTERED)$")


class GmailListRequest(BaseModel):
    connection_id: UUID
    reservation_id: UUID
    query: str = Field(default="newer_than:7d", max_length=200)
    max_results: int = Field(default=20, ge=1, le=50)


class GmailGetRequest(BaseModel):
    connection_id: UUID
    reservation_id: UUID
    message_id: str = Field(min_length=5, max_length=256)


@internal_router.post("/google/gmail/list")
async def google_gmail_list(
    body: GmailListRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    _, access_token = await _integration_access(
        body.connection_id, deployment, "gmail_support", body.reservation_id
    )
    params = {"maxResults": str(body.max_results)}
    if body.query:
        params["q"] = body.query
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.get(
            GMAIL_API + "/users/me/messages?" + urlencode(params),
            headers={"Authorization": "Bearer " + access_token},
        )
    if response.is_error:
        raise HTTPException(status_code=502, detail="Gmail message listing failed.")
    return response.json()


@internal_router.post("/google/gmail/get")
async def google_gmail_get(
    body: GmailGetRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    _, access_token = await _integration_access(
        body.connection_id, deployment, "gmail_support", body.reservation_id
    )
    message_id = quote(body.message_id, safe="")
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.get(
            GMAIL_API + "/users/me/messages/" + message_id + "?format=full",
            headers={"Authorization": "Bearer " + access_token},
        )
    if response.is_error:
        raise HTTPException(status_code=502, detail="Gmail message retrieval failed.")
    return response.json()


class GmailSendRequest(BaseModel):
    connection_id: UUID
    reservation_id: UUID
    integration_kind: str = Field(pattern="^(gmail_send|gmail_support)$")
    to: str = Field(min_length=3, max_length=320)
    subject: str = Field(min_length=1, max_length=998)
    body: str = Field(min_length=1, max_length=100000)


@internal_router.post("/google/sheets/read")
async def google_sheets_read(
    body: SheetsReadRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    _, access_token = await _integration_access(
        body.connection_id, deployment, "google_sheets", body.reservation_id
    )
    spreadsheet = quote(body.spreadsheet_id, safe="")
    cell_range = quote(body.range, safe="")
    url = f"{GOOGLE_API}/spreadsheets/{spreadsheet}/values/{cell_range}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.get(url, headers={"Authorization": "Bearer " + access_token})
    if response.is_error:
        raise HTTPException(status_code=502, detail="Google Sheets read failed.")
    return response.json()


@internal_router.post("/google/sheets/append")
async def google_sheets_append(
    body: SheetsAppendRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    _, access_token = await _integration_access(
        body.connection_id, deployment, "google_sheets", body.reservation_id
    )
    spreadsheet = quote(body.spreadsheet_id, safe="")
    cell_range = quote(body.range, safe="")
    url = f"{GOOGLE_API}/spreadsheets/{spreadsheet}/values/{cell_range}:append?" + urlencode({
        "valueInputOption": body.value_input_option,
        "insertDataOption": "INSERT_ROWS",
    })
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            url,
            headers={"Authorization": "Bearer " + access_token, "Content-Type": "application/json"},
            json={"values": body.values},
        )
    if response.is_error:
        raise HTTPException(status_code=502, detail="Google Sheets append failed.")
    return response.json()


@internal_router.post("/google/gmail/send")
async def google_gmail_send(
    body: GmailSendRequest,
    deployment: dict[str, Any] = Depends(get_workflow_deployment),
):
    _, access_token = await _integration_access(
        body.connection_id, deployment, body.integration_kind, body.reservation_id
    )
    from email.utils import parseaddr
    display, address = parseaddr(body.to)
    if not address or "@" not in address or address.startswith("@") or address.endswith("@"):
        raise HTTPException(status_code=422, detail="A valid recipient email address is required.")

    message = EmailMessage()
    message["To"] = address
    message["Subject"] = body.subject
    message.set_content(body.body)
    raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii").rstrip("=")

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            GMAIL_API + "/users/me/messages/send",
            headers={"Authorization": "Bearer " + access_token, "Content-Type": "application/json"},
            json={"raw": raw},
        )
    if response.is_error:
        raise HTTPException(status_code=502, detail="Gmail send failed.")
    return {"sent": True, "message": response.json()}
