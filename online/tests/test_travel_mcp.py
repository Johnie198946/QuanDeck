"""Both generations of public MCP against the same synthetic SQLite snapshot."""
import json
import unittest
from unittest.mock import patch

import httpx

from online.service import PREFIX, create_app
from online.tests import test_atlas
from online.travel_mcp import LEGACY, META, VERSION
from online.travel_tools import LISTINGS, NAMES, digest, search_places, topic_key

CLIENT = {"name": "test", "version": "1"}
ACCEPT = "application/json, text/event-stream"


class TravelMcp(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        fixture = test_atlas.AtlasTest()
        fixture.addCleanup = self.addCleanup
        fixture.setUp()
        fixture.key = self.key = topic_key("京都", "all")
        fixture.other = topic_key("京都", "garden")
        fixture.publish([fixture.place(i) for i in range(1, 9)])
        app = create_app(fixture.root, httpx.MockTransport(lambda _: self.fail("No upstream")))
        await self.enterAsyncContext(app.router.lifespan_context(app))
        self.http = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test.local"+PREFIX+"/travel/",
            headers={"Accept": ACCEPT},
        ))

    async def rpc(self, method, params=None, *, status=200, headers=None, modern=True, rid=7):
        h = {}
        args = dict(params or {})
        if modern:
            args.setdefault("_meta", {META+"protocolVersion": VERSION, META+"clientCapabilities": {}})
            h = {"MCP-Protocol-Version": VERSION, "Mcp-Method": method}
            if method == "tools/call":
                h["Mcp-Name"] = str(args["name"])
        h.update(headers or {})
        payload = {"jsonrpc": "2.0", "method": method, "params": args}
        if rid is not None:
            payload["id"] = rid
        res = await self.http.post("mcp", json=payload, headers=h)
        self.assertEqual(res.status_code, status, res.text[:160])
        self.assertEqual(res.headers["cache-control"], "no-store")
        self.assertNotIn("mcp-session-id", res.headers)
        if status == 202:
            self.assertFalse(res.content)
            return
        data = res.json()
        self.assertEqual(data["jsonrpc"], "2.0")
        self.assertIn(data["id"], (rid, None))
        if "result" in data:
            self.assertEqual(data["id"], rid)
            if modern:
                self.assertEqual(data["result"]["resultType"], "complete")
                self.assertIn(META+"serverInfo", data["result"]["_meta"])
            return data["result"]
        return data["error"]

    async def test_initialize_and_discover(self):
        for version in LEGACY:
            init = await self.rpc("initialize", {"protocolVersion": version,
                                  "capabilities": {}, "clientInfo": CLIENT}, modern=False)
            self.assertEqual(init["protocolVersion"], version)
            self.assertEqual(init["capabilities"], {"tools": {}})
            h = {"MCP-Protocol-Version": version}
            await self.rpc("notifications/initialized", modern=False, status=202, headers=h, rid=None)
            self.assertEqual(await self.rpc("ping", modern=False, headers=h), {})
            self.assertEqual(len((await self.rpc("tools/list", modern=False, headers=h))["tools"]), 2)
        discover = await self.rpc("server/discover")
        self.assertIn(VERSION, discover["supportedVersions"])
        tools = (await self.rpc("tools/list"))["tools"]
        self.assertEqual([t["name"] for t in tools], ["search_places", "read_place_page"])
        for tool in tools:
            self.assertTrue(tool["annotations"]["readOnlyHint"])
            self.assertFalse(tool["annotations"]["destructiveHint"])
            self.assertFalse(tool["inputSchema"]["additionalProperties"])

    async def test_one_round_trip_is_lossless_and_paginated(self):
        for page in (0, 1, 31):
            args = {"keys": [self.key], "page": page}
            old = (await self.http.post("search", json=args)).json()
            self.assertEqual(len(old["items"]), {0: 6, 1: 2, 31: 0}[page])
            for modern in (True, False):
                data = await self.rpc("tools/call", {"name": "read_place_page",
                                      "arguments": args}, modern=modern, rid="run-1")
                self.assertFalse(data["isError"])
                self.assertEqual(data["structuredContent"], old)
        data = await self.rpc("tools/call", {"name": "search_places", "arguments": {
            "area": "京都", "topics": ["food", "all", "garden", "dining"]}})
        self.assertEqual(json.loads(data["content"][0]["text"]), data["structuredContent"])
        groups = data["structuredContent"]["groups"]
        self.assertEqual([len(g["items"]) for g in groups], [0, 6, 6, 0])
        self.assertEqual(groups[1]["nextPage"], 1)
        self.assertNotIn("key", groups[1]["items"][0])

    def test_agent_summary_drops_expired_volatile_fields(self):
        class FakeCatalog:
            def clock(self):
                return 2_000_000_000

            def search(self, _):
                return {"items": [{"key": topic_key("京都", "all"), "atlas": 1, "name": "庭园",
                                   "recorded": self.clock() - age, "fee": "100", "hours": "9-17",
                                   "hoursSource": "a", "feeSource": "b"} for age in (1, 7 * 86400)]}

        data = search_places(FakeCatalog(), {"area": "京都", "topics": ["all"]})
        fresh, stale = data["groups"][0]["items"]
        self.assertEqual(fresh["fee"], "100")
        self.assertEqual(set(stale), {"name", "recorded"})

    def test_directory_excludes_unreviewed_or_wrong_branch(self):
        row = {k: "庭园" for k in NAMES}
        row.update(key=LISTINGS["keys"][0], region="日本·京都", kind="餐厅")
        pin = digest(row["key"], *(row[k] for k in NAMES))

        class FakeCatalog:
            def search(self, _):
                return {"items": [row, {**row, "name": "分店"}, {**row, "reason": "篡改"}]}

        with patch.dict(LISTINGS, checks=[pin]):
            args = {"area": "京都", "topics": ["dining"]}
            data = search_places(FakeCatalog(), args)
            self.assertEqual(len(data["groups"][0]["items"]), 1)
            self.assertEqual(data["groups"][0]["items"][0]["recorded"], LISTINGS["recorded"])
            for extra in ({"area": "东京"}, {"page": 1}):
                self.assertFalse(search_places(FakeCatalog(), {**args, **extra})["groups"][0]["items"])

    async def test_no_write_or_private_parameter(self):
        self.assertEqual((await self.rpc("tools/call", {"name": "publish"}, status=400))["code"], -32602)
        self.assertEqual((await self.rpc("resources/read", status=404))["code"], -32601)
        for name, valid, extras in (
            ("search_places", {"area": "京都", "topics": ["all"]},
             [{"area": "非公开地点"}, {"topics": ["all"] * 2}, {"topics": [["food"]]},
              {"topics": []}, {"topics": ["bad"]}, {"note": "private"}]),
            ("read_place_page", {"keys": [self.key]}, [{"keys": []}, {"keys": [self.key] * 2},
             {"keys": ["private"]}, {"keys": [str(i)*64 for i in range(5)]}, {"items": []}]),
        ):
            for extra in [*extras, {"page": -1}, {"page": 32}, {"page": True}]:
                reply = await self.rpc("tools/call", {"name": name, "arguments": {**valid, **extra}})
                self.assertTrue(reply["isError"])
                self.assertNotIn("structuredContent", reply)
                self.assertNotIn("private", str(reply))

    async def test_transport_guards(self):
        self.assertEqual((await self.http.get("mcp")).status_code, 405)
        for h in ({"Authorization": "Bearer test"}, {"Cookie": "demo=one"}, {"Origin": "https://test.local"}):
            self.assertEqual((await self.http.post("mcp", json={}, headers=h)).status_code, 403)
        self.assertEqual((await self.http.post("mcp?query=test", json={})).status_code, 403)
        await self.rpc("ping", headers={"Accept": "application/json"}, status=406)
        await self.rpc("ping", headers={"Mcp-Method": "tools/list"}, status=400)
        await self.rpc("tools/call", {"name": "search_places"}, status=400, headers={"Mcp-Name": "publish"})
        await self.rpc("ping", {"_meta": {META+"protocolVersion": VERSION}}, status=400)
        for raw, code in [(b'{"id":1,"id":2}', 400), (b'[{}]', 400), (b'x'*16385, 413),
                          (b'{"jsonrpc":"2.0","method":"ping","id":"\\ud800"}', 400)]:
            result = await self.http.post("mcp", content=raw, headers={"Content-Type": "application/json"})
            self.assertEqual(result.status_code, code)
        err = await self.rpc("ping", status=400, modern=False, headers={"MCP-Protocol-Version": "2099-01-01"})
        self.assertEqual(err["code"], -32022)
        self.assertIn(VERSION, err["data"]["supported"])
