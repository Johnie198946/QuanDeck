"""All records, readers and projection rows in this suite are synthetic."""

import asyncio
import hashlib
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from online.ops import wiki_access as wiki


class WikiAccess(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vault = Path(tmp.name)
        (self.vault / "wiki").mkdir()
        self.actor = wiki.identity({"tenant_key": "redwood", "sub": "alex"})
        token = wiki.reader.set(self.actor)
        self.addCleanup(wiki.reader.reset, token)
        self.headers = {}
        self.manifest = {"documents": []}

        async def disk(function, *args):
            return await asyncio.to_thread(function, *args)

        async def verify_db(items, vault):
            return [
                doc
                for item in items
                if (doc := self.catalog._apply_file_read_barrier(vault, item))
            ]

        self.catalog = SimpleNamespace(
            _vault=lambda: self.vault,
            load_manifest=lambda vault: self.manifest,
            _live_frontmatter=lambda vault, key: self.headers.get(key),
            _assertion_admitted=lambda d, **kw: d.get("claim_status") != "unknown",
            _UNREADABLE_FRONTMATTER=object(),
            CONTRIBUTION_PUBLICATION_POLICY="governed",
            BLOCKED_LIFECYCLE_STATES={"withdrawn", "superseded"},
            SHELF_TITLES={},
            run_knowledge_read=disk,
            _apply_file_read_barrier=lambda vault, item: "non-wiki",
            filter_database_live_documents=verify_db,
        )
        self.knowledge = SimpleNamespace()
        self.policy = SimpleNamespace(
            verify_capability=lambda token: {"user_id": "mock", "tenant_key": "demo"}
        )
        self.books = SimpleNamespace(bookshelf_catalog=lambda *a, **kw: [])
        wiki.configure(self.catalog, self.knowledge, self.policy, self.books)

    def article(self, slug="sample", owner="public", **labels):
        relative = f"wiki/{slug}.md"
        (self.vault / relative).write_text("synthetic content", encoding="utf8")
        self.headers[relative] = {
            "owner_tenant": owner,
            "classification_status": "approved",
            **labels,
        }
        return relative

    def test_identity_required_even_for_public(self):
        self.article()
        for payload in (
            {},
            {"tenant_key": "t"},
            {"user_id": "x"},
            {"tenant_key": "public", "user_id": "x"},
        ):
            with self.assertRaises(HTTPException):
                wiki.identity(payload)
        wiki.reader.set(None)
        self.assertEqual({}, self.knowledge.document_index())
        self.assertIsNone(wiki.resolve("x", {"x": {"owner_tenant": "public"}}, None))

    def test_classification_is_irrelevant_for_both_scopes(self):
        for legacy in ("green", "red", "yellow", "invented", None):
            with self.subTest(legacy=legacy):
                self.article("open", security_level=legacy)
                self.article(
                    "my", "redwood", owner_user_id="alex", security_level=legacy
                )
                self.article(
                    "their", "redwood", owner_user_id="bob", security_level=legacy
                )
                self.article("foreign", "maple", security_level=legacy)
                self.article("unowned", "", security_level=legacy)
                items = self.knowledge.document_index()
                self.assertEqual(set(items), {"wiki/open.md", "wiki/my.md"})
                self.assertTrue(
                    all("security_level" not in item for item in items.values())
                )
                self.assertIsNone(wiki.resolve("wiki/foreign.md", items, {"*"}))
        for data in self.headers.values():
            data.pop("security_level")
        self.assertEqual(
            set(self.knowledge.document_index()), {"wiki/open.md", "wiki/my.md"}
        )

    def test_approval_owner_changes_and_files(self):
        for i, labels in enumerate(
            (
                {"classification_status": "rejected"},
                {"status": "revoked"},
                {"claim_status": "unknown"},
                {"status": "withdrawn"},
                {"owner_user_id": "alex"},
                {"visibility": "private"},
                {"publication_policy": "governed"},
                {"projection_operation_id": "missing"},
            )
        ):
            self.article(str(i), **labels)
        (self.vault / "wiki/link.md").symlink_to(self.vault / "wiki/0.md")
        for rel in (
            "wiki/link.md",
            "wiki/../wiki/0.md",
            "wiki//0.md",
            "../wiki/0.md",
            "wiki/.env",
            "wiki/./0.md",
        ):
            self.assertFalse(wiki.safe_file(self.vault, rel))
        self.assertEqual({}, self.knowledge.document_index())
        key = self.article()
        item = self.knowledge.document_index()[key]
        self.headers[key]["owner_tenant"] = "redwood"
        self.assertIsNone(self.knowledge._apply_file_read_barrier(self.vault, item))
        self.assertEqual(
            self.catalog._apply_file_read_barrier(self.vault, {}), "non-wiki"
        )

    def test_independent_grants_export_and_summary(self):
        key = self.article("open", entitlement_key="desk.pro")
        self.article("malformed", entitlement_key="x..y")
        self.assertNotIn(key, self.knowledge.document_index())
        wiki.reader.set(wiki.Reader("redwood", "alex", frozenset(["desk.pro", "x..y"])))
        self.assertEqual(set(self.knowledge.document_index()), {key})
        for flags in (
            {"noexport": True},
            {"model_allowed": False},
            {"effective_actions": {"export": False}},
            {"enforced_external_publish_allowed": False},
        ):
            doc = {"owner_tenant": "redwood", "path": "a", **flags}
            self.assertIsNotNone(wiki.resolve("a", {"a": doc}, None))
            self.assertIsNone(wiki.resolve("a", {"a": doc}, None, for_model=True))
            summary = {
                "path": "b",
                "owner_tenant": "public",
                "disclosure_granularity": "summary",
                "summary_of": "a",
            }
            self.assertEqual(
                "b",
                wiki.resolve("a", {"a": doc, "b": summary}, None, for_model=True)[
                    "path"
                ],
            )
            self.assertIsNone(
                wiki.resolve(
                    "a",
                    {"a": doc, "b": summary, "c": dict(summary, path="c")},
                    None,
                    for_model=True,
                )
            )

    def test_contribution_cannot_change_owner_or_drop_projection(self):
        item = {
            "path": "wiki/a.md",
            "owner_tenant": "redwood",
            "contribution_projection_id": "doc1",
        }
        row = SimpleNamespace(
            tenant_key="redwood",
            user_id="alex",
            artifact_ref=item["path"],
            status="active",
            projection_id="doc1",
            security_level="yellow",
            metadata_snapshot={},
        )
        self.assertTrue(wiki.bind([item], [row]))
        self.assertFalse(wiki.bind([item], [row, row]))
        self.assertFalse(wiki.bind([dict(item, contribution_projection_id="")], [row]))
        self.assertFalse(wiki.bind([dict(item, owner_tenant="public")], [row]))
        for key, value in (
            ("status", "withdrawn"),
            ("tenant_key", "maple"),
            ("user_id", "bob"),
            ("projection_id", "doc2"),
        ):
            with patch.object(row, key, value):
                self.assertFalse(wiki.bind([item], [row]))
        self.assertFalse(wiki.bind([item], []))

    async def test_worker_context_and_model_hit_recheck(self):
        path = self.article("private", "redwood", owner_user_id="alex")
        self.article("common")

        async def inventory(actor):
            token = wiki.reader.set(actor)
            try:
                return set(await asyncio.to_thread(self.knowledge.document_index))
            finally:
                wiki.reader.reset(token)

        scopes = await asyncio.gather(
            *[
                inventory(a)
                for a in (
                    None,
                    self.actor,
                    wiki.Reader("redwood", "sam"),
                    wiki.Reader("maple", "alex"),
                )
            ]
        )
        self.assertEqual(
            scopes,
            [set(), {path, "wiki/common.md"}, {"wiki/common.md"}, {"wiki/common.md"}],
        )
        hit = {
            "path": path,
            "version": hashlib.sha256((self.vault / path).read_bytes()).hexdigest(),
            "snippet": "content",
        }
        live = self.policy.filter_database_live_documents
        with patch.object(wiki, "projection_rows", AsyncMock(return_value=[])):
            self.assertEqual(await live([hit]), [hit])
            self.assertEqual(await live([dict(hit, version="old")]), [])
            self.headers[path]["noexport"] = True
            self.assertEqual(await live([hit]), [])
            self.assertIn(path, self.knowledge.document_index())
            self.headers[path]["status"] = "withdrawn"
            self.assertEqual(await live([hit]), [])
        with patch.object(wiki, "projection_rows", AsyncMock(side_effect=OSError)):
            with self.assertRaises(HTTPException) as err:
                await self.knowledge.filter_database_live_documents(
                    list(self.knowledge.document_index().values())
                )
            self.assertEqual(err.exception.status_code, 503)

    def test_shelves_require_explicit_publication(self):
        path = self.article(
            book_publication_authorized=True,
            book_title="Sample",
            book_author="Team",
            book_summary="Text",
        )
        self.assertFalse(self.books.bookshelf_document_index())
        self.manifest["documents"] = [
            {"path": path, "pack_id": "wiki/art", "book_publication_authorized": True}
        ]
        docs = list(self.books.bookshelf_document_index().values())
        self.assertEqual(
            self.books.bookshelf_catalog("redwood", documents=docs)[0]["books"][0][
                "title"
            ],
            "Sample",
        )
        self.assertFalse(self.books.bookshelf_catalog("other", documents=docs))
        self.headers[path]["book_publication_authorized"] = False
        self.assertFalse(self.books.bookshelf_document_index())

    def test_response_hides_legacy_labels_and_owners(self):
        self.assertEqual(
            wiki.clean(
                {
                    "entity_index": {"other": [], "public": ["wiki/a.md"]},
                    "rows": [
                        {
                            "color": "red",
                            "security_level": "red",
                            "title": "Demo",
                            "owner_tenant": "redwood",
                            "owner_user_id": "alex",
                        }
                    ],
                }
            ),
            {"entity_index": {"public": ["wiki/a.md"]}, "rows": [{"title": "Demo"}]},
        )
