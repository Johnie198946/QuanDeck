"""JSON lines adapter for the desktop interoperability test. Binds no port."""

import asyncio
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx

from online.service import create_app

SAMPLE = "Bearer " + "q" * 32
OTHER = "Bearer " + "w" * 32


def authority(request):
    token = request.headers.get("Authorization")
    if token not in (SAMPLE, OTHER):
        return httpx.Response(401)
    if request.url.path == "/api/v1/me/session":
        return httpx.Response(
            200,
            json={
                "tenant_key": "fixture-tenant",
                "user_id": "reader" if token == SAMPLE else "guest",
            },
        )
    if request.url.path == "/api/knowledge/search":
        return httpx.Response(
            200,
            json={"docs": [{"title": "Knowledge", "snippet": request.url.params["q"]}]},
        )
    return httpx.Response(404)


async def main():
    with TemporaryDirectory(prefix="qd-api-interop-") as folder:
        app = create_app(folder, httpx.MockTransport(authority))
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="https://fixture.invalid",
            ) as client,
        ):
            for line in sys.stdin:
                payload = json.loads(line)
                if payload.get("op") == "inspect":
                    raw = b"".join(
                        p.read_bytes() for p in Path(folder).glob("*.sqlite")
                    )
                    for data in payload["absent"]:
                        assert data.encode("utf8") not in raw
                    print(
                        json.dumps({"status": 200, "data": {"ok": True}}),
                        flush=True,
                    )
                    continue
                response = await client.request(
                    payload["method"],
                    payload["path"],
                    headers=payload["headers"],
                    content=payload.get("body"),
                )
                print(
                    json.dumps(
                        {"status": response.status_code, "data": response.json()}
                    ),
                    flush=True,
                )


if __name__ == "__main__":
    asyncio.run(main())
