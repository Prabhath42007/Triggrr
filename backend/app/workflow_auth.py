from __future__ import annotations

from typing import Any

from fastapi import Header, HTTPException

from app.crypto import hash_token
from app.supabase_rest import select_rows


async def get_workflow_deployment(
    workflow_token: str | None = Header(default=None, alias="X-Triggrr-Workflow-Token"),
) -> dict[str, Any]:
    if not workflow_token or len(workflow_token) < 32:
        raise HTTPException(status_code=401, detail="Workflow authentication is required.")

    matches = await select_rows(
        "automation_deployments",
        {
            "select": "id,organization_id,client_service_id,n8n_workflow_id,status,workflow_token_hash",
            "workflow_token_hash": "eq." + hash_token(workflow_token),
            "status": "eq.active",
        },
        limit=1,
    )
    if not matches:
        raise HTTPException(status_code=401, detail="Workflow token is invalid or revoked.")

    deployment = matches[0]
    organizations = await select_rows(
        "organizations",
        {
            "select": "id,status",
            "id": "eq." + deployment["organization_id"],
            "status": "eq.active",
        },
        limit=1,
    )
    if not organizations:
        raise HTTPException(status_code=403, detail="This client organization is suspended or inactive.")

    service_rows = await select_rows(
        "client_services",
        {
            "select": "id,status,trial_ends_at,service:services(slug,name)",
            "id": "eq." + deployment["client_service_id"],
            "organization_id": "eq." + deployment["organization_id"],
        },
        limit=1,
    )
    if not service_rows:
        raise HTTPException(status_code=403, detail="The workflow service no longer exists.")
    if service_rows[0].get("status") not in {"active", "trialing"}:
        raise HTTPException(status_code=403, detail="This client service is suspended or inactive.")

    deployment["client_service"] = service_rows[0]
    return deployment
