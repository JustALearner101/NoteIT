# NoteIT v3.0 — Extensible Workbench
## Product Requirements Document (PRD) & Locked Design Decisions

| Field | Value |
|---|---|
| Product | NoteIT |
| Initiative | Extensible Workbench (v3.0 Major Upgrade) |
| Document Type | Canonical Product Requirements Document + Settled `/grill-me` Decisions |
| Version | 3.0-spec (PRD v1.0 + Appendix A Locked Decisions) |
| Status | Approved for Implementation Planning |
| Date | 4 December 2026 |
| Platform | Windows-first, cross-platform architecture (Electron 35 / Chromium 134+) |
| Product Model | Personal, local-first desktop engineering environment |
| Primary Stack | Electron 35, React 19, TypeScript 5.7, `node:sqlite` (WAL + FTS5) |
| Target User | Individual software engineers, developers, technical learners, and power users |

---

## Appendix A — Locked `/grill-me` Design Decisions (4 December 2026)

These 12 decisions (`D1`–`D12`) supersede any open options in Sections 1–23 below and serve as hard constraints for all implementation plans in `docs/v3-impl/`:

| ID | Decision Area | Locked Decision |
|---|---|---|
| **D1** | **Planning Strategy** | **Rolling-Wave Plans in `docs/v3-impl/`**: Lock cross-phase platform contracts for Phases 0–8 (`v3.0`–`v3.4`) in `01-V3-ARCHITECTURE-AND-ROADMAP.md`, write full executable TDD plans upfront for the `v3.0.0` Core Wave (`02-PLAN-0A` through `11-PLAN-4B`), and author detailed TDD plans for Phases 5–8 immediately prior to their execution wave. |
| **D2** | **`v3.0.0` Release Scope** | **Phases 0 through 4** (`Platform Foundation` + `Quick Tools & Code/Script Workbench` + `Database Workbench` + `Database Migration Studio` + `API Workbench`). Phases 5–8 (`Data/DuckDB`, `Automation/Quality`, `PDF/OCR/Docker/K8s`, `AI Eval/RAG/Plugins`) target `v3.1`–`v3.4`. |
| **D3** | **Shell, Tabs & Split Model** | **Unified Polymorphic Tab Strip & Split Pane** (`page:<id> | wb:<workbenchId>:<sessionId> | tool:<toolId>:<instanceId>`) so Note Pages, Workbenches, and Quick Tools sit side-by-side and split freely. Quick Tools also open in a fast slide-over Drawer from Command Palette with an `"Open as Tab"` promotion action. Rename legacy internal `'workbench'` view token to `'workspace'`. |
| **D4** | **Sidebar & Command Palette** | Keep single-width `IndexRailSidebar` with a compact 3-segment header switcher: **`Notes | Workbenches | Tools`**. `Ctrl+K` searches across Pages + Artifacts + Tools/Workbenches; `Ctrl+Shift+P` opens Command Palette directly in `>` command/tool execution mode. |
| **D5** | **Storage, DB Migration & GC** | Upgrade `noteit-v2.db` in place after an automatic pre-migration `VACUUM INTO` safety backup (`schema_version` table). Extend `collectReferencedAssetIds()` in `asset.service.ts` to protect `workbench_artifacts` and `'artifact'` Note blocks. Default to managed SQLite + content-addressed `assets/`, plus portable `.noteit-project` Folder/ZIP Export & Import and optional local directory binding (`linkedFolderPath`) for Git workflows. |
| **D6** | **Artifact Interop & Phase 0 PoC** | Dual-mode Note integration: add `'artifact'` `BlockType` rendering live previews with `"Open in Workbench"` (plus plain-text fallback for `pages_fts` and Markdown export) alongside static copy to standard blocks. Expose existing `DBMLStudio`, `MermaidStudio`, and `GraphvizStudio` as the **Diagram & Schema Modeling Workbench** (`diagrams.modeling`) in Phase 0 while keeping inline Note blocks intact. |
| **D7** | **Phase 1 Split** | Split into **Plan 1A** (Quick-Tool Drawer/Tab + 18 deterministic utilities + `"Pipe Output to Tool…"`) and **Plan 1B** (Code & Script Workbench: Multi-language Scratchpad, Formatter, Diff, JSON/Schema-to-DTO Generator, Regex Lab, Isolated Local Script Runner). |
| **D8** | **Phase 2 Database Drivers & Sandbox** | Support all 5 relational engines via pure-JS/built-in drivers (`pg`, `oracledb` v6 Thin Mode, `node:sqlite`, `mysql2`, `tedious`) with Tier-1 deep catalog introspection prioritized on PostgreSQL + Oracle + SQLite, plus embedded **`@electric-sql/pglite` (WASM PostgreSQL)** for 100% offline zero-server migration validation and SQL Lab. |
| **D9** | **Phase 3 Migration Engine** | **Zero-install Built-in TypeScript Core Engine** (SQL/PLSQL inventory parser, Oracle-to-PG Compatibility Analyzer `MIG-006`, 4-status transpiler `MIG-005`, configurable rule engine `MIG-007`) working out-of-the-box on Windows without Perl/Python, paired with optional local CLI adapters (`Ora2Pg`, `TransQLate`, `SQLGlot`) with runtime detection and health diagnostics. |
| **D10** | **Phase 4 API Protocols & Sandbox** | Ship REST (`undici`), GraphQL, SSE/WebSocket, OpenAPI Studio, and Local Loopback Mock Server (`127.0.0.1`) in `v3.0.0` (defer gRPC to `v3.1`). Build Test Runner with Declarative Assertions + Isolated `worker_threads` JS Sandbox (frozen `vm` context, zero `fs`/`net`/`process.env`, strict timeout, explicit project trust confirmation for imported collections). |
| **D11** | **Versioning, Git & Gate Policy** | Progressive Semver pre-releases (`3.0.0-alpha.0` -> `3.0.0`) developed on per-plan branches (`feat/v3-plan-XX`) merged to `main` only after passing `npm run typecheck`, `npm test`, `npm run build`, and `npx playwright test` (including 0 critical/serious `@axe-core/playwright` violations). |
| **D12** | **UI Quality Filter** | **`antislop` Mode 1 (DURING)** + `docs/DESIGN.md` (`Precision Blueprint Studio`, `ENERGY 1 / RHYTHM 2 / MOTION 1`) enforced during plan authoring, implementation, and per-plan Delivery Gate. |

---

# 1. Executive Summary

## 1.1 Product Vision

**NoteIT aims to become a unified, extensible, offline-first engineering environment that consolidates everyday technical workflows into one desktop application.**

Modern developers frequently rely on many disconnected applications and browser-based utilities:
- DBeaver for database exploration.
- Postman, Bruno, or Insomnia for API testing.
- DevToys and CyberChef for development utilities.
- VS Code or separate editors for code inspection.
- Draw.io, Excalidraw, Mermaid, or PlantUML for diagrams.
- Excel, Python, DuckDB, or dedicated applications for data analysis.
- Docker Desktop, terminal applications, and browser dashboards for infrastructure management.
- Online websites for JSON formatting, regex testing, Base64 encoding, and other small tasks.
- Separate AI applications for learning, debugging, and development assistance.

NoteIT reduces this fragmentation through three levels of functionality:
1. **Quick Tools**: Small deterministic utilities that perform a single task with minimal friction.
2. **Workbenches**: Dedicated multi-panel environments for larger technical workflows, configurations, and sessions.
3. **Integrated Workflows**: Composable artifacts connecting Quick Tools, Workbenches, Projects, NoteIT Pages, and optional AI capabilities.

## 1.2 Product Philosophy

- **Local-first by default**: User data, configuration, project artifacts, migration files, scripts, and execution history remain on the local machine unless explicitly exported or sent by the user.
- **Offline-capable**: Features that do not inherently target a remote endpoint work completely offline.
- **Tool-agnostic**: Supports heterogeneous databases, languages, protocols, and AI providers without lock-in.
- **Extensible**: New Quick Tools and Workbenches register against stable contracts without rewriting global navigation, persistence, or editor infrastructure.
- **Composable**: Workbenches produce and consume standard `WorkbenchArtifact` records (`api.openapi`, `database.migration`, `diagram.dbml`, `code.dto`, etc.) transferable across Workbenches and embeddable in NoteIT Pages.
- **AI as an assistant, not a requirement**: Deterministic parsers, validators, formatters, and execution engines perform deterministic tasks; AI assists only on explicit user action with inspectable context.

---

# 2. Existing Foundation & Architectural Constraints

## 2.1 Existing Capabilities Reused

| Existing Capability | Location in Repo | Reuse in v3 Extensible Workbench |
|---|---|---|
| Electron 35 Main Process | `src/main/index.ts` | Execution service, DB drivers, loopback mock server, file & secret IPC |
| SQLite WAL + Repositories | `src/main/db/client.ts`, `src/main/db/repository/*` | `workbench_*` metadata tables, `withTransaction()`, FTS5 triggers |
| OS-Backed Secret Storage | `src/main/services/secret.service.ts` | Encrypted DB passwords, API tokens, OAuth secrets, log secret redaction |
| Content-Addressed Assets | `src/main/services/asset.service.ts` | Large/binary `WorkbenchArtifact` storage + `noteit-asset://` + orphan GC |
| Incremental Backup | `src/main/services/backup.service.ts` | 10-min `VACUUM INTO` DB + `.assets` backup covering all v3 tables & blobs |
| CodeMirror 6 + Merge | `@codemirror/*`, `RepoDiffInspectorPane` | Shared SQL/JSON/YAML/code editor and side-by-side Migration & Code Diff |
| Diagram Engines | `DBMLStudio`, `MermaidStudio`, `GraphvizStudio` | Phase 0 Diagram & Schema Modeling Workbench + inline `'artifact'` previews |
| React Flow & Recharts | `@xyflow/react`, `recharts` | Visual ERD/schema relationships, explain-plan graphs, data & timing charts |
| Terminal & PTY | `terminal.service.ts`, `BottomTerminalDrawer` | Interactive CLI inspection alongside non-interactive `ExecutionService` |
| Unified AI & MCP | `provider.service.ts`, `mcp.service.ts` | Optional `AIContextService` explain/review actions & future MCP tools |
| Theme & UI Primitives | `src/renderer/src/lib/themes.ts`, `components/ui` | 10 built-in + custom themes using `color-mix(in oklab, ...)` tokens |

## 2.2 Hard Architectural Constraints

- No external local web framework (no FastAPI/Express daemon) just to host Workbench backends; run inside Electron Main services, `worker_threads`, and managed child processes.
- Keep UI components decoupled from execution/conversion adapters through typed domain seams.
- Treat external language runtimes (Perl for `Ora2Pg`, Python for `SQLGlot`, Go for `TransQLate`) as optional detected adapters, never mandatory install blockers for launching NoteIT.

---

# 3. Functional Requirements Reference (Phases 0–8)

## 3.1 Phase 0 — Platform Architecture & Diagram Workbench PoC (`3.0.0-alpha.0` – `alpha.1`)
- **Platform Backend**: Schema version migration, `workbench_projects`, `workbench_sessions`, `workbench_artifacts` (+ `workbench_artifacts_fts`), `workbench_executions`, `workbench_connections`, `workbench_templates`, `workbench_rules`; `ExecutionService` (spawn, stream/capture, cancel, timeout, secret redaction, crash-interrupted recovery); `WorkbenchFileService` & portable `.noteit-project` bundle export/import.
- **Unified Shell & PoC**: Polymorphic tabs (`page`, `workbench`, `quick-tool`) + split-pane support; 3-segment `IndexRailSidebar` (`Notes | Workbenches | Tools`); `CommandPalette` (`Ctrl+K` unified search + `Ctrl+Shift+P` command/tool mode); `StandardWorkbenchShell` (toolbar, project selector, resizable explorer/main/inspector/console panels); `'artifact'` `DocumentBlock` in `BlockEditor`; `diagrams.modeling` Workbench wrapping DBML, Mermaid, and Graphviz.

## 3.2 Phase 1 — Quick Tools & Code/Script Workbench (`3.0.0-alpha.2` – `alpha.3`)
- **Quick Tools (`Plan 1A`)**: Slide-over Quick-Tool Drawer + tab promotion + `"Pipe Output to Tool…"` + `"Save as Artifact"` across 18 deterministic tools: JSON Formatter/Validator, YAML<->JSON, XML<->JSON/Formatter, CSV<->JSON, SQL Formatter, Text/JSON Diff, Base64, URL Encoder/Parser, HTML Entities, Hex/Number-Base, JWT Decoder/Verifier (`jose`), Hash/HMAC/Checksum (`node:crypto`), UUID v4/v7 + ULID + NanoID, Unix/ISO Timestamp & Timezone Converter, Cron Parser, Case/Slug/Text Cleaner, Color/Contrast (`oklab`/WCAG AA) & SVG/QR utility.
- **Code & Script Workbench (`Plan 1B`, `CODE-001`..`008`)**: Multi-language CodeMirror Scratchpad, Formatter (`prettier` / SQL / built-in JSON/YAML/XML/HTML/CSS), Syntax & Diagnostics Analyzer, File/Snippet Code Comparison (`@codemirror/merge` + unified patch export), Deterministic Code/DTO Generator (JSON / JSON Schema / DBML -> TypeScript, Zod, Java DTO, C# POCO, SQL DDL), Regex & String Laboratory (matches, capture groups, replacement preview, test suite, explanation), and Local Script Runner (`ExecutionService` with explicit command preview, cwd, env inspection, timeout, cancellation, and persisted execution history).

## 3.3 Phase 2 — Database Workbench (`3.0.0-beta.0` – `beta.1`)
- **Connections & Explorer (`Plan 2A`, `DB-001`..`002`)**: Connection profiles (`postgres`, embedded `pglite`, `oracle` Thin Mode, `sqlite`, `mysql`/`mariadb`, `mssql`) with `safeStorage` credential encryption, read-only enforcement guardrails, temporary unsaved connections, connection health test, and Catalog/Schema Explorer (schemas, tables, views, columns, PK/FK, indexes, constraints, procedures/functions/packages/triggers) + object search.
- **SQL Editor, Data Grid & Schema Tools (`Plan 2B`, `DB-003`..`008`)**: Multi-tab SQL Editor with schema-aware autocomplete, parameterized queries (`:param` / `$1`), cancellation, query history & saved queries; virtualized Data Grid distinguishing `NULL` / `''` / `0`, sorting/filtering/pagination, safe inline row edit/insert/delete (disabled on read-only profiles), CSV/JSON/SQL INSERT export; visual Schema Designer & live DB Schema Comparison -> DDL migration script; Explain-Plan Visualizer (`EXPLAIN (ANALYZE, FORMAT JSON)` / Oracle `DBMS_XPLAN` / SQLite `EXPLAIN QUERY PLAN`); dialect-grouped SQL Snippet Library.

## 3.4 Phase 3 — Database Migration Studio (`3.0.0-beta.2` – `3.0.0-rc.0`)
- **Migration Engine (`Plan 3A`, `MIG-001`..`007`)**: Migration Project (`oracle -> postgres` primary, extensible adapter contract); `.sql`/`.pls`/`.pks`/`.pkb`/`.ddl`/directory import + Phase 2 live DB schema extraction; Source Object Inventory (15 object classes); Compatibility Analyzer (`VARCHAR2`, `NUMBER`, `DATE`, `''` vs `NULL`, sequences, `ROWNUM`, `CONNECT BY`, `NVL`, `DECODE`, `SYSDATE`/`SYSTIMESTAMP`, `DBMS_*`, autonomous transactions, package state, exceptions, dynamic SQL); Built-in TypeScript Transpiler classifying every unit into the 4 mandatory `MIG-005` states (`converted`, `needs_semantic_review`, `unsupported`, `unanalyzable`); Configurable Rule Engine (built-in + custom regex/AST rules, enable/disable, per-object overrides, rule import/export); optional `Ora2Pg`, `TransQLate`, and `SQLGlot` CLI adapters with runtime health check.
- **Review, Validation & Export (`Plan 3B`, `MIG-008`..`010`)**: Side-by-side CodeMirror Merge review with warning gutter annotations, rule explanations, per-hunk accept/reject/manual edit while preserving immutable source files; Target Validation Runner executing converted DDL/PLpgSQL against embedded `PGlite` or a selected PostgreSQL test connection (syntax check, object count & column structure diff, sample query verification, unresolved object ledger); Migration Assessment Report (Markdown/HTML + NoteIT `'artifact'` embed) & complete Migration Bundle export.

## 3.5 Phase 4 — API Workbench (`3.0.0-rc.1` – `3.0.0`)
- **HTTP Core (`Plan 4A`, `API-001`..`005`)**: Main-process `undici` HTTP Client (all standard + custom methods, query params, headers, cookies, JSON/XML/raw/form-data/urlencoded bodies, timeout/redirect/TLS controls, cancelable requests, timing waterfall & byte size); Environment Manager with `{{variable}}` interpolation & `safeStorage` secret variables; Auth Manager (Basic, Bearer, JWT, API Key, OAuth 2.0 Authorization Code + PKCE / Client Credentials, Custom Headers, mTLS client certs); Collection Manager with folders, auth inheritance, OpenCollection/Bruno-style folder sync + Postman v2.1 / cURL import & export; Response Inspector (virtualized JSON tree + JSONPath filter, syntax-highlighted raw view, headers/cookies, response diff against saved baseline).
- **OpenAPI, GraphQL, Realtime, Mock & Runner (`Plan 4B`, `API-006`..`010`)**: OpenAPI 3.0/3.1 Studio (YAML/JSON editor, schema validation, interactive reference preview, collection/request generator, OpenAPI version diff, TypeScript client stub generator); GraphQL Explorer (query/mutation editor, variables, schema introspection & explorer); WebSocket & SSE Inspector (live connection session, message composer, timestamped frame log, session artifact export); Local Loopback Mock Server (`127.0.0.1:<port>`, route/method/status/headers/latency/body templates, request log); API Test Runner (declarative status/header/JSONPath/JSON-Schema assertions + isolated `worker_threads` frozen-`vm` pre/post scripts gated by project trust, sequential/parallel collection runs, exportable `api.test-report` artifact).

## 3.6 Post-`v3.0.0` Roadmap Phases (`v3.1` – `v3.4`, Contract-Locked in `01-V3-ARCHITECTURE-AND-ROADMAP.md`)
- **Phase 5 (`v3.1` — Data Workbench)**: `@duckdb/node-api` analytical SQL over CSV/TSV/JSONL/Parquet/XLSX, streaming Data Explorer, Profiler, visual Data Transformer, Dataset Diff, Mock Data Generator, explicit Data Masking, and Recharts analytical visualizations.
- **Phase 6 (`v3.2` — Automation & Quality Workbench)**: React Flow Workflow Designer + domain `WorkflowRuntime` service, Unit Test Runner (`vitest`/`jest`/`playwright`/`pytest`), JSON Schema & DB Test Suites, OSV/lockfile Dependency & Secret Inspector, and streaming Log Analyzer.
- **Phase 7 (`v3.3` — Document & Infrastructure Workbenches)**: PDF Viewer/Processor (`pdfjs-dist` + `pdf-lib`), worker-isolated OCR (`tesseract.js`) & Image batch processor (`sharp`), Docker CLI/Engine Workbench, kubeconfig/`kubectl` Kubernetes Workbench, and `.env`/Compose/K8s/Terraform Config Inspector.
- **Phase 8 (`v3.4` — AI Experiment Lab & External Extensions)**: Prompt Laboratory, multi-model Evaluation Runner, local RAG Laboratory (chunking/embedding inspection reusing NoteIT's embedding service), gRPC Inspector, and permission-sandboxed External Plugin packaging.

---

# 4. Non-Functional, Security & Acceptance Baselines

1. **Zero Silent Network or AI Calls**: Deterministic tools never make network requests. AI context preparation (`AIContextService`) always shows an explicit preview of outbound payload and never silently falls back from a local model to a remote provider.
2. **Electron Security Baseline**: `contextIsolation: true`, validated IPC channels/payloads (Zod), minimal `window.noteitAPI` preload surface, CSP intact, secrets resolved exclusively inside Electron Main right before driver/socket invocation and scrubbed via `redactSecrets()` across stdout/stderr/history/logs.
3. **UI Responsiveness**: File hashing, SQL queries, PL/SQL parsing > 50 KB, HTTP execution, and test scripts run in Electron Main, `worker_threads`, or child processes with cancellation tokens; tables >= 200 rows use viewport virtualization.
4. **Crash & Restart Recovery**: On startup, any `workbench_executions` row left in `'running'` state from an unclean exit is atomically marked `'interrupted'`; open Workbench tabs and session drafts restore cleanly.
