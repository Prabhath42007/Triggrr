from __future__ import annotations

from typing import Any
from uuid import UUID

import httpx
from fastapi import Depends, Header, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings
from app.supabase_rest import select_rows

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any]:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    if not settings.supabase_url or not settings.supabase_publishable_key:
        raise HTTPException(status_code=503, detail="Supabase Auth is not configured.")

    headers = {
        "apikey": settings.supabase_publishable_key,
        "Authorization": "Bearer " + credentials.credentials,
    }
    url = settings.supabase_url.rstrip("/") + "/auth/v1/user"
    async with httpx.AsyncClient(timeout=12.0) as client:
        response = await client.get(url, headers=headers)

    if response.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Your session is invalid or expired.")
    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not verify your Triggrr session.")
    user = response.json()
    if not user.get("id"):
        raise HTTPException(status_code=401, detail="The authentication provider returned an invalid user.")
    return user


async def get_current_organization(
    user: dict[str, Any] = Depends(get_current_user),
    organization_id: UUID | None = Header(default=None, alias="X-Organization-ID"),
) -> dict[str, Any]:
    memberships = await select_rows(
        "organization_members",
        {
            "select": "organization_id,role",
            "user_id": "eq." + str(UUID(user["id"])),
            "order": "created_at.asc",
        },
        limit=50,
    )
    if organization_id:
        memberships = [row for row in memberships if row.get("organization_id") == str(organization_id)]
    if not memberships:
        raise HTTPException(status_code=403, detail="This account is not assigned to a Triggrr organization.")

    selected = memberships[0]
    organizations = await select_rows(
        "organizations",
        {
            "select": "id,name,slug,status",
            "id": "eq." + str(selected["organization_id"]),
            "status": "eq.active",
        },
        limit=1,
    )
    if not organizations:
        raise HTTPException(status_code=403, detail="This organization is not active.")
    return {"organization": organizations[0], "role": selected.get("role", "member"), "user": user}


async def require_org_admin(
    context: dict[str, Any] = Depends(get_current_organization),
) -> dict[str, Any]:
    if context["role"] not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Organization administrator access is required.")
    return context
