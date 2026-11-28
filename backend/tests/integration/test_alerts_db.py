"""Low-stock alerts end to end against the real database: a sale crosses the low level, the
trigger queues it, the sender delivers it to the owner's phones and forgets a dead phone.
Run: DATABASE_URL=postgresql+asyncpg://postgres:postgres@127.0.0.1:55322/postgres
uv run pytest -m integration"""

from typing import Any

import httpx
import pytest

from app.jobs import send_pending
from tests.integration.test_sales_db import Store, store  # noqa: F401 (fixture)

pytestmark = pytest.mark.integration

LIVE = "ExponentPushToken[int-live-phone-01]"
DEAD = "ExponentPushToken[int-dead-phone-01]"


class FakePush:
    def __init__(self, fail: bool = False) -> None:
        self.sent: list[dict[str, Any]] = []
        self.fail = fail

    async def send(self, messages: list[dict[str, Any]]) -> dict[str, Any]:
        if self.fail:
            raise httpx.ConnectError("no internet")
        self.sent += messages
        dead = {"status": "error", "details": {"error": "DeviceNotRegistered"}}
        return {"data": [dead if m["to"] == DEAD else {"status": "ok"} for m in messages]}


async def outbox(s: Store) -> list[dict[str, object]]:
    await s.as_owner()
    return await s.run(
        "select sent_at, attempts, last_error from public.notification_outbox "
        "where store_id = :s order by id",
        s=s.id,
    )


async def register(s: Store, *tokens: str) -> None:
    await s.login(s.admin)
    for t in tokens:
        await s.run("insert into public.push_tokens (token, store_id) values (:t, :s)", t=t, s=s.id)


async def test_low_stock_alert_reaches_the_owners_phone(store: Store) -> None:  # noqa: F811
    kape = await store.product("Kape", "9")  # low level 5 (default)
    await store.stock_in(kape, 10, "70")
    await register(store, LIVE, DEAD)
    await store.login(store.encoder)
    await store.sale("cash", [(kape, 6, "piece")], paid="100")  # 10 -> 4

    push = FakePush()
    await store.as_owner()
    await send_pending(store.conn, push)

    mine = [m for m in push.sent if m["to"] in (LIVE, DEAD)]
    assert sorted(m["to"] for m in mine) == sorted([LIVE, DEAD])
    assert mine[0]["title"] == "Paubos na: Kape"
    assert "4 piraso" in mine[0]["body"]
    [row] = await outbox(store)
    assert row["sent_at"] is not None and row["attempts"] == 1 and row["last_error"] is None
    tokens = await store.run("select token from public.push_tokens where store_id = :s", s=store.id)
    assert tokens == [{"token": LIVE}], "the uninstalled phone is forgotten"


async def test_no_internet_keeps_the_alert_for_the_next_round(store: Store) -> None:  # noqa: F811
    kape = await store.product("Kape", "9")
    await store.stock_in(kape, 6, "42")
    await register(store, LIVE)
    await store.sale("cash", [(kape, 1, "piece")], paid="10")  # 6 -> 5 (5 counts as low)

    await store.as_owner()
    await send_pending(store.conn, FakePush(fail=True))
    [row] = await outbox(store)
    assert row["sent_at"] is None and row["attempts"] == 1
    assert "ConnectError" in str(row["last_error"])

    push = FakePush()
    await send_pending(store.conn, push)
    assert any(m["to"] == LIVE for m in push.sent)
    [row] = await outbox(store)
    assert row["sent_at"] is not None and row["attempts"] == 2


async def test_without_an_owner_phone_the_alert_is_closed(store: Store) -> None:  # noqa: F811
    kape = await store.product("Kape", "9")
    await store.stock_in(kape, 6, "42")
    await store.sale("cash", [(kape, 2, "piece")], paid="20")
    await store.as_owner()
    await send_pending(store.conn, FakePush())
    [row] = await outbox(store)
    assert row["sent_at"] is not None and row["last_error"] == "no_recipients"
