"""SQL for profiles, encoders and store devices. Every query is scoped by store_id."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection


@dataclass(frozen=True)
class Profile:
    id: UUID
    store_id: UUID
    role: str
    is_active: bool


@dataclass(frozen=True)
class Device:
    id: UUID
    name: str
    created_at: datetime
    revoked_at: datetime | None


@dataclass(frozen=True)
class PinRecord:
    pin_hash: str
    failed_pin_attempts: int
    pin_locked_until: datetime | None
    email: str


async def get_profile(conn: AsyncConnection, user_id: UUID) -> Profile | None:
    row = (
        await conn.execute(
            text("select id, store_id, role::text, is_active from public.profiles where id = :id"),
            {"id": user_id},
        )
    ).first()
    return Profile(*row) if row else None


async def device_store(conn: AsyncConnection, token_hash: str) -> UUID | None:
    store_id: UUID | None = (
        await conn.execute(
            text(
                "select store_id from public.store_devices"
                " where token_hash = :h and revoked_at is null"
            ),
            {"h": token_hash},
        )
    ).scalar()
    return store_id


async def insert_device(
    conn: AsyncConnection, store_id: UUID, name: str, token_hash: str, created_by: UUID
) -> UUID:
    device_id: UUID = (
        await conn.execute(
            text(
                "insert into public.store_devices (store_id, name, token_hash, created_by)"
                " values (:s, :n, :h, :u) returning id"
            ),
            {"s": store_id, "n": name, "h": token_hash, "u": created_by},
        )
    ).scalar_one()
    return device_id


async def list_encoders(conn: AsyncConnection, store_id: UUID) -> list[tuple[UUID, str]]:
    rows = await conn.execute(
        text(
            "select id, full_name from public.profiles"
            " where store_id = :s and role = 'encoder' and is_active order by full_name"
        ),
        {"s": store_id},
    )
    return [(r.id, r.full_name) for r in rows]


async def pin_record(conn: AsyncConnection, store_id: UUID, profile_id: UUID) -> PinRecord | None:
    """Locks the profile row so concurrent wrong PINs can't skip the lockout count."""
    row = (
        await conn.execute(
            text(
                "select p.pin_hash, p.failed_pin_attempts, p.pin_locked_until, u.email"
                " from public.profiles p join auth.users u on u.id = p.id"
                " where p.id = :id and p.store_id = :s and p.role = 'encoder' and p.is_active"
                " for update of p"
            ),
            {"id": profile_id, "s": store_id},
        )
    ).first()
    return PinRecord(*row) if row else None


async def save_pin_attempts(
    conn: AsyncConnection, profile_id: UUID, attempts: int, locked_until: datetime | None
) -> None:
    await conn.execute(
        text(
            "update public.profiles set failed_pin_attempts = :a, pin_locked_until = :l"
            " where id = :id"
        ),
        {"a": attempts, "l": locked_until, "id": profile_id},
    )


async def insert_encoder(
    conn: AsyncConnection,
    user_id: UUID,
    store_id: UUID,
    full_name: str,
    pin_hash: str,
    created_by: UUID,
) -> None:
    await conn.execute(
        text(
            "insert into public.profiles (id, store_id, full_name, role, pin_hash, created_by)"
            " values (:id, :s, :n, 'encoder', :h, :u)"
        ),
        {"id": user_id, "s": store_id, "n": full_name, "h": pin_hash, "u": created_by},
    )


async def set_pin(conn: AsyncConnection, store_id: UUID, profile_id: UUID, pin_hash: str) -> bool:
    """New PIN for an encoder of this store; also clears any lockout. False if no such encoder."""
    result = await conn.execute(
        text(
            "update public.profiles"
            " set pin_hash = :h, failed_pin_attempts = 0, pin_locked_until = null"
            " where id = :id and store_id = :s and role = 'encoder'"
        ),
        {"h": pin_hash, "id": profile_id, "s": store_id},
    )
    return result.rowcount == 1


async def list_devices(conn: AsyncConnection, store_id: UUID) -> list[Device]:
    rows = await conn.execute(
        text(
            "select id, name, created_at, revoked_at from public.store_devices"
            " where store_id = :s order by revoked_at is not null, created_at desc"
        ),
        {"s": store_id},
    )
    return [Device(*r) for r in rows]


async def revoke_device(conn: AsyncConnection, store_id: UUID, device_id: UUID) -> bool:
    """The phone's token stops working at once. False if no such active device in this store."""
    result = await conn.execute(
        text(
            "update public.store_devices set revoked_at = now()"
            " where id = :id and store_id = :s and revoked_at is null"
        ),
        {"id": device_id, "s": store_id},
    )
    return result.rowcount == 1


async def set_encoder_active(
    conn: AsyncConnection, store_id: UUID, profile_id: UUID, active: bool
) -> bool:
    """An inactive encoder disappears from the PIN screen and loses all data access (RLS)."""
    result = await conn.execute(
        text(
            "update public.profiles set is_active = :a"
            " where id = :id and store_id = :s and role = 'encoder'"
        ),
        {"a": active, "id": profile_id, "s": store_id},
    )
    return result.rowcount == 1
