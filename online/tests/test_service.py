"""Isolated contract tests. No network, OTP or production identity."""

import asyncio
import base64
import json
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import httpx

from online.materials import Materials, Problem
from online.service import PREFIX, create_app

A = "Bearer " + "a" * 32
B = "Bearer " + "b" * 32
C = "Bearer " + "c" * 32
IDENTITIES = {
    A: ("team-one", "alice"),
    B: ("team-two", "alice"),
    C: ("team-one", "bob"),
}
ITEM = "0" * 32
FILE = "/materials/" + ITEM


def sealed():
    return base64.b64encode(b"QDM1" + os.urandom(52)).decode()


def envelope():
    return {"keyId": "1" * 32, "header": sealed(), "payload": sealed()}


class Contract(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.state = Path(self.temp.name)
        self.calls = []
        self.override = None
        self.app = create_app(self.state, httpx.MockTransport(self.authority))
        await self.enterAsyncContext(self.app.router.lifespan_context(self.app))
        self.http = await self.enterAsyncContext(
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app),
                base_url="http://quandeck.test" + PREFIX + "/",
            )
        )

    def authority(self, request):
        self.calls.append(request)
        if self.override:
            return self.override(request)
        key = request.headers.get("authorization")
        if key not in IDENTITIES:
            return httpx.Response(401, json={"bad": "hidden"})
        tenant, uid = IDENTITIES[key]
        if request.url.path == "/api/v1/me/session":
            return httpx.Response(
                200, json={"tenant_key": tenant, "user_id": uid, "is_super_admin": True}
            )
        self.assertEqual(request.url.path, "/api/knowledge/search")
        return httpx.Response(
            200,
            json={
                "docs": [
                    {
                        "title": request.url.params["q"],
                        "snippet": "approved",
                        "path": "private-location",
                    },
                    {"title": request.url.params["q"], "snippet": "duplicate"},
                ]
            },
        )

    async def ask(
        self, path, status=200, *, who=A, method="GET", rev=None, headers=None, **kwargs
    ):
        h = dict(headers or {})
        if who:
            h["Authorization"] = who
        if rev is not None:
            h["If-Match"] = f'"{rev}"'
        r = await self.http.request(method, path.lstrip("/"), headers=h, **kwargs)
        self.assertEqual(r.status_code, status, (path, r.text[:120]))
        self.assertEqual(r.headers["cache-control"], "no-store")
        return r.json()

    async def test_authentication_and_privacy(self):
        self.assertFalse((await self.ask("/health", who=None))["transactions"])
        for verb, path in [
            ("GET", "/session"),
            ("GET", "/materials"),
            ("PUT", FILE),
            ("GET", FILE),
            ("DELETE", FILE),
            ("POST", "/inspiration"),
            ("POST", "/explore"),
            ("POST", "/booking/preview"),
        ]:
            await self.ask(path, 401, method=verb, who=None)
        self.assertFalse(self.calls)
        await self.ask("/materials?tenant=x", 403)
        await self.ask("/session", 403, headers={"Origin": "https://example.invalid"})
        self.assertNotIn(
            "hidden", str(await self.ask("/session", 401, who="Bearer " + "d" * 30))
        )
        subjects = [(await self.ask("/session", who=k))["subject"] for k in IDENTITIES]
        self.assertEqual(len(set(subjects)), 3)
        self.assertNotIn("alice", str(subjects))
        for status in [401, 403, 428, 429, 502, 302]:
            self.override = lambda _, status=status: httpx.Response(
                status, json={"detail": "sensitive"}
            )
            result = await self.ask(
                "/materials", status if status < 500 and status != 302 else 503
            )
            self.assertNotIn("sensitive", str(result))
        for value in [
            {},
            {"tenant_key": "demo", "user_id": "dev"},
            {"tenant_key": "team", "user_id": ""},
        ]:
            self.override = lambda _, value=value: httpx.Response(200, json=value)
            await self.ask("/session", 403)

    async def test_write_isolation_and_deletion(self):
        data = envelope()
        initial = await self.ask(FILE, method="PUT", rev=0, json=data)
        self.assertEqual(initial["revision"], 1)
        self.assertNotIn("payload", initial)
        self.assertEqual(await self.ask(FILE, method="PUT", rev=0, json=data), initial)
        self.assertEqual((await self.ask(FILE))["payload"], data["payload"])
        self.assertEqual((await self.ask("/materials"))["items"], [initial])
        for who in (B, C):
            self.assertEqual((await self.ask("/materials", who=who))["items"], [])
            await self.ask(
                FILE,
                404,
                who=who,
                headers={"X-Tenant-ID": "team-one", "X-User-ID": "alice"},
            )
            await self.ask(FILE, 404, who=who, method="DELETE", rev=1)
            await self.ask(FILE, 409, who=who, method="PUT", rev=1, json=envelope())
            await self.ask(FILE, who=who, method="PUT", rev=0, json=envelope())
        await self.ask(FILE, 409, method="PUT", rev=0, json=envelope())
        await self.ask(
            FILE, 409, method="PUT", rev=1, json={**envelope(), "keyId": "2" * 32}
        )
        second = await self.ask(FILE, method="PUT", rev=1, json=envelope())
        self.assertEqual(second["revision"], 2)
        await self.ask(FILE, 409, method="DELETE", rev=1)
        for _ in range(2):
            self.assertTrue((await self.ask(FILE, method="DELETE", rev=2))["deleted"])
        await self.ask(FILE, 409, method="PUT", rev=0, json=data)
        await self.ask(FILE, 404)
        await self.ask(FILE, who=B)
        self.assertEqual((await self.ask("/materials"))["items"], [])
        db = (self.state / "materials.sqlite").read_bytes()
        for value in (
            A.encode(),
            b"alice",
            b"team-one",
            base64.b64decode(data["payload"]),
        ):
            self.assertNotIn(value, db)

    async def test_request_bounds(self):
        await self.ask(FILE, 428, method="PUT", json=envelope())
        await self.ask(FILE, 428, method="DELETE")
        await self.ask("/materials/not-an-id", 404)
        await self.ask(FILE, 415, method="PUT", rev=0, content=b"nope")
        for value in [
            {"name": "passport"},
            {"owner": "alice", **envelope()},
            {**envelope(), "payload": "private"},
            {**envelope(), "header": "0" * 6400},
            {**envelope(), "payload": 5},
        ]:
            await self.ask(FILE, 400, method="PUT", rev=0, json=value)
        await self.ask(
            "/explore",
            400,
            method="POST",
            content=b'{"query":"one","query":"two"}',
            headers={"Content-Type": "application/json"},
        )
        await self.ask("/explore", 413, method="POST", json={"query": "x" * 2048})
        with patch("online.materials.MAX_FILES", 0):
            await self.ask(FILE, 413, method="PUT", rev=0, json=envelope())
        with patch("online.materials.RESERVE", 10**18):
            await self.ask(FILE, 507, method="PUT", rev=0, json=envelope())

    async def test_knowledge_and_search_only(self):
        for path in ["/explore", "/inspiration"]:
            value = await self.ask(path, method="POST", json={"query": "春天"})
            self.assertEqual(len(value["items"]), 1)
            self.assertEqual(value["items"][0]["title"], "春天")
            self.assertEqual("question" in value["items"][0], path == "/inspiration")
            self.assertNotIn("private-location", json.dumps(value))
            self.assertEqual(self.calls[-1].headers["authorization"], A)
        await self.ask("/explore", 400, method="POST", json={"query": "  "})
        flight = {
            "kind": "flight",
            "date": str(datetime.now(UTC).date() + timedelta(days=7)),
            "from": "HKG",
            "to": "NRT",
        }
        hotel = {
            "kind": "hotel",
            "date": flight["date"],
            "checkout": str(datetime.now(UTC).date() + timedelta(days=9)),
            "city": "京都",
        }
        for body in (flight, hotel):
            result = await self.ask("/booking/preview", method="POST", json=body)
            self.assertTrue(result["url"].startswith("https://www.google.com/travel/"))
            self.assertFalse(result["transactions"])
            for extra in [
                {"card": "no"},
                {"url": "http://example.invalid"},
                {"date": "2001-02-02"},
            ]:
                await self.ask(
                    "/booking/preview", 400, method="POST", json={**body, **extra}
                )
        await self.ask(
            "/booking/preview", 400, method="POST", json={**flight, "to": "HKG"}
        )
        await self.ask(
            "/booking/preview",
            400,
            method="POST",
            json={**hotel, "checkout": hotel["date"]},
        )
        await self.ask("/booking/pay", 404, method="POST")

    async def test_competing_writers(self):
        db = Materials(self.state / "materials.sqlite")

        def attempt(_):
            try:
                db.put("test", ITEM, 0, envelope())
                return 200
            except Problem as e:
                return e.status

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = await asyncio.gather(
                *(
                    asyncio.get_running_loop().run_in_executor(pool, attempt, i)
                    for i in range(8)
                )
            )
        self.assertEqual(sorted(results), [200] + [409] * 7)
        self.assertEqual(len(db.list("test")), 1)
