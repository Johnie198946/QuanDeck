"""Restricted entrypoint for an already provisioned platform image.

This file is mounted only in the existing knowledge API container. Keep its auth
dependencies and entitlement semantics intact. Do not bootstrap an empty schema
or import the orchestration application when starting the knowledge service.
"""

import os
from contextlib import asynccontextmanager
from typing import Annotated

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
from backend.services import knowledge_catalog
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
from qd_wiki_access import (
    WikiResponse,
    configure,
    configure_directory,
    directory_snapshot,
    identity,
    reader,
)
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError


async def authenticated_reader(
    payload: Annotated[dict, Depends(agreement.require_current_agreement)],
):
    token = reader.set(identity(payload))
    try:
        yield payload
    finally:
        reader.reset(token)


async def capability_scope():
    token = reader.set(None)
    try:
        yield
    finally:
        reader.reset(token)


configure(knowledge_catalog, knowledge, knowledge_policy, subscriptions)
configure_directory(knowledge_catalog, knowledge, catalog, knowledge_policy)
me.compute_catalog = catalog.compute_catalog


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
app.include_router(
    knowledge_policy.router,
    dependencies=[Depends(capability_scope)],
    default_response_class=WikiResponse,
)

# Retire the former colour review queue and its mutation endpoint. Keep the
# independent serial publication routes and withdrawal controls.
knowledge_publication.router.routes[:] = [
    route
    for route in knowledge_publication.router.routes
    if route.path.rstrip("/")
    not in {
        "/api/v1/admin/knowledge-publication",
        "/api/v1/admin/knowledge-publication/approve",
    }
]
for resource in (knowledge, subscriptions, learning):
    app.include_router(
        resource.router,
        dependencies=[Depends(authenticated_reader)],
        default_response_class=WikiResponse,
    )

# The Wiki overview uses the same live ownership checks as search and read.
catalog.router.routes[:] = [
    route
    for route in catalog.router.routes
    if route.path.rstrip("/") not in {"/api/v1/catalog", "/api/v1/me/knowledge-access"}
]


me.router.routes[:] = [
    route for route in me.router.routes if route.path.rstrip("/") != "/api/v1/me"
]


@app.get("/api/v1/me")
async def profile_with_wiki(payload: Annotated[dict, Depends(authenticated_reader)]):
    profile = await me.me(payload)
    wiki = await directory_snapshot(
        knowledge, knowledge_catalog, access=False, membership={}
    )
    profile["visible_docs"] = profile.get("visible_docs", 0) + sum(
        row["doc_count"] for row in wiki["catalog"]
    )
    return profile


@app.get("/api/v1/catalog", response_class=WikiResponse)
async def reading_catalog(payload: Annotated[dict, Depends(authenticated_reader)]):
    return await directory_snapshot(
        knowledge,
        knowledge_catalog,
        access=False,
        membership=await catalog.get_catalog(payload),
    )


@app.get("/api/v1/me/knowledge-access", response_class=WikiResponse)
async def reading_access(payload: Annotated[dict, Depends(authenticated_reader)]):
    return await directory_snapshot(
        knowledge,
        knowledge_catalog,
        access=True,
        membership=await catalog.my_knowledge_access(payload),
    )


for resource in (
    me,
    catalog,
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
