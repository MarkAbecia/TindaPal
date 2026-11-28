import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
import redis.asyncio as redis
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import router as v1_router
from app.core.config import Settings, get_settings
from app.core.db import make_engine
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging, request_context
from app.core.security import TokenVerifier
from app.integrations.expo_push import ExpoPush
from app.integrations.supabase_auth import SupabaseAuth
from app.jobs import run_alerts


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.engine = make_engine(settings.database_url)
        app.state.redis = redis.from_url(settings.redis_url)
        http = httpx.AsyncClient(timeout=10)
        app.state.auth = SupabaseAuth(
            settings.supabase_url, settings.supabase_service_role_key, http
        )
        sender = (
            asyncio.create_task(
                run_alerts(
                    app.state.engine,
                    ExpoPush(http, settings.expo_access_token),
                    settings.alerts_every_seconds,
                )
            )
            if settings.alerts_enabled
            else None
        )
        yield
        if sender:
            sender.cancel()
        await app.state.engine.dispose()
        await app.state.redis.aclose()
        await http.aclose()

    app = FastAPI(title="TindaPal API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.verifier = TokenVerifier(settings.supabase_jwks_url, settings.supabase_jwt_secret)
    app.middleware("http")(request_context)
    # added last so it runs first and answers preflights before anything else
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    install_error_handlers(app)
    app.include_router(v1_router)

    @app.get("/health", tags=["meta"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
