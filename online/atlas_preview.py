"""Export a small read-only first page from an approved public atlas.

Run python -m online.atlas_preview ATLAS [THUMBNAILS] > tests/fixtures/atlas/travel-atlas.json.
Only the published fields are included, never the guest store or image bytes.
"""

import hashlib
import json
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

from .atlas import Atlas


def export_pages(path, now, thumbnails=None):
    areas = [
        "大阪",
        "京都",
        "奈良",
        "神户",
        "东京",
        "箱根",
        "札幌",
        "岐阜",
        "兵库",
        "长野",
        "白马",
        "飞驒高山",
        "奥飞驒",
        "城崎",
        "下吕",
        "金泽",
        "名古屋",
        "曼谷",
        "清迈",
        "吉隆坡",
        "伦敦",
        "爱丁堡",
        "伊斯坦布尔",
        "柏林",
        "慕尼黑",
        "苏黎世",
        "卢塞恩",
        "神锅高原",
        "加贺",
        "越后汤泽",
        "草津",
    ]
    atlas = Atlas(path)
    keys = [
        hashlib.sha256(
            json.dumps(
                ["qd.venues.1", city, []], ensure_ascii=False, separators=(",", ":")
            ).encode()
        ).hexdigest()
        for city in areas
    ]
    pages = atlas.search(keys, now)
    for key in keys:
        rows = []
        for row in pages.get(key, []):
            if not row.get("point") or not row.get("photo"):
                continue
            # Before a new server edition is installed, its image addresses
            # may not be live. Preserve the same credit and licence and use
            # the exact public thumbnail whose bytes passed import instead.
            digest = row["photo"]["url"].split("/")[-1].split(".")[0]
            origin = (thumbnails or {}).get(digest)
            if origin:
                parsed = urlsplit(origin)
                if (
                    parsed.scheme != "https"
                    or parsed.netloc
                    not in ("thumb.wikimedia.org", "upload.wikimedia.org")
                    or not parsed.path.startswith("/wikipedia/commons/")
                    or parsed.query
                    or parsed.fragment
                ):
                    raise ValueError("unexpected thumbnail source")
                row["photo"]["url"] = origin
            rows.append(
                {
                    k: row[k]
                    for k in (
                        "name",
                        "local",
                        "region",
                        "kind",
                        "source",
                        "photo",
                        "point",
                        "recorded",
                        "reason",
                        "play",
                    )
                }
            )
        if rows:
            yield key, rows


if __name__ == "__main__":
    thumbs = json.loads(Path(sys.argv[2]).read_text()) if len(sys.argv) > 2 else {}
    print(
        json.dumps(
            dict(export_pages(Path(sys.argv[1]), int(time.time()), thumbs)),
            ensure_ascii=False,
            indent=1,
        )
    )
