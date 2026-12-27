"""Request-scoped Wiki access for the mounted, pre-provisioned knowledge service.

The identity provider, SQL projection checks and private note store stay in the
platform image. This adapter owns Wiki selection and never writes to the vault.
"""

import hashlib
import re
from collections import defaultdict
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import PurePosixPath

from fastapi import HTTPException
from fastapi.responses import JSONResponse


@dataclass(frozen=True)
class Reader:
    tenant: str
    user: str
    grants: frozenset[str] = frozenset()


reader = ContextVar("wiki_reader", default=None)


def identity(payload):
    tenant = str(payload.get("tenant_key") or "").strip()
    user = str(payload.get("user_id") or payload.get("sub") or "").strip()
    if not tenant or tenant == "public" or not user:
        raise HTTPException(403, "Wiki identity required")
    categories = payload.get("visible_categories")
    grants = categories if isinstance(categories, (set, frozenset, list, tuple)) else ()
    return Reader(tenant, user, frozenset(x for x in grants if isinstance(x, str)))


def audience(item):
    actor = reader.get()
    if not actor:
        return False
    owner = str(item.get("owner_tenant") or "").strip()
    account = str(item.get("owner_user_id") or "").strip()
    if owner == "public":
        if account:
            return False
    elif not owner or owner != actor.tenant or (account and account != actor.user):
        return False
    # Independent subscriptions, where explicitly declared, are not inferred
    # from the old classification field or an untrusted request parameter.
    grant = str(item.get("entitlement_key") or "").strip()
    if grant:
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,127}", grant) or ".." in grant:
            return False
        return grant in actor.grants or item.get("pack_id") in actor.grants
    return True


def may_quote(item):
    actions = item.get("effective_actions")
    return not (
        item.get("noexport") is True
        or item.get("enforced_export_allowed") is False
        or item.get("enforced_external_publish_allowed") is False
        or item.get("model_allowed") is False
        or isinstance(actions, dict)
        and any(
            actions.get(k) is False
            for k in ("export", "external_publish", "agent_call")
        )
    )


def resolve(relative, documents, scopes, *, for_model=False):
    # Scopes requested by a caller cannot increase a verified reader's grants.
    def visible(item):
        return item and audience(item) and (not for_model or may_quote(item))

    item = documents.get(relative)
    if visible(item):
        return dict(item)
    summaries = [
        value
        for value in documents.values()
        if value.get("summary_of") == relative
        and value.get("disclosure_granularity") == "summary"
        and visible(value)
    ]
    return dict(summaries[0]) if len(summaries) == 1 else None


def safe_file(vault, relative):
    path = PurePosixPath(relative)
    if (
        not relative.startswith("wiki/")
        or path.suffix != ".md"
        or str(path) != relative
        or "\\" in relative
        or any(p.startswith(".") for p in path.parts)
    ):
        return False
    try:
        candidate = vault / relative
        return (
            candidate.is_file() and (vault.resolve() / relative) == candidate.resolve()
        )
    except (OSError, RuntimeError, ValueError):
        return False


class WikiEntry(dict):
    """Only entries built by this adapter use its live-file checks."""

    receipt = None


def inspect_entry(catalog, vault, base, *, recheck=False):
    relative = str(base.get("path") or "")
    if reader.get() is None or not safe_file(vault, relative):
        return None
    data = catalog._live_frontmatter(vault, relative)
    if (
        not isinstance(data, dict)
        or not data
        or data is catalog._UNREADABLE_FRONTMATTER
    ):
        return None
    if str(data.get("classification_status") or "").strip().lower() != "approved":
        return None
    state = str(data.get("status") or base.get("status") or "active").strip().lower()
    if state in catalog.BLOCKED_LIFECYCLE_STATES or state in {
        "draft",
        "pending",
        "unpublished",
        "revoked",
        "rejected",
        "quarantined",
    }:
        return None
    owner = str(data.get("owner_tenant") or "").strip()
    user = str(
        data.get("owner_user_id") or data.get("owner_user") or data.get("user_id") or ""
    ).strip()
    entitlement = str(data.get("entitlement_key") or "").strip()
    visibility = str(data.get("visibility") or "").strip().casefold()
    personal = data.get("private") is True or visibility in {
        "private",
        "personal",
        "user",
    }
    if (
        not owner
        or (personal and not user)
        or (
            owner == "public"
            and (user or visibility in {"tenant", "internal", "restricted"})
        )
    ):
        return None
    for key, value in (
        ("owner_tenant", owner),
        ("owner_user_id", user),
        ("entitlement_key", entitlement),
        ("publication_policy", str(data.get("publication_policy") or "")),
        (
            "contribution_projection_id",
            str(data.get("contribution_projection_id") or ""),
        ),
    ):
        if (recheck or base.get(key)) and str(base.get(key) or "").strip() != value:
            return None
    projection = str(data.get("contribution_projection_id") or "").strip()
    generated = bool(projection or data.get("projection_operation_id"))
    if data.get("projection_operation_id") and not projection:
        return None
    if not catalog._assertion_admitted(data, require_confidence=generated):
        return None
    if generated and any(
        not str(data.get(key) or "").strip()
        for key in ("type", "claim_status", "evidence_type")
    ):
        return None
    policy = str(data.get("publication_policy") or "")
    if policy == catalog.CONTRIBUTION_PUBLICATION_POLICY and not projection:
        return None
    if data.get("disclosure_granularity") == "summary" and (
        policy != catalog.CONTRIBUTION_PUBLICATION_POLICY
        or data.get("derivation_permitted") is not True
        or not data.get("summary_of")
        or not data.get("publication_audience")
        or not data.get("source_dependencies")
    ):
        return None
    slug = str(data.get("type") or "general")
    if not re.fullmatch(r"[\w-]{1,48}", slug):
        slug = "general"
    scope = "public" if owner == "public" else "personal" if user else "tenant"
    category = f"wiki/{scope}/{slug}"
    if entitlement:
        category = str(
            base.get("pack_id") or f"knowledge/{slug}/entitlement/{entitlement}"
        )
    out = WikiEntry(
        path=relative,
        pack_id=category,
        status=state,
        owner_tenant=owner,
        owner_user_id=user,
        entitlement_key=entitlement,
        classification_status="approved",
        knowledge_id=data.get("knowledge_id")
        or base.get("knowledge_id")
        or "kn-" + hashlib.sha256(relative.encode()).hexdigest()[:20],
        knowledge_level=data.get("knowledge_level")
        or base.get("knowledge_level")
        or "unrated",
        confidence=data.get("confidence", "unknown"),
        publication_policy=policy,
        contribution_projection_id=projection,
        book_publication_authorized=(
            base.get("book_publication_authorized") is True
            and data.get("book_publication_authorized") is True
            and all(
                str(data.get(k) or "").strip()
                for k in ("book_title", "book_author", "book_summary")
            )
        ),
    )
    if not audience(out):
        return None
    for key in (
        "title",
        "type",
        "aliases",
        "freshness",
        "disclosure_granularity",
        "summary_of",
        "publication_audience",
        "source_dependencies",
        "version",
        "conditions",
        "effective_at",
        "source_kind",
        "publication_suitable",
        "effective_actions",
        "enforced_export_allowed",
        "enforced_external_publish_allowed",
        "noexport",
        "model_allowed",
        "book_title",
        "book_author",
        "book_summary",
        "cover_theme",
        "updated_at",
    ):
        if key in data:
            out[key] = data[key]
    for key in (
        "noexport",
        "model_allowed",
        "enforced_export_allowed",
        "enforced_external_publish_allowed",
    ):
        restricted = key == "noexport"
        if base.get(key) is restricted:
            out[key] = restricted
    out["source_count"] = sum(
        len(data[k]) if isinstance(data.get(k), list) else int(bool(data.get(k)))
        for k in ("source_files", "sources", "source_urls")
    )
    if recheck and getattr(base, "receipt", None) is not None:
        # The image's SQL verifier checks this storage field for transaction
        # consistency. It comes only from the database. The file cannot set it.
        out["security_level"] = base.receipt
    return out


def candidates(catalog, vault=None, *, books=False):
    vault = vault or catalog._vault()
    root = vault / "wiki"
    if not reader.get() or not root.is_dir() or root.is_symlink():
        return {}
    manifest = catalog.load_manifest(vault)
    compiled = {
        v["path"]: v
        for v in manifest.get("documents", [])
        if isinstance(v, dict) and v.get("path") and v.get("pack_id")
    }
    result = {}
    for path in sorted(root.rglob("*.md")):
        relative = path.relative_to(vault).as_posix()
        base = compiled.get(relative, {"path": relative})
        if books and base.get("book_publication_authorized") is not True:
            continue
        row = inspect_entry(catalog, vault, base)
        if row and (not books or row["book_publication_authorized"]):
            result[relative] = row
    return result


def bind(items, projections):
    grouped = defaultdict(list)
    for row in projections:
        grouped[row.artifact_ref].append(row)
    actor = reader.get()
    accepted = []
    for source in items:
        if not actor or not audience(source):
            continue
        item = WikiEntry(source)
        item.pop("security_level", None)
        bound = grouped.get(item["path"], [])
        projection = item.get("contribution_projection_id")
        if not projection and not bound:
            accepted.append(item)
            continue
        active = [row for row in bound if row.status == "active"]
        if len(active) != 1 or active[0].projection_id != projection:
            continue
        row = active[0]
        if item["owner_tenant"] == "public":
            # A private contribution cannot become public by editing its header.
            governance = (row.metadata_snapshot or {}).get("governance") or {}
            if (
                governance.get("privacy_decision") != "approve"
                or not governance.get("published_body_hash")
                or governance.get("publication_audience")
                not in ("public", "authenticated")
            ):
                continue
        elif row.tenant_key != actor.tenant or (
            row.user_id and row.user_id != actor.user
        ):
            continue
        item.receipt = row.security_level
        accepted.append(item)
    return accepted


def current_hits(vault, items, accepted):
    """A search snippet omits private metadata. Require a matching live body."""
    result = []
    available = {
        item["path"] for item in accepted if may_quote(item) and audience(item)
    }
    for item in items:
        relative = str(item.get("path") or "")
        if relative not in available or not safe_file(vault, relative):
            continue
        try:
            digest = hashlib.sha256((vault / relative).read_bytes()).hexdigest()
        except OSError:
            continue
        if digest == item.get("version"):
            result.append(item)
    return result


def clean(value):
    if isinstance(value, list):
        return [clean(item) for item in value]
    if not isinstance(value, dict):
        return value
    result = {
        k: clean(v)
        for k, v in value.items()
        if k
        not in {
            "security_level",
            "color",
            "classification_color",
            "color_approval",
            "approved_color",
            "owner_tenant",
            "owner_user_id",
            "entitlement_key",
        }
    }
    if isinstance(result.get("entity_index"), dict):
        result["entity_index"] = {k: v for k, v in result["entity_index"].items() if v}
        if isinstance(result.get("categories"), dict):
            # The matrix is a compatibility index, not an authority. The image
            # filters direct paths, but opaque auxiliary data and nested links
            # may still refer to a different owner's documents.
            public = {
                "version",
                "generated_at",
                "updated_at",
                "categories",
                "entity_index",
            }
            result = {k: v for k, v in result.items() if k in public}
            fields = {
                "path",
                "title",
                "type",
                "status",
                "updated_at",
                "knowledge_level",
            }
            for name, entries in list(result["categories"].items()):
                if isinstance(entries, dict):
                    result["categories"][name] = {
                        key: {
                            k: v
                            for k, v in desc.items()
                            if k in fields and isinstance(v, str)
                        }
                        for key, desc in entries.items()
                        if isinstance(desc, dict)
                    }
    return result


def wiki_books(catalog, documents, vault):
    shelves = {}
    names = {
        row["category"]: row.get("title")
        for row in catalog.load_manifest(vault).get("packs", [])
        if isinstance(row, dict) and row.get("category")
    }
    for row in documents:
        if not row.get("book_publication_authorized") or not audience(row):
            continue
        category = row["pack_id"]
        slug = category.split("/")[-1]
        shelf = shelves.setdefault(
            category,
            {
                "id": category,
                "title": catalog.SHELF_TITLES.get(slug) or names.get(category) or slug,
                "books": [],
            },
        )
        path = row["path"]
        code = "book-" + hashlib.sha256(path.encode()).hexdigest()[:32]
        theme = str(row.get("cover_theme") or slug).lower()
        shelf["books"].append(
            {
                "id": code,
                "knowledge_id": row.get("knowledge_id"),
                "source_path": path,
                "title": row["book_title"],
                "author": row["book_author"],
                "author_source": "editorial",
                "summary": str(row["book_summary"]).strip()[:220],
                "cover_theme": theme
                if re.fullmatch(r"[a-z0-9-]{1,32}", theme)
                else "general",
                "cover_variant": int.from_bytes(
                    hashlib.sha256(code.encode()).digest()[:2], "big"
                )
                % 6,
                "cover_version": 1,
                "knowledge_level": row["knowledge_level"],
                "freshness": row.get("freshness", "unknown"),
                "source_count": row["source_count"],
            }
        )
    return sorted(shelves.values(), key=lambda x: x["title"])


async def projection_rows(paths):
    # Never enumerate contributors globally. Look up only material already
    # selected for this request, including bindings removed from a live file.
    from backend.db import SessionLocal
    from backend.models.knowledge_contribution import KnowledgeContributionProjection
    from sqlalchemy import select

    async with SessionLocal() as db:
        query = select(KnowledgeContributionProjection).where(
            KnowledgeContributionProjection.artifact_ref.in_(paths)
        )
        return list((await db.scalars(query)).all())


def configure(catalog, knowledge, policy, subscriptions):
    """Wire only the dedicated service. Other platform images are untouched."""
    if getattr(knowledge, "_qd_wiki_access", False):
        return
    old_barrier = catalog._apply_file_read_barrier
    old_shelves = subscriptions.bookshelf_catalog
    verify_capability = policy.verify_capability

    def read_receipt(token):
        claims = verify_capability(token)
        reader.set(identity(claims))
        return claims

    def file_barrier(vault, item):
        if isinstance(item, WikiEntry):
            return inspect_entry(catalog, vault, item, recheck=True)
        # The platform's background publication and non-Wiki stores retain
        # their own contracts. They cannot create a reader's WikiEntry.
        return old_barrier(vault, item)

    def wiki_barrier(vault, item):
        if not isinstance(item, dict):
            return None
        return inspect_entry(catalog, vault, item, recheck=True)

    async def live(items, vault=None):
        if not items or not reader.get():
            return []
        vault = vault or catalog._vault()
        try:
            receipts = await projection_rows([item["path"] for item in items])
            checked = bind(items, receipts)
        except Exception as exc:
            raise HTTPException(503, "Wiki ownership check unavailable") from exc
        # Keep the original active binding, withdrawal, consent epoch, source
        # dependency, published body and independent summary receipt checks.
        rows = await catalog.filter_database_live_documents(checked, vault)
        valid = {item["path"] for item in checked}
        return [
            {k: v for k, v in row.items() if k != "security_level"}
            for row in rows
            if row.get("path") in valid and audience(row)
        ]

    async def model_live(items, vault=None):
        if not items or not reader.get():
            return []
        vault = vault or catalog._vault()
        if all(item.get("owner_tenant") for item in items):
            return await live(items, vault)
        # The platform returns projected lexical hits on two later passes.
        # Neither their path nor their score grants access to the source.
        index = await catalog.run_knowledge_read(candidates, catalog, vault)
        paths = {item.get("path") for item in items}
        accepted = await live([doc for p, doc in index.items() if p in paths], vault)
        return await catalog.run_knowledge_read(current_hits, vault, items, accepted)

    def shelves(tenant_key, vault=None, visible_categories=frozenset(), documents=None):
        vault = vault or catalog._vault()
        if not reader.get() or reader.get().tenant != tenant_key:
            return []
        # Serial publications are a separate store. Never let the legacy
        # bookshelf reader fetch additional raw Wiki rows.
        return wiki_books(catalog, documents or [], vault) + old_shelves(
            tenant_key, vault, visible_categories, documents=[]
        )

    # Names imported by the platform endpoints are bound before the routers
    # are mounted. Replace these specific bindings only, once per process.
    knowledge.document_index = lambda vault=None: candidates(catalog, vault)
    knowledge._apply_file_read_barrier = wiki_barrier
    catalog._apply_file_read_barrier = file_barrier
    knowledge.resolve_authorized_version = policy.resolve_authorized_version = resolve
    knowledge.filter_database_live_documents = live
    policy.filter_database_live_documents = model_live
    subscriptions.filter_database_live_documents = live
    subscriptions.bookshelf_document_index = lambda vault=None: candidates(
        catalog, vault, books=True
    )
    subscriptions.bookshelf_catalog = shelves
    policy.verify_capability = read_receipt
    knowledge._qd_wiki_access = True


def wiki_directory(documents, catalog):
    groups = {}
    for item in documents:
        if not audience(item) or item.get("entitlement_key"):
            continue
        group = item["pack_id"]
        public = item["owner_tenant"] == "public"
        slug = group.split("/")[-1]
        label = catalog.SHELF_TITLES.get(slug) or {
            "entity": "地点与实体",
            "topic": "专题",
            "concept": "概念",
            "general": "资料",
        }.get(slug, slug)
        row = groups.setdefault(
            group,
            {
                "category": group,
                "title": label,
                "access_state": "available" if public else "private",
                "subscription_state": "public_available" if public else "private",
                "source": "public" if public else "tenant_private",
                "doc_count": 0,
                "source_count": 0,
                "open": public,
                "in_wallet": False,
            },
        )
        row["doc_count"] += 1
        row["source_count"] += int(item.get("source_count") or 0)
    return [groups[key] for key in sorted(groups)]


def directory_status(rows, public, catalog):
    subset = [row for row in rows if row["open"] == public]
    count = sum(row["doc_count"] for row in subset)
    result = {
        "categories": [row["category"] for row in subset],
        "category_count": len(subset),
        "document_count": count,
    }
    if public:
        docs = catalog.BASE_PUBLIC_KNOWLEDGE_MINIMUM_DOCUMENTS
        groups = catalog.BASE_PUBLIC_KNOWLEDGE_MINIMUM_CATEGORIES
        result.update(
            minimum_document_count=docs,
            minimum_category_count=groups,
            status="ready" if count >= docs and len(subset) >= groups else "building",
        )
    return result


def configure_directory(catalog, knowledge, service, policy):
    """Give the separate subscription plan only its own products.

    Authenticated Wiki counts are computed per request, never copied from a
    shared projection or from the historical per-colour readiness functions.
    The serial publication and paid pack policy storage retain their contract.
    """
    source = service.compute_catalog

    def products(vault=None):
        vault = vault or knowledge._vault()
        manifest = catalog.load_manifest(vault)
        other = {
            row.get("pack_id")
            for row in manifest.get("documents", [])
            if isinstance(row, dict)
            and row.get("path")
            and not str(row.get("path")).startswith("wiki/")
        }
        return [
            item
            for item in source()
            if item.get("path_prefix") == "publication:"
            or item.get("entitlement_key")
            or item.get("category") in other
        ]

    service.compute_catalog = policy.compute_catalog = products
    # Both native handlers below are replaced at the HTTP boundary. The
    # membership and billing logic still uses the original platform code.
    service.base_knowledge_status = lambda vault=None: {}
    service.tenant_private_knowledge_status = lambda tenant_key, vault=None: {}
    service.pending_review_count = lambda vault=None: 0


async def directory_snapshot(knowledge, catalog, *, access, membership):
    vault = knowledge._vault()
    index = await catalog.run_knowledge_read(knowledge.document_index, vault)
    accepted = await knowledge.filter_database_live_documents(
        list(index.values()), vault
    )
    rows = wiki_directory(accepted, catalog)
    data = dict(membership)
    data.pop("pending_review_count", None)
    if not access:
        data["catalog"] = list(data.get("catalog", [])) + rows
        return data
    if "yellow_entitlements" in data:
        data["entitlements"] = data.pop("yellow_entitlements")
    data["base_knowledge"] = directory_status(rows, True, catalog)
    data["tenant_private_knowledge"] = directory_status(rows, False, catalog)
    data["effective_categories"] = sorted(
        set(data.get("effective_categories", [])) | {row["category"] for row in rows}
    )
    data["effective_knowledge"] = list(data.get("effective_knowledge", [])) + [
        {
            "category": row["category"],
            "title": row["title"],
            "source": row["source"],
            "document_count": row["doc_count"],
        }
        for row in rows
    ]
    return data


class WikiResponse(JSONResponse):
    def render(self, content):
        return super().render(clean(content))
