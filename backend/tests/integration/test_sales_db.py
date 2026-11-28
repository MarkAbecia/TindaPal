"""Money logic against the real local Supabase Postgres, called as the app calls it (role
`authenticated` + JWT claims, so RLS and grants apply). Every test runs in one transaction that
is rolled back. Run: DATABASE_URL=postgresql+asyncpg://postgres:postgres@127.0.0.1:55322/postgres
uv run pytest -m integration"""

import json
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.db import make_engine

pytestmark = pytest.mark.integration

DB_URL = os.environ.get("DATABASE_URL", "")
D = Decimal


class Store:
    def __init__(self, conn: AsyncConnection) -> None:
        self.conn = conn
        self.id, self.admin, self.encoder = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()

    async def run(self, query: str, **params: object) -> list[dict[str, object]]:
        res = await self.conn.execute(text(query), params)
        return [dict(r) for r in res.mappings()] if res.returns_rows else []

    async def as_owner(self) -> None:
        await self.run("reset role")

    async def login(self, user: uuid.UUID) -> None:
        await self.as_owner()
        claims = json.dumps({"sub": str(user), "role": "authenticated"})
        await self.run("select set_config('request.jwt.claims', :c, true)", c=claims)
        await self.run("set local role authenticated")

    async def product(
        self, name: str, price: str, pack_size: int | None = None, pack_price: str | None = None
    ) -> uuid.UUID:
        await self.login(self.admin)
        rows = await self.run(
            "insert into public.products (store_id, name, price, pack_size, pack_price) "
            "values (:s, :n, :p, :ps, :pp) returning id",
            s=self.id,
            n=name,
            p=D(price),
            ps=pack_size,
            pp=D(pack_price) if pack_price else None,
        )
        return rows[0]["id"]  # type: ignore[return-value]

    async def stock_in(self, product: uuid.UUID, qty: int, total_cost: str) -> None:
        await self.run(
            "select * from public.record_stock_in(:p, :q, :c)", p=product, q=qty, c=D(total_cost)
        )

    async def sale(
        self,
        payment: str,
        items: list[tuple[uuid.UUID, int, str]],
        paid: str | None = None,
        customer: uuid.UUID | None = None,
    ) -> dict[str, object]:
        rows = await self.run(
            "select * from public.record_sale(:cid, cast(:pay as public.payment_method), "
            "cast(:items as jsonb), :paid, :cust)",
            cid=uuid.uuid4(),
            pay=payment,
            items=json.dumps([{"product_id": str(p), "qty": q, "as": a} for p, q, a in items]),
            paid=D(paid) if paid else None,
            cust=customer,
        )
        return rows[0]

    async def unit_cost(self, product: uuid.UUID) -> Decimal:
        await self.login(self.admin)
        rows = await self.run(
            "select unit_cost from public.product_costs where product_id = :p", p=product
        )
        return rows[0]["unit_cost"]  # type: ignore[return-value]

    async def summary(self, day: date | None = None) -> dict[str, object]:
        await self.login(self.admin)
        return (await self.run("select * from public.daily_summary(:d)", d=day))[0]


@pytest.fixture
async def store() -> AsyncIterator[Store]:
    if not DB_URL:
        pytest.skip("DATABASE_URL is required")
    engine = make_engine(DB_URL)
    try:
        async with engine.connect() as conn:
            trans = await conn.begin()
            s = Store(conn)
            await s.run(
                "insert into auth.users (id, email) values (:a, :ae), (:e, :ee)",
                a=s.admin,
                ae=f"{s.admin}@int.test",
                e=s.encoder,
                ee=f"{s.encoder}@int.test",
            )
            await s.run(
                "insert into public.stores (id, name, owner_id) values (:s, 'Int', :a)",
                s=s.id,
                a=s.admin,
            )
            await s.run(
                "insert into public.profiles (id, store_id, full_name, role, pin_hash) values "
                "(:a, :s, 'Admin', 'admin', null), (:e, :s, 'Bantay', 'encoder', 'x')",
                a=s.admin,
                e=s.encoder,
                s=s.id,
            )
            yield s
            await trans.rollback()
    finally:
        await engine.dispose()


async def test_full_store_day_matches_manual_calculation(store: Store) -> None:
    kape = await store.product("Kape", "9", pack_size=10, pack_price="85")
    tuna = await store.product("Tuna", "38")
    bigas = await store.product("Bigas ¼ kilo", "15")
    sardinas = await store.product("Sardinas", "40")

    await store.login(store.encoder)  # the bantay receives the deliveries
    await store.stock_in(kape, 50, "350")  # 7.00 each
    await store.stock_in(kape, 30, "240")  # 8.00 each -> (50*7 + 240) / 80 = 7.375
    await store.stock_in(tuna, 24, "768")  # 32.00
    await store.stock_in(bigas, 100, "1250")  # 12.50
    await store.stock_in(sardinas, 3, "100")  # 33.3333 (a fraction of a centavo)
    assert await store.unit_cost(kape) == D("7.3750")
    assert await store.unit_cost(sardinas) == D("33.3333")

    await store.login(store.encoder)
    s1 = await store.sale("cash", [(kape, 3, "piece"), (kape, 1, "pack")], paid="200")
    assert (s1["total"], s1["change_due"]) == (D("112.00"), D("88.00"))
    await store.sale("gcash", [(tuna, 2, "piece"), (bigas, 8, "piece")])
    await store.sale("maya", [(sardinas, 3, "piece")])
    await store.sale("cash", [(kape, 2, "pack")])  # exact cash

    # Manual calculation:
    #   Benta   = (27 + 85) + (76 + 120) + 120 + 170                    = 598.00
    #   Puhunan = kape 3 x 7.375 = 22.13, 10 x 7.375 = 73.75, 20 x 7.375 = 147.50
    #             tuna 2 x 32 = 64, bigas 8 x 12.50 = 100, sardinas 3 x 33.3333 = 100.00
    #           = 507.38
    #   Tubo    = 598.00 - 507.38 = 90.62; margin 90.62 / 598 = 15.2 %
    s = await store.summary()
    assert s["sales_count"] == 4
    assert (s["gross"], s["cost"], s["profit"]) == (D("598.00"), D("507.38"), D("90.62"))
    assert s["profit"] == s["gross"] - s["cost"]  # type: ignore[operator]
    assert s["margin_pct"] == D("15.2")
    assert (s["cash"], s["gcash"], s["maya"]) == (D("282.00"), D("196.00"), D("120.00"))

    top = await store.run("select * from public.top_products(null, 5)")
    assert top[0]["name"] == "Kape"
    assert top[0]["profit"] == D("38.62")  # 282 - 243.38
    stock = await store.run("select stock_qty from public.products where id = :p", p=kape)
    assert stock[0]["stock_qty"] == 80 - 33

    # cost snapshot: a later, pricier delivery does not rewrite today's tubo
    await store.stock_in(kape, 10, "200")
    assert (await store.summary())["profit"] == D("90.62")


async def test_manila_midnight_splits_days(store: Store) -> None:
    item = await store.product("Yelo", "5")
    await store.stock_in(item, 10, "20")
    await store.login(store.encoder)
    late = await store.sale("cash", [(item, 1, "piece")])
    early = await store.sale("cash", [(item, 2, "piece")])
    await store.as_owner()
    # 00:10 Manila is still 16:10 the day before in UTC: a UTC "day" would lump both together
    await store.run(
        "update public.sales set sold_at = '2026-11-27 23:30+08' where id = :i", i=late["sale_id"]
    )
    await store.run(
        "update public.sales set sold_at = '2026-11-28 00:10+08' where id = :i", i=early["sale_id"]
    )

    nov27, nov28 = await store.summary(date(2026, 11, 27)), await store.summary(date(2026, 11, 28))
    assert (nov27["sales_count"], nov27["gross"]) == (1, D("5.00"))
    assert (nov28["sales_count"], nov28["gross"]) == (1, D("10.00"))


async def test_oversell_blocked_unless_store_allows_it(store: Store) -> None:
    item = await store.product("Kandila", "5")
    await store.stock_in(item, 2, "6")  # 3.00 each
    await store.login(store.encoder)
    with pytest.raises(DBAPIError, match="insufficient_stock"):
        async with store.conn.begin_nested():
            await store.sale("cash", [(item, 3, "piece")])

    await store.as_owner()
    await store.run(
        "update public.stores set allow_negative_stock = true where id = :s", s=store.id
    )
    await store.login(store.encoder)
    await store.sale("cash", [(item, 3, "piece")])
    stock = await store.run("select stock_qty from public.products where id = :p", p=item)
    assert stock[0]["stock_qty"] == -1

    # stock at or below zero: the new average is just the incoming unit cost
    await store.stock_in(item, 10, "40")
    assert await store.unit_cost(item) == D("4.0000")


async def test_void_returns_stock_at_its_snapshot_cost(store: Store) -> None:
    kape = await store.product("Kape", "12")
    await store.stock_in(kape, 10, "70")  # 7.00 each
    await store.login(store.encoder)
    sale = await store.sale("cash", [(kape, 4, "piece")])  # leaves at 7.00
    await store.stock_in(kape, 6, "60")  # 6 x 7.00 + 60 = 102 / 12 = 8.50
    assert await store.unit_cost(kape) == D("8.5000")

    await store.login(store.encoder)
    await store.run("select public.request_void(:s, 'mali')", s=sale["sale_id"])
    await store.login(store.admin)
    await store.run("select public.void_sale(:s)", s=sale["sale_id"])
    # the 4 come back at 7.00, not today's 8.50: (12 x 8.50 + 4 x 7.00) / 16 = 8.125
    assert await store.unit_cost(kape) == D("8.1250")
    s = await store.summary()
    assert (s["sales_count"], s["gross"], s["profit"]) == (0, D("0"), D("0"))


async def test_utang_oldest_first_and_net_profit(store: Store) -> None:
    item = await store.product("Sardinas", "25")
    await store.stock_in(item, 20, "400")  # 20.00 each
    await store.login(store.encoder)
    cust: uuid.UUID = (
        await store.run(
            "insert into public.customers (store_id, name, phone_last4) "
            "values (:s, 'Aling Nena', '4321') returning id",
            s=store.id,
        )
    )[0]["id"]  # type: ignore[assignment]
    first = await store.sale("utang", [(item, 2, "piece")], customer=cust)  # 50
    second = await store.sale("utang", [(item, 1, "piece")], customer=cust)  # 25
    await store.as_owner()
    await store.run(
        "update public.sales set sold_at = now() - interval '9 days' where id = :i",
        i=first["sale_id"],
    )

    await store.login(store.encoder)
    with pytest.raises(DBAPIError, match="payment_exceeds_balance"):
        async with store.conn.begin_nested():
            await store.run("select public.record_utang_payment(:c, 75.01)", c=cust)
    left = await store.run("select public.record_utang_payment(:c, 50) as b", c=cust)
    assert left[0]["b"] == D("25.00")
    # the 50 paid off the 9-day-old utang: what's left is only as old as the second sale
    row = (await store.run("select * from public.customer_balances()"))[0]
    sold = await store.run("select sold_at from public.sales where id = :i", i=second["sale_id"])
    assert (row["balance"], row["oldest_unpaid_at"]) == (D("25.00"), sold[0]["sold_at"])

    # nawala: 1 x 20.00 becomes a Nawala expense; plus a 30.00 pamasahe
    await store.run("select public.request_adjustment(:p, -1, 'nawala')", p=item)
    await store.login(store.admin)
    adj = await store.run("select id from public.stock_adjustments")
    await store.run("select public.decide_adjustment(:a, true)", a=adj[0]["id"])
    await store.run(
        "insert into public.expenses (store_id, category, amount, expense_date) "
        "values (:s, 'pamasahe', 30, public.store_today())",
        s=store.id,
    )
    s = await store.summary()
    # only today's 25 counts as today's sale (the 50 was 9 days ago): tubo 5, gastos 50, net -45
    assert (s["gross"], s["utang"], s["profit"]) == (D("25.00"), D("25.00"), D("5.00"))
    assert (s["expenses"], s["net_profit"]) == (D("50.00"), D("-45.00"))


async def test_services_and_wallet_payments_add_up(store: Store) -> None:
    item = await store.product("Tuna", "40")
    await store.stock_in(item, 10, "320")  # 32.00 each
    await store.as_owner()
    rows = await store.run(
        "insert into public.wallets (store_id, name, type) values "
        "(:s, 'GCash', 'gcash'), (:s, 'Load', 'load'), (:s, 'Reserba', 'cash_reserve') "
        "returning id, type::text as type",
        s=store.id,
    )
    w = {r["type"]: r["id"] for r in rows}
    await store.run(
        "insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, "
        "max_amount, fee) values (:s, :g, 'cash_in', 1, 1000, 15), "
        "(:s, :g, 'cash_out', 1, 1000, 15)",
        s=store.id,
        g=w["gcash"],
    )
    lp = await store.run(
        "insert into public.load_products (store_id, network, name, selling_price) "
        "values (:s, 'smart_tnt', 'Regular 20', 20) returning id",
        s=store.id,
    )
    await store.run(
        "insert into public.load_costs (load_product_id, store_id, load_cost) "
        "values (:l, :s, 19.20)",
        l=lp[0]["id"],
        s=store.id,
    )

    async def txn(
        kind: str, wallet: object, amount: str | None = None, load: object = None
    ) -> None:
        await store.run(
            "select * from public.record_wallet_txn("
            ":c, cast(:t as public.wallet_txn_type), :w, :a, :l)",
            c=uuid.uuid4(),
            t=kind,
            w=wallet,
            a=D(amount) if amount else None,
            l=load,
        )

    await store.login(store.admin)
    for wallet in w.values():
        await txn("top_up", wallet, "1000")
    await store.login(store.encoder)
    await txn("cash_in", w["gcash"], "500")  # fee 15, gcash 500
    await txn("cash_out", w["gcash"], "300")  # fee 15, gcash 800, reserve 700
    for _ in range(3):
        await txn("load", w["load"], load=lp[0]["id"])  # 3 x (20 - 19.20) = 2.40
    await store.sale("gcash", [(item, 1, "piece")])  # gcash 840; tubo 8

    cust = await store.run(
        "insert into public.customers (store_id, name) values (:s, 'Mang Ben') returning id",
        s=store.id,
    )
    await store.sale("utang", [(item, 2, "piece")], customer=cust[0]["id"])  # type: ignore[arg-type]  # tubo 16
    await store.run(
        "select public.record_utang_payment(:c, 30, 'gcash')", c=cust[0]["id"]
    )  # gcash 870

    await store.login(store.admin)
    bal = {
        r["type"]: r["current_balance"]
        for r in await store.run("select type::text as type, current_balance from public.wallets")
    }
    assert bal == {"gcash": D("870.00"), "load": D("942.40"), "cash_reserve": D("700.00")}
    s = await store.summary()
    # tubo 24 + serbisyo (15 + 15 + 2.40) - gastos 0
    assert (s["profit"], s["services"], s["net_profit"]) == (D("24.00"), D("32.40"), D("56.40"))


async def test_airplane_mode_day_syncs_into_its_own_day(store: Store) -> None:
    """A whole day made offline yesterday and sent today lands on yesterday, kaha included."""
    kape = await store.product("Kape", "9")
    await store.stock_in(kape, 20, "150")  # 7.50 each
    await store.as_owner()
    gcash = (
        await store.run(
            "insert into public.wallets (store_id, name, type) values (:s, 'GCash', 'gcash') "
            "returning id",
            s=store.id,
        )
    )[0]["id"]
    await store.run(
        "insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, "
        "max_amount, fee) values (:s, :g, 'cash_in', 1, 1000, 10)",
        s=store.id,
        g=gcash,
    )
    cust = (
        await store.run(
            "insert into public.customers (store_id, name) values (:s, 'Mang Ben') returning id",
            s=store.id,
        )
    )[0]["id"]
    await store.login(store.admin)
    await store.run(
        "select * from public.record_wallet_txn(:c, 'top_up', :w, 1000, p_from_drawer => false)",
        c=uuid.uuid4(),
        w=gcash,
    )

    at = datetime.now(UTC) - timedelta(days=1)
    yesterday = (at + timedelta(hours=8)).date()  # Manila is UTC+8, no DST

    async def offline_sale(payment: str, qty: int, paid: str | None = None) -> None:
        await store.run(
            "select * from public.record_sale(:cid, cast(:pay as public.payment_method), "
            "cast(:items as jsonb), :paid, :cust, p_sold_at => :at, p_offline => true)",
            cid=uuid.uuid4(),
            pay=payment,
            items=json.dumps([{"product_id": str(kape), "qty": qty}]),
            paid=D(paid) if paid else None,
            cust=cust if payment == "utang" else None,
            at=at,
        )

    await store.login(store.encoder)
    await offline_sale("cash", 3, "30")  # kaha +27
    await offline_sale("gcash", 1)  # GCash, not kaha
    await offline_sale("utang", 2)  # listahan 18
    await store.run(
        "select public.record_utang_payment(:c, 10, p_client_id => :id, p_paid_at => :at)",
        c=cust,
        id=uuid.uuid4(),
        at=at,
    )  # kaha +10
    await store.run(
        "select * from public.record_wallet_txn(:c, 'cash_in', :w, 200, "
        "p_created_at => :at, p_offline => true)",
        c=uuid.uuid4(),
        w=gcash,
        at=at,
    )  # kaha +210, fee 10 is services income

    s = await store.summary(yesterday)
    assert (s["sales_count"], s["gross"], s["cost"], s["profit"]) == (3, D("54"), D("45"), D("9"))
    assert (s["services"], s["net_profit"]) == (D("10"), D("19"))
    assert (await store.summary())["sales_count"] == 0  # nothing landed on today
    kaha = (await store.run("select * from public.expected_cash(:d)", d=yesterday))[0]
    assert (kaha["opening"], kaha["expected"]) == (0, D("247"))  # 27 + 10 + 210
