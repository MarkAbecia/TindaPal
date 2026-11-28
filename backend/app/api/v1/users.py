"""Admin-only user management: create encoders, reset their PINs, turn them on or off."""

import asyncio
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Request, Response

from app.core.db import ActorDb
from app.core.deps import AdminProfile
from app.domain.pin import hash_pin
from app.repositories import accounts
from app.schemas.auth import ActiveIn, EncoderIn, EncoderOut, PinIn

router = APIRouter(prefix="/v1/users", tags=["users"])


@router.post("/encoders", response_model=EncoderOut, status_code=201)
async def create_encoder(
    body: EncoderIn, request: Request, admin: AdminProfile, conn: ActorDb
) -> EncoderOut:
    pin_hash = await asyncio.to_thread(hash_pin, body.pin)
    # Encoders never sign in by email; this address only names their auth user.
    user_id = await request.app.state.auth.create_user(
        f"encoder-{uuid4().hex}@encoders.tindapal.invalid"
    )
    try:
        name = body.full_name.strip()
        await accounts.insert_encoder(conn, user_id, admin.store_id, name, pin_hash, admin.id)
        await conn.commit()
    except Exception:
        await request.app.state.auth.delete_user(user_id)  # don't leave an orphan auth user
        raise
    return EncoderOut(id=user_id, full_name=name)


@router.post("/{profile_id}/reset-pin", status_code=204)
async def reset_pin(profile_id: UUID, body: PinIn, admin: AdminProfile, conn: ActorDb) -> Response:
    pin_hash = await asyncio.to_thread(hash_pin, body.pin)
    if not await accounts.set_pin(conn, admin.store_id, profile_id, pin_hash):
        raise HTTPException(404, "Encoder not found")
    await conn.commit()
    return Response(status_code=204)


@router.patch("/{profile_id}", status_code=204)
async def set_active(
    profile_id: UUID, body: ActiveIn, admin: AdminProfile, conn: ActorDb
) -> Response:
    if not await accounts.set_encoder_active(conn, admin.store_id, profile_id, body.is_active):
        raise HTTPException(404, "Encoder not found")
    await conn.commit()
    return Response(status_code=204)
