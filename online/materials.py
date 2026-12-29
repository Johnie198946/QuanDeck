"""Versioned storage for opaque client envelopes. The server has no content key."""

import base64
import hashlib
import re
import shutil
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

MAX_BODY = 25 * 1024 * 1024
MAX_HEADER = 4096
OVERHEAD = 4 + 12 + 16  # format, GCM nonce and authentication tag
MAX_FILES = 256
MAX_OWNER = 256 * 1024 * 1024
MAX_STORE = 2 * 1024 * 1024 * 1024
RESERVE = 3 * 1024 * 1024 * 1024
COLUMNS = "id, revision, key_id, header, size, modified"
HEX_ID = re.compile("[0-9a-f]{32}")


class Problem(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(code)
        self.status, self.code = status, code


def encoded(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


def envelope(value, limit):
    if not isinstance(value, str) or len(value) > 4 * ((limit + OVERHEAD + 2) // 3):
        raise Problem(400, "invalid_envelope")
    try:
        raw = base64.b64decode(value, validate=True)
    except ValueError:
        raise Problem(400, "invalid_envelope") from None
    if (
        not raw.startswith(b"QDM1")
        or not OVERHEAD <= len(raw) <= limit + OVERHEAD
        or encoded(raw) != value
    ):
        raise Problem(400, "invalid_envelope")
    return raw


def metadata(row):
    return {
        "id": row["id"],
        "revision": row["revision"],
        "keyId": row["key_id"],
        "header": encoded(row["header"]),
        "size": row["size"],
        "modified": row["modified"],
    }


class Materials:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self, *, write=False):
        db = sqlite3.connect(self.path, timeout=4, isolation_level=None)
        try:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA secure_delete=ON")
            db.execute("PRAGMA synchronous=FULL")
            db.execute("PRAGMA temp_store=MEMORY")
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
            if write:
                db.commit()
        finally:
            db.close()

    def initialize(self):
        self.path.parent.mkdir(mode=0o700, exist_ok=True, parents=True)
        if self.path.is_symlink():
            raise RuntimeError("unsafe data directory")
        with self.connect(write=True) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS materials(
                  owner TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
                  key_id TEXT NOT NULL, header BLOB, payload BLOB,
                  size INTEGER NOT NULL, modified INTEGER NOT NULL, fingerprint BLOB,
                  PRIMARY KEY(owner,id)
                ) WITHOUT ROWID
            """)
            # A keyed, account-specific equality marker for map saves only.
            # Kept separate so older releases can read the same store and
            # a regular upload cannot inherit an out-of-date receipt.
            db.execute("""
                CREATE TABLE IF NOT EXISTS map_receipts(
                  owner TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
                  tag TEXT NOT NULL, PRIMARY KEY(owner,id)
                ) WITHOUT ROWID
            """)
            if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise RuntimeError("unhealthy store")

    def ready(self):
        with self.connect() as db:
            db.execute("SELECT revision FROM materials LIMIT 1").fetchone()

    def list(self, owner):
        with self.connect() as db:
            rows = db.execute(
                f"SELECT {COLUMNS} FROM materials WHERE owner=? AND header IS NOT NULL ORDER BY modified DESC,id",
                (owner,),
            )
            return [metadata(row) for row in rows]

    def get(self, owner, item):
        with self.connect() as db:
            row = db.execute(
                f"SELECT {COLUMNS},payload FROM materials WHERE owner=? AND id=? AND header IS NOT NULL",
                (owner, item),
            ).fetchone()
            if not row:
                raise Problem(404, "missing")
            return {**metadata(row), "payload": encoded(row["payload"])}

    def put(self, owner, item, base, body):
        fields = {"keyId", "header", "payload"}
        tag = body.get("contentTag")
        if (
            set(body) not in (fields, fields | {"contentTag"})
            or "contentTag" in body and (
                not isinstance(tag, str) or not re.fullmatch("[0-9a-f]{64}", tag)
            )
            or not isinstance(body["keyId"], str)
            or not HEX_ID.fullmatch(body["keyId"])
        ):
            raise Problem(400, "invalid_envelope")
        key = body["keyId"]
        header = envelope(body["header"], MAX_HEADER)
        payload = envelope(body["payload"], MAX_BODY)
        if len(header) == OVERHEAD or header[4:16] == payload[4:16]:
            raise Problem(400, "invalid_envelope")
        size = len(payload) - OVERHEAD
        fingerprint = hashlib.sha256(header + hashlib.sha256(payload).digest()).digest()
        with self.connect(write=True) as db:
            previous = db.execute(
                f"SELECT {COLUMNS},fingerprint FROM materials WHERE owner=? AND id=?",
                (owner, item),
            ).fetchone()
            if previous and previous["header"] is None:
                raise Problem(409, "deleted")
            if (
                tag and previous and previous["key_id"] == key
                and previous["revision"] in (base, base + 1)
                and previous["size"] == size
                and db.execute(
                    """SELECT 1 FROM map_receipts
                       WHERE owner=? AND id=? AND revision=? AND tag=?""",
                    (owner, item, previous["revision"], tag),
                ).fetchone()
            ):
                # A new nonce on retry changes the ciphertext. Never accept
                # the new bytes on tag equality. The client authenticates the
                # existing record and verifies its contents before success.
                return {**metadata(previous), "unchanged": True}
            if (
                previous
                and previous["revision"] == base + 1
                and previous["fingerprint"] == fingerprint
                and previous["key_id"] == key
            ):
                return metadata(previous)  # Lost acknowledgement. Do not advance twice.
            if (previous["revision"] if previous else 0) != base:
                raise Problem(409, "revision_conflict")
            if db.execute(
                "SELECT 1 FROM materials WHERE owner=? AND header IS NOT NULL AND key_id<>? LIMIT 1",
                (owner, key),
            ).fetchone():
                raise Problem(409, "key_mismatch")
            total, active, used = db.execute(
                "SELECT count(*),count(header),coalesce(sum(size),0) FROM materials WHERE owner=?",
                (owner,),
            ).fetchone()
            delta = size - (previous["size"] if previous else 0)
            if (
                not previous and (active >= MAX_FILES or total >= 10000)
            ) or used + delta > MAX_OWNER:
                raise Problem(413, "owner_quota")
            if db.execute("SELECT coalesce(sum(size),0) FROM materials").fetchone()[
                0
            ] + delta > MAX_STORE or shutil.disk_usage(
                self.path.parent
            ).free < RESERVE + 3 * len(payload):
                raise Problem(507, "storage_full")
            db.execute(
                """
                INSERT INTO materials(owner,id,revision,key_id,header,payload,size,modified,fingerprint)
                VALUES (?,?,?,?,?,?,?,?,?)
                ON CONFLICT(owner,id) DO UPDATE SET revision=excluded.revision,
                    header=excluded.header, payload=excluded.payload, size=excluded.size,
                    modified=excluded.modified, fingerprint=excluded.fingerprint
            """,
                (
                    owner,
                    item,
                    base + 1,
                    key,
                    header,
                    payload,
                    size,
                    int(time.time()),
                    fingerprint,
                ),
            )
            if tag:
                db.execute(
                    "INSERT OR REPLACE INTO map_receipts VALUES (?,?,?,?)",
                    (owner, item, base + 1, tag),
                )
            else:
                db.execute("DELETE FROM map_receipts WHERE owner=? AND id=?", (owner, item))
            return metadata(
                db.execute(
                    f"SELECT {COLUMNS} FROM materials WHERE owner=? AND id=?",
                    (owner, item),
                ).fetchone()
            )

    def delete(self, owner, item, base):
        with self.connect(write=True) as db:
            row = db.execute(
                "SELECT revision,header IS NULL FROM materials WHERE owner=? AND id=?",
                (owner, item),
            ).fetchone()
            if not row:
                raise Problem(404, "missing")
            if row[1] and row[0] == base + 1:
                return {"deleted": True, "revision": row[0]}
            if row[1] or row[0] != base:
                raise Problem(409, "revision_conflict")
            # Retain the write fence, never the encrypted content or file name.
            db.execute("DELETE FROM map_receipts WHERE owner=? AND id=?", (owner, item))
            db.execute(
                """
                UPDATE materials SET revision=revision+1, header=NULL, payload=NULL, size=0,
                  fingerprint=NULL, key_id='', modified=? WHERE owner=? AND id=?
            """,
                (int(time.time()), owner, item),
            )
            return {"deleted": True, "revision": base + 1}
