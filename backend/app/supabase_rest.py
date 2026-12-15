from __future__ import annotations

from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

from app.config import settings


def _server_headers() -> dict[str, str]:
    key = settings.supabase_secret_key
    if not settings.supabase_url or not key:
        raise HTTPException(status_code=503, detail="Supabase server configuration is incomplete.")

    headers = {
        "apikey": key,
        "Accept": "application/json",
        "Content-Type": "application/json",
    }

    # New sb_secret keys are opaque API keys, not JWTs. Legacy service_role keys
    # are JWTs and also need Authorization: Bearer for PostgREST role selection.
    if key.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + key

    return headers


async def select_rows(
    table: str,
    params: dict[str, str],
    *,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    query = dict(params)
    if limit is not None:
        query["limit"] = str(limit)
    url = settings.supabase_url.rstrip("/") + "/rest/v1/" + table + "?" + urlencode(query)

    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(url, headers=_server_headers())

    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not read Triggrr data from Supabase.")
    payload = response.json()
    return payload if isinstance(payload, list) else []


async def call_rpc(name: str, payload: dict[str, Any]) -> Any:
    url = settings.supabase_url.rstrip("/") + "/rest/v1/rpc/" + name
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(url, headers=_server_headers(), json=payload)

    if response.is_error:
        raise HTTPException(status_code=502, detail="The database operation could not be completed.")
    return response.json()
