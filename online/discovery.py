"""Authenticated knowledge discovery and read-only travel handoffs."""

import re
import unicodedata
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode

from .materials import Problem


def term(value, limit=96):
    if (
        not isinstance(value, str)
        or not 1 <= len(value.strip()) <= limit
        or any(unicodedata.category(c) in ("Cc", "Cs", "Cf") for c in value)
    ):
        raise Problem(400, "invalid_query")
    return value.strip()


def cards(data, *, inspire):
    if not isinstance(data.get("docs"), list):
        raise Problem(503, "knowledge_unavailable")
    results, seen = [], set()
    for row in data["docs"]:
        if not isinstance(row, dict):
            continue
        title, snippet = row.get("title"), row.get("snippet")
        if not isinstance(title, str) or not title.strip() or title in seen:
            continue
        seen.add(title)
        card = {
            "title": title[:200],
            "excerpt": snippet[:440] if isinstance(snippet, str) else "",
        }
        if inspire:
            card["question"] = f"《{title[:64]}》里哪条经验可以用到你的项目？"
        results.append(card)
        if len(results) == (4 if inspire else 12):
            break
    return {"source": "knowledge", "items": results}


def handoff(body):
    # No supplier URLs or passenger, contact, payment or order fields in this contract.
    kind = body.get("kind")
    fields = {
        "flight": {"kind", "from", "to", "date"},
        "hotel": {"kind", "city", "date", "checkout"},
    }
    if not isinstance(kind, str) or kind not in fields or set(body) != fields[kind]:
        raise Problem(400, "invalid_trip")

    def day(key):
        try:
            d = date.fromisoformat(body[key])
            today = datetime.now(timezone.utc).date()
            if d.isoformat() == body[key] and today <= d <= today + timedelta(days=540):
                return d
        except (ValueError, TypeError):
            pass
        raise Problem(400, "invalid_date")

    start = day("date")
    if kind == "flight":
        departure, arrival = (term(body[k], 3).upper() for k in ("from", "to"))
        if (
            not all(re.fullmatch("[A-Z]{3}", k) for k in (departure, arrival))
            or departure == arrival
        ):
            raise Problem(400, "invalid_airport")
        target, query = "flights", f"Flights from {departure} to {arrival} on {start}"
    else:
        end, city = day("checkout"), term(body["city"], 60)
        if not 0 < (end - start).days <= 60 or any(
            not (c.isalpha() or c in " .-·'") for c in city
        ):
            raise Problem(400, "invalid_stay")
        target, query = "hotels", f"Hotels in {city} {start} to {end}"
    return {
        "mode": "search_only",
        "transactions": False,
        "url": f"https://www.google.com/travel/{target}?" + urlencode({"q": query}),
    }
