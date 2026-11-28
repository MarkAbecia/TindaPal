import time
import uuid
from collections.abc import AsyncIterator, Iterator
from typing import Any

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.db import actor_db, service_db
from app.main import create_app

SECRET = "test-secret-at-least-32-characters-long!"
STORE = uuid.UUID("50000000-0000-4000-8000-000000000001")
ADMIN = uuid.UUID("a0000000-0000-4000-8000-000000000001")
ENCODER = uuid.UUID("e0000000-0000-4000-8000-000000000002")


def make_token(sub: uuid.UUID | str, **overrides: Any) -> str:
    claims = {
        "sub": str(sub),
        "aud": "authenticated",
        "role": "authenticated",
        "exp": int(time.time()) + 300,
        **overrides,
    }
    return jwt.encode(claims, SECRET, algorithm="HS256")


def bearer(sub: uuid.UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(sub)}"}


class FakeRedis:
    def __init__(self) -> None:
        self.counts: dict[str, int] = {}

    async def incr(self, name: str) -> int:
        self.counts[name] = self.counts.get(name, 0) + 1
        return self.counts[name]

    async def expire(self, name: str, time: int) -> bool:
        return True

    async def aclose(self) -> None:
        pass


class FakeConn:
    def __init__(self) -> None:
        self.commits = 0

    async def commit(self) -> None:
        self.commits += 1


class FakeAuth:
    def __init__(self) -> None:
        self.created: list[str] = []
        self.deleted: list[uuid.UUID] = []
        self.new_id = uuid.uuid4()

    async def create_user(self, email: str) -> uuid.UUID:
        self.created.append(email)
        return self.new_id

    async def delete_user(self, user_id: uuid.UUID) -> None:
        self.deleted.append(user_id)

    async def session_for(self, email: str) -> dict[str, Any]:
        return {"access_token": "at", "refresh_token": "rt", "expires_in": 3600}


@pytest.fixture
def conn() -> FakeConn:
    return FakeConn()


@pytest.fixture
def app(conn: FakeConn) -> FastAPI:
    app = create_app(
        Settings(supabase_jwt_secret=SECRET, supabase_jwks_url="", alerts_enabled=False)
    )

    async def fake_db() -> AsyncIterator[FakeConn]:
        yield conn  # repositories are monkeypatched in API tests

    app.dependency_overrides[service_db] = fake_db
    app.dependency_overrides[actor_db] = fake_db
    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as c:
        app.state.redis = FakeRedis()
        app.state.auth = FakeAuth()
        yield c
