# Local runtime protocol

Runtime always executes the selected tool locally. No remote QuanDeck server and no model keys are stored in connection records. Tool login/configuration remains owned by its CLI.

## Execution settings

| Scope | Source of execution settings |
|---|---|
| Codex | Inherit source settings. Only a missing model in the complete catalog and an authenticated stock ChatGPT connection with one visible default can trigger `codex-account-default`. Record both model IDs and any compatible default reasoning effort required by the replacement. An incompatible native effort, ambiguous catalog or failed verification stops submission. Never replay an admitted turn. |
| Claude Code, Hermes and WorkBuddy | Inherit the source model and reasoning settings. Use the selected connection and its supported permission workflow. |
| DSH | Read the SDK default or a source profile the user explicitly chose. Forward the required SDK fields unchanged. |
| User requests | Supply the user text, scoped context, requested format and optional browser guidance. The source handles tool calls and approval requests. Project tasks keep the chosen workspace and configured approval mode. Automatic connection failover requires an enabled policy and a confirmed pre-start failure. |
| Unattended analysis | Preserve isolated read-only sessions and existing tool restrictions for background classification, summaries and connectivity checks. Model selection follows the same source rules. |

## Supported transports

| Tool | Transport | Authoritative receipt | Resume | Human interaction |
|---|---|---|---|---|
| DeepSeek Harness rc.2 | `dsh sdk`, JSON-RPC over stdio | `session/prompt.messageId` | Same live process only; no closed-process recovery | Source audit events only; no external approval/question responses |
| DeepSeek Harness compatible SDK | `dsh sdk`, JSON-RPC over stdio | `session/prompt.messageId` | `session/resume` when verified | `approval/request` / `user-question/ask` when verified |
| Codex | `codex app-server --stdio`, JSON-RPC | `turn/start` response and actual `thread.id` | `thread/resume` | App Server approval / requestUserInput |
| Claude Code | Official `@anthropic-ai/claude-agent-sdk` 0.3.325 with the selected CLI | `--replay-user-messages` exact UUID acknowledgement, or result's matching `user_message_uuid` | SDK `resume` | `canUseTool`, including AskUserQuestion |

DSH rc.2 keeps its source session identity and permits follow-up prompts only while the same SDK process remains alive. Shutdown waits for source storage flush; a closed or recovered rc.2 record cannot be resumed or replayed into a new process. Unsupported permissions are reported as source audit events, never as actionable approvals. Usage includes reported cache tokens and unknown counts remain unknown.

Source-owned permission IDs are never synthesized away. Codex permissions present its exact available decisions: once, session, proposed command rule, or proposed network rule when supported. Choices are validated against the pending source request and forwarded unchanged; QuanDeck never creates an automatic-grant table. Other adapters retain their verified single-operation contract. Session grants are not claimed to apply to new task threads. The detailed operation shown for DSH is joined from its actual `tool/call` by `callId`; the approval request itself only carries tool name / call ID / optional reason. If the source does not report a command, no command is invented.

Connections preserve absolute CLI path, optional Node path, and project directory. New DSH connections inherit the SDK profile's default selection: before each process start QuanDeck runs `dsh sdk --dump-config` and extracts only the unique active `@deepseek-ai/dsh-agent-default-model` plugin's provider, model, and optional reasoning effort. The official SDK requires those fields in `initialize`; users do not enter them in QuanDeck. The test result includes a read-only `sourceModel` with the exact provider/model used by the successful handshake. This receipt is not a connection override and is never stored in the backend connection record. Defaults are not pinned, so subsequent runs read changes made to the DSH SDK configuration. Legacy model fields are ignored. A change from a recorded provider requires retesting the connection.

The official dump composes bundle, profile, then home patches and leaves `!!js` expressions unevaluated. QuanDeck does not evaluate expressions, select the first available model, or copy credentials. Missing, ambiguous, disabled, or dynamic default selections direct the user back to DSH configuration. Dump output and command/parser diagnostics are never included in errors or persisted. DSH uses the `sdk` profile: settings confined to `web` or `desktop` are not automatically SDK settings. The shared `$DSH_HOME/cordis.patch.yml` is applied after profile settings. The `/v1/connections/test` handshake alone establishes only SDK initialization. The UI then calls `/v1/connections/probe` and requires a successful isolated model reply before showing connected.

Verified npm `.cmd` wrappers are resolved to the official JS entry and executed without a shell; explicit Node paths work outside GUI PATH. Unknown wrappers are not allowed to carry task arguments.

## Interactive relay

The macOS detector compares the first command-line program with compatible executables in signed OpenAI app bundles. An explicit path wins. The optional system proxy feature applies only to the selected connection. The CLI starts the App Server over stdio. Metadata checks can retry once within 12 seconds. A prepared travel thread verifies the model when claimed.

Direct note questions use a dedicated binding and pass the original text without context or a response template. Structured actions retain their display contract. Agent questions are correlated with the source turn and answered on a one-shot port in the originating window. They never grant tool permissions. The source's own approval requests stay separate. Background analysis keeps its isolation.

An explicit desktop Codex approval choice applies on both thread start and resume for user-directed notes, project chats and task relays. The driver checks the provider receipt before sending the turn. An untouched relay keeps native defaults. The idle travel process opens a fresh, verified thread at claim time for an explicit setting. Live provider questions and approvals always require an individual response.

A small pool can hold three idle, completed Codex conversations for 90 seconds each. A live client is reused only for the same binding, connection, account digest, program and configuration state, approval mode and file/tool scope. No running turn or pending approval may enter the pool. Cancellation, deletion and shutdown release owned resources.

User-directed notes can use Hermes and Antigravity ACP, the WorkBuddy streaming CLI, or the DSH SDK. The desktop checks the configured connection explicitly. This does not grant a new provider access to autonomous system analysis. A personal travel or intent hint carries no draft. It can start a single disposable connection for up to 45 seconds. Only a submitted request can claim it and send a turn. A failed initialization joined by a request is surfaced once without resending.

`native-conversations.mjs` keeps at most two completed, idle ACP conversations for 90 seconds. It checks the exact binding, source session, registered connection, working directory and program/configuration metadata. Temporary credentials are never read. A Hermes credential-pool timestamp change alone does not indicate a different account. Cancellation, removal, or shutdown closes the owned clients. Only current public text is previewed. Source approvals and final receipts remain authoritative. Task startup can claim the process from its own ACP or DSH check if the working directory is unchanged. Concurrent and manual checks only share the report.

## Driver

Antigravity can end a turn with a standalone “Individual quota reached” subscription notice. The connection probe, chat driver and system assistance treat the complete notice as a quota failure. A quotation, a partial stream or a normal answer discussing quotas is not a failure. Formal tasks keep the incident as a missing result and exclude that executor from reassignment within the same task group only.

`createRuntimeDriver({getConnection,commandInvocation,initialRuns,saveRuns,onPersistenceError})` exposes:

- `run(input)` returns only after source acknowledgement. Concurrent same-dispatch submissions await one admission. `acceptance` distinguishes `acknowledged`, `unknown`, and `rejected`.
- `subscribe(listener)` emits ordered public messages, final per-turn reply, source progress/usage, child task events, source permission requests, and public tool logs.
- `control(runId, action, payload)` supports `reply`, `stop`, `resume`, `cancel`, `archive`. A finished model turn waits for the user; it does not complete the product task. Explicit archive closes the run.
- `listRuns()`, `read(runId)`, `recover(record)` and `flush()` support durable Electron storage. Recovery never replays a prompt. Storage failure stops active source processes, preserves in-memory records, and invokes `onPersistenceError`.
- `scan(connectionId)` reads only the configured project directory, recent seven days. It does not start a model turn.
- `adopt(input)` imports an exact observed source session and its public history in a paused state. Continuing from the source window is the first operation that resumes a model.

Source execution opens in an independent native window, separate from the conclusion panel. Child source windows show the corresponding child ID and public output, and are read-only. Continue a child through its parent session; no nonexistent child resume API is fabricated.

## Managed collaboration in v0.6.1

`RuntimeSource` claims a domain Run before calling the provider. `runtime.runId` is the provider driver ID; `runtime.collaboration.runId` is the ledger Run ID. The immutable context package contains the exact dispatched prompt, hash, estimated input size, requirements revision and claim epoch. Dispatch creates a fresh source session. Resume keeps its source identity and is rejected when requirements/claim ownership have changed. Unknown admission stays blocked for reconciliation, with no automatic resend. Restart pauses records without replaying prompts.

Ordinary replies, archived sessions, provider `done`, and child-agent completion never accept a managed task. `startDiscussion` creates a separate planning task; `startReview` creates a separate review task and pins the full current candidate, rejecting oversized review input instead of silently truncating it. Review opinions are candidates; only the human review command accepts work. A replaced or returned review target makes a later review submission stale.

Current CLI transports use the strict `quandeck.runtime.v1` fallback channel in `src/data/runtimeSubmission.ts`: one complete assistant message must consist of `<quandeck-submission>{JSON}</quandeck-submission>`. Its allowed top-level fields are `schemaVersion`, `idempotencyKey`, `binding`, `kind`, and `payload`. Binding includes project/task/work-item, managed run, context package, input task version, specification revision and claim epoch. Identity is checked against the trusted connection record; the model cannot grant itself authority by changing JSON. The four kinds are `result`, `checkpoint`, `plan_proposal`, and `blocker`; payload fields and data sizes are checked before domain validation. Quoted examples, arbitrary prose, unknown fields, source IDs absent from the pinned package, stale claims and authority fields are rejected. Original replies and per-message submission receipts remain visible. Successful repeated keys reuse the first receipt; changed payloads conflict.

This implemented runtime contract is deliberately named separately from the broader design document's target `1.0` schema. It does not claim to provide a general MCP submission endpoint, arbitrary source retrieval, or support for every target-schema field. Research citations can be included in candidate prose for the human reviewer; authoritative source IDs are only the versions already in the fixed context package.

QuanDeck does not set or enforce token budgets for business runs, background analysis, review, context packing, or evidence paging. Source Agent limits and quota errors remain authoritative. Legacy stored budget fields are ignored, including when a paused run is resumed. Missing usage remains unknown, not zero; source-reported tokens continue to be recorded. External CLI tool/file isolation remains **unverified**; prompts and permission callbacks do not establish a hard sandbox. Context token counts are estimates, not provider usage.

## Discovery and limits

### Independent system AI

`RuntimeDriver.assist` performs intake classification and project summaries without creating business tasks, Runtime runs, journal sessions or business execution statistics. `src/data/intelligenceRuntime.ts` persists the original intake first and returns immediately; the provider operates in the background. The only automatically selected provider is the **first record in the user's saved Agent configuration list**. Default/star order does not influence selection and an unavailable first record never falls through to another one. A new project can use that configured provider without binding the old project's working directory.

Every system request gets a new isolated temporary directory and fresh source session. No credential is copied and no source conversation is resumed. Codex uses the existing login with explicit feature overrides, ephemeral threads, empty environments/capability roots, read-only/no-network sandbox, disabled project instructions, and disabled configured MCP servers. The effective sandbox, empty inherited instruction sources and MCP inventory must be confirmed before `turn/start`; unsupported versions fail without a model request. Any observed tool call or approval request aborts the analysis. The actual capability label is `read-only-isolated`, not a claim that every external CLI version is an absolute tool-free sandbox. Claude uses its installed official SDK with `tools: []`, strict empty MCP configuration, no filesystem settings/skills/plugins, no persisted session and denied tool requests. DSH uses the separately verified invocation patch described below, with the capability label `isolated-no-tool-plugins`; this is not an OS network sandbox.

The `quandeck.ai.classify.v1` and `quandeck.ai.summary.v1` JSON envelopes bind project, immutable input job, input ID and source-event watermark. Domain validators separately validate task/date precision, facts, completed status, duplicates and suggestion creation authority. A model result cannot choose the project, complete tasks, or turn summary suggestions into accepted tasks.

Summary changes debounce for five seconds and run once per project. Source progress and accounting receipts do not form a model-call feedback loop. An old result is retained as history and queues a fresh bounded input; it does not replace the current summary. Failed/restarted jobs preserve original input and unknown usage receipts; explicit retry is required. System requests have transport deadlines and keep source-reported usage separate from estimates; QuanDeck sends no output-token or monetary budget override. Shutdown stops scheduling and aborts source requests before storage closes.

The non-inference `probeCodexSystemConnection` verifies the same admission checks without ever calling `turn/start`. This implementation was checked against the installed Codex CLI 0.161.0; the local evidence artifact is `output/codex-system-capability-check.json`. Automated tests use fixture peers/mocked SDKs, not paid user-provider inference. A separate synthetic production-schema integration attempt on 2026-11-16 timed out after 90 seconds: source logs showed sampling-stream timeouts and no schema-validation rejection; usage remained unknown. It did not validate end-to-end schema acceptance, and the summary request was not sent. Evidence: `output/codex-system-live-check.json`.

Codex discovery uses official thread/list and thread/read. Claude uses official listSessions and getSessionMessages, with worktree expansion disabled; only messages with a final stop reason become captured replies. DSH observes official default `$DSH_HOME/sessions` (optional configured `sessionRoot`) using bounded v2/v3/v4 public log summaries, including Zstd frames. Unknown versions, oversized files, and broken compressed tails are reported as not read. It never reconstructs/resumes a session by editing its log. Disk logs cannot prove an external DSH process is still running; stop that source before resuming it in QuanDeck. Actual runtime SDK events provide live status for QuanDeck-owned runs.

WorkBuddy runs managed tasks through its CLI with streamed input and result receipts. Follow-ups resume the source session. Older macOS desktop distributions without the CLI still support manual discussions. Interactive sign-in stays with the vendor. Cursor and OpenCode support manual discussions.

## Verification

`node --test scripts/runtime/*.test.mjs scripts/agent-bridge.test.mjs`

Protocol peers under fixtures are test-only and excluded from desktop packaging. Claude tests run the unmodified official SDK against a controlled protocol peer. The real installed Codex CLI completed fixed-text responses over the same session, with pause/resume and source-reported token counts; evidence is `output/native-runtime/codex-live.json` (network retry recorded). DSH and Claude account-backed model execution require target-machine verification; this machine has no installed DSH/Claude CLI account.

## Official sources

- https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.0-rc.2/packages/core/agent-default-model/src/index.ts
- https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.0-rc.2/apps/cli/src/dump-config.ts
- https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.0-rc.2/packages/boot/app-boot/tests/config-dump.spec.ts
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/protocol/src/types.ts
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/server/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/base/cordis.patch.yml
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-persistence-jsonl/README.md
- Codex protocol verified from installed CLI `app-server generate-json-schema`.
- https://code.claude.com/docs/en/cli-reference
- https://code.claude.com/docs/en/agent-sdk/user-input
- https://github.com/anthropics/claude-agent-sdk-typescript

## Background connectivity and native source opening

`POST /v1/connections/test` validates the program and protocol. `POST /v1/connections/probe` sends a single isolated hello. Only the completed expected reply counts as a successful probe. Concurrent probes share the same call, and a request ID reuses its receipt. A Codex transport retry before any model output can extend the normal 60-second wait once, by up to 60 seconds. A timeout after acceptance is distinct from a failed metadata check. Neither result is a task receipt.

Probes and system title/classification/summary requests never enter `Runtime.listRuns()` or business task/event persistence. Codex uses ephemeral read-only sessions with tools, hooks, MCP, project instructions and other capabilities disabled. Claude uses non-persistent SDK sessions with empty tool/settings/MCP sets. DSH rc.2 and SDK requests use an invocation-only `--patch`: parse the source's composed `sdk --dump-config`, disable every plugin except an explicit set of model/credential/core services, clear startup agents, disable session persistence, project instructions, and settings/config-editor services (including automatic legacy settings migration), and reset the tool registry to native with no tool producers. Before launch, the patched dump must confirm that policy. The 0600 patch contains no copied source configuration/credentials, lives in an empty temporary directory, and is deleted after process shutdown. Unsupported nested/custom plugin layouts fail closed. Routes that require an old settings service rather than the composed plugin configuration must first be configured/migrated in DSH; the probe never performs that migration. DSH model and provider defaults remain owned by DSH. Protocol fixtures validate rc.2 isolation, cleanup and failure behavior; they are not a live vendor-model certification.

`POST /v1/source/open` now opens the source Agent instead of a QuanDeck Runtime window. Codex opens `codex resume <id> -C <project>`, validating source metadata or the owned runtime identity. Claude opens `claude --resume <id>` only for owned or project-indexed sessions. DSH opens `dsh web`: neither rc.2 nor the current SDK adapter has a verified GUI route for an exact SDK session, so the result explicitly says to select the session in DSH and notes Web/SDK profile differences. Opening a source sends no prompt and acknowledges no pending permission. JS/npm wrappers use the same verified runtime invocation and quoted terminal launch rules as other adapters.
