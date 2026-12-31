"""Turn Japanese Geofabrik extracts into an independent, read-only ODbL travel index."""
import argparse
import hashlib
import json
import os
import sqlite3
import unicodedata
from pathlib import Path

import numpy as np
import osmium as osm
import shapely

# Business tags only. Do not ingest addresses of homes, contributor metadata, user
# notes, arbitrary descriptions, phone numbers, or externally hosted image URLs.
CATEGORIES = {
    "amenity": "restaurant fast_food food_court cafe ice_cream bar biergarten pub marketplace arts_centre theatre place_of_worship public_bath planetarium cinema music_venue",
    "tourism": "attraction gallery museum aquarium zoo viewpoint artwork theme_park hotel hostel guest_house alpine_hut camp_site ryokan",
    "leisure": "park garden nature_reserve water_park amusement_arcade hot_spring",
    "shop": "bakery confectionery chocolate coffee pastry deli gift tea seafood sweets department_store mall",
    "historic": "castle ruins archaeological_site monument memorial temple shrine fort manor house city_gate palace",
    "natural": "peak beach hot_spring cave_entrance waterfall",
    "waterway": "waterfall",
}
PAIRS = [(k, v) for k, options in CATEGORIES.items() for v in options.split()]
FIELDS = set(CATEGORIES) | set("""
name name:ja name:zh-Hans name:zh name:zh-Hant name:en name:ko name:ja-Hira name:ja_rm
alt_name short_name official_name brand branch cuisine opening_hours
website contact:website addr:full addr:street addr:housenumber addr:suburb addr:quarter
addr:neighbourhood addr:place addr:city wheelchair internet_access outdoor_seating takeaway
reservation diet:vegan diet:vegetarian wikidata wikipedia wikimedia_commons mapillary fee payment:credit_cards
religion denomination elevation ele heritage access
""".split())


def unpack(path):
    processor = (osm.FileProcessor(str(path)).with_locations("sparse_mem_array")
                 .with_areas(osm.filter.TagFilter(("boundary", "administrative"), *PAIRS))
                 .with_filter(osm.filter.TagFilter(("admin_level", "7"), ("admin_level", "4"), *PAIRS)))
    stamp = processor.header.get("osmosis_replication_timestamp")
    if not stamp:
        raise ValueError("missing OSM snapshot timestamp")
    geom = osm.geom.GeoJSONFactory()
    areas, rows = [], []
    for obj in processor:
        if obj.is_area():
            # Closed ways already have a record. Only assembled multipolygon
            # relations contribute a new geometry and use the original OSM ID.
            if obj.from_way():
                continue
            if obj.tags.get("boundary") == "administrative":
                if obj.tags.get("admin_level") in {"4", "7"}:
                    shape = shapely.from_geojson(geom.create_multipolygon(obj))
                    areas.append((obj.orig_id(), dict(obj.tags), shape))
                continue
        elif not (obj.is_node() or obj.is_way()):
            continue
        if "name" not in obj.tags:
            continue
        if obj.tags.get("access") in {"private", "no", "permit", "military"}:
            continue
        pair = next(((t.k, t.v) for t in obj.tags if t.k in CATEGORIES and t.v in CATEGORIES[t.k].split()), None)
        if not pair:
            continue
        if obj.is_area():
            # The extract can include incomplete relations near its edge.
            # Never invent a centre for a missing or invalid polygon.
            try:
                geometry = geom.create_multipolygon(obj)
            except RuntimeError as error:
                if not str(error).startswith("invalid area "):
                    raise
                print(path.name, "skipping incomplete relation", obj.orig_id(), flush=True)
                continue
            shape = shapely.from_geojson(geometry)
            if shape.is_empty or not shape.is_valid:
                print(path.name, "skipping invalid relation", obj.orig_id(), flush=True)
                continue
            west, south, east, north = shape.bounds
            lon, lat, kind = (west + east) / 2, (south + north) / 2, "relation"
        elif obj.is_way():
            # Same approximation as Overpass out center. Not an entrance or route waypoint.
            coords = [(pt.lon, pt.lat) for pt in obj.nodes if pt.location.valid()]
            if not coords or len(coords) != len(obj.nodes):
                continue
            xs, ys = zip(*coords)
            lon, lat = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
            kind = "way"
        else:
            lat, lon, kind = obj.location.lat, obj.location.lon, "node"
        tags = {t.k: t.v for t in obj.tags if t.k in FIELDS and len(t.v) <= 240}
        if not (tags.get("mapillary", "").isascii() and tags.get("mapillary", "").isdigit()
                and 4 <= len(tags["mapillary"]) <= 22):
            tags.pop("mapillary", None)
        if "name" not in tags:
            continue
        # Information coverage only. The agent decides relevance and recommendation order.
        quality = sum(int(k in tags) * weight for k, weight in [
            ("wikidata", 12), ("wikipedia", 6), ("name:zh", 5), ("name:zh-Hans", 5),
            ("name:en", 2), ("website", 3), ("contact:website", 3), ("opening_hours", 4),
            ("cuisine", 3), ("wheelchair", 1), ("addr:full", 2), ("addr:housenumber", 1)])
        # Upstream Overpass reads relation bounds, not a way's centre field.
        bounds = json.dumps([south, west, north, east]) if obj.is_area() else None
        rows.append((kind, obj.orig_id() if obj.is_area() else obj.id, lat, lon, *pair, quality,
                     json.dumps(tags, ensure_ascii=False, separators=(",", ":")), bounds))
    return stamp, areas, rows


def ingest(db, path):
    stamp, areas, features = unpack(path)
    print(path.name, stamp, len(areas), "areas", len(features), "named features", flush=True)
    if not areas or not features:
        raise ValueError("empty or unsupported extract")
    with path.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    db.execute("INSERT INTO extracts VALUES (?,?,?)", (path.name, stamp, digest))
    x = np.array([r[3] for r in features])
    y = np.array([r[2] for r in features])
    # Keep municipalities and prefectures separate. Tokyo is a prefecture
    # comprising many wards. Kyoto equally names a city and a prefecture.
    city = np.zeros(len(features), dtype=np.int64)
    prefecture = np.zeros(len(features), dtype=np.int64)
    for osm_id, info, shape in areas:
        west, south, east, north = shape.bounds
        possible = np.flatnonzero((south <= y) & (y <= north) & (west <= x) & (x <= east))
        within = possible[shapely.contains_xy(shape, x[possible], y[possible])]
        if not len(within):
            continue
        level = int(info["admin_level"])
        db.execute("INSERT OR IGNORE INTO cities VALUES (?,?,?,?,?,?,?,?,?,?)",
                   (osm_id, info["name"], info.get("name:zh-Hans", info.get("name:zh", "")),
                    info.get("name:en", ""), south, west, north, east, stamp, level))
        (city if level == 7 else prefecture)[within] = osm_id
    db.executemany("""
        INSERT INTO features VALUES (?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(kind,id) DO UPDATE SET city=COALESCE(features.city,excluded.city),
            prefecture=COALESCE(features.prefecture,excluded.prefecture)""",
        ((int(city[i]) or None, int(prefecture[i]) or None, *row)
         for i, row in enumerate(features) if city[i] or prefecture[i]))


def join_prefectures(db, sources):
    # Coastlines and outlying islands can break a prefecture polygon at an
    # extract edge. Join only already contained municipal features, using
    # the Japanese municipality code and the OSM prefecture's ISO code.
    prefectures, members = {}, {}
    for path in sources:
        reader = osm.FileProcessor(str(path), osm.osm.RELATION)
        reader.with_filter(osm.filter.TagFilter(("boundary", "administrative")))
        for relation in reader:
            tags = relation.tags
            code = tags.get("ref", "")
            if tags.get("admin_level") == "4":
                iso = tags.get("ISO3166-2", "")
                if iso.startswith("JP-") and len(iso) == 5 and iso[3:].isdigit():
                    prefectures[iso[3:]] = (relation.id, dict(tags))
            elif tags.get("admin_level") == "7" and len(code) == 6 and code.isdigit():
                members[relation.id] = code[:2]
    for prefix, (identity, tags) in prefectures.items():
        db.execute("""INSERT OR IGNORE INTO cities(id,name,zh,en,stamp,level)
            VALUES(?,?,?,?,(SELECT min(stamp) FROM extracts),4)""",
            (identity, tags["name"], tags.get("name:zh-Hans", tags.get("name:zh", "")), tags.get("name:en", "")))
    db.execute("CREATE TEMP TABLE parents(city INTEGER PRIMARY KEY, prefecture INTEGER)")
    db.executemany("INSERT INTO parents VALUES (?,?)",
                   ((city, prefectures[key][0]) for city, key in members.items() if key in prefectures))
    db.execute("""UPDATE features SET prefecture=(SELECT prefecture FROM parents p WHERE p.city=features.city)
        WHERE prefecture IS NULL AND city IN (SELECT city FROM parents)""")
    db.execute("DELETE FROM cities WHERE level=4 AND id NOT IN (SELECT DISTINCT prefecture FROM features WHERE prefecture IS NOT NULL)")


def index_names(db):
    """Index names as written, preserving branch, district and suffixes."""
    labels = ("name", "name:ja", "name:zh-Hans", "name:zh", "name:zh-Hant", "name:en",
              "name:ko", "name:ja-Hira", "name:ja_rm", "official_name", "alt_name")
    db.execute("""CREATE TABLE names(label TEXT, kind TEXT, id INTEGER,
                PRIMARY KEY(label,kind,id)) WITHOUT ROWID""")

    def rows():
        for kind, identity, tags in db.execute("SELECT kind,id,tags FROM features"):
            data = json.loads(tags)
            branch = data.get("branch", "")
            values = {s.strip() for k in labels for s in data.get(k, "").split(";") if s.strip()}
            if branch:
                values.update({v + branch for v in values if not v.endswith(branch)})
            for value in sorted({"".join(unicodedata.normalize("NFKC", v).lower().split()) for v in values}):
                if 2 <= len(value) <= 120:
                    yield value, kind, identity

    db.executemany("INSERT INTO names VALUES (?,?,?)", rows())
    db.execute("PRAGMA user_version=4")


def build(output, sources):
    tmp = output.with_suffix(".building")
    with tmp.open("xb"):
        pass
    db = sqlite3.connect(tmp)
    try:
        db.executescript("""
        CREATE TABLE extracts(filename TEXT PRIMARY KEY, stamp TEXT, sha256 TEXT);
        CREATE TABLE cities(id INTEGER PRIMARY KEY, name TEXT, zh TEXT, en TEXT,
                            south REAL, west REAL, north REAL, east REAL, stamp TEXT, level INTEGER);
        CREATE TABLE features(city INTEGER, prefecture INTEGER, kind TEXT, id INTEGER, lat REAL, lon REAL,
                              category TEXT, subtype TEXT, quality INTEGER, tags TEXT, bounds TEXT,
                              PRIMARY KEY(kind,id)) WITHOUT ROWID;
        """)
        for path in sorted(sources, key=lambda item: item.name):
            ingest(db, path)
        join_prefectures(db, sources)
        db.execute("CREATE INDEX by_type ON features(city,category,subtype,quality DESC,id)")
        db.execute("CREATE INDEX by_prefecture ON features(prefecture,category,subtype,quality DESC,id)")
        index_names(db)
        db.commit()
        if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("invalid database")
        print(db.execute("SELECT count(*),count(DISTINCT city) FROM features").fetchone(), "indexed")
        db.close()
        os.replace(tmp, output)
    finally:
        db.close()
        tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("pbf", nargs="+", type=Path)
    args = parser.parse_args()
    build(args.output, args.pbf)
