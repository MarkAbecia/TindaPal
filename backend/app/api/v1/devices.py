"""Shared store phones: the admin registers one; it then lists encoders for the PIN screen."""

import secrets
from dataclasses import asdict
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response

from app.core.db import ActorDb, ServiceDb
from app.core.deps import AdminProfile, DeviceStoreId, hash_device_token
from app.repositories import accounts
from app.schemas.auth import DeviceIn, DeviceInfo, DeviceOut, EncoderOut

router = APIRouter(prefix="/v1/devices", tags=["devices"])


@router.post("", response_model=DeviceOut, status_code=201)
async def register_device(body: DeviceIn, admin: AdminProfile, conn: ActorDb) -> DeviceOut:
    token = secrets.token_urlsafe(32)
    device_id = await accounts.insert_device(
        conn, admin.store_id, body.name.strip(), hash_device_token(token), admin.id
    )
    await conn.commit()
    return DeviceOut(id=device_id, token=token)


@router.get("", response_model=list[DeviceInfo])
async def list_devices(admin: AdminProfile, conn: ActorDb) -> list[DeviceInfo]:
    return [DeviceInfo(**asdict(d)) for d in await accounts.list_devices(conn, admin.store_id)]


@router.delete("/{device_id}", status_code=204)
async def revoke_device(device_id: UUID, admin: AdminProfile, conn: ActorDb) -> Response:
    if not await accounts.revoke_device(conn, admin.store_id, device_id):
        raise HTTPException(404, "Device not found")
    await conn.commit()
    return Response(status_code=204)


@router.get("/encoders", response_model=list[EncoderOut])
async def device_encoders(store_id: DeviceStoreId, conn: ServiceDb) -> list[EncoderOut]:
    return [EncoderOut(id=i, full_name=n) for i, n in await accounts.list_encoders(conn, store_id)]
