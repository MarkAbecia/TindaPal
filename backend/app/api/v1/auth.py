"""Encoder PIN login on a registered store phone."""

import asyncio
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request

from app.core.db import ServiceDb
from app.core.deps import DeviceStoreId
from app.core.ratelimit import enforce
from app.domain.pin import after_failure, is_locked, verify_pin
from app.repositories import accounts
from app.schemas.auth import PinLoginIn, SessionOut

router = APIRouter(prefix="/v1/auth", tags=["auth"])

LOCKED = "Too many wrong PINs. Try again later."


@router.post("/pin", response_model=SessionOut)
async def pin_login(
    body: PinLoginIn, request: Request, store_id: DeviceStoreId, conn: ServiceDb
) -> SessionOut:
    await enforce(request.app.state.redis, f"pin:{body.profile_id}", limit=10, window_s=60)
    rec = await accounts.pin_record(conn, store_id, body.profile_id)
    if rec is None:
        raise HTTPException(401, "Wrong PIN")  # same answer as a bad PIN: no user probing
    now = datetime.now(UTC)
    if is_locked(rec.pin_locked_until, now):
        raise HTTPException(423, LOCKED)

    if not await asyncio.to_thread(verify_pin, body.pin, rec.pin_hash):
        attempts, locked_until = after_failure(rec.failed_pin_attempts, now)
        await accounts.save_pin_attempts(conn, body.profile_id, attempts, locked_until)
        await conn.commit()  # the failed try must count even though we answer with an error
        raise HTTPException(423, LOCKED) if locked_until else HTTPException(401, "Wrong PIN")

    if rec.failed_pin_attempts or rec.pin_locked_until:
        await accounts.save_pin_attempts(conn, body.profile_id, 0, None)
    await conn.commit()
    session = await request.app.state.auth.session_for(rec.email)
    return SessionOut(
        access_token=session["access_token"],
        refresh_token=session["refresh_token"],
        expires_in=session["expires_in"],
    )
