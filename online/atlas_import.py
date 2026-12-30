"""Build an offline snapshot from an explicitly reviewed public bundle.

python -m online.atlas_import BUNDLE OUTPUT [--previous PREVIOUS]
The source contains manifest.json and media/<digest>.<extension>. This command
does not access the network, authentication, uploads or the live catalogue.
"""

import argparse
import hashlib
import json
import math
import os
import re
import sqlite3
import tempfile
import time
from contextlib import closing
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from .atlas import MAX_AGE, MEDIA_BASE, MEDIA_NAME
from .travel import KEY, card, link, require, text

SCHEMA = """
CREATE TABLE IF NOT EXISTS media(
 file TEXT PRIMARY KEY, content BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS venues(
 id TEXT PRIMARY KEY, identity TEXT UNIQUE NOT NULL,
 country TEXT NOT NULL, revision INTEGER NOT NULL, source TEXT NOT NULL,
 lat REAL, lon REAL, checked INTEGER NOT NULL,
 payload TEXT NOT NULL, photo TEXT REFERENCES media(file),
 CHECK ((lat IS NULL) = (lon IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS articles ON venues(source) WHERE id LIKE 'Q%';
CREATE INDEX IF NOT EXISTS covers ON venues(photo,checked);
CREATE TABLE IF NOT EXISTS memberships(
 topic TEXT NOT NULL, venue TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
 priority INTEGER NOT NULL, PRIMARY KEY(topic,venue)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS lookup ON memberships(topic,priority DESC,venue);
CREATE INDEX IF NOT EXISTS by_venue ON memberships(venue);
"""
COUNTRIES = dict(
    zip(
        ["JP", "TH", "MY", "TR", "GB", "DE", "CH", "CZ", "HR"],
        [
            "日本",
            "泰国",
            "马来西亚",
            "土耳其",
            "英国",
            "德国",
            "瑞士",
            "捷克",
            "克罗地亚",
        ],
        strict=True,
    )
)
COUNTRIES.update(
    CN="中国",
    FR="法国",
    IT="意大利",
    KR="韩国",
    VN="越南",
    KH="柬埔寨",
    SG="新加坡",
    ES="西班牙",
    PL="波兰",
    HU="匈牙利",
    US="美国",
    MA="摩洛哥",
    EG="埃及",
    ZA="南非",
    TZ="坦桑尼亚",
    KE="肯尼亚",
    NA="纳米比亚",
    MX="墨西哥",
    PE="秘鲁",
    BR="巴西",
    AR="阿根廷",
    CO="哥伦比亚",
    CL="智利",
)
CAMP_SOURCES = {
    "www.mct.gov.cn",
    "www.beijing.gov.cn",
    "www.tj.gov.cn",
    "www.gov.mo",
    "www.meet-in-shanghai.net",
    "www.nordencamp.com",
    "zh.wikipedia.org",
    "ent.cctv.com",
    "news.cctv.com",
    "business.cctv.com",
    "local.cctv.com",
    "jingji.cctv.com",
}
OPEN = {
    "CC0": "publicdomain/zero/1.0",
    "Public domain": "publicdomain/mark/1.0",
    **{
        f"CC {name} {version}": f"licenses/{name.lower()}/{version}"
        for name in ("BY", "BY-SA")
        for version in ("1.0", "2.0", "2.5", "3.0", "4.0")
    },
}
SIGHT_PAGE = re.compile(
    r"https://m\.ctrip\.com/webapp/you/sight/[a-zA-Z0-9_-]+/[0-9]+\.html"
)
MAP_SOURCE = re.compile(
    r"https://(?:www\.wikidata\.org/wiki/Q[1-9][0-9]*"
    r"|(?:en|zh)\.wiki(?:pedia|voyage)\.org/wiki/[^?#]+"
    r"|www\.openstreetmap\.org/(?:way|node|relation)/[1-9][0-9]*)"
)

# An operator page is evidence for one reviewed map feature only. Never
# promote its entire domain to the public submission or guide allowlist.
WAY_EVIDENCE = {
    "W1220491455": ("平湯温泉スキー場", "https://www.hirayunomori.com/"),
    "W191018153": ("ひらゆの森", "https://www.hirayunomori.co.jp/"),
    "W190871337": ("南禅寺水路閣", "https://nanzenji.or.jp/equipment/sosui"),
    "W179736228": ("祇園白川", "https://www.city.kyoto.lg.jp/tokei/page/0000281763.html"),
}


def guide_page(value):
    # These public attraction pages require an article number and language.
    # This exception is only for reviewed guide citations, never submissions.
    if isinstance(value, str) and re.fullmatch(
        r"https://www\.necoast-nsa\.gov\.tw/Attraction-Content\.aspx\?a=[1-9][0-9]{0,5}&l=1",
        value,
    ):
        return value
    return link(value)


def reference_location(value):
    # A public map reference can describe a park or access point. It never
    # supplies a routing coordinate, even when its datum happens to be WGS84.
    require(
        isinstance(value, dict)
        and set(value) == {"scope", "label", "system", "xy", "source"}
    )
    require(value["scope"] in ("site", "gate", "area", "access", "context"))
    source = link(value["source"])
    require(value["system"] in ("GCJ02", "WGS84"))
    require(
        SIGHT_PAGE.fullmatch(source)
        or value["system"] == "WGS84"
        and MAP_SOURCE.fullmatch(source)
    )
    xy = value["xy"]
    require(isinstance(xy, list) and len(xy) == 2)
    require(all(type(v) in (float, int) and math.isfinite(v) for v in xy))
    require(abs(xy[0]) <= 180 and abs(xy[1]) <= 90 and any(xy))
    if value["system"] == "GCJ02":
        require(72 < xy[0] < 136 and 16 < xy[1] < 55)
    return {**value, "label": text(value["label"], 64)}


def verified_photo(photo, root):
    if not photo:
        return None, None
    # Pillow is needed only on the workstation that prepares the release.
    from PIL import Image

    require(photo["url"].startswith(MEDIA_BASE))
    filename = photo["url"][len(MEDIA_BASE) :]
    require(MEDIA_NAME.fullmatch(filename))
    require(photo["page"].startswith("https://commons.wikimedia.org/wiki/File:"))
    require(photo.get("lic") in OPEN)
    require(
        photo["license"].rstrip("/").removesuffix("/deed.en")
        == "https://creativecommons.org/" + OPEN[photo["lic"]]
    )
    path = root / "media" / filename
    require(not path.is_symlink() and not path.parent.is_symlink() and path.is_file())
    require(0 < path.stat().st_size <= 550000)
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == filename[:64])
    with Image.open(BytesIO(data)) as im:
        require(
            {"JPEG": "jpg", "WEBP": "webp", "PNG": "png"}.get(im.format)
            == filename[65:]
        )
        require(
            im.width >= 280 and im.height >= 145 and im.width * im.height <= 1350000
        )
        require(getattr(im, "n_frames", 1) == 1)
        im.load()
    return filename, data


def visit_notes(value, now):
    fields = {"food", "activity", "transit", "stay", "caution"}
    require(
        isinstance(value, dict)
        and set(value) - {"location", "gallery"} == fields | {"checked", "references"}
    )
    checked = value["checked"]
    require(type(checked) is int and now - MAX_AGE < checked <= now + 300)
    guide = {field: text(value[field], 220) for field in fields}
    require(all(len(s) >= 6 for s in guide.values()))
    refs = value["references"]
    require(isinstance(refs, list) and 1 <= len(refs) <= 5)
    clean = []
    for pair in refs:
        require(isinstance(pair, list) and len(pair) == 2)
        clean.append([text(pair[0], 52), guide_page(pair[1])])
    require(len({r[1] for r in clean}) == len(clean))
    if "location" in value:
        guide["location"] = reference_location(value["location"])
    if "gallery" in value:
        gallery = value["gallery"]
        require(isinstance(gallery, list) and len(gallery) == 2)
        page = guide_page(gallery[1])
        require(SIGHT_PAGE.fullmatch(page) or page in {r[1] for r in clean})
        guide["gallery"] = [text(gallery[0], 52), page]
    return {**guide, "checked": checked, "references": clean}


def public_identity(row):
    return json.dumps(
        [row["region"], row["name"], row["source"]],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def guide_key(row):
    data = json.dumps(
        ["qd.places.1", "guide", public_identity(row)],
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(data.encode()).hexdigest()


def checked_item(item, root, now):
    require(
        isinstance(item, dict)
        and set(item) - {"guide"}
        == {
            "id",
            "country",
            "lat",
            "lon",
            "revision",
            "checked",
            "card",
            "topics",
        }
    )
    uid = item["id"]
    require(
        isinstance(uid, str) and re.fullmatch(r"[QW][1-9]\d{0,12}|[CNR][a-f0-9]{64}", uid)
    )
    guide = visit_notes(item["guide"], now) if "guide" in item else None
    article = uid.startswith("Q")
    way = uid.startswith("W")
    camp = uid.startswith("C")
    supplement = uid.startswith("R")
    located = item["lat"] is not None or item["lon"] is not None
    require(article or (way and guide and located) or (not way and guide and not located))
    require(located or guide)
    cc = item["country"]
    require(cc in COUNTRIES)
    if guide and ("location" in guide or "gallery" in guide):
        require(not supplement)
        require(cc == "CN" or guide.get("location", {}).get("system") != "GCJ02")
        require(not located or "location" not in guide)
    require(type(item["revision"]) is int and item["revision"] > 0)
    require(
        type(item["checked"]) is int and now - MAX_AGE < item["checked"] <= now + 300
    )
    for name, bound in (("lat", 90), ("lon", 180)):
        val = item[name]
        if located:
            require(
                type(val) in (float, int) and math.isfinite(val) and abs(val) <= bound
            )
    require(not located or item["lat"] != 0 or item["lon"] != 0)
    topics = item["topics"]
    require(isinstance(topics, dict) and 1 <= len(topics) <= 2048)
    for key, rank in topics.items():
        require(
            isinstance(key, str)
            and KEY.fullmatch(key)
            and type(rank) is int
            and 0 <= rank <= 1000000
        )
    value = item["card"]
    require(isinstance(value, dict) and "key" not in value)
    if supplement:
        # A source-only note can enrich an existing card. No extension of a
        # short-lived submission, publication data, point, image or feed slot.
        require(set(value) == {"region", "name", "source"})
        row = {
            "region": text(value["region"], 64),
            "name": text(value["name"], 64),
            "source": link(value["source"]),
            "local": "",
            "guide": guide,
        }
        key = guide_key(row)
        require(uid == "R" + key and set(topics) == {key})
        require(
            row["region"].split("·")[0] == COUNTRIES[cc] or "·" not in row["region"]
        )
        return (
            uid,
            key,
            cc,
            item["revision"],
            row["source"],
            None,
            None,
            item["checked"],
            location_payload(row, None, None),
            None,
        ), None
    if camp:
        require(value.get("kind") == "露营地" and cc == "CN")
        # Do not expand the public submission allowlist.
        value = {**value, "kind": "自然"}
    _, identity, row = card({**value, "key": next(iter(topics))})
    require(
        row["region"].startswith(COUNTRIES[cc] + "·")
        or cc == "SG"
        and row["region"] == "新加坡"
    )
    if guide:
        row["guide"] = guide
    # Admission prices and opening schedules go through the short-lived flow.
    require(not row["hours"] and not row["fee"])
    source = urlsplit(row["source"])
    require(not source.query)
    if article:
        require(
            source.hostname
            in {
                "en.wikipedia.org",
                "ja.wikipedia.org",
                "th.wikipedia.org",
                "zh.wikipedia.org",
            }
        )
        require(source.path.startswith("/wiki/") and len(source.path) > 6)
    elif way:
        # A reviewed public site may have no encyclopedia article. Require
        # the exact public way and independent tourism authority evidence.
        # A guide's approximate reference location is never promoted.
        require(row["source"] == "https://www.openstreetmap.org/way/" + uid[1:])
        require(cc == "JP" and row["photo"] and guide_key(row) in topics)
        require(24 <= item["lat"] <= 46 and 122 <= item["lon"] <= 154)
        sources = {ref for _, ref in guide["references"]}
        require(row["source"] in sources)
        require("https://www.openstreetmap.org/copyright" in sources)
        if uid in WAY_EVIDENCE:
            local, page = WAY_EVIDENCE[uid]
            require(row["local"] == local and page in sources)
        else:
            require(any(urlsplit(ref).hostname == "www.kyoto-uji-kankou.or.jp" for ref in sources))
    elif camp:
        require(source.hostname in CAMP_SOURCES and uid == "C" + guide_key(row))
        row["kind"] = "露营地"
    else:
        require(cc == "CN" and uid == "N" + guide_key(row))
        require(SIGHT_PAGE.fullmatch(row["source"]))
        require(guide.get("location", {}).get("source") == row["source"])
        require(guide_key(row) in topics)
    require(bool(value["photo"]) == bool(row["photo"]))
    filename, data = verified_photo(row["photo"], root)
    # Only the reviewed index can supply coordinates. The public submission
    # schema stays unchanged, including its rejection of additional fields.
    payload = location_payload(row, item["lon"], item["lat"])
    return (
        uid,
        identity,
        cc,
        item["revision"],
        row["source"],
        item["lat"],
        item["lon"],
        item["checked"],
        payload,
        filename,
    ), data


def location_payload(row, lon, lat):
    return json.dumps(
        row if lon is None else {**row, "point": [float(lon), float(lat)]},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )


def build(root, output, previous=None, clock=time.time):
    now = int(clock())
    require(not output.exists() and not output.is_symlink())
    manifest = root / "manifest.json"
    require(not manifest.is_symlink() and manifest.stat().st_size < 64 * 1024 * 1024)
    spec = json.loads(manifest.read_text(encoding="utf8"))
    require(isinstance(spec, dict) and set(spec) == {"schema", "items"})
    require(spec["schema"] == "qd.atlas.1")
    require(isinstance(spec["items"], list) and 0 < len(spec["items"]) <= 20000)
    seen = set()
    changes = 0
    with tempfile.TemporaryDirectory(dir=output.parent) as work:
        dbfile = Path(work) / "atlas.sqlite"
        with closing(sqlite3.connect(dbfile, uri=True)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA foreign_keys=ON")
            db.executescript(SCHEMA)
            with db:
                # Upgrade old snapshots from their own verified columns. Do
                # not refresh checked/revision, priority or media on migration.
                if previous:
                    # Copy into a new schema. Old snapshots required a unique
                    # URL and coordinates even for a shared site directory.
                    require(previous.is_file() and not previous.is_symlink())
                    db.execute(
                        "ATTACH DATABASE ? AS prior",
                        (previous.absolute().as_uri() + "?mode=ro&immutable=1",),
                    )
                    for table in ("media", "venues", "memberships"):
                        db.execute(f"INSERT INTO {table} SELECT * FROM prior.{table}")
                    for uid, lon, lat, payload in db.execute(
                        "SELECT id,lon,lat,payload FROM venues WHERE lon IS NOT NULL"
                    ).fetchall():
                        row = json.loads(payload)
                        if "point" not in row:
                            db.execute(
                                "UPDATE venues SET payload=? WHERE id=?",
                                (location_payload(row, lon, lat), uid),
                            )
                for item in spec["items"]:
                    values, data = checked_item(item, root, now)
                    uid = values[0]
                    require(uid not in seen)
                    seen.add(uid)
                    old = db.execute(
                        "SELECT * FROM venues WHERE id=?", (uid,)
                    ).fetchone()
                    if old:
                        # Replaying identical evidence cannot extend its lifetime.
                        same = old[:7] == values[:7] and old[8:] == values[8:]
                        if same:
                            if (
                                dict(
                                    db.execute(
                                        "SELECT topic,priority FROM memberships WHERE venue=?",
                                        (uid,),
                                    )
                                )
                                == item["topics"]
                            ):
                                continue
                            values = old
                        else:
                            require(old[7] < values[7])
                        db.execute("DELETE FROM venues WHERE id=?", (uid,))
                    if data is not None:
                        db.execute(
                            "INSERT OR IGNORE INTO media VALUES(?,?)",
                            (values[-1], data),
                        )
                    db.execute("INSERT INTO venues VALUES(?,?,?,?,?,?,?,?,?,?)", values)
                    db.executemany(
                        "INSERT INTO memberships VALUES(?,?,?)",
                        [(key, uid, rank) for key, rank in item["topics"].items()],
                    )
                    changes += 1
                db.execute(
                    "DELETE FROM media WHERE NOT EXISTS(SELECT 1 FROM venues WHERE photo=file)"
                )
            require(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)])
            require(not db.execute("PRAGMA foreign_key_check").fetchone())
            stats = {
                name: db.execute(f"SELECT count(*) FROM {name}").fetchone()[0]
                for name in ("venues", "memberships", "media")
            }
            stats["topics"] = db.execute(
                "SELECT count(DISTINCT topic) FROM memberships"
            ).fetchone()[0]
            stats["changed"] = changes
        dbfile.chmod(0o600)
        os.link(dbfile, output)
        return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--previous", type=Path)
    args = parser.parse_args()
    print(json.dumps(build(args.bundle, args.output, args.previous)))


if __name__ == "__main__":
    main()
