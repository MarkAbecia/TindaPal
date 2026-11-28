"""Encoder PIN rules: format, scrypt hashing (stdlib), and lockout after repeated wrong tries."""

import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta

PIN_RE = re.compile(r"^[0-9]{4,6}$")  # not \d: that also matches full-width digits
MAX_ATTEMPTS = 5
LOCKOUT = timedelta(minutes=15)

# scrypt cost: ~16 MB, a few ms per hash. Stored with the hash so it can be raised later.
_N, _R, _P = 2**14, 8, 1


def valid_pin(pin: str) -> bool:
    return bool(PIN_RE.fullmatch(pin))


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def hash_pin(pin: str) -> str:
    if not valid_pin(pin):
        raise ValueError("PIN must be 4-6 digits")
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(pin.encode(), salt=salt, n=_N, r=_R, p=_P)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(digest)}"


def verify_pin(pin: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        expected = base64.b64decode(digest)
        actual = hashlib.scrypt(
            pin.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p)
        )
    except ValueError:
        return False
    return hmac.compare_digest(actual, expected)


def is_locked(locked_until: datetime | None, now: datetime) -> bool:
    return locked_until is not None and locked_until > now


def after_failure(attempts: int, now: datetime) -> tuple[int, datetime | None]:
    """New (failed_attempts, locked_until) after one more wrong PIN.
    The 5th wrong try locks the account and resets the counter for after the lock ends."""
    attempts += 1
    if attempts >= MAX_ATTEMPTS:
        return 0, now + LOCKOUT
    return attempts, None
