"""Expo Push API: delivers to the owner's phones through FCM / APNs without holding their keys."""

from typing import Any

import httpx

URL = "https://exp.host/--/api/v2/push/send"


class ExpoPush:
    def __init__(self, client: httpx.AsyncClient, access_token: str = "") -> None:
        self._client = client
        # only needed when "enhanced push security" is on in the Expo project
        self._headers = {"Authorization": f"Bearer {access_token}"} if access_token else {}

    async def send(self, messages: list[dict[str, Any]]) -> dict[str, Any]:
        res = await self._client.post(URL, json=messages, headers=self._headers)
        res.raise_for_status()
        data: dict[str, Any] = res.json()
        return data
