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
from online.travel import CARD_AGE, FACT_AGE, PER_TOPIC, TravelCatalog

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

    async def test_share_only_public_travel_cards(self):
        key = "a" * 64
        source = "https://www.example.org/guide/arch"
        image = {
            "url": source + ".jpg?w=700",
            "page": source,
            "credit": "Test Gallery",
            "caption": "河畔古塔",
            "license": "https://creativecommons.org/licenses/by/4.0/",
            "lic": "CC BY 4.0",
        }
        place = {
            "key": key,
            "name": "河畔古塔",
            "local": "Riverside Tower",
            "region": "曼谷",
            "kind": "古迹",
            "reason": "塔尖保留了精细的雕刻。",
            "play": "沿着河边步道欣赏塔尖。",
            "fee": "成人 60 THB",
            "hours": "08:00-17:00",
            "photo": image,
            "feeSource": source,
            "hoursSource": source,
            "source": source,
        }

        async def write(items, status=200, *, who=None, **kwargs):
            return await self.ask(
                "/travel/cards",
                status,
                method="POST",
                who=who,
                json={"items": items},
                **kwargs,
            )

        async def lookup(keys, status=200, *, who=None, **kwargs):
            return await self.ask(
                "/travel/search",
                status,
                method="POST",
                who=who,
                json={"keys": keys},
                **kwargs,
            )

        self.assertEqual(await lookup([key]), {"items": []})
        await write([place], 403, headers={"Origin": "https://example.org"})
        await lookup([key], 403, headers={"Origin": "https://example.org"})
        await self.ask("/travel/search?q=private", 403, method="POST", who=None)
        await self.ask("/travel/cards?account=x", 403, method="POST", who=None)
        await self.ask("/travel/cards", 415, method="POST", who=None, content="{}")
        await self.ask(
            "/travel/search",
            400,
            method="POST",
            who=None,
            json={"keys": [key], "question": "private"},
        )
        self.assertFalse(self.calls)
        # A supplied legacy credential must still be checked. A guest never
        # depends on a session or agreement endpoint being available.
        self.override = lambda _: httpx.Response(428)
        await write([place], 428, who=A)
        await lookup([key], 428, who=A)
        await write([place], 401, who="invalid")
        await lookup([key], 401, who="invalid")
        self.assertEqual(len(self.calls), 2)
        await self.ask(
            "/travel/cards", 413, method="POST", who=None, json={"items": ["x" * 65536]}
        )
        for invalid in [
            [],
            [key, key],
            ["raw message"],
            [None],
            [str(i) * 64 for i in range(5)],
        ]:
            await lookup(invalid, 400)
        for invalid in [[], [place] * 2, [place] * 7, [None]]:
            await write(invalid, 400)
        for change in [
            {"account": "someone"},
            {"kind": "private category"},
            {"reason": "待核实的看点"},
            {"question": "去哪里"},
            {"raw": "text"},
            {"notes": []},
            {"owner": {}},
            {"feeSource": ""},
            {"fee": "待核实"},
            {"play": "联系人 1234567890"},
            {"reason": "参观后回到我家"},
            {"name": "<a>bar</a>"},
            {"region": ["bad"]},
            {"source": "file:///private"},
            {"source": "https://127.0.0.1/a"},
            {"source": "http://intranet.local/foo"},
            {"source": "https://library.example.org/profile/person"},
            {"source": "https://guide.example.org/%70rivate/report"},
            {"source": "https://name:pass@example.org"},
            {"photo": {**image, "noteId": 1}},
            {"photo": {**image, "lic": ""}},
            {"photo": {**image, "url": source + "?token=test"}},
            {"photo": {**image, "page": "https://example.org/search?q=abc"}},
            {"photo": {**image, "credit": "someone@example.org"}},
            {"photo": {**image, "url": source + "#private"}},
        ]:
            await write([place, {**place, "local": "Unrelated", **change}], 400)
        self.assertEqual((await lookup([key]))["items"], [])
        self.assertEqual(await write([place]), {"saved": 1})
        self.assertEqual(await write([place]), {"saved": 0})
        self.assertEqual((await lookup([key]))["items"][0]["photo"], image)
        self.assertEqual(len(self.calls), 2)
        self.override = None
        self.assertEqual(await write([place], who=B), {"saved": 0})
        for who in (None, B, C):
            rows = (await lookup([key], who=who))["items"]
            self.assertEqual(len(rows), 1)
            self.assertGreater(rows[0].pop("recorded"), 0)
            self.assertEqual(rows[0], place)
        self.assertEqual(await lookup(["f" * 64]), {"items": []})
        self.assertEqual(len(self.calls), 5)
        for request in self.calls:
            self.assertEqual(request.url.path, "/api/v1/me/session")
            self.assertFalse(request.content)

    async def test_guest_repairs_only_missing_or_decorative_covers(self):
        now = 10000000
        db = TravelCatalog(self.state / "travel.sqlite", lambda: now)
        key = "d" * 64
        page = "https://guide.example.org/park"
        image = {"url": page + "/ogp.jpg", "page": page, "caption": "湖景", "credit": "Guide"}
        place = {
            "key": key,
            "name": "湖畔广场",
            "local": "湖畔広場",
            "region": "只见线",
            "kind": "观景台",
            "play": "在湖畔等候列车",
            "reason": "湖水映出群山的倒影",
            "source": page,
            "fee": "",
            "feeSource": "",
            "hours": "",
            "hoursSource": "",
            "photo": image,
        }

        def upload(**changes):
            return db.publish({"items": [{**place, **changes}]})["saved"]

        def read():
            rows = db.search({"keys": [key]})["items"]
            self.assertEqual(len(rows), 1)
            return rows[0]

        for i, path in enumerate(("cmn/ogp.png", "shared/%6Fgp.PNG", "common/images/og-image.jpg",
                                  "pin02.png", "map_marker_1.png", "mail-address.png", "logo.png")):
            bad = {**image, "url": page + "/" + path}
            self.assertEqual(upload(photo=bad), int(i == 0))
            self.assertIsNone(read()["photo"])
        with self.assertRaises(Problem):
            upload(photo={**bad, "caption": "私人笔记"})
        # Simulate a legacy client whose full-size site logo passed decode.
        prior = read()
        recorded = prior.pop("recorded")
        prior.pop("key")
        prior["photo"] = {**image, "url": page + "/cmn/ogp.png"}
        with db.connection(write=True) as con:
            con.execute("UPDATE places SET payload=?, quality=2 WHERE topic=?",
                        (json.dumps(prior), key))
        now += 3600
        self.assertIsNone(read()["photo"])
        self.assertEqual(upload(source=page + "/other"), 0)
        self.assertEqual(upload(photo={**image, "page": page + "/other"}), 0)
        self.assertEqual(upload(name="湖边广场", play="换一个位置拍照"), 1)
        self.assertEqual(read(), {**place, "recorded": recorded})
        self.assertEqual(upload(photo=bad), 0)
        self.assertEqual(upload(photo={**image, "url": page + "/new.jpg"}), 0)
        self.assertEqual(read(), {**place, "recorded": recorded})

    async def test_guest_merge_by_region_and_verified_local_name(self):
        key = "b" * 64
        source = "https://guide.example.org/park"
        park = {
            "key": key,
            "name": "中央公园",
            "region": "札幌",
            "local": "",
            "kind": "公园",
            "reason": "沿河有成排的樱花树",
            "play": "沿河步行赏花",
            "source": source,
            "fee": "",
            "feeSource": "",
            "hours": "",
            "hoursSource": "",
            "photo": None,
        }

        async def post(*items, status=200):
            return await self.ask(
                "/travel/cards", status, method="POST", who=None, json={"items": items}
            )

        async def rows():
            result = await self.ask(
                "/travel/search", method="POST", who=None, json={"keys": [key]}
            )
            return result["items"]

        self.assertEqual(await post(park), {"saved": 1})
        original = (await rows())[0]
        # Simulate an older installation's area-independent storage key.
        db = TravelCatalog(self.state / "travel.sqlite")
        with db.connection(write=True) as sql:
            sql.execute("UPDATE places SET venue=?", ("1" * 64,))
        named = dict(
            park, local="Central Park", hours="09:00–18:00", hoursSource=source
        )
        translated = dict(
            named,
            name="中央花园",
            local="ＣＥＮＴＲＡＬ－Ｐａｒｋ",
            fee="免费",
            feeSource=source,
            hours="07:00–08:00",
        )
        self.assertEqual(await post(named), {"saved": 1})
        self.assertEqual(await post(translated), {"saved": 1})
        self.assertEqual(await post(park), {"saved": 0})
        self.assertEqual(await post(translated), {"saved": 0})
        self.assertEqual(
            await rows(),
            [dict(named, recorded=original["recorded"], fee="免费", feeSource=source)],
        )
        # A different town can use the same local and translated names.
        second = dict(named, region="小樽", source=source + "-2")
        await post(second, dict(second, local="central-park"), status=400)
        self.assertEqual(len(await rows()), 1)
        self.assertEqual(await post(second), {"saved": 1})
        self.assertEqual({v["region"] for v in await rows()}, {"札幌", "小樽"})
        self.assertFalse(self.calls)

    async def test_concurrent_travel_refresh_and_expiration(self):
        key = "e" * 64
        source = "https://guide.example.org/grounds"
        place = {
            "key": key,
            "name": "古城公园",
            "region": "大城",
            "local": "",
            "kind": "景点",
            "reason": "城墙尚存砖雕",
            "play": "沿城墙看砖雕",
            "fee": "",
            "hours": "",
            "feeSource": "",
            "hoursSource": "",
            "source": source,
            "photo": None,
        }
        at = 1800000000
        db = TravelCatalog(self.state / "travel.sqlite", lambda: at)
        db.initialize()

        def put(**changes):
            return db.publish({"items": [{**place, **changes}]})["saved"]

        def rows():
            return db.search({"keys": [key]})["items"]

        self.assertEqual(put(), 1)
        at += 60
        async_calls = [
            asyncio.to_thread(put, fee="免费", feeSource=source),
            asyncio.to_thread(put, hours="09:00–17:00", hoursSource=source),
        ]
        self.assertEqual(await asyncio.gather(*async_calls), [1, 1])
        self.assertEqual(put(reason="第二次试图替换内容"), 0)
        self.assertEqual(len(rows()), 1)
        record = rows()[0]
        self.assertEqual(record["reason"], place["reason"])
        self.assertEqual(record["fee"], "免费")
        self.assertEqual(record["hours"], "09:00–17:00")
        self.assertEqual(record["recorded"], at - 60)
        at = record["recorded"] + FACT_AGE
        for field in ("fee", "feeSource", "hours", "hoursSource"):
            self.assertEqual(rows()[0][field], "")
        self.assertEqual(put(fee="100 THB", feeSource=source), 1)
        reopened = TravelCatalog(self.state / "travel.sqlite", lambda: at)
        reopened.initialize()
        self.assertEqual(reopened.search({"keys": [key]})["items"][0]["fee"], "100 THB")
        at += CARD_AGE
        self.assertEqual(rows(), [])
        for i in range(PER_TOPIC + 2):
            at += 1
            self.assertEqual(put(name="古塔" + str(i)), 1)
        self.assertEqual(len(rows()), 6)
        with db.connection() as sql:
            self.assertEqual(
                sql.execute("SELECT COUNT(*) FROM places").fetchone()[0], PER_TOPIC
            )
        with patch("online.travel.CAPACITY", 5):
            self.assertEqual(put(key="f" * 64), 1)
            self.assertLessEqual(len(rows()), 4)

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
