"""QuanDeck's private network API. Run behind the HTTPS gateway only."""

import asyncio
import hashlib
import json
import os
import re
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from .discovery import cards, handoff, term
from .materials import HEX_ID, MAX_BODY, Materials, Problem
from .travel import TravelCatalog
from . import travel_mcp

PREFIX = "/quandeck/v1"
MAX_WIRE = 4 * ((MAX_BODY + 34) // 3) + 8192
UPSTREAM = "http://frontend:8088"
TOKEN = re.compile(r"Bearer [A-Za-z0-9._~+/-]{16,4096}={0,2}")


def fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate")
        result[key] = value
    return result


async def read_json(request, limit=2048):
    if (
        request.headers.get("content-type", "").split(";")[0].strip().lower()
        != "application/json"
        or "content-encoding" in request.headers
    ):
        raise Problem(415, "json_required")
    raw = bytearray()
    async for block in request.stream():
        if len(raw) + len(block) > limit:
            raise Problem(413, "too_large")
        raw.extend(block)
    try:
        data = json.loads(raw.decode("utf-8"), object_pairs_hook=fields)
        if isinstance(data, dict):
            return data
    except (ValueError, RecursionError):
        pass
    raise Problem(400, "invalid_json")


def revision(request):
    versions = request.headers.getlist("if-match")
    if len(versions) != 1 or not re.fullmatch(r'"(0|[1-9][0-9]{0,9})"', versions[0]):
        raise Problem(428, "revision_required")
    return int(versions[0][1:-1])


async def upstream(client, path, token=None, params=None):
    headers = {"Authorization": token} if token else {}
    try:
        async with client.stream("GET", path, headers=headers, params=params) as res:
            if res.status_code in (401, 403, 428, 429):
                code = {
                    401: "sign_in",
                    403: "forbidden",
                    428: "agreement_required",
                    429: "slow_down",
                }
                raise Problem(res.status_code, code[res.status_code])
            if res.status_code != 200:
                raise Problem(503, "upstream_unavailable")
            data = bytearray()
            async for chunk in res.aiter_bytes():
                if len(data) + len(chunk) > 256 * 1024:
                    raise Problem(503, "upstream_unavailable")
                data.extend(chunk)
            result = json.loads(data)
            if isinstance(result, dict):
                return result
    except (httpx.HTTPError, ValueError, RecursionError):
        pass
    raise Problem(503, "upstream_unavailable")


async def authenticate(request):
    # Revalidate with the authority on every request. Never accept an owner, role
    # or tenancy claim from the client, including through forwarding headers.
    values = request.headers.getlist("authorization")
    if len(values) != 1 or not TOKEN.fullmatch(values[0]):
        raise Problem(401, "sign_in")
    token = values[0]
    identity = await upstream(request.app.state.client, "/api/v1/me/session", token)
    scope = [identity.get("tenant_key"), identity.get("user_id")]
    if (
        any(not isinstance(k, str) or not 0 < len(k.strip()) <= 256 for k in scope)
        or scope[0] == "demo"
    ):
        raise Problem(403, "forbidden")
    subject = hashlib.sha256(
        json.dumps(["qd.account.v1", *scope], separators=(",", ":")).encode()
    ).hexdigest()
    return subject, token


def create_app(directory=None, transport=None):
    store = Materials(Path(directory or "/state") / "materials.sqlite")
    travel = TravelCatalog(Path(directory or "/state") / "travel.sqlite")
    version = os.environ.get("QD_RELEASE", "local")
    transfer = asyncio.Semaphore(1)

    @asynccontextmanager
    async def lifespan(app):
        await run_in_threadpool(store.initialize)
        await run_in_threadpool(travel.initialize)
        async with httpx.AsyncClient(
            base_url=UPSTREAM,
            transport=transport,
            timeout=httpx.Timeout(10, connect=2),
            follow_redirects=False,
            trust_env=False,
            limits=httpx.Limits(max_connections=12),
        ) as client:
            app.state.client = client
            yield

    app = FastAPI(
        lifespan=lifespan,
        openapi_url=None,
        docs_url=None,
        redoc_url=None,
        redirect_slashes=False,
    )

    @app.exception_handler(Problem)
    async def reject(_, exc):
        return JSONResponse({"error": exc.code}, status_code=exc.status)

    @app.exception_handler(sqlite3.Error)
    @app.exception_handler(OSError)
    async def unavailable(_, __):
        return JSONResponse({"error": "storage_unavailable"}, status_code=503)

    @app.middleware("http")
    async def boundary(request, call_next):
        if request.scope["query_string"] or "origin" in request.headers:
            result = JSONResponse({"error": "native_only"}, status_code=403)
        else:
            result = await call_next(request)
        result.headers.setdefault("Cache-Control", "no-store")
        result.headers["X-Content-Type-Options"] = "nosniff"
        return result

    @app.get(PREFIX + "/health")
    async def health():
        await run_in_threadpool(store.ready)
        await run_in_threadpool(travel.ready)
        return {"status": "ok", "release": version, "transactions": False}

    @app.get(PREFIX + "/session")
    async def session(request: Request):
        owner, _ = await authenticate(request)
        return {"subject": owner, "transactions": False, "maxBytes": MAX_BODY}

    @app.post(PREFIX + "/inspiration")
    @app.post(PREFIX + "/explore")
    async def discover(request: Request):
        _, token = await authenticate(request)
        body = await read_json(request)
        if set(body) != {"query"}:
            raise Problem(400, "invalid_query")
        inspire = request.url.path.endswith("/inspiration")
        result = await upstream(
            request.app.state.client,
            "/api/knowledge/search",
            token,
            {"q": term(body["query"]), "limit": 4 if inspire else 12},
        )
        return cards(result, inspire=inspire)

    @app.post(PREFIX + "/booking/preview")
    async def preview(request: Request):
        await authenticate(request)
        return handoff(await read_json(request))

    async def legacy_travel_session(request):
        # The two legacy public venue endpoints accept credential-free requests.
        # Older clients present a bearer. Honor their session/expiry contract
        # without passing any identity to the shared catalogue.
        if "authorization" in request.headers:
            await authenticate(request)

    @app.post(PREFIX + "/travel/mcp")
    async def travel_protocol(request: Request):
        return await travel_mcp.handle(request, travel, read_json)

    @app.post(PREFIX + "/travel/search")
    async def travel_search(request: Request):
        await legacy_travel_session(request)
        return await run_in_threadpool(travel.search, await read_json(request))

    @app.api_route(PREFIX + "/travel/media/{filename}", methods=["GET", "HEAD"])
    async def travel_media(filename: str, request: Request):
        content, mime = await run_in_threadpool(
            travel.atlas.picture, filename, int(travel.clock())
        )
        return Response(
            b"" if request.method == "HEAD" else content,
            media_type=mime,
            headers={
                "Cache-Control": "public, max-age=86400, immutable",
                "ETag": '"' + filename[:64] + '"',
                "Content-Length": str(len(content)),
            },
        )

    @app.post(PREFIX + "/travel/cards")
    async def travel_cards(request: Request):
        await legacy_travel_session(request)
        return await run_in_threadpool(travel.publish, await read_json(request, 65536))

    @app.get(PREFIX + "/materials")
    async def index(request: Request):
        owner, _ = await authenticate(request)
        return {"items": await run_in_threadpool(store.list, owner)}

    @app.api_route(PREFIX + "/materials/{item}", methods=["GET", "PUT", "DELETE"])
    async def material(request: Request, item: str):
        owner, _ = await authenticate(request)
        if not HEX_ID.fullmatch(item):
            raise Problem(404, "missing")
        if request.method == "DELETE":
            if (
                request.headers.get("content-length", "0") != "0"
                or "transfer-encoding" in request.headers
            ):
                raise Problem(400, "body_not_allowed")
            return await run_in_threadpool(store.delete, owner, item, revision(request))
        if transfer.locked():
            raise Problem(429, "slow_down")
        async with transfer:
            if request.method == "GET":
                result = await run_in_threadpool(store.get, owner, item)
            else:
                base = revision(request)
                body = await read_json(request, MAX_WIRE)
                result = await run_in_threadpool(store.put, owner, item, base, body)
            return await run_in_threadpool(JSONResponse, result)

    return app


app = create_app()
