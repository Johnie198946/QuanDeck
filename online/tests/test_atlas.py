"""Public index, evidence, rollback, media scope and guest compatibility."""

import hashlib
import json
import os
import sqlite3
import struct
import tempfile
import time
import unittest
import zlib
from pathlib import Path

import httpx

from online.atlas import MAX_AGE, MEDIA_BASE, Atlas
from online.atlas_import import build, guide_key, visit_notes
from online.materials import Problem
from online.service import PREFIX, create_app
from online.travel import TravelCatalog


def synthetic_png():
    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data))
        )

    shape = struct.pack(">IIBBBBB", 300, 180, 8, 2, 0, 0, 0)
    data = zlib.compress((b"\0" + b"\x01\x03\x04" * 300) * 180)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", shape)
        + chunk(b"IDAT", data)
        + chunk(b"IEND", b"")
    )


class AtlasTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        self.file = self.root / "atlas.sqlite"
        self.pic = synthetic_png()
        self.filename = hashlib.sha256(self.pic).hexdigest() + ".png"
        (self.root / "media").mkdir()
        (self.root / "media" / self.filename).write_bytes(self.pic)
        self.now = int(time.time())
        self.key = "1" * 64
        self.other = "b" * 64

    def place(self, i):
        return {
            "id": f"Q{i}",
            "country": "JP",
            "lat": 35.0,
            "lon": 139.8,
            "revision": i,
            "checked": self.now,
            "topics": {self.key: 200 - i, self.other: i},
            "card": {
                "region": "日本·京都",
                "name": f"样本庭园{i}",
                "local": f"Garden {i}",
                "kind": "园林",
                "source": f"https://en.wikipedia.org/wiki/Garden-{i}",
                "reason": "池边建有石桥。",
                "play": "对照石桥与岸线。",
                "photo": {
                    "url": MEDIA_BASE + self.filename,
                    "credit": "Test Studio",
                    "caption": "庭园",
                    "page": "https://commons.wikimedia.org/wiki/File:Demo.png",
                    "license": "https://creativecommons.org/licenses/by-sa/4.0/",
                    "lic": "CC BY-SA 4.0",
                },
                "fee": "",
                "hours": "",
                "hoursSource": "",
                "feeSource": "",
            },
        }

    def publish(self, rows, out=None, previous=None):
        (self.root / "manifest.json").write_text(
            json.dumps({"schema": "qd.atlas.1", "items": rows})
        )
        return build(self.root, out or self.file, previous)

    def test_public_regions_validate_the_country_of_each_import(self):
        regions = [
            ("IT", "意大利"),
            ("ES", "西班牙"),
            ("PL", "波兰"),
            ("HU", "匈牙利"),
            ("US", "美国"),
            ("MA", "摩洛哥"),
            ("EG", "埃及"),
            ("ZA", "南非"),
            ("TZ", "坦桑尼亚"),
            ("KE", "肯尼亚"),
            ("NA", "纳米比亚"),
            ("MX", "墨西哥"),
            ("PE", "秘鲁"),
            ("BR", "巴西"),
            ("AR", "阿根廷"),
            ("CO", "哥伦比亚"),
            ("CL", "智利"),
        ]
        rows = []
        for i, (cc, label) in enumerate(regions, 1):
            row = self.place(i)
            row["country"] = cc
            row["card"]["region"] = label + "·示例街区"
            rows.append(row)
        self.assertEqual(self.publish(rows)["changed"], len(rows))
        # An alias or shared landmark cannot override the country on import.
        for cc, area in [("BR", "阿根廷·伊瓜苏港"), ("AR", "巴西·伊瓜苏市")]:
            with self.subTest(cc=cc), self.assertRaises(Problem):
                row = self.place(98)
                row["country"] = cc
                row["card"]["region"] = area
                self.publish([row], out=self.root / "conflict.sqlite")

    def test_incremental_atomic_switch_and_expiry(self):
        rows = [self.place(i) for i in range(1, 9)]
        travel = TravelCatalog(self.root / "travel.sqlite", lambda: self.now)
        travel.initialize()
        self.assertEqual(travel.search({"keys": [self.key]})["items"], [])
        counts = self.publish(rows)
        self.assertEqual(
            counts,
            {"changed": 8, "venues": 8, "memberships": 16, "media": 1, "topics": 2},
        )
        travel.ready()
        first = travel.search({"keys": [self.key, self.other]})["items"]
        self.assertEqual(len(first), 12)
        self.assertEqual(first[0]["name"], "样本庭园1")
        self.assertEqual(first[6]["name"], "样本庭园8")
        self.assertTrue(all(row["atlas"] == 1 for row in first))
        self.assertEqual(first[0]["point"], [139.8, 35.0])
        with self.assertRaises(Problem):
            travel.publish(
                {"items": [dict(rows[0]["card"], key=self.key, point=[0, 0])]}
            )
        extra = travel.search({"keys": [self.key], "page": 1})["items"]
        self.assertEqual([x["name"] for x in extra], ["样本庭园7", "样本庭园8"])
        self.assertNotIn("revision", first[0])
        with self.assertRaises(Problem):
            travel.publish({"items": [first[0]]})
        with self.assertRaises(Problem):
            travel.publish({"items": [dict(rows[0]["card"], key=self.key)]})
        for page in (-1, 32, True, {"name": "private"}):
            with self.assertRaises(Problem):
                travel.search({"keys": [self.key], "page": page})
        current = self.root / "replacement.sqlite"
        rows[0]["checked"] += 1
        self.assertEqual(
            self.publish(rows + [self.place(9)], current, self.file)["changed"], 1
        )
        backup = self.root / "backup"
        os.link(self.file, backup)
        os.replace(current, self.file)
        self.assertEqual(
            travel.search({"keys": [self.other]})["items"][0]["name"], "样本庭园9"
        )
        self.assertEqual(
            travel.search({"keys": [self.key]})["items"][0]["recorded"], self.now
        )
        os.replace(backup, self.file)
        self.assertEqual(
            travel.search({"keys": [self.key, self.other]})["items"], first
        )
        self.now += MAX_AGE
        self.assertEqual(travel.search({"keys": [self.key]})["items"], [])
        with self.assertRaises(Problem):
            Atlas(self.file).picture(self.filename, self.now)

    def test_existing_coordinates_migrate_without_refreshing_an_old_review(self):
        row = self.place(2)
        self.publish([row])
        with sqlite3.connect(self.file) as db:
            db.execute("UPDATE venues SET payload=json_remove(payload, '$.point')")
        db.close()
        replacement = self.root / "new.sqlite"
        self.now += 12
        self.assertEqual(
            self.publish([self.place(1)], replacement, self.file)["changed"], 1
        )
        self.assertNotIn(
            "point", Atlas(self.file).search([self.key], self.now)[self.key][0]
        )
        migrated = Atlas(replacement).search([self.key], self.now)[self.key][1]
        self.assertEqual(migrated["point"], [139.8, 35.0])
        self.assertEqual(migrated["recorded"], self.now - 12)

    def test_rejects_bad_source_license_duplicate_personal_and_corrupt_bytes(self):
        for field, value in (
            ("name", "我的私人笔记"),
            ("source", "https://bad.example.org/wiki/x"),
            ("region", "泰国·曼谷"),
            ("fee", "免费"),
        ):
            row = self.place(1)
            row["card"][field] = value
            with self.assertRaises(Problem):
                self.publish([self.place(2), row])
            self.assertFalse(self.file.exists())
        for field, value in (
            ("credit", ""),
            ("page", "https://bad.example.org/photo"),
            ("lic", "CC BY-NC 4.0"),
            ("url", MEDIA_BASE + "../travel.sqlite"),
        ):
            row = self.place(1)
            row["card"]["photo"][field] = value
            with self.assertRaises(Problem):
                self.publish([row])
        with self.assertRaises(Problem):
            self.publish([self.place(1), self.place(1)])
        with self.assertRaises(sqlite3.IntegrityError):
            duplicate = self.place(1)
            duplicate["id"] = "Q23"
            self.publish([self.place(1), duplicate])
        (self.root / "media" / self.filename).write_bytes(b"incorrect")
        with self.assertRaises(Problem):
            self.publish([self.place(1)])
        self.assertFalse(self.file.exists())

    async def test_discovery_does_not_fetch_bytes_until_a_public_image_request(self):
        self.publish([self.place(1)])
        app = create_app(
            self.root, httpx.MockTransport(lambda request: self.fail("unexpected auth"))
        )
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="https://www.t-react.com",
            ) as client,
        ):
            result = await client.post(
                PREFIX + "/travel/search", json={"keys": [self.key]}
            )
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.headers["Cache-Control"], "no-store")
            photo = result.json()["items"][0]["photo"]
            self.assertEqual(photo["lic"], "CC BY-SA 4.0")
            self.assertEqual(photo["credit"], "Test Studio")
            image = await client.get(photo["url"])
            self.assertEqual(image.content, self.pic)
            self.assertEqual(image.headers["Content-Type"], "image/png")
            self.assertIn("immutable", image.headers["Cache-Control"])
            head = await client.head(photo["url"])
            self.assertEqual(int(head.headers["Content-Length"]), len(self.pic))
            self.assertFalse(head.content)
            for name in ("materials.sqlite", "f" * 64 + ".jpg", "abc"):
                absent = await client.get(MEDIA_BASE + name)
                self.assertEqual(absent.status_code, 404)
                self.assertEqual(absent.headers["Cache-Control"], "no-store")
            self.assertEqual(
                (await client.get(photo["url"] + "?private=1")).status_code, 403
            )
            self.assertEqual((await client.post(photo["url"])).status_code, 405)

    def notes(self):
        return {
            "checked": self.now,
            "food": "在车站附近补充热茶和简餐。",
            "activity": "先安顿行李再走开放的步道。",
            "transit": "先向接待处问清入口与返程车。",
            "stay": "若不接待过夜，可住在车站附近。",
            "caution": "先确认开放和用火要求再出发。",
            "references": [["示例资料", "https://www.mct.gov.cn/sample"]],
        }

    def test_reviewed_way_needs_matching_map_and_independent_evidence(self):
        p = self.place(5)
        p["id"] = "W5"
        p["card"]["source"] = "https://www.openstreetmap.org/way/5"
        p["topics"][guide_key(p["card"])] = 1
        p["guide"] = self.notes()
        refs = p["guide"]["references"] = [
            ["地图", p["card"]["source"]],
            ["许可", "https://www.openstreetmap.org/copyright"],
        ]
        with self.assertRaises(Problem):
            self.publish([p])
        refs.append(["观光协会", "https://www.kyoto-uji-kankou.or.jp/sample"])
        for change in [{"id": "W6"}, {"lat": 0}, {"guide": None}, {"topics": {self.key: 2}}]:
            with self.assertRaises(Problem):
                self.publish([{**p, **change}])
        self.publish([p])

    def test_operator_reference_is_bound_to_a_single_reviewed_way(self):
        p = self.place(5)
        p["id"] = "W190871337"
        p.update(lat=35.0105936, lon=135.7940772)
        way = "https://www.openstreetmap.org/way/190871337"
        p["card"].update(source=way, local="南禅寺水路閣")
        p["topics"][guide_key(p["card"])] = 1
        p["guide"] = self.notes()
        refs = p["guide"]["references"] = [
            ["地图", way],
            ["许可", "https://www.openstreetmap.org/copyright"],
            ["现场", "https://nanzenji.or.jp/equipment/sosui"],
        ]
        for other in ("https://nanzenji.or.jp/", "https://www.hirayunomori.com/",
                      "https://www.kyoto-uji-kankou.or.jp/sample"):
            with self.assertRaises(Problem):
                self.publish([{**p, "guide": {**p["guide"], "references": refs[:2] + [["其他", other]]}}])
        with self.assertRaises(Problem):
            self.publish([{**p, "card": {**p["card"], "local": "南禅寺"}}])
        self.publish([p])

    def test_reviewed_camps_can_share_a_listing_without_a_guessed_pin(self):
        self.publish([self.place(1)])
        places = []
        for i in (2, 3):
            row = self.place(i)
            row.update(country="CN", lat=None, lon=None, guide=self.notes())
            row["card"].update(
                kind="露营地",
                photo=None,
                region="中国·浙江·杭州",
                name=f"示范营地{i}",
                local="",
                source="https://www.mct.gov.cn/sample",
            )
            key = guide_key(row["card"])
            row["id"] = "C" + key
            row["topics"][key] = 1
            places.append(row)
        target = self.root / "upgrade.sqlite"
        self.assertEqual(self.publish(places, target, self.file)["venues"], 3)
        for row in places:
            key = guide_key(row["card"])
            (item,) = Atlas(target).search([key], self.now)[key]
            self.assertEqual(item["name"], row["card"]["name"])
            self.assertEqual(item["guide"], self.notes())
            self.assertEqual(item["kind"], "露营地")
            self.assertNotIn("point", item)
            self.assertIsNone(item["photo"])
        self.assertEqual(
            len(Atlas(self.file).search([self.key], self.now)[self.key]), 1
        )
        for changes in ({"lat": 1}, {"lat": 1, "lon": 2}, {"id": "C" + "e" * 64}):
            with self.assertRaises(Problem):
                self.publish([dict(places[0], **changes)], self.root / "bad.sqlite")
        for source in (
            "https://example.org/sample",
            "https://www.mct.gov.cn.evil.org/",
        ):
            card = dict(places[0]["card"], source=source)
            with self.assertRaises(Problem):
                self.publish(
                    [dict(places[0], card=card, id="C" + guide_key(card))],
                    self.root / "bad-site.sqlite",
                )
        self.assertEqual(Atlas(target).picture(self.filename, self.now)[0], self.pic)

    def test_site_reference_not_a_stop_or_a_submission(self):
        sight = "https://m.ctrip.com/webapp/you/sight/example/123.html"
        location = {
            "system": "GCJ02",
            "scope": "area",
            "source": sight,
            "label": "示例景区",
            "xy": [111.5, 32.4],
        }
        item = self.place(8)
        item.update(
            country="CN",
            lat=None,
            lon=None,
            guide={
                **self.notes(),
                "location": location,
                "gallery": ["查看实景", sight],
            },
        )
        item["card"].update(source=sight, region="中国·湖北", name="示例景区")
        key = guide_key(item["card"])
        item.update(id="N" + key, topics={key: 25})
        self.publish([item])
        (row,) = Atlas(self.file).search([key], self.now)[key]
        self.assertNotIn("point", row)
        self.assertEqual(row["guide"], item["guide"])
        self.assertEqual(Atlas(self.file).picture(self.filename, self.now)[0], self.pic)
        for change in (
            {"system": "CGCS"},
            {"xy": [111.5, False]},
            {"xy": [32.4, 111.5]},
            {"xy": [111.5, float("nan")]},
            {"scope": "route"},
            {"lat": 32.4},
            {"label": "私人住址"},
            {"source": sight.replace("123", "124")},
            {"source": "https://m.ctrip.com.evil.org/webapp/you/sight/abc/123.html"},
        ):
            with self.subTest(change=change), self.assertRaises(Problem):
                self.publish(
                    [
                        dict(
                            item,
                            guide=dict(item["guide"], location={**location, **change}),
                        )
                    ],
                    self.root / "bad.sqlite",
                )
        for change in (
            {"lat": 32.4, "lon": 111.5},
            {"id": "N" + "1" * 64},
            {"topics": {self.key: 1}},
            {"guide": self.notes()},
            {
                "guide": dict(
                    item["guide"], gallery=["实景", "https://example.org/unlisted"]
                )
            },
        ):
            with self.assertRaises(Problem):
                self.publish([{**item, **change}], self.root / "bad.sqlite")
        travel = TravelCatalog(self.root / "travel.sqlite")
        travel.initialize()
        with self.assertRaises(Problem):
            travel.publish(
                {"items": [dict(item["card"], key=key, guide=item["guide"])]}
            )

    def test_official_photo_article_parameters_only_in_guide_citations(self):
        from online.travel import link

        park = "https://www.necoast-nsa.gov.tw/Attraction-Content.aspx?a=191&l=1"
        notes = dict(
            self.notes(), references=[["管理处", park]], gallery=["配图", park]
        )
        self.assertEqual(visit_notes(notes, self.now), notes)
        with self.assertRaises(Problem):
            link(park)
        for other in (
            park + "&user=1",
            park.replace("191", "NaN"),
            park.replace("gov.tw", "gov.tw.example.org"),
            park.replace("l=1", "l=2"),
        ):
            with self.subTest(url=other), self.assertRaises(Problem):
                visit_notes(
                    dict(self.notes(), references=[["管理处", other]]), self.now
                )
        with self.assertRaises(Problem):
            visit_notes(dict(self.notes(), gallery=["配图", park]), self.now)

    def test_camp_cover_requires_the_same_license_and_bytes_as_an_article(self):
        row = self.place(5)
        row.update(country="CN", lat=None, lon=None, guide=self.notes())
        row["card"].update(
            kind="露营地", region="中国·浙江", source="https://www.mct.gov.cn/sample"
        )
        key = guide_key(row["card"])
        row.update(id="C" + key, topics={key: 1})
        self.publish([row])
        self.assertEqual(Atlas(self.file).picture(self.filename, self.now)[0], self.pic)
        row["card"]["photo"]["lic"] = "unknown"
        with self.assertRaises(Problem):
            self.publish([row], self.root / "unlicensed.sqlite")

    def test_source_only_guide_has_one_identity_key_and_cannot_be_published(self):
        value = {
            "region": "日本·京都",
            "name": "演示茶屋",
            "source": "https://example.org/cafe",
        }
        key = guide_key(value)
        item = dict(
            self.place(2),
            id="R" + key,
            lat=None,
            lon=None,
            card=value,
            guide=self.notes(),
            topics={key: 1},
        )
        for changes in (
            {"topics": {key: 1, self.other: 2}},
            {"card": dict(value, name="另一座茶屋")},
            {"card": dict(value, photo=None)},
            {"lat": 23, "lon": 114},
            {"country": "CN"},
        ):
            with self.assertRaises(Problem):
                self.publish([dict(item, **changes)])
        for changes in (
            {"checked": self.now - MAX_AGE},
            {"checked": self.now + 1000},
            {"activity": ""},
            {"transit": "用户的个人笔记"},
            {"fee": "免费"},
            {"references": [["资料", "https://localhost/admin"]]},
            {"references": self.notes()["references"] * 2},
        ):
            with self.assertRaises(Problem):
                self.publish([dict(item, guide=dict(self.notes(), **changes))])
        travel = TravelCatalog(self.root / "travel.sqlite", lambda: self.now)
        travel.initialize()
        self.publish([item])
        (response,) = travel.search({"keys": [key]})["items"]
        self.assertEqual(response["guide"], self.notes())
        self.assertNotIn("point", response)
        self.assertNotIn("play", response)
        self.assertEqual(travel.search({"keys": [self.other]})["items"], [])
        with self.assertRaises(Problem):
            travel.publish(
                {"items": [dict(self.place(2)["card"], key=key, guide=self.notes())]}
            )
        with self.assertRaises(Problem):
            travel.publish({"items": [response]})
