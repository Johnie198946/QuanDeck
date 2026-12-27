"""Run in the *offline* platform image with the two candidate modules mounted.

ASGI only, no network, database, production volumes, real accounts or credentials.
The auth provider and SQL results are simulated. All routing, Wiki scanning,
file admission, response serialization and link filtering are the real code.
"""

import asyncio
import hashlib
import tempfile
from pathlib import Path
from types import SimpleNamespace

import httpx
import qd_knowledge as q
import qd_wiki_access as wiki
import yaml
from backend import db as database
from backend.api.auth import require_auth
from fastapi import HTTPException, Request


class EmptySession:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return None

    async def scalars(self, query):
        return SimpleNamespace(all=list)

    async def get(self, *args):
        return None


async def plans(db, *, tenant_key, **kwargs):
    return SimpleNamespace(
        tenant_key=tenant_key,
        org_id="",
        plan_id="fixture",
        plan_status="valid",
        policy_version="test",
        wallet=set(),
        entitled_yellow=set(),
        effective_categories=set(),
        entitlement_stale=False,
    ), {}


async def fake_identity(request: Request):
    name = request.headers.get("X-Test-Reader")
    if not name:
        raise HTTPException(401)
    if name == "pending":
        raise HTTPException(428)
    return {
        "tenant_key": "alpha" if name in {"alex", "alex2"} else "beta",
        "user_id": name,
    }


def fixture(vault, key, owner, **props):
    fields = {
        "title": key,
        "owner_tenant": owner,
        "classification_status": "approved",
        "type": "topic",
        "claim_status": "verified",
        "evidence_type": "source",
        "confidence": 0.9,
        "status": "active",
    }
    fields.update(props)
    content = (
        "Shared Demo [[Secret|HiddenLink]]" if key == "Common" else f"{key} Demo detail"
    )
    path = vault / "wiki" / (key + ".md")
    path.write_text(
        "---\n" + yaml.safe_dump(fields) + "---\n# " + key + "\n" + content + "\n",
        encoding="utf8",
    )
    return path


async def scenario(vault):
    database.SessionLocal = EmptySession

    async def test_profile(payload):
        return {"visible_docs": 1}

    q.me.me = test_profile
    q.catalog.resolve_policy = plans
    q.catalog.compute_catalog = list
    q.knowledge._vault = q.knowledge_catalog._vault = lambda: vault
    q.knowledge_catalog.load_manifest = lambda root: {"documents": [], "packs": []}
    q.app.dependency_overrides[q.agreement.require_current_agreement] = fake_identity
    q.app.dependency_overrides[require_auth] = fake_identity
    (vault / "wiki").mkdir()
    fixture(vault, "Secret", "alpha", owner_user_id="alex", security_level="green")
    fixture(vault, "Local", "alpha", security_level="green", noexport=True)
    fixture(vault, "Common", "public", security_level="red")
    fixture(vault, "Neutral", "public")
    fixture(vault, "Unknown", "")
    fixture(vault, "Gone", "public", status="withdrawn")
    fixture(vault, "Draft", "public", classification_status="pending")
    fixture(vault, "Unbound", "public", contribution_projection_id="not-registered")
    q.knowledge._matrix = lambda: {
        "version": "test",
        "generated_at": "2025",
        "categories": {
            "demo": {
                "shared": {
                    "path": "wiki/Common.md",
                    "security_level": "red",
                    "links_out": ["wiki/Secret.md"],
                },
                "secret": {"path": "wiki/Secret.md", "title": "Secret"},
            }
        },
        "entity_index": {
            "Common": ["wiki/Common.md"],
            "HiddenEntity": ["wiki/Secret.md"],
        },
        "private_details": {"Secret": "restricted"},
    }
    root = "/api/knowledge/"
    transport = httpx.ASGITransport(app=q.app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://test.invalid"
    ) as client:

        async def get(name, page="wiki", status=200):
            headers = {"X-Test-Reader": name} if name else {}
            response = await client.get(root + page, headers=headers)
            assert response.status_code == status, (
                name,
                page,
                status,
                response.status_code,
                response.text[:170],
            )
            assert (
                "security_level" not in response.text
                and "owner_tenant" not in response.text
            ), page
            return response

        await get("", status=401)
        await get("pending", status=428)
        await get("beta", "wiki/Secret", 404)
        await get("alex2", "wiki/Secret", 404)
        expected = {
            "beta": {"Common", "Neutral"},
            "alex2": {"Common", "Neutral", "Local"},
            "alex": {"Common", "Neutral", "Local", "Secret"},
        }

        async def check(user):
            response = await get(user)
            keys = {item["slug"] for item in response.json()["entries"]}
            assert keys == expected[user], (user, keys)

        await asyncio.gather(*(check(user) for user in expected))
        for user, entries in expected.items():
            headers = {"X-Test-Reader": user}
            profile = await client.get("/api/v1/me", headers=headers)
            assert profile.json()["visible_docs"] == 1 + len(entries)
            access = await client.get("/api/v1/me/knowledge-access", headers=headers)
            listing = await client.get("/api/v1/catalog", headers=headers)
            assert access.status_code == listing.status_code == 200
            assert "security_level" not in listing.text + access.text
            assert access.json()["base_knowledge"]["document_count"] == 2
            assert (
                access.json()["tenant_private_knowledge"]["document_count"]
                == len(entries) - 2
            )
            assert sum(r["doc_count"] for r in listing.json()["catalog"]) == len(
                entries
            )
        print(
            "PASS /catalog and /me/knowledge-access authorized counts for 3 identities"
        )
        for path in [
            "wiki/Common",
            "search?q=Demo",
            "matrix",
            "entities",
            "stats",
            "contract",
        ]:
            result = await get("beta", path)
            for forbidden in (
                "Secret",
                "HiddenEntity",
                "HiddenLink",
                "wiki/Local.md",
                "wiki/Gone.md",
            ):
                assert forbidden not in result.text, (path, forbidden)
            if "search" in path:
                assert "Common" in result.text, path
        assert "Secret" in (await get("alex", "wiki/Secret")).text
        assert "Local" in (await get("alex2", "wiki/Local")).text
        for color in ["yellow", "green", "red", None]:
            fixture(vault, "Common", "public", security_level=color)
            await check("beta")
        fixture(vault, "Secret", "alpha", owner_user_id="alex", status="withdrawn")
        await get("alex", "wiki/Secret", 404)
        for path, method in [
            ("/api/v1/admin/knowledge-publication", "GET"),
            ("/api/v1/admin/knowledge-publication/approve", "POST"),
        ]:
            result = await client.request(
                method, path, headers={"X-Test-Reader": "alex"}
            )
            assert result.status_code in (404, 405), (path, result.status_code)
        print(
            "PASS no login, agreement, 3 concurrent identities, cross-owner denial, links, search, matrix, lifecycle, 4 labels, retired endpoints"
        )
    assert wiki.reader.get() is None
    token = wiki.reader.set(wiki.Reader("alpha", "alex"))
    try:
        keys = q.knowledge.document_index()
        rows = await q.knowledge_policy.filter_database_live_documents(
            list(keys.values()), vault
        )
        hits = [
            {
                "path": item["path"],
                "version": hashlib.sha256(
                    (vault / item["path"]).read_bytes()
                ).hexdigest(),
                "snippet": "Demo",
            }
            for item in rows
        ]
        allowed = await q.knowledge_policy.filter_database_live_documents(hits, vault)
        assert {item["path"] for item in allowed} == {
            "wiki/Common.md",
            "wiki/Neutral.md",
        }
        print("PASS model search rechecks versions and respects noexport")
    finally:
        wiki.reader.reset(token)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        asyncio.run(scenario(Path(root)))
