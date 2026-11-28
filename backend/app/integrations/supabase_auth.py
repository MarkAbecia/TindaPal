"""Supabase Auth admin API (service-role key). Encoders are real auth users with a random,
never-stored password; a correct PIN is exchanged for a session via a one-time magic-link token."""

import secrets
from typing import Any
from uuid import UUID

import httpx


class SupabaseAuth:
    def __init__(self, url: str, service_key: str, client: httpx.AsyncClient) -> None:
        self._url = f"{url.rstrip('/')}/auth/v1"
        self._headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}"}
        self._client = client

    async def _post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        res = await self._client.post(f"{self._url}{path}", json=body, headers=self._headers)
        res.raise_for_status()
        data: dict[str, Any] = res.json()
        return data

    async def create_user(self, email: str) -> UUID:
        body = {"email": email, "email_confirm": True, "password": secrets.token_urlsafe(32)}
        return UUID((await self._post("/admin/users", body))["id"])

    async def delete_user(self, user_id: UUID) -> None:
        res = await self._client.delete(f"{self._url}/admin/users/{user_id}", headers=self._headers)
        res.raise_for_status()

    async def session_for(self, email: str) -> dict[str, Any]:
        """Access + refresh token for an existing user, without their password."""
        link = await self._post("/admin/generate_link", {"type": "magiclink", "email": email})
        token_hash = link.get("hashed_token") or link["properties"]["hashed_token"]
        return await self._post("/verify", {"type": "magiclink", "token_hash": token_hash})
