"""Background work started with the app: sending queued owner alerts."""

import asyncio
import logging
from typing import Any, Protocol

import httpx
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.domain.alerts import chunks, push_messages, read_tickets
from app.repositories import alerts

log = logging.getLogger(__name__)


class Pusher(Protocol):
    async def send(self, messages: list[dict[str, Any]]) -> dict[str, Any]: ...


async def send_pending(conn: AsyncConnection, push: Pusher) -> int:
    """Sends what the triggers queued; the caller commits. Returns how many alerts were handled."""
    queued = await alerts.claim(conn)
    for store_id, alert in queued:
        messages = push_messages(alert, await alerts.recipients(conn, store_id))
        if not messages:
            # no owner phone registered: nothing to deliver (Ulat's alert card still shows it)
            await alerts.mark_sent(conn, alert.id, "no_recipients")
            continue
        dead: set[str] = set()
        errors: list[str] = []
        try:
            for batch in chunks(messages):
                d, e = read_tickets(batch, await push.send(batch))
                dead |= d
                errors += e
        except httpx.HTTPError as exc:
            await alerts.mark_failed(conn, alert.id, f"{type(exc).__name__}: {exc}")
            continue
        if dead:
            await alerts.forget_tokens(conn, dead)
        await alerts.mark_sent(conn, alert.id, ", ".join(errors)[:500] or None)
    await alerts.prune(conn)
    return len(queued)


async def run_alerts(engine: AsyncEngine, push: Pusher, every_seconds: float) -> None:
    """Forever: send, then wait. A failed round is logged and retried next time."""
    while True:
        try:
            async with engine.connect() as conn:
                sent = await send_pending(conn, push)
                await conn.commit()
            if sent:
                log.info("alerts handled", extra={"count": sent})
        except Exception:
            log.exception("alert round failed")
        await asyncio.sleep(every_seconds)
