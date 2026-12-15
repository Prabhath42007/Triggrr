from __future__ import annotations

import secrets
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.auth import get_current_organization
from app.config import settings
from app.supabase_rest import call_rpc, select_rows

router = APIRouter(prefix="/api/v1", tags=["client portal"])
internal_router = APIRouter(prefix="/internal", tags=["internal automation"])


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


async def load_services(organization_id: str) -> list[dict[str, Any]]:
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
    organization = context["organization"]
    organization_id = organization["id"]
    services = await load_services(organization_id)
    integrations = await select_rows(
        "integration_connections",
        {
            "select": "id,provider,account_email,status,granted_scopes,connected_at",
            "organization_id": "eq." + organization_id,
            "order": "connected_at.desc",
        },
        limit=50,
    )
    activity = await select_rows(
        "usage_events",
        {
            "select": "id,event_type,outcome,created_at,metadata",
            "organization_id": "eq." + organization_id,
            "order": "created_at.desc",
        },
        limit=5,
    )

    active = [item for item in services if item.get("status") in {"active", "trialing"}]
    total_executions = sum(int(item.get("usage_count") or 0) for item in services)
    trials = [
        item for item in active
        if item.get("status") == "trialing" and item.get("trial_ends_at")
    ]
    next_trial = min((item["trial_ends_at"] for item in trials), default=None)
    trial_status = "Trial active" if next_trial else (
        "Paid / active" if any(item.get("status") == "active" for item in active) else "No active trial"
    )

    return {
        "organization": organization,
        "summary": {
            "active_services": len(active),
            "total_executions": total_executions,
            "trial_status": trial_status,
            "trial_ends_at": next_trial,
            "connected_integrations": sum(1 for item in integrations if item.get("status") == "connected"),
        },
        "services": services,
        "integrations": integrations,
        "recent_activity": activity,
    }


@router.get("/services")
async def get_services(context: dict[str, Any] = Depends(get_current_organization)):
    return {"items": await load_services(context["organization"]["id"])}


@router.get("/integrations")
async def get_integrations(context: dict[str, Any] = Depends(get_current_organization)):
    items = await select_rows(
        "integration_connections",
        {
            "select": "id,provider,account_email,status,granted_scopes,connected_at",
            "organization_id": "eq." + context["organization"]["id"],
            "order": "connected_at.desc",
        },
        limit=100,
    )
    return {"items": items}


@router.get("/usage")
async def get_usage(context: dict[str, Any] = Depends(get_current_organization)):
    items = await load_services(context["organization"]["id"])
    return {
        "items": [
            {
                "id": item["id"],
                "service": item.get("service"),
                "usage_count": item.get("usage_count", 0),
                "usage_reserved": item.get("usage_reserved", 0),
                "usage_limit": item.get("usage_limit"),
            }
            for item in items
        ]
    }


class EntitlementRequest(BaseModel):
    organization_id: UUID
    service_slug: str = Field(min_length=1, max_length=100)
    idempotency_key: str = Field(min_length=8, max_length=160)


class ReservationRequest(BaseModel):
    reservation_id: UUID


async def require_internal_key(
    supplied_key: str | None = Header(default=None, alias="X-Internal-API-Key"),
) -> None:
    expected = settings.internal_api_key
    if not expected:
        raise HTTPException(status_code=503, detail="Internal API authentication is not configured.")
    if not supplied_key or not secrets.compare_digest(supplied_key, expected):
        raise HTTPException(status_code=401, detail="Invalid internal API key.")


@internal_router.post("/entitlements/authorize", dependencies=[Depends(require_internal_key)])
async def authorize_execution(request: EntitlementRequest):
    return await call_rpc(
        "authorize_service_execution",
        {
            "p_organization_id": str(request.organization_id),
            "p_service_slug": request.service_slug,
            "p_idempotency_key": request.idempotency_key,
        },
    )


@internal_router.post("/usage/commit", dependencies=[Depends(require_internal_key)])
async def commit_usage(request: ReservationRequest):
    return await call_rpc("commit_service_usage", {"p_reservation_id": str(request.reservation_id)})


@internal_router.post("/usage/release", dependencies=[Depends(require_internal_key)])
async def release_usage(request: ReservationRequest):
    return await call_rpc("release_service_usage", {"p_reservation_id": str(request.reservation_id)})
