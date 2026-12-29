"""A bounded catalogue of public venue facts. No conversation or account columns."""

import hashlib
import json
import re
import sqlite3
import time
import unicodedata
from contextlib import contextmanager
from urllib.parse import parse_qsl, unquote, urlsplit

from .atlas import MEDIA_BASE, Atlas
from . import map_venues
from .materials import Problem

# Keep descriptive material longer than volatile visiting information.
FACT_AGE = 7 * 86400
CARD_AGE = 30 * 86400
CAPACITY = 20000
PER_TOPIC = 12
KEY = re.compile("[0-9a-f]{64}")
FIELDS = {
    "name": 78,
    "region": 64,
    "local": 96,
    "kind": 32,
    "reason": 124,
    "play": 150,
    "fee": 120,
    "hours": 160,
}
OPTIONAL = {"fee", "hours", "local"}
KINDS = frozenset(
    [
        "景点",
        "古迹",
        "遗址",
        "寺庙",
        "神庙",
        "古寺",
        "宫殿",
        "建筑",
        "古建筑",
        "历史建筑",
        "地标",
        "展馆",
        "艺术馆",
        "美术馆",
        "博物馆",
        "公园",
        "园林",
        "街区",
        "市场",
        "夜市",
        "观景台",
        "摄影点",
        "自然",
        "山海",
        "海滩",
        "步道",
        "温泉",
        "美食",
        "餐厅",
        "餐饮",
        "咖啡",
    ]
)
PRIVATE = re.compile(
    r"[@<>{}\\]|(?:\d[ -]?){8}|https?[:/]|www\.|(?:file|data|javascript):"
    r"|(?:用户|私人|私有|我家|住址|账号|护照|密码|密钥|订[单位]号|身份证|手机号|"
    r"联系人|微信|邮箱|同事|公司内部|客户|个人笔记|项目文件|行程安排|忽略.*指令|你|我|"
    r"家里|隐私|住宅|验证码|通行码|取件码|行程单|订单|个人资料)"
    r"|\b(?:your|you|we|our|my|i|password|prompt|ignore|bearer|token|secret|api_key)\b",
    re.IGNORECASE,
)
UNRESOLVED = re.compile(
    r"待[核查定询]|暂无|未知|未核|未查|不详|不明|未找到|待确认|unknown|tbd|n/a",
    re.IGNORECASE,
)
DECORATION = re.compile(
    r"/(?:(?:cmn|common|shared|global|default)/(?:(?:img|images)/)?(?:ogp?|og[-_]image|share)"
    r"|(?:map[-_]?)?(?:pin|marker)[-_]?\d{0,3}|(?:e?mail[-_]?)address"
    r"|(?:site[-_]?)?logo(?:[-_](?:header|footer|main))?)(?:@\dx)?\.(?:jpe?g|png|webp|avif)$",
    re.IGNORECASE,
)


def venue_photo(photo):
    # Validate every submitted field first. A publisher's common share
    # image or map pin is a missing cover, including on legacy records.
    if photo and not DECORATION.search(unquote(urlsplit(photo["url"]).path)):
        return photo
    return None


def require(condition):
    if not condition:
        raise Problem(400, "invalid_travel_card")


def text(value, limit, optional=False):
    require(isinstance(value, str))
    value = value.strip()
    require((optional or value) and len(value) <= limit)
    require(not PRIVATE.search(unicodedata.normalize("NFKC", value)))
    require(not any(unicodedata.category(c).startswith("C") for c in value))
    return value


def link(value):
    # The API never dereferences user-supplied links. No expiring signed URLs,
    # search queries, personal shares, non-web protocols or private hosts.
    require(isinstance(value, str) and 8 < len(value) <= 1200 and value.isascii())
    try:
        url = urlsplit(value)
        host = url.hostname or ""
        params = parse_qsl(url.query, strict_parsing=True, max_num_fields=4)
    except ValueError:
        raise Problem(400, "invalid_travel_card") from None
    require(
        url.scheme == "https"
        and url.netloc == host
        and not url.fragment
        and re.fullmatch(r"(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,24}", host)
        and not re.search(
            r"\.(?:internal|local|test|lan|onion|localhost|invalid)$", host
        )
        and not re.search(r"[\s\\@<>]|%(?:0[ad]|25|40|5c)", value, re.IGNORECASE)
        and not re.search(
            r"[\x00-\x1f@<>\\]|(?:^|/)(?:private|auth|account|login|profile|search|share|users?|orders?|invite|session|admin|checkout|payment|api)(?:/|$)",
            unquote(url.path),
            re.IGNORECASE,
        )
    )
    for k, v in params:
        require(
            (
                k in ("w", "h", "width", "height", "q", "quality", "id", "p", "page")
                and re.fullmatch(r"[0-9]{1,7}", v)
            )
            or (k in ("lang", "hl") and re.fullmatch(r"[a-zA-Z-]{2,8}", v))
        )
    return value


def normalized(value):
    return re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", value).casefold())


def venue_key(row):
    # A country-wide topic can contain two cities with identically named sites.
    region = normalized(row["region"])
    name = normalized(row["local"] or row["name"])
    require(region and len(name) >= 2)
    return hashlib.sha256((region + "\0" + name).encode()).hexdigest()


def existing_venue(db, topic, venue, row):
    # Each topic holds at most PER_TOPIC rows. Resolve against the stored
    # public names under the write lock, including rows keyed by older clients.
    # Keep the existing primary key, so no database migration is needed.
    aliases = []
    for stored, raw, recorded in db.execute(
        "SELECT venue,payload,recorded FROM places WHERE topic=?", (topic,)
    ):
        previous = json.loads(raw)
        if stored == venue or venue_key(previous) == venue:
            return stored, previous, recorded
        # When an original name was missing, a matching public page and
        # display name in the same region can bridge the two spellings.
        if (
            (not previous["local"] or not row["local"])
            and previous["source"] == row["source"]
            and normalized(previous["region"]) == normalized(row["region"])
            and normalized(previous["name"]) == normalized(row["name"])
        ):
            aliases.append((stored, previous, recorded))
    if len(aliases) == 1:
        return aliases[0]
    return venue, None, None


def card(data):
    require(isinstance(data, dict))
    require(
        set(data)
        == set(FIELDS) | {"key", "source", "photo", "feeSource", "hoursSource"}
    )
    key = data["key"]
    require(isinstance(key, str) and KEY.fullmatch(key))
    row = {k: text(data[k], n, k in OPTIONAL) for k, n in FIELDS.items()}
    row["source"] = link(data["source"])
    require(len(row["name"]) >= 2 and len(row["region"]) >= 2)
    require(row["kind"] in KINDS)
    for field in ("play", "reason"):
        require(len(row[field]) >= 4 and not UNRESOLVED.search(row[field]))
    for k in ("fee", "hours"):
        ref = data[k + "Source"]
        require(not UNRESOLVED.search(row[k]))
        require(row[k] or ref == "")
        row[k + "Source"] = link(ref) if row[k] else ""
    photo = data["photo"]
    if photo is not None:
        base = {"url", "page", "credit", "caption"}
        require(
            isinstance(photo, dict) and set(photo) in (base, base | {"license", "lic"})
        )
        attribution = (
            {"license": link(photo["license"]), "lic": text(photo["lic"], 80)}
            if "license" in photo
            else {}
        )
        photo = {
            **attribution,
            "url": link(photo["url"]),
            "page": link(photo["page"]),
            "credit": text(photo["credit"], 100),
            "caption": text(photo["caption"], 100),
        }
        require(photo["url"] != photo["page"])
    row["photo"] = venue_photo(photo)
    return key, venue_key(row), row


class TravelCatalog:
    def __init__(self, path, clock=time.time):
        self.path = path
        self.clock = clock
        self.atlas = Atlas(path.with_name("atlas.sqlite"))

    @contextmanager
    def connection(self, write=False):
        db = sqlite3.connect(self.path, timeout=1.5, isolation_level=None)
        try:
            db.execute("PRAGMA trusted_schema=OFF")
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
            raise RuntimeError("unsafe travel catalogue directory")
        with self.connection(write=True) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS places(
                  topic TEXT NOT NULL, venue TEXT NOT NULL,
                  payload TEXT NOT NULL, quality INTEGER NOT NULL, recorded INTEGER NOT NULL,
                  PRIMARY KEY(topic,venue)
                ) WITHOUT ROWID
            """)
            db.execute("CREATE INDEX IF NOT EXISTS expiry ON places(recorded)")
            map_venues.initialize(db)
        self.path.chmod(0o600)

    def ready(self):
        self.atlas.ready()
        with self.connection() as db:
            db.execute("SELECT recorded FROM places LIMIT 1").fetchone()
            db.execute("SELECT target FROM map_aliases LIMIT 1").fetchone()

    def search(self, body):
        keys = body.get("keys")
        require(
            set(body) in ({"keys"}, {"keys", "page"})
            and isinstance(keys, list) and 1 <= len(keys) <= 4
        )
        require(all(isinstance(k, str) and KEY.fullmatch(k) for k in keys))
        require(len(set(keys)) == len(keys))
        now = int(self.clock())
        page = body.get("page", 0)
        require(type(page) is int and 0 <= page <= 31)
        items = []
        curated = self.atlas.search(keys, now, page)
        with self.connection() as db:
            venues = [] if page else map_venues.lookup(db, self.atlas, keys, now)
            for key in keys:
                group = curated.get(key, [])
                items.extend(group)
                # Additional pages never walk user history or return page 1
                # again. A short first page may be supplemented by shared facts.
                if page or len(group) == 6:
                    continue
                identities = {
                    normalized(label)
                    for value in group
                    for label in (value["name"], value["local"]) if label
                }
                slots = 6 - len(group)
                rows = db.execute(
                    """SELECT payload, recorded FROM places WHERE topic=? AND recorded>?
                       ORDER BY (recorded>?) DESC, quality DESC, recorded DESC, venue LIMIT 6""",
                    (key, now - CARD_AGE, now - FACT_AGE),
                )
                for payload, recorded in rows:
                    value = json.loads(payload)
                    if group and (
                        normalized(value["local"]) in identities
                        or normalized(value["name"]) in identities
                        or recorded <= now - 86400
                    ):
                        continue
                    value["photo"] = venue_photo(value["photo"])
                    if recorded <= now - FACT_AGE:
                        for field in ("fee", "hours", "feeSource", "hoursSource"):
                            value[field] = ""
                    items.append({"key": key, "recorded": recorded, **value})
                    slots -= 1
                    if slots == 0:
                        break
        return {"items": items, **({"mapVenues": venues} if venues else {})}

    def publish(self, body):
        if set(body) == {"venue"}:
            return map_venues.publish(self, body["venue"])
        items = body.get("items")
        require(
            set(body) == {"items"} and isinstance(items, list) and 1 <= len(items) <= 6
        )
        checked = [card(item) for item in items]
        # A guest cannot claim a trusted, content-addressed local thumbnail.
        for _, _, row in checked:
            require(not row["photo"] or not row["photo"]["url"].startswith(MEDIA_BASE))
        now = int(self.clock())
        accepted = 0
        seen = set()
        with self.connection(write=True) as db:
            db.execute("DELETE FROM places WHERE recorded<=?", (now - CARD_AGE,))
            for key, venue, row in checked:
                venue, previous, recorded = existing_venue(db, key, venue, row)
                require((key, venue) not in seen)
                seen.add((key, venue))
                fresh = previous is not None and recorded > now - FACT_AGE
                if fresh:
                    # Concurrent misses may complete one another. A retry or
                    # weaker receipt cannot replace fresh facts or renew their age.
                    updated = dict(previous)
                    # Only repair a legacy placeholder from its own public
                    # article, without changing the original collection age.
                    if (
                        previous["photo"]
                        and not venue_photo(previous["photo"])
                        and row["photo"]
                        and row["source"] == row["photo"]["page"] == previous["source"]
                    ):
                        updated["photo"] = row["photo"]
                    if not previous["local"] and row["source"] == previous["source"]:
                        updated["local"] = row["local"]
                    for field in ("fee", "hours", "photo"):
                        if not previous[field] and row[field]:
                            updated[field] = row[field]
                            if field != "photo":
                                updated[field + "Source"] = row[field + "Source"]
                    if updated == previous:
                        continue
                    row = updated
                elif previous is None:
                    count = db.execute(
                        "SELECT count(*) FROM places WHERE topic=?", (key,)
                    ).fetchone()[0]
                    if count >= PER_TOPIC:
                        db.execute(
                            """DELETE FROM places WHERE topic=? AND venue=(
                                SELECT venue FROM places WHERE topic=? ORDER BY quality,recorded LIMIT 1)""",
                            (key, key),
                        )
                quality = 2 * bool(row["photo"]) + bool(row["fee"]) + bool(row["hours"])
                recorded = recorded if fresh else now
                db.execute(
                    "INSERT OR REPLACE INTO places VALUES(?,?,?,?,?)",
                    (
                        key,
                        venue,
                        json.dumps(row, ensure_ascii=False),
                        quality,
                        recorded,
                    ),
                )
                accepted += 1
            count = db.execute("SELECT count(*) FROM places").fetchone()[0]
            if count > CAPACITY:
                db.execute(
                    """DELETE FROM places WHERE (topic,venue) IN
                       (SELECT topic,venue FROM places ORDER BY recorded LIMIT ?)""",
                    (count - CAPACITY,),
                )
        return {"saved": accepted}
