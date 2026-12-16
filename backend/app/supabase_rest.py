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
    # Legacy service_role keys are JWTs. New sb_secret keys are opaque API keys.
    if key.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + key
    return headers


def _rest_url(table: str, params: dict[str, str] | None = None) -> str:
    if not settings.supabase_url:
        raise HTTPException(status_code=503, detail="Supabase URL is not configured.")
    url = settings.supabase_url.rstrip("/") + "/rest/v1/" + table
    return url + ("?" + urlencode(params) if params else "")


async def select_rows(
    table: str,
    params: dict[str, str],
    *,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    query = dict(params)
    if limit is not None:
        query["limit"] = str(limit)
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(_rest_url(table, query), headers=_server_headers())
    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not read Triggrr data from Supabase.")
    payload = response.json()
    return payload if isinstance(payload, list) else []


async def insert_rows(
    table: str,
    payload: dict[str, Any] | list[dict[str, Any]],
    *,
    on_conflict: str | None = None,
) -> list[dict[str, Any]]:
    params = {"on_conflict": on_conflict} if on_conflict else None
    headers = _server_headers()
    headers["Prefer"] = "return=representation"
    if on_conflict:
        headers["Prefer"] += ",resolution=merge-duplicates"
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(_rest_url(table, params), headers=headers, json=payload)
    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not save Triggrr data.")
    result = response.json()
    return result if isinstance(result, list) else []


async def patch_rows(
    table: str,
    filters: dict[str, str],
    payload: dict[str, Any],
) -> list[dict[str, Any]]:
    headers = _server_headers()
    headers["Prefer"] = "return=representation"
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.patch(_rest_url(table, filters), headers=headers, json=payload)
    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not update Triggrr data.")
    result = response.json()
    return result if isinstance(result, list) else []


async def call_rpc(name: str, payload: dict[str, Any]) -> Any:
    if not settings.supabase_url:
        raise HTTPException(status_code=503, detail="Supabase URL is not configured.")
    url = settings.supabase_url.rstrip("/") + "/rest/v1/rpc/" + name
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(url, headers=_server_headers(), json=payload)
    if response.is_error:
        raise HTTPException(status_code=502, detail="The database operation could not be completed.")
    return response.json()



async def delete_rows(table: str, filters: dict[str, str]) -> None:
    headers = _server_headers()
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.delete(_rest_url(table, filters), headers=headers)
    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not remove Triggrr data.")
