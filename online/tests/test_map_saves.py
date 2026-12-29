"""Map imports use only disposable stores and synthetic venue identities."""

import json
import sqlite3
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

from online.map_venues import LIFETIME, provider_key
from online.materials import Materials, Problem
from online.travel import TravelCatalog
from online.tests.test_service import envelope

VENUE = dict(provider="google", id="cid:1823402", name="Ｂay Museum",
             category="博物馆", lat=34.555, lon=134.55)
TAG = "1" * 64


class MapSaves(unittest.TestCase):
    def setUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.path = Path(root.name)
        self.now = 1800000000
        self.catalog = TravelCatalog(self.path / "travel.sqlite", lambda: self.now)
        self.catalog.initialize()
        self.store = Materials(self.path / "materials.sqlite")
        self.store.initialize()

    def publish(self, **extra):
        return self.catalog.publish({"venue": {**VENUE, **extra}})

    def test_no_personal_or_unstable_saves(self):
        for change in (
            {"email": "person"}, {"photo": "test"}, {"route": {}},
            {"name": "我的住宅"}, {"name": "phone 123456789"}, {"name": "ｔｏｋｅｎ"},
            {"category": "住宅公园"}, {"category": "住宅"}, {"name": "Private address"},
            {"lat": True}, {"lon": -181}, {"lat": float("nan")}, {"provider": []},
            {"provider": "amap"}, {"provider": "amap", "id": "B012345678", "lon": 0},
            {"id": "cid:18446744073709551616"}, {"id": "cid:012"},
            {"id": "https://maps.example.com"}, {"id": "public\n"},
        ):
            with self.subTest(change):
                with self.assertRaises(Problem) as context:
                    self.publish(**change)
                self.assertEqual(context.exception.status, 400)
        with self.catalog.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM map_aliases").fetchone()[0], 0)

    def test_concurrent_normalization_proximity_branch_and_other_provider(self):
        with ThreadPoolExecutor(8) as group:
            results = list(group.map(lambda _: self.publish(), range(16)))
        self.assertEqual(sum(x["status"] == "accepted" for x in results), 1)
        key = results[0]["key"]
        self.assertEqual(key, provider_key(VENUE["provider"], VENUE["id"]))
        other = self.publish(provider="amap", id="B012345678", name="BAY·Museum", lat=34.5551)
        self.assertEqual(other["status"], "duplicate")
        self.assertEqual(self.publish(id="cid:1823403", lat=34.575)["status"], "accepted")
        self.assertEqual(self.publish(id="cid:1823404", name="Bay Museum East")["status"], "accepted")
        with self.assertRaises(Problem) as error:
            self.publish(lon=136)
        self.assertEqual(error.exception.status, 409)
        page = self.catalog.search({"keys": [other["key"], key]})
        self.assertEqual(page["items"], [])
        self.assertEqual([x["name"] for x in page["mapVenues"]], [VENUE["name"]] * 2)
        self.assertEqual(self.catalog.search({"keys": [key], "page": 1}), {"items": []})
        with self.catalog.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM map_venues").fetchone()[0], 3)
        self.now += LIFETIME + 1
        self.assertEqual(self.catalog.search({"keys": [key]}), {"items": []})
        self.assertEqual(self.publish()["status"], "accepted")

    def test_read_only_atlas_identity(self):
        atlas = self.path / "atlas.sqlite"
        with sqlite3.connect(atlas) as db:
            db.execute("CREATE TABLE venues(id TEXT, payload TEXT,checked INTEGER,lat REAL,lon REAL)")
            db.execute("CREATE TABLE memberships(topic TEXT,venue TEXT,priority INTEGER)")
            db.execute("INSERT INTO venues VALUES(?,?,?,?,?)", (
                "q1", json.dumps(dict(name="海湾博物馆", local="Bay Museum", kind="博物馆")),
                self.now, VENUE["lat"], VENUE["lon"],
            ))
        prior = atlas.read_bytes()
        row = self.publish()
        self.assertEqual(row["status"], "duplicate")
        self.assertEqual(self.catalog.search({"keys": [row["key"]]})["mapVenues"][0]["name"], "海湾博物馆")
        with self.catalog.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM map_venues").fetchone()[0], 0)
        self.assertEqual(atlas.read_bytes(), prior)

    def test_encrypted_retry_and_owner_isolation(self):
        item = "3" * 32
        def save(_):
            return self.store.put("one", item, 0, {**envelope(), "contentTag": TAG})
        with ThreadPoolExecutor(6) as group:
            saved = list(group.map(save, range(12)))
        self.assertEqual(sum(not x.get("unchanged") for x in saved), 1)
        self.assertEqual(len({x["header"] for x in saved}), 1)
        self.assertEqual(self.store.get("one", item)["revision"], 1)
        self.assertFalse(self.store.put("two", item, 0, {**envelope(), "contentTag": TAG}).get("unchanged"))
        for tag in (None, {}, "x" * 64, TAG + "\n", "a" * 63):
            with self.assertRaises(Problem):
                self.store.put("one", item, 1, {**envelope(), "contentTag": tag})
        with self.assertRaises(Problem):
            self.store.put("one", item, 0, {**envelope(), "contentTag": "a" * 64})
        changed = self.store.put("one", item, 1, {**envelope(), "contentTag": "a" * 64})
        self.assertEqual(changed["revision"], 2)
        self.assertNotIn("contentTag", self.store.get("one", item))
        self.store.delete("one", item, 2)
        with self.assertRaises(Problem):
            save(None)
        self.assertEqual(self.store.list("one"), [])
        self.assertEqual(len(self.store.list("two")), 1)
        with self.store.connect() as db:
            self.assertEqual(db.execute("SELECT owner FROM map_receipts").fetchall()[0][0], "two")
