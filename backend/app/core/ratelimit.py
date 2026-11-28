"""Fixed-window rate limiting in Redis."""

from typing import Protocol

from fastapi import HTTPException
from redis.exceptions import RedisError

from app.core.logging import log


class Counter(Protocol):
    async def incr(self, name: str) -> int: ...
    async def expire(self, name: str, time: int) -> bool: ...


async def hit(redis: Counter, key: str, limit: int, window_s: int) -> bool:
    """Count one request; True while within the limit."""
    count = await redis.incr(key)
    if count == 1:
        await redis.expire(key, window_s)
    return count <= limit


async def enforce(redis: Counter, key: str, limit: int, window_s: int) -> None:
    try:
        allowed = await hit(redis, f"rl:{key}", limit, window_s)
    except RedisError:
        # fail open: the DB lockout still caps PIN guessing if Redis is down
        log.warning("rate limiter unavailable", extra={"extra_fields": {"limit": key}})
        return
    if not allowed:
        raise HTTPException(429, "Too many requests", headers={"Retry-After": str(window_s)})
