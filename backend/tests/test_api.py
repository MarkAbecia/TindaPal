import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.deps import hash_device_token
from app.domain.pin import hash_pin
from app.repositories import accounts
from app.repositories.accounts import PinRecord, Profile
from tests.conftest import ADMIN, ENCODER, STORE, FakeConn, bearer

DEVICE = {"X-Device-Token": "device-token"}
PIN_HASH = hash_pin("1234")


@pytest.fixture(autouse=True)
def fake_repo(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """In-memory stand-in for app.repositories.accounts."""
    state: dict[str, Any] = {
        "profiles": {
            ADMIN: Profile(ADMIN, STORE, "admin", True),
            ENCODER: Profile(ENCODER, STORE, "encoder", True),
        },
        "pin": {ENCODER: PinRecord(PIN_HASH, 0, None, "enc@x.invalid")},
        "saved_attempts": [],
    }

    async def get_profile(conn: object, user_id: uuid.UUID) -> Profile | None:
        return state["profiles"].get(user_id)  # type: ignore[no-any-return]

    async def device_store(conn: object, token_hash: str) -> uuid.UUID | None:
        return STORE if token_hash == hash_device_token("device-token") else None

    async def list_encoders(conn: object, store_id: uuid.UUID) -> list[tuple[uuid.UUID, str]]:
        return [(ENCODER, "Nene")]

    async def pin_record(conn: object, store_id: uuid.UUID, pid: uuid.UUID) -> PinRecord | None:
        return state["pin"].get(pid)  # type: ignore[no-any-return]

    async def save_pin_attempts(
        conn: object, pid: uuid.UUID, attempts: int, until: datetime | None
    ) -> None:
        state["saved_attempts"].append((attempts, until))
        rec = state["pin"][pid]
        state["pin"][pid] = PinRecord(rec.pin_hash, attempts, until, rec.email)

    async def insert_device(*args: object) -> uuid.UUID:
        return uuid.UUID(int=7)

    async def insert_encoder(*args: object) -> None:
        if state.get("insert_fails"):
            raise RuntimeError("db down")

    async def set_pin(conn: object, store_id: uuid.UUID, pid: uuid.UUID, h: str) -> bool:
        return pid == ENCODER

    async def list_devices(conn: object, store_id: uuid.UUID) -> list[accounts.Device]:
        return [
            accounts.Device(
                uuid.UUID(int=7), "Store phone", datetime(2026, 11, 28, tzinfo=UTC), None
            )
        ]

    async def revoke_device(conn: object, store_id: uuid.UUID, did: uuid.UUID) -> bool:
        return did == uuid.UUID(int=7)

    async def set_encoder_active(
        conn: object, store_id: uuid.UUID, pid: uuid.UUID, a: bool
    ) -> bool:
        state["active_set"] = (pid, a)
        return pid == ENCODER

    for fn in (
        list_devices,
        revoke_device,
        set_encoder_active,
        get_profile,
        device_store,
        list_encoders,
        pin_record,
        save_pin_attempts,
        insert_device,
        insert_encoder,
        set_pin,
    ):
        monkeypatch.setattr(accounts, fn.__name__, fn)
    return state


def test_health(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok"}


# ------------------------------------------------------------------ admin-only endpoints
ADMIN_CALLS = [
    ("post", "/v1/users/encoders", {"full_name": "Nene", "pin": "1234"}),
    ("post", f"/v1/users/{ENCODER}/reset-pin", {"pin": "5678"}),
    ("post", "/v1/devices", {"name": "Store phone"}),
    ("get", "/v1/devices", None),
    ("delete", f"/v1/devices/{uuid.UUID(int=7)}", None),
    ("patch", f"/v1/users/{ENCODER}", {"is_active": False}),
]


@pytest.mark.parametrize(("method", "path", "body"), ADMIN_CALLS)
def test_admin_endpoints_need_a_token(
    client: TestClient, method: str, path: str, body: Any
) -> None:
    assert client.request(method, path, json=body).status_code == 401


@pytest.mark.parametrize(("method", "path", "body"), ADMIN_CALLS)
def test_encoder_gets_403_on_admin_endpoints(
    client: TestClient, method: str, path: str, body: Any
) -> None:
    res = client.request(method, path, json=body, headers=bearer(ENCODER))
    assert res.status_code == 403


def test_user_without_profile_gets_403(client: TestClient) -> None:
    res = client.post("/v1/devices", json={"name": "x"}, headers=bearer(uuid.uuid4()))
    assert res.status_code == 403


def test_inactive_admin_gets_403(client: TestClient, fake_repo: dict[str, Any]) -> None:
    fake_repo["profiles"][ADMIN] = Profile(ADMIN, STORE, "admin", False)
    res = client.post("/v1/devices", json={"name": "x"}, headers=bearer(ADMIN))
    assert res.status_code == 403


def test_admin_creates_encoder(client: TestClient, conn: FakeConn) -> None:
    res = client.post(
        "/v1/users/encoders", json={"full_name": "  Nene  ", "pin": "1234"}, headers=bearer(ADMIN)
    )
    assert res.status_code == 201
    assert res.json()["full_name"] == "Nene"
    assert conn.commits == 1
    assert client.app.state.auth.created[0].endswith("@encoders.tindapal.invalid")  # type: ignore[attr-defined]


def test_failed_encoder_insert_removes_auth_user(
    client: TestClient, fake_repo: dict[str, Any]
) -> None:
    fake_repo["insert_fails"] = True
    res = client.post(
        "/v1/users/encoders", json={"full_name": "Nene", "pin": "1234"}, headers=bearer(ADMIN)
    )
    assert res.status_code == 500
    auth = client.app.state.auth  # type: ignore[attr-defined]
    assert auth.deleted == [auth.new_id]


@pytest.mark.parametrize("pin", ["123", "1234567", "abcd", "１２３４"])
def test_encoder_pin_format_is_validated(client: TestClient, pin: str) -> None:
    res = client.post(
        "/v1/users/encoders", json={"full_name": "Nene", "pin": pin}, headers=bearer(ADMIN)
    )
    assert res.status_code == 422


def test_reset_pin(client: TestClient) -> None:
    ok = client.post(f"/v1/users/{ENCODER}/reset-pin", json={"pin": "5678"}, headers=bearer(ADMIN))
    assert ok.status_code == 204
    missing = client.post(
        f"/v1/users/{uuid.uuid4()}/reset-pin", json={"pin": "5678"}, headers=bearer(ADMIN)
    )
    assert missing.status_code == 404


def test_admin_registers_device(client: TestClient, conn: FakeConn) -> None:
    res = client.post("/v1/devices", json={"name": "Store phone"}, headers=bearer(ADMIN))
    assert res.status_code == 201
    assert len(res.json()["token"]) >= 40
    assert conn.commits == 1


def test_admin_lists_and_revokes_devices(client: TestClient, conn: FakeConn) -> None:
    listed = client.get("/v1/devices", headers=bearer(ADMIN))
    assert listed.json()[0]["name"] == "Store phone"
    assert "token" not in listed.json()[0] and "token_hash" not in listed.json()[0]
    ok = client.delete(f"/v1/devices/{uuid.UUID(int=7)}", headers=bearer(ADMIN))
    assert ok.status_code == 204
    assert conn.commits == 1
    missing = client.delete(f"/v1/devices/{uuid.uuid4()}", headers=bearer(ADMIN))
    assert missing.status_code == 404


def test_admin_deactivates_encoder(client: TestClient, fake_repo: dict[str, Any]) -> None:
    res = client.patch(f"/v1/users/{ENCODER}", json={"is_active": False}, headers=bearer(ADMIN))
    assert res.status_code == 204
    assert fake_repo["active_set"] == (ENCODER, False)
    # the admin (or anyone not an encoder of this store) cannot be switched off here
    res = client.patch(f"/v1/users/{ADMIN}", json={"is_active": False}, headers=bearer(ADMIN))
    assert res.status_code == 404


# ------------------------------------------------------------------ store phone + PIN login
def test_encoder_list_needs_a_known_device(client: TestClient) -> None:
    assert client.get("/v1/devices/encoders").status_code == 401
    assert client.get("/v1/devices/encoders", headers={"X-Device-Token": "nope"}).status_code == 401
    res = client.get("/v1/devices/encoders", headers=DEVICE)
    assert res.json() == [{"id": str(ENCODER), "full_name": "Nene"}]


def pin_login(client: TestClient, pin: str, profile: uuid.UUID = ENCODER) -> Any:
    return client.post(
        "/v1/auth/pin", json={"profile_id": str(profile), "pin": pin}, headers=DEVICE
    )


def test_pin_login_success(client: TestClient) -> None:
    res = pin_login(client, "1234")
    assert res.status_code == 200
    assert res.json() == {"access_token": "at", "refresh_token": "rt", "expires_in": 3600}


def test_pin_login_needs_device(client: TestClient) -> None:
    res = client.post("/v1/auth/pin", json={"profile_id": str(ENCODER), "pin": "1234"})
    assert res.status_code == 401


def test_unknown_profile_looks_like_wrong_pin(client: TestClient) -> None:
    res = pin_login(client, "1234", uuid.uuid4())
    assert (res.status_code, res.json()["detail"]) == (401, "Wrong PIN")


def test_wrong_pins_count_and_lock_on_fifth(
    client: TestClient, fake_repo: dict[str, Any], conn: FakeConn
) -> None:
    for _ in range(4):
        assert pin_login(client, "9999").status_code == 401
    assert pin_login(client, "9999").status_code == 423
    assert [a for a, _ in fake_repo["saved_attempts"]] == [1, 2, 3, 4, 0]
    assert conn.commits == 5  # every failure is committed despite the error response
    # locked: even the right PIN is refused
    assert pin_login(client, "1234").status_code == 423


def test_success_clears_failed_attempts(client: TestClient, fake_repo: dict[str, Any]) -> None:
    pin_login(client, "9999")
    assert pin_login(client, "1234").status_code == 200
    assert fake_repo["saved_attempts"][-1] == (0, None)


def test_expired_lock_allows_login(client: TestClient, fake_repo: dict[str, Any]) -> None:
    past = datetime.now(UTC) - timedelta(minutes=1)
    fake_repo["pin"][ENCODER] = PinRecord(PIN_HASH, 0, past, "enc@x.invalid")
    assert pin_login(client, "1234").status_code == 200


def test_pin_login_is_rate_limited(client: TestClient) -> None:
    client.app.state.redis.counts[f"rl:pin:{ENCODER}"] = 10  # type: ignore[attr-defined]
    assert pin_login(client, "1234").status_code == 429
