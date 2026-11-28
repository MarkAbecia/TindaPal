"""Database connections. The backend connects as a privileged role, so every query here must be
scoped by the caller's store (taken from their profile or device token), never from the request.

Routes commit explicitly (`await conn.commit()`); anything uncommitted is rolled back on close."""

import json
from collections.abc import AsyncIterator
from typing import Annotated
from uuid import uuid4

from fastapi import Depends, Request
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine

from app.core.security import CurrentUser


def make_engine(url: str) -> AsyncEngine:
    # Supavisor transaction pooler shares server connections: no prepared-statement cache.
    return create_async_engine(
        make_url(url).update_query_dict({"prepared_statement_cache_size": "0"}),
        pool_pre_ping=True,
        connect_args={
            "statement_cache_size": 0,
            "prepared_statement_name_func": lambda: f"__asyncpg_{uuid4()}__",
        },
    )


async def service_db(request: Request) -> AsyncIterator[AsyncConnection]:
    """Privileged connection (no RLS) for the unauthenticated device/PIN routes."""
    engine: AsyncEngine = request.app.state.engine
    async with engine.connect() as conn:
        yield conn


ServiceDb = Annotated[AsyncConnection, Depends(service_db)]


async def actor_db(request: Request, user: CurrentUser) -> AsyncIterator[AsyncConnection]:
    """Privileged connection carrying the caller's JWT claims, so the audit trigger's auth.uid()
    records who made each change."""
    engine: AsyncEngine = request.app.state.engine
    async with engine.connect() as conn:
        await conn.execute(
            text("select set_config('request.jwt.claims', :claims, true)"),
            {"claims": json.dumps(user.claims)},
        )
        yield conn


ActorDb = Annotated[AsyncConnection, Depends(actor_db)]
