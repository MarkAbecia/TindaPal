"""Shared store phones: the admin registers one; it then lists encoders for the PIN screen."""

import secrets

from fastapi import APIRouter

from app.core.db import ActorDb, ServiceDb
from app.core.deps import AdminProfile, DeviceStoreId, hash_device_token
from app.repositories import accounts
from app.schemas.auth import DeviceIn, DeviceOut, EncoderOut

router = APIRouter(prefix="/v1/devices", tags=["devices"])


@router.post("", response_model=DeviceOut, status_code=201)
async def register_device(body: DeviceIn, admin: AdminProfile, conn: ActorDb) -> DeviceOut:
    token = secrets.token_urlsafe(32)
    device_id = await accounts.insert_device(
        conn, admin.store_id, body.name.strip(), hash_device_token(token), admin.id
    )
    await conn.commit()
    return DeviceOut(id=device_id, token=token)


@router.get("/encoders", response_model=list[EncoderOut])
async def device_encoders(store_id: DeviceStoreId, conn: ServiceDb) -> list[EncoderOut]:
    return [EncoderOut(id=i, full_name=n) for i, n in await accounts.list_encoders(conn, store_id)]
