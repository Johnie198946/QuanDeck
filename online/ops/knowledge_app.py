"""Restricted entrypoint for an already provisioned platform image.

This file is mounted only in the existing knowledge API container. Keep its auth
dependencies and entitlement semantics intact. Do not bootstrap an empty schema
or import the orchestration application when starting the knowledge service.
"""

import os
from contextlib import asynccontextmanager

from backend.api import (
    agreement,
    catalog,
    external_auth,
    knowledge,
    knowledge_actions,
    knowledge_contribution,
    knowledge_policy,
    knowledge_publication,
    knowledge_sync,
    learning,
    me,
    register,
    subscriptions,
)
from backend.api.auth import check_dev_visibility_guard
from backend.api.errors import register_error_handlers
from backend.db import SessionLocal
from backend.models.agreement import UserAgreementAcceptance
from backend.models.tenant import TenantMapping
from backend.services.entitlement_sync import (
    start_entitlement_sync,
    stop_entitlement_sync,
)
from backend.services.knowledge_pipeline_supervisor import (
    start_knowledge_pipeline_supervisor,
    stop_knowledge_pipeline_supervisor,
)
from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError


def check_settings():
    check_dev_visibility_guard()
    required = ["AUTHEN_JWT_ISSUER", "AUTHEN_JWT_AUDIENCE", "DATABASE_URL"]
    if (
        any(not os.getenv(name, "").strip() for name in required)
        or len(os.getenv("AUTHEN_JWT_SECRET", "")) < 32
        or os.getenv("AUTHEN_JWT_STRICT_PROVENANCE", "").lower() != "true"
        or os.getenv("AI_LAB_ENV", "").lower() != "production"
        or os.getenv("DEV_LOGIN_ENABLED", "").lower() != "false"
        or os.getenv("DEV_LOGIN_CODE")
        or os.getenv("LEGACY_AGENT_SCHEDULE_ALLOWLIST")
    ):
        raise RuntimeError(
            "Production identity, storage or scheduler settings are invalid"
        )


async def check_schema():
    # Check the actual identity and agreement models without reading user rows.
    # Schema upgrades are a separate, deliberate platform operation.
    async with SessionLocal() as db:
        for field in (TenantMapping.user_id, UserAgreementAcceptance.user_id):
            await db.execute(select(field).limit(0))


@asynccontextmanager
async def lifespan(app):
    check_settings()
    await check_schema()
    catalog.compute_catalog()
    start_knowledge_pipeline_supervisor()
    try:
        start_entitlement_sync()
        try:
            app.state.db_ready = True
            yield
        finally:
            app.state.db_ready = False
            await stop_entitlement_sync()
    finally:
        await stop_knowledge_pipeline_supervisor()


app = FastAPI(
    title="Knowledge and identity",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)
register_error_handlers(app)
app.include_router(external_auth.router)
app.include_router(agreement.router)
app.post("/api/v1/register")(register.register)
# Internal service-to-service endpoints retain their own authentication and are
# not routed by the public gateway.
app.include_router(knowledge_policy.router)

for resource in (
    me,
    catalog,
    subscriptions,
    learning,
    knowledge,
    knowledge_sync,
    knowledge_actions,
    knowledge_publication,
    knowledge_contribution,
):
    app.include_router(
        resource.router, dependencies=[Depends(agreement.require_current_agreement)]
    )


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "version": os.environ["QD_RELEASE"],
        "scope": "knowledge-auth",
    }


@app.get("/ready")
async def ready():
    try:
        await check_schema()
    except (SQLAlchemyError, OSError, TimeoutError):
        return JSONResponse({"status": "degraded"}, status_code=503)
    return {"status": "ready", "version": os.environ["QD_RELEASE"]}
