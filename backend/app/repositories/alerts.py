"""SQL for the owner alert queue (notification_outbox) and the owners' push tokens. The sender
claims rows with SKIP LOCKED, so two backend instances never send the same alert."""

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.domain.alerts import MAX_ATTEMPTS, Alert


async def claim(conn: AsyncConnection, limit: int = 50) -> list[tuple[UUID, Alert]]:
    rows = (
        await conn.execute(
            text(
                """select id, store_id, kind::text, ref_id, name, amount, unit
                   from public.notification_outbox
                   where sent_at is null and attempts < :max
                   order by id limit :limit
                   for update skip locked"""
            ),
            {"max": MAX_ATTEMPTS, "limit": limit},
        )
    ).all()
    return [(r.store_id, Alert(r.id, r.kind, r.ref_id, r.name, r.amount, r.unit)) for r in rows]


async def recipients(conn: AsyncConnection, store_id: UUID) -> list[tuple[str, str | None]]:
    """(token, language) of every phone an active owner of this store registered."""
    rows = (
        await conn.execute(
            text(
                """select t.token, p.language::text as language
                   from public.push_tokens t
                   join public.profiles p on p.id = t.user_id
                   where t.store_id = :store and p.store_id = :store
                     and p.role = 'admin' and p.is_active"""
            ),
            {"store": store_id},
        )
    ).all()
    return [(r.token, r.language) for r in rows]


async def mark_sent(conn: AsyncConnection, alert_id: int, error: str | None = None) -> None:
    await conn.execute(
        text(
            """update public.notification_outbox
               set sent_at = now(), attempts = attempts + 1, last_error = :error where id = :id"""
        ),
        {"id": alert_id, "error": error},
    )


async def mark_failed(conn: AsyncConnection, alert_id: int, error: str) -> None:
    await conn.execute(
        text(
            """update public.notification_outbox
               set attempts = attempts + 1, last_error = :error where id = :id"""
        ),
        {"id": alert_id, "error": error[:500]},
    )


async def forget_tokens(conn: AsyncConnection, tokens: set[str]) -> None:
    await conn.execute(
        text("delete from public.push_tokens where token = any(:tokens)"), {"tokens": list(tokens)}
    )


async def prune(conn: AsyncConnection) -> None:
    """Sent alerts are only kept a month."""
    await conn.execute(
        text(
            """delete from public.notification_outbox
               where sent_at < now() - interval '30 days'"""
        )
    )
