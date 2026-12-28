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
from online.atlas_import import build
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
            travel.publish({"items": [dict(rows[0]["card"], key=self.key, point=[0, 0])]})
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
        self.assertEqual(self.publish([self.place(1)], replacement, self.file)["changed"], 1)
        self.assertNotIn("point", Atlas(self.file).search([self.key], self.now)[self.key][0])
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
