"""Read-only, reviewed public travel material, separate from guest submissions.

A release operator builds a versioned SQLite snapshot with atlas_import. Readers
open it anew for each request so an atomic replacement needs no worker restart.
The online application exposes no write route for this database.
"""

import json
import re
import sqlite3
from contextlib import contextmanager

from .materials import Problem

MAX_AGE = 180 * 86400
MEDIA_BASE = "https://www.t-react.com/quandeck/v1/travel/media/"
MEDIA_NAME = re.compile(r"[0-9a-f]{64}\.(?:jpg|webp|png)")
MIME = {"jpg": "image/jpeg", "webp": "image/webp", "png": "image/png"}


class Atlas:
    def __init__(self, path):
        self.path = path

    @contextmanager
    def connection(self):
        if self.path.is_symlink() or not self.path.is_file():
            yield None
            return
        db = sqlite3.connect(
            self.path.absolute().as_uri() + "?mode=ro&immutable=1",
            uri=True,
            timeout=0.25,
        )
        try:
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA query_only=ON")
            yield db
        finally:
            db.close()

    def ready(self):
        with self.connection() as db:
            if db is not None:
                db.execute("SELECT id,checked FROM venues LIMIT 1").fetchone()
                db.execute("SELECT file FROM media LIMIT 1").fetchone()
                db.execute("SELECT topic FROM memberships LIMIT 1").fetchone()

    def search(self, keys, now, page=0):
        groups = {}
        with self.connection() as db:
            if db is None:
                return groups
            for key in keys:
                rows = db.execute(
                    """SELECT v.payload,v.checked
                       FROM memberships AS m JOIN venues AS v ON v.id=m.venue
                       WHERE m.topic=? AND v.checked>? AND v.checked<=?
                       ORDER BY m.priority DESC,m.venue LIMIT 6 OFFSET ?""",
                    (key, now - MAX_AGE, now + 300, page * 6),
                )
                for raw, checked in rows:
                    groups.setdefault(key, []).append(
                        {
                            **json.loads(raw),
                            "key": key,
                            "recorded": checked,
                            "atlas": 1,
                        }
                    )
        return groups

    def picture(self, filename, now):
        # There is no conversion from a request path to a path on the host.
        # Only a live, reviewed venue can reference one of these thumbnails.
        if MEDIA_NAME.fullmatch(filename):
            with self.connection() as db:
                row = (
                    db is not None
                    and db.execute(
                        """SELECT content FROM media
                    WHERE file=? AND EXISTS (
                      SELECT 1 FROM venues WHERE photo=media.file
                      AND checked>? AND checked<=?
                    )""",
                        (filename, now - MAX_AGE, now + 300),
                    ).fetchone()
                )
                if row:
                    return row[0], MIME[filename.rsplit(".", 1)[1]]
        raise Problem(404, "missing_travel_image")
