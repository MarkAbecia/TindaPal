"""Caller identity and role checks. Roles come from the database, never from the token."""

import hashlib
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header, HTTPException

from app.core.db import ActorDb, ServiceDb
from app.core.security import CurrentUser
from app.repositories import accounts
from app.repositories.accounts import Profile


async def current_profile(user: CurrentUser, conn: ActorDb) -> Profile:
    profile = await accounts.get_profile(conn, user.id)
    if profile is None or not profile.is_active:
        raise HTTPException(403, "No active TindaPal profile")
    return profile


async def require_admin(profile: Annotated[Profile, Depends(current_profile)]) -> Profile:
    if profile.role != "admin":
        raise HTTPException(403, "Admins only")
    return profile


AdminProfile = Annotated[Profile, Depends(require_admin)]


def hash_device_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def device_store_id(
    conn: ServiceDb, x_device_token: Annotated[str | None, Header()] = None
) -> UUID:
    """Store of the shared phone making this request (X-Device-Token)."""
    store_id = (
        await accounts.device_store(conn, hash_device_token(x_device_token))
        if x_device_token
        else None
    )
    if store_id is None:
        raise HTTPException(401, "Unknown store device")
    return store_id


DeviceStoreId = Annotated[UUID, Depends(device_store_id)]
