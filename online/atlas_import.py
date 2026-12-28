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

from .atlas import MAX_AGE, MEDIA_BASE, MEDIA_NAME, Atlas
from .travel import KEY, card, require

SCHEMA = """
CREATE TABLE IF NOT EXISTS media(
 file TEXT PRIMARY KEY, content BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS venues(
 id TEXT PRIMARY KEY, identity TEXT UNIQUE NOT NULL,
 country TEXT NOT NULL, revision INTEGER NOT NULL, source TEXT UNIQUE NOT NULL,
 lat REAL NOT NULL, lon REAL NOT NULL, checked INTEGER NOT NULL,
 payload TEXT NOT NULL, photo TEXT REFERENCES media(file)
);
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
OPEN = {
    "CC0": "publicdomain/zero/1.0",
    "Public domain": "publicdomain/mark/1.0",
    **{
        f"CC {name} {version}": f"licenses/{name.lower()}/{version}"
        for name in ("BY", "BY-SA")
        for version in ("1.0", "2.0", "2.5", "3.0", "4.0")
    },
}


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


def checked_item(item, root, now):
    require(
        isinstance(item, dict)
        and set(item)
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
    require(isinstance(uid, str) and re.fullmatch(r"Q[1-9]\d{0,12}", uid))
    cc = item["country"]
    require(cc in COUNTRIES)
    require(type(item["revision"]) is int and item["revision"] > 0)
    require(
        type(item["checked"]) is int and now - MAX_AGE < item["checked"] <= now + 300
    )
    for name, bound in (("lat", 90), ("lon", 180)):
        val = item[name]
        require(type(val) in (float, int) and math.isfinite(val) and abs(val) <= bound)
    topics = item["topics"]
    require(isinstance(topics, dict) and 1 <= len(topics) <= 128)
    for key, rank in topics.items():
        require(KEY.fullmatch(key) and type(rank) is int and 0 <= rank <= 1000000)
    value = item["card"]
    require(isinstance(value, dict) and "key" not in value)
    _, identity, row = card({**value, "key": next(iter(topics))})
    require(row["region"].startswith(COUNTRIES[cc] + "·"))
    # Admission prices and opening schedules go through the short-lived flow.
    require(not row["hours"] and not row["fee"])
    source = urlsplit(row["source"])
    require(
        source.hostname in {"en.wikipedia.org", "ja.wikipedia.org", "th.wikipedia.org"}
        and source.path.startswith("/wiki/")
        and not source.query
    )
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
        {**row, "point": [float(lon), float(lat)]},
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
        with closing(sqlite3.connect(dbfile)) as db:
            if previous:
                with Atlas(previous).connection() as old:
                    require(old is not None)
                    old.backup(db)
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA foreign_keys=ON")
            db.executescript(SCHEMA)
            with db:
                # Upgrade old snapshots from their own verified columns. Do
                # not refresh checked/revision, priority or media on migration.
                if previous:
                    for uid, lon, lat, payload in db.execute(
                        "SELECT id,lon,lat,payload FROM venues"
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
