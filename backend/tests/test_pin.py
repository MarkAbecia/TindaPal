from datetime import UTC, datetime, timedelta

import pytest

from app.domain.pin import (
    LOCKOUT,
    MAX_ATTEMPTS,
    after_failure,
    hash_pin,
    is_locked,
    valid_pin,
    verify_pin,
)

NOW = datetime(2026, 11, 28, 8, 0, tzinfo=UTC)


@pytest.mark.parametrize("pin", ["1234", "12345", "123456"])
def test_valid_pins(pin: str) -> None:
    assert valid_pin(pin)


@pytest.mark.parametrize("pin", ["123", "1234567", "12a4", "", " 1234", "１２３４"])
def test_invalid_pins(pin: str) -> None:
    assert not valid_pin(pin)
    with pytest.raises(ValueError):
        hash_pin(pin)


def test_hash_roundtrip_and_salted() -> None:
    h = hash_pin("4821")
    assert verify_pin("4821", h)
    assert not verify_pin("4820", h)
    assert h != hash_pin("4821")  # random salt
    assert "4821" not in h


@pytest.mark.parametrize("stored", ["", "garbage", "bcrypt$1$2$3$a$b", "scrypt$x$8$1$AA==$AA=="])
def test_verify_rejects_malformed_hashes(stored: str) -> None:
    assert not verify_pin("1234", stored)


def test_lockout_on_fifth_wrong_pin() -> None:
    attempts = 0
    for _ in range(MAX_ATTEMPTS - 1):
        attempts, until = after_failure(attempts, NOW)
        assert until is None
    assert attempts == MAX_ATTEMPTS - 1
    attempts, until = after_failure(attempts, NOW)
    assert (attempts, until) == (0, NOW + LOCKOUT)


def test_is_locked() -> None:
    assert not is_locked(None, NOW)
    assert is_locked(NOW + timedelta(seconds=1), NOW)
    assert not is_locked(NOW, NOW)
