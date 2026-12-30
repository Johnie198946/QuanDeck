"""Stateless Streamable HTTP for the public travel tools only.

2026 clients can issue a single tools/call. Legacy clients negotiate with
initialize. No session IDs, credentials, application prompts or write tools.
"""
from base64 import b64decode
from binascii import Error as Base64Error

from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from .materials import Problem
from .travel_tools import TOOLS, call_tool

VERSION = "2026-07-28"
LEGACY = ("2025-11-25", "2025-06-18", "2025-03-26")
VERSIONS = (VERSION, *LEGACY)
INFO = {"name": "quandeck-travel", "version": "1.0.0"}
CAPABILITIES = {"tools": {}}
META = "io.modelcontextprotocol/"
INSTRUCTIONS = "只读公开地点。按主题分组取回候选，资料仅供核对，由调用方决定推荐。不要发送私人资料。"


def failure(request_id, code, message, status=400, data=None):
    detail = {"code": code, "message": message}
    if data is not None:
        detail["data"] = data
    return JSONResponse({"jsonrpc": "2.0", "id": request_id, "error": detail}, status_code=status)


def decoded_name(value):
    if value.startswith("=?base64?") and value.endswith("?="):
        try:
            return b64decode(value[9:-2], validate=True).decode("utf-8")
        except (ValueError, Base64Error):
            return None
    return value


def implementation(info):
    return isinstance(info, dict) and all(isinstance(info.get(k), str) for k in ("name", "version"))


async def handle(request, catalog, read_json):
    headers = request.headers
    # No account-backed fallback. Do not forward credentials to any service.
    if "authorization" in headers or "cookie" in headers:
        return failure(None, -32600, "Only anonymous requests accepted", 403)
    accepts = {part.split(";")[0].strip().lower() for part in headers.get("accept", "").split(",")}
    if not {"application/json", "text/event-stream"} <= accepts:
        return failure(None, -32600, "Accept JSON and event streams", 406)
    try:
        body = await read_json(request, limit=16384)
    except Problem as exc:
        return failure(None, -32700, "Invalid JSON request", exc.status)
    method, rid = body.get("method"), body.get("id")
    if (body.get("jsonrpc") != "2.0" or not isinstance(method, str)
            or body.keys() - {"jsonrpc", "method", "params", "id"}
            or "id" in body and type(rid) not in (int, str)):
        return failure(None, -32600, "Invalid request")
    # Reject invalid Unicode before echoing IDs or serializing an error response.
    if isinstance(rid, str):
        try:
            rid.encode("utf-8")
        except UnicodeError:
            return failure(None, -32600, "Invalid request ID")
    params = body.get("params", {})
    if not isinstance(params, dict) or not isinstance(params.get("_meta", {}), dict):
        return failure(rid, -32602, "Invalid params")
    meta = params.get("_meta", {})
    versions = headers.getlist("mcp-protocol-version")
    header = versions[0] if len(versions) == 1 else None
    offered = meta.get(META + "protocolVersion")
    modern = header == VERSION or offered is not None
    if len(versions) > 1 or (modern and (not header or header != offered)):
        return failure(rid, -32020, "Header mismatch")
    if header and header not in VERSIONS:
        return failure(rid, -32022, "Unsupported protocol version", 400,
                       {"supported": VERSIONS, "requested": header[:48]})
    if modern:
        names = headers.getlist("mcp-name")
        if (headers.getlist("mcp-method") != [method] or
                (method == "tools/call" and (len(names) != 1 or decoded_name(names[0]) != params.get("name")))):
            return failure(rid, -32020, "Header mismatch")
        if (not isinstance(meta.get(META + "clientCapabilities"), dict) or
                META + "clientInfo" in meta and not implementation(meta[META + "clientInfo"])):
            return failure(rid, -32602, "Invalid protocol metadata")
    if "id" not in body:
        if not method.startswith("notifications/"):
            return failure(None, -32600, "Request ID required")
        return Response(status_code=202)

    def reply(result):
        if modern:
            result = {**result, "resultType": "complete", "_meta": {META + "serverInfo": INFO}}
        return JSONResponse({"jsonrpc": "2.0", "id": rid, "result": result})

    if method == "initialize" and not modern:
        version = params.get("protocolVersion")
        if (not isinstance(version, str) or not implementation(params.get("clientInfo"))
                or not isinstance(params.get("capabilities"), dict)):
            return failure(rid, -32602, "Invalid initialize params")
        return reply({"protocolVersion": version if version in LEGACY else LEGACY[0],
                      "capabilities": CAPABILITIES, "serverInfo": INFO, "instructions": INSTRUCTIONS})
    if method == "server/discover" and modern:
        return reply({"supportedVersions": VERSIONS, "capabilities": CAPABILITIES,
                      "instructions": INSTRUCTIONS})
    if method == "ping":
        return reply({})
    if method == "tools/list":
        if params.keys() - {"_meta"}:
            return failure(rid, -32602, "No additional tool pages")
        return reply({"tools": TOOLS})
    if method != "tools/call":
        return failure(rid, -32601, "Method not found", 404 if modern else 200)
    name, args = params.get("name"), params.get("arguments", {})
    if (params.keys() - {"name", "arguments", "_meta"} or not isinstance(args, dict)
            or not any(tool["name"] == name for tool in TOOLS)):
        return failure(rid, -32602, "Invalid tool or arguments", 400 if modern else 200)
    try:
        result = await run_in_threadpool(call_tool, catalog, name, args)
    except Problem as exc:
        if exc.status != 400:
            raise
        result = {"isError": True, "content": [{"type": "text", "text": "Invalid public place query"}]}
    return reply(result)
