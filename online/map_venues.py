"""Public map identities, never route history, user text or media.

Only a stable provider reference and a small set of venue facts are accepted.
Native importers derive these from a matched POI, not the editable card. A
submission is not an editorial review and cannot create an atlas membership.
"""

import hashlib
import json
import math
import re

from .atlas import MAX_AGE
from .materials import Problem

# A Google Maps feature id (CID), a Places id, or an AMap POI id. No URLs.
PROVIDERS = {
    "google": re.compile(r"cid:[1-9]\d{0,19}|ChI[A-Za-z0-9_-]{12,190}", re.ASCII),
    "amap": re.compile(r"[A-Z][A-Z0-9]{7,19}"),
}
PUBLIC = re.compile(
    r"景区|景点|景观|公园|公園|温泉|溫泉|浴场|浴場|湯|旅馆|旅館|酒店|民宿|博物馆|博物館|"
    r"寺庙|寺院|神社|教堂|美术馆|美術館|展览馆|艺术馆|纪念馆|地标|遗址|古迹|城堡|庭园|"
    r"水族馆|动物园|植物园|游乐园|海滩|滑雪|瀑布|山峰|观景|剧院|体育馆|市场|购物|"
    r"餐厅|餐廳|餐馆|餐饮|饭店|美食|咖啡|茶馆|甜品|面包店|书店|商店|车站|火车站|地铁站|机场|码头|"
    r"park|museum|temple|shrine|hotel|inn\b|onsen|attraction|restaurant|cafe|café|station|airport",
    re.I,
)
RESIDENTIAL = re.compile(
    r"公寓|宿舍|小区|居民|别墅|家庭住址|住所|自宅|我家|写字楼|"
    r"\b(?:home|address|apartment|residen\w*|private|office)\b", re.I,
)
MAX_ALIASES = 40000
LIFETIME = 180 * 86400


def provider_key(provider, ref):
    return hashlib.sha256(
        json.dumps(["qd.map.1", provider, ref], separators=(",", ":")).encode()
    ).hexdigest()


def near(row, lat, lon, metres=75):
    return math.hypot(
        lat - row["lat"], (lon - row["lon"]) * math.cos(math.radians(lat))
    ) * 111320 <= metres


def initialize(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS map_venues(
          id TEXT PRIMARY KEY, name TEXT NOT NULL, folded TEXT NOT NULL,
          category TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
          recorded INTEGER NOT NULL
        ) WITHOUT ROWID
    """)
    db.execute("CREATE INDEX IF NOT EXISTS map_match ON map_venues(folded,lat)")
    db.execute("""
        CREATE TABLE IF NOT EXISTS map_aliases(
          ref TEXT PRIMARY KEY, target TEXT NOT NULL, recorded INTEGER NOT NULL
        ) WITHOUT ROWID
    """)
    db.execute("CREATE INDEX IF NOT EXISTS map_target ON map_aliases(target)")
    db.execute("CREATE INDEX IF NOT EXISTS map_expiry ON map_aliases(recorded)")


def atlas_row(record):
    uid, raw, recorded, lat, lon = record
    row = json.loads(raw)
    return {
        "id": "atlas/" + uid, "name": row["name"], "local": row.get("local", ""),
        "category": row["kind"], "lat": lat, "lon": lon, "recorded": recorded,
    }


def existing(db, atlas, target, now):
    if target.startswith("atlas/"):
        with atlas.connection() as source:
            if source is not None:
                record = source.execute(
                    """SELECT id,payload,checked,lat,lon FROM venues
                       WHERE id=? AND checked>? AND lat IS NOT NULL""",
                    (target[6:], now - MAX_AGE),
                ).fetchone()
                if record:
                    return atlas_row(record)
        return None
    row = db.execute(
        "SELECT name,category,lat,lon,recorded FROM map_venues WHERE id=?", (target,)
    ).fetchone()
    if row:
        return dict(zip(("name", "category", "lat", "lon", "recorded"), row))


def lookup(db, atlas, keys, now):
    matches = []
    for key in keys:
        hit = db.execute(
            "SELECT target FROM map_aliases WHERE ref=? AND recorded>?",
            (key, now - LIFETIME),
        ).fetchone()
        if hit:
            value = existing(db, atlas, hit[0], now)
            if value:
                matches.append({"key": key, **{
                    k: value[k] for k in ("name", "category", "lat", "lon", "recorded")
                }})
    return matches


def publish(catalog, data):
    # Import lazily so ordinary travel cards use the same privacy checks.
    from .travel import normalized, require, text

    require(isinstance(data, dict) and set(data) == {
        "provider", "id", "name", "category", "lat", "lon"
    })
    provider, ref = data["provider"], data["id"]
    require(isinstance(provider, str) and provider in PROVIDERS)
    require(isinstance(ref, str) and PROVIDERS[provider].fullmatch(ref))
    if ref.startswith("cid:"):
        require(int(ref[4:]) < 2**64)
    name, category = text(data["name"], 96), text(data["category"], 48)
    folded = normalized(name)
    require(len(folded) >= 2 and not folded.isdigit() and PUBLIC.search(category))
    require(not RESIDENTIAL.search(name + " " + category))
    lat, lon = data["lat"], data["lon"]
    require(all(type(v) in (float, int) for v in (lat, lon)))
    require(-85.05 <= lat <= 85.05 and -180 <= lon <= 180 and (lat or lon))
    lat, lon = round(lat, 6), round(lon, 6)
    if provider == "amap":
        require(3 <= lat <= 54 and 72 <= lon <= 136)
    key, now = provider_key(provider, ref), int(catalog.clock())

    # All matching and alias insertion is inside the same writer transaction.
    # Do not replace an editorial record or a known id with different coordinates.
    with catalog.connection(write=True) as db:
        expired = db.execute(
            "DELETE FROM map_aliases WHERE recorded<=?", (now - LIFETIME,)
        )
        if expired.rowcount:
            db.execute("""DELETE FROM map_venues WHERE NOT EXISTS (
                SELECT 1 FROM map_aliases WHERE target=map_venues.id)""")
        alias = db.execute("SELECT target FROM map_aliases WHERE ref=?", (key,)).fetchone()
        if alias:
            saved = existing(db, catalog.atlas, alias[0], now)
            if saved:
                if not near(saved, lat, lon, 150):
                    raise Problem(409, "location_conflict")
                return {"status": "duplicate", "key": key}
            # A curated snapshot can have been replaced since the last match.
            db.execute("DELETE FROM map_aliases WHERE ref=?", (key,))
        if db.execute("SELECT count(*) FROM map_aliases").fetchone()[0] >= MAX_ALIASES:
            raise Problem(507, "catalogue_full")
        targets = []
        with catalog.atlas.connection() as source:
            if source is not None:
                for record in source.execute(
                    """SELECT id,payload,checked,lat,lon FROM venues
                       WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? AND checked>?""",
                    (lat - .001, lat + .001, lon - .009, lon + .009, now - MAX_AGE),
                ):
                    row = atlas_row(record)
                    if near(row, lat, lon) and folded in {
                        normalized(row["name"]), normalized(row["local"] or "")
                    }:
                        targets.append(row["id"])
        if not targets:
            targets = [
                uid for uid, y, x in db.execute(
                    "SELECT id,lat,lon FROM map_venues WHERE folded=? AND lat BETWEEN ? AND ?",
                    (folded, lat - .001, lat + .001),
                ) if near({"lat": y, "lon": x}, lat, lon)
            ]
        if len(targets) > 1:
            raise Problem(409, "ambiguous_location")
        target = targets[0] if targets else key
        if not targets:
            if db.execute("SELECT 1 FROM map_venues WHERE id=?", (key,)).fetchone():
                raise Problem(409, "location_conflict")
            db.execute(
                "INSERT INTO map_venues VALUES (?,?,?,?,?,?,?)",
                (key, name, folded, category, lat, lon, now),
            )
        db.execute("INSERT INTO map_aliases VALUES (?,?,?)", (key, target, now))
        return {"status": "duplicate" if targets else "accepted", "key": key}
