# NoteIT v3.0 — Master Architecture Specification & Rolling-Wave Roadmap

> **Status**: Authoritative Architecture Contract for `v3.0` – `v3.4`
> **Companion PRD**: `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md`
> **Visual & UI Guardrails**: `AGENTS.md`, `docs/DESIGN.md` (`ENERGY 1 / RHYTHM 2 / MOTION 1`), and `.agents/skills/antislop/SKILL.md` (**Mode 1: DURING**)

---

## 1. Architectural Overview & Module Seams

NoteIT v3 extends the existing Electron 35 + React 19 + Zustand 5 + `node:sqlite` foundation using **deep modules** (`codebase-design`): small, typed interfaces placed at clean process and domain seams so individual Workbenches never depend on another Workbench's internals, SQLite SQL queries, or raw `child_process` calls.

```mermaid
flowchart TD
  Shell["Unified Renderer Shell (Polymorphic Tabs, Split Pane, Segmented Sidebar, Command Palette)"]
  Registry["Workbench & QuickTool Registry (src/shared/workbench-registry.ts)"]
  Shell --> Registry
  Registry --> WB_Diag["Diagram & Schema Workbench (Phase 0 PoC)"]
  Registry --> WB_Code["Quick Tools & Code/Script Workbench (Phase 1)"]
  Registry --> WB_DB["Database Workbench + PGlite (Phase 2)"]
  Registry --> WB_Mig["Database Migration Studio (Phase 3)"]
  Registry --> WB_API["API Workbench + Mock + Runner (Phase 4)"]
  Registry --> WB_Next["Data / Automation / Docs / Infra / AI Lab (Phases 5-8)"]
  WB_Diag & WB_Code & WB_DB & WB_Mig & WB_API --> IPC["Typed Preload & Zod-Validated IPC Seam (window.noteitAPI.workbench.*)"]
  IPC --> Services["Shared Main Platform Modules (ExecutionService, ArtifactService, ProjectBundleService, SecretService, AIContextService)"]
  Services --> Storage["node:sqlite WAL (workbench_* + FTS5) + Content-Addressed assets/ + Optional Linked Git Folder"]
  Services --> Workers["worker_threads / Sandboxed VM / Managed Child Processes / DB & HTTP Drivers"]
```

---

## 2. Canonical Shared TypeScript Contracts (`src/shared/types/workbench.ts`)

Every plan in `docs/v3-impl/` MUST import and honor these exact type names and property signatures (re-exported through `src/shared/types/domain.ts`):

```ts
export type WorkbenchCategory =
  | 'development'
  | 'database'
  | 'data'
  | 'diagrams'
  | 'infrastructure'
  | 'automation'
  | 'security'
  | 'documents'
  | 'ai'
  | 'learning'

export type WorkbenchPermission =
  | 'filesystem:read'
  | 'filesystem:write'
  | 'network:outbound'
  | 'database:read'
  | 'database:write'
  | 'process:execute'
  | 'secrets:read'
  | 'artifacts:read'
  | 'artifacts:write'
  | 'ai:invoke'
  | 'mcp:connect'

export type ArtifactType =
  | 'database.schema'
  | 'database.query'
  | 'database.result'
  | 'database.migration'
  | 'api.openapi'
  | 'api.collection'
  | 'api.response'
  | 'api.test-report'
  | 'data.csv'
  | 'data.profile'
  | 'code.source'
  | 'code.diff'
  | 'code.dto'
  | 'diagram.dbml'
  | 'diagram.mermaid'
  | 'diagram.graphviz'
  | 'diagram.svg'
  | 'document.pdf'
  | 'security.report'
  | 'automation.workflow'
  | 'testing.report'

export interface WorkbenchManifest {
  id: string // e.g. 'diagrams.modeling', 'code.workbench', 'database.studio', 'database.migration', 'api.studio'
  name: string
  shortName: string
  code: string // Indexed Spec Stamp e.g. 'WB-DIAG', 'WB-CODE', 'WB-SQL', 'WB-MIG', 'WB-API'
  description: string
  version: string
  category: WorkbenchCategory
  icon: string
  capabilities: readonly string[]
  permissions: readonly WorkbenchPermission[]
  supportedFileTypes?: readonly string[]
  producedArtifacts?: readonly ArtifactType[]
  consumedArtifacts?: readonly ArtifactType[]
  defaultPanels?: {
    explorer?: boolean
    inspector?: boolean
    console?: boolean
  }
}

export type QuickToolCategory =
  | 'text'
  | 'conversion'
  | 'datetime'
  | 'identifiers'
  | 'web'
  | 'security'
  | 'math'
  | 'design'

export interface QuickToolManifest {
  id: string // e.g. 'qt.json-format', 'qt.jwt-inspect'
  name: string
  code: string // Indexed Spec Stamp e.g. 'QT-JSON', 'QT-JWT'
  description: string
  category: QuickToolCategory
  keywords: readonly string[]
  inputContentTypes: readonly string[]
  outputContentTypes: readonly string[]
  producesArtifactType?: ArtifactType
}

export interface WorkbenchProject {
  id: string
  name: string
  description: string
  workbenchId: string
  notebookId: string | null
  linkedFolderPath: string | null
  isTrusted: boolean
  config: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export interface WorkbenchSession {
  id: string
  projectId: string | null
  workbenchId: string
  title: string
  state: Record<string, unknown>
  openedAt: number
  lastActiveAt: number
}

export interface WorkbenchArtifact {
  id: string
  projectId: string | null
  workbenchId: string
  type: ArtifactType
  name: string
  description: string
  contentType: string
  assetId: string | null // SHA-256 asset id in workspace/assets/ when > 64 KB or binary
  inlineContent: string | null // UTF-8 inline payload when <= 64 KB text
  plainText: string // FTS5 searchable summary/text
  metadata: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export type ExecutionOperationType =
  | 'executable'
  | 'node-script'
  | 'python-script'
  | 'shell'
  | 'sql-query'
  | 'http-request'
  | 'migration-run'
  | 'api-test'
  | 'task'

export type ExecutionStatus =
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'interrupted'

export interface WorkbenchExecution {
  id: string
  projectId: string | null
  workbenchId: string
  operationType: ExecutionOperationType
  commandSummary: string
  cwd: string | null
  status: ExecutionStatus
  startedAt: number
  finishedAt: number | null
  durationMs: number | null
  exitCode: number | null
  stdoutPreview: string
  stderrPreview: string
  outputArtifactId: string | null
  inputMetadata: Record<string, unknown>
  outputMetadata: Record<string, unknown>
  errorSummary: string | null
}

export type DatabaseEngine =
  | 'postgres'
  | 'pglite'
  | 'oracle'
  | 'sqlite'
  | 'mysql'
  | 'mariadb'
  | 'mssql'

export type WorkbenchConnectionKind = DatabaseEngine | 'http-env' | 'docker' | 'k8s'

export interface WorkbenchConnection {
  id: string
  workbenchId: string
  projectId: string | null
  connectionType: WorkbenchConnectionKind
  displayName: string
  readOnly: boolean
  configuration: Record<string, unknown>
  secretKeyRef: string | null
  hasSecret: boolean
  createdAt: number
  updatedAt: number
}

export interface WorkbenchTemplate {
  id: string
  workbenchId: string
  name: string
  description: string
  templateType: string
  content: string
  metadata: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export interface WorkbenchRule {
  id: string
  workbenchId: string
  projectId: string | null
  name: string
  ruleType: string
  sourcePattern: string
  targetPattern: string
  configuration: Record<string, unknown>
  enabled: boolean
  createdAt: number
  updatedAt: number
}
```

---

## 3. Polymorphic Shell, Tab URI Grammar & Note Interoperability

### 3.1 Tab URI Grammar (`src/renderer/src/lib/tabs.ts`)
To support Note Pages, Workbenches, and Quick Tools side-by-side in the same Tab Strip and Split Pane without breaking existing string-array tab algorithms (`reorderTabs`, `closeTabIds`, `nextTabId`, `Ctrl+Shift+T` reopen stack):
- **Note Page Tab**: `page:<pageId>` (legacy bare `<pageId>` in `localStorage` `noteit:tabs:v1` auto-upgrades to `page:<pageId>` in `noteit:tabs:v2`).
- **Workbench Session Tab**: `wb:<workbenchId>:<sessionId>`
- **Quick Tool Tab**: `tool:<toolId>:<instanceId>`
- `ParsedTabTarget` discriminated union:
  - `{ kind: 'page'; uri: string; pageId: string }`
  - `{ kind: 'workbench'; uri: string; workbenchId: string; sessionId: string }`
  - `{ kind: 'quick-tool'; uri: string; toolId: string; instanceId: string }`
- **Legacy View Naming Cleanup (`D3`)**: `MainViewMode` renames `'workbench'` -> `'workspace'` (representing the Polymorphic Tab/Split Shell). `activePageId` remains synchronized whenever the active or last-focused page tab changes so all existing Note/AI/Editor selectors keep working seamlessly.

### 3.2 Segmented Sidebar & Command Palette (`D4`)
- `IndexRailSidebar` maintains its single 248px width and gains a top 3-segment `SegmentedControl`: **`Notes | Workbenches | Tools`**.
- `CommandPalette`:
  - `Ctrl+K`: Unified instant search across Note Pages (`pages_fts` + Int8 semantic), Workbench Artifacts (`workbench_artifacts_fts`), registered Workbenches, and Quick Tools.
  - `Ctrl+Shift+P`: Opens `CommandPalette` pre-seeded with `>` to filter and execute Quick Tools (opening in the Quick-Tool Drawer by default, or `Alt+Enter` / `"Open as Tab"` to open as a polymorphic tab), Workbenches, and Workspace commands.

### 3.3 Dual-Mode Note Interop (`'artifact'` BlockType, `D6`)
- `BlockType` in `src/shared/types/domain.ts` adds `'artifact'`.
- `DocumentBlock` adds optional `artifactId?: string` and `artifactType?: ArtifactType`.
- `block.content` stores a deterministic plain-text snapshot/title of the artifact so `extractPlainTextFromPage()` (`pages_fts`) and `pageToMarkdown()` (`export.service.ts`) always index and export meaningful Markdown even if the user reads the exported `.md` file outside NoteIT.
- `collectReferencedAssetIds()` in `src/main/services/asset.service.ts` protects both:
  1. `SELECT asset_id FROM workbench_artifacts WHERE asset_id IS NOT NULL`
  2. Any asset transitively referenced by an `'artifact'` block across `pages` and `page_versions`.

---

## 4. SQLite v3 Schema & Safe Migration (`src/main/db/migrations/v3.migration.ts`)

1. **Pre-Upgrade Safety Snapshot (`D5`)**: Before applying v3 DDL to an existing `noteit-v2.db` whose `PRAGMA user_version < 300`, `initDatabase()` triggers an atomic `VACUUM INTO backups/noteit-pre-v3-YYYYMMDD-HHmmss.db` backup.
2. **Tables Added (`PRAGMA user_version = 300`)**:
   - `workbench_projects` (`id`, `name`, `description`, `workbench_id`, `notebook_id`, `linked_folder_path`, `is_trusted`, `config_json`, `created_at`, `updated_at`)
   - `workbench_sessions` (`id`, `project_id`, `workbench_id`, `title`, `session_state_json`, `opened_at`, `last_active_at`)
   - `workbench_artifacts` (`id`, `project_id`, `workbench_id`, `type`, `name`, `description`, `content_type`, `asset_id`, `inline_content`, `plain_text`, `metadata_json`, `created_at`, `updated_at`)
   - `workbench_artifacts_fts` (`VIRTUAL TABLE USING fts5(artifact_id UNINDEXED, name, description, type, plain_text)` maintained automatically via `AFTER INSERT / UPDATE / DELETE` SQLite triggers, matching `pages_fts`)
   - `workbench_executions` (`id`, `project_id`, `workbench_id`, `operation_type`, `command_summary`, `cwd`, `status`, `started_at`, `finished_at`, `duration_ms`, `exit_code`, `stdout_preview`, `stderr_preview`, `output_artifact_id`, `input_metadata_json`, `output_metadata_json`, `error_summary`)
   - `workbench_connections` (`id`, `workbench_id`, `project_id`, `connection_type`, `display_name`, `read_only`, `configuration_json`, `secret_key_ref`, `created_at`, `updated_at`)
   - `workbench_templates` (`id`, `workbench_id`, `name`, `description`, `template_type`, `content`, `metadata_json`, `created_at`, `updated_at`)
   - `workbench_rules` (`id`, `workbench_id`, `project_id`, `name`, `rule_type`, `source_pattern`, `target_pattern`, `configuration_json`, `enabled`, `created_at`, `updated_at`)
3. **Startup Crash Sweep**: On every boot after `initDatabase()`, `markInterruptedExecutions()` updates `UPDATE workbench_executions SET status = 'interrupted', finished_at = ?, error_summary = 'Application closed before execution completed.' WHERE status = 'running'`.

---

## 5. Security, Sandboxing & UI Craft Invariants

1. **Secrets Never Cross IPC in Plaintext**: Connection passwords, API keys, Bearer tokens, and OAuth tokens are stored exclusively via `secret.service.ts` (`wb.conn.<connectionId>` or `wb.env.<envId>.<varName>`). `ExecutionService` and all Workbench loggers run `redactSecrets()` on every command summary, stdout/stderr chunk, and error string before writing to SQLite or emitting IPC events.
2. **Untrusted Project Guard (`isTrusted === false`)**: Imported `.noteit-project` bundles and newly linked external folders start with `isTrusted = false`. Any script execution (`Local Script Runner`, API `pre-request`/`post-response` JS scripts, or external CLI rules) refuses to execute until the user explicitly inspects and grants trust for that project.
3. **Command & Script Isolation**:
   - External CLIs (`ExecutionService`) use `child_process.spawn(file, argsArray, { shell: false })` by default (preventing command interpolation/injection), explicit `cwd`, sanitized `env` whitelist, hard `timeoutMs`, and `AbortController` / process-tree kill on Windows (`taskkill /PID <pid> /T /F` fallback when child spawns sub-processes).
   - API Pre/Post Test Scripts (`Plan 4B`) run in a dedicated `worker_threads` worker inside a frozen `node:vm` context with `timeout: 3000ms` and zero access to `process`, `require`, `fs`, `child_process`, or `net`.
4. **UI Craft & `antislop` (During) Contract**:
   - Every Workbench uses `StandardWorkbenchShell` primitives with `ENERGY 1 / RHYTHM 2 / MOTION 1` (`Precision Blueprint Studio`), monochrome `ink-secondary` icons, one primary accent (`--accent-cobalt` / `--cta-bg`), `color-mix(in oklab, ...)` neutral mixes, and `JetBrains Mono` `tabular-nums` for metrics, durations, row counts, and status codes.
   - Every data panel implements explicit **Empty**, **Loading**, and **Error** states (`R-27`), keyboard accessibility + `2px` `:focus-visible` outlines (`R-32`, `R-39`), zero dead controls (`R-26`), zero em dashes (`—`) or ASCII `...` in UI copy (`R-02`), and verification across both dark (`Obsidian Studio`) and light (`Archival Vellum`) themes (`R-34`, `R-35`).

---

## 6. Complete Rolling-Wave Implementation Index (`v3.0` – `v3.4`)

### Wave 1: `v3.0.0` Core Release (Detailed Executable Plans Authored Now)

| Plan File | Phase | Semver Target | Feature Branch | Core Deliverable |
|---|---|---|---|---|
| `02-PLAN-0A-PLATFORM-FOUNDATION-BACKEND.md` | Phase 0A | `3.0.0-alpha.0` | `feat/v3-plan-0a` | SQLite v3 migration + backup guard, `workbench_*` repos + FTS5, GC protection, `ExecutionService`, `ArtifactService`, `.noteit-project` bundle export/import + folder link |
| `03-PLAN-0B-UNIFIED-SHELL-AND-DIAGRAM-POC.md` | Phase 0B | `3.0.0-alpha.1` | `feat/v3-plan-0b` | Polymorphic Tabs/Split (`page`/`wb`/`tool`), `'workspace'` rename, Segmented Sidebar, `Ctrl+Shift+P` palette, `StandardWorkbenchShell`, `'artifact'` Note block, `diagrams.modeling` Workbench PoC |
| `04-PLAN-1A-DEVELOPER-QUICK-TOOLS.md` | Phase 1A | `3.0.0-alpha.2` | `feat/v3-plan-1a` | Quick-Tool Drawer + Tab view, `"Pipe Output to Tool…"`, `"Save as Artifact"`, and 18 deterministic developer utilities |
| `05-PLAN-1B-CODE-AND-SCRIPT-WORKBENCH.md` | Phase 1B | `3.0.0-alpha.3` | `feat/v3-plan-1b` | `code.workbench`: Scratchpad, Formatter, Syntax/Lint Analyzer, Merge Diff, JSON/Schema/DBML->DTO Generator, Regex Lab, Isolated Local Script Runner |
| `06-PLAN-2A-DATABASE-CONNECTIONS-AND-EXPLORER.md` | Phase 2A | `3.0.0-beta.0` | `feat/v3-plan-2a` | `database.studio` foundation: Connection Manager + `safeStorage`, embedded `PGlite`, 5 DB driver adapters (`pg`, `oracledb` Thin, `sqlite`, `mysql2`, `tedious`), Catalog Explorer |
| `07-PLAN-2B-SQL-EDITOR-GRID-AND-ANALYSIS.md` | Phase 2B | `3.0.0-beta.1` | `feat/v3-plan-2b` | Schema-aware SQL Editor, parameterized queries, virtualized editable Data Grid (`NULL`/`''`/`0`), Explain Plan Visualizer, Schema Designer/Diff, SQL Snippets |
| `08-PLAN-3A-MIGRATION-STUDIO-ENGINE.md` | Phase 3A | `3.0.0-beta.2` | `feat/v3-plan-3a` | `database.migration` engine: Migration Project, SQL/PLSQL multi-file & live DB import, 15-class Inventory, Oracle->PG Compatibility Analyzer, 4-status TS Transpiler & Rule Engine, `Ora2Pg`/`TransQLate`/`SQLGlot` CLI adapters |
| `09-PLAN-3B-MIGRATION-REVIEW-AND-VALIDATION.md` | Phase 3B | `3.0.0-rc.0` | `feat/v3-plan-3b` | Side-by-side CodeMirror Merge Review, Warning Registry, Rule Impact Preview, `PGlite`/Live PG Validation Runner, Assessment Report & Migration Bundle Export |
| `10-PLAN-4A-API-WORKBENCH-HTTP-CORE.md` | Phase 4A | `3.0.0-rc.1` | `feat/v3-plan-4a` | `api.studio` core: `undici` HTTP Client, Collections + Git-friendly Folder Sync + Postman/cURL import-export, Environments & Encrypted Secrets, Auth Manager, Response Inspector |
| `11-PLAN-4B-API-PROTOCOLS-MOCK-AND-RUNNER.md` | Phase 4B | `3.0.0` | `feat/v3-plan-4b` | OpenAPI 3.0/3.1 Studio, GraphQL Explorer, SSE/WebSocket Inspector, Local Loopback Mock Server, Declarative + Sandboxed Worker API Test Runner, final `3.0.0` release gate |

### Wave 2–5: Post-`v3.0.0` Rolling Waves (Contracts Reserved Above; Detailed Plans Authored Before Each Wave)

- **`v3.1.0` — Phase 5 Data Workbench**: `@duckdb/node-api` worker service, streaming CSV/Parquet/XLSX/JSONL Explorer (`DATA-001`), Profiler (`DATA-002`), step-based Data Transformer (`DATA-003`), File SQL Query (`DATA-004`), Dataset Diff (`DATA-005`), Synthetic Data Generator & Explicit Masking (`DATA-006`..`007`), Recharts Analytics (`DATA-008`). Consumes `ArtifactService` (`data.csv`, `data.profile`) and `StandardWorkbenchShell`.
- **`v3.2.0` — Phase 6 Automation & Developer Quality Workbenches**: Domain `WorkflowRuntime` + React Flow Designer (`AUTO-001`..`005`), Local Unit Test Runner (`TEST-004`), JSON Schema & DB Test Suites (`TEST-002`..`003`), Lockfile/OSV Dependency & Secret Scanner (`SEC-005`..`006`), Streaming JSON/Regex Log Analyzer. Consumes `ExecutionService` and `WorkbenchArtifact` (`automation.workflow`, `testing.report`, `security.report`).
- **`v3.3.0` — Phase 7 Document & Infrastructure Workbenches**: `pdfjs-dist` + `pdf-lib` PDF Viewer/Processor (`DOC-001`..`002`), worker-isolated `tesseract.js` OCR (`DOC-003`), `mammoth`/`exceljs`/`pptxgenjs` Office tools (`DOC-004`), `sharp` Image batch workbench (`DOC-005`), Docker Engine/CLI Workbench, `kubectl` Kubernetes Workbench, `.env`/Compose/K8s/Terraform Config Inspector.
- **`v3.4.0` — Phase 8 AI Experiment Lab, gRPC & Sandboxed External Extensions**: Prompt Laboratory & Versioning (`AI-001`), Multi-Model Playground & Structured Output Tester (`AI-002`..`003`), Dataset Evaluation Runner (`AI-004`), Local RAG Laboratory (`AI-007`), `@grpc/grpc-js` Inspector, and `workbench_plugins` external manifest validator + permission gate (`WorkbenchPermission`).

---

## 7. Standard Per-Plan Verification & Merge Gate

Before merging any `feat/v3-plan-XX` branch into `main` and advancing to the next plan:
1. `npm run typecheck` (inside sandbox) -> 0 errors across `tsconfig.node.json` and `tsconfig.web.json`.
2. `npm test` (`BypassSandbox: true` on Windows) -> 100% green across all existing 392+ tests plus new plan unit/integration suites.
3. `npm run build` (`BypassSandbox: true` on Windows) -> clean `electron-vite` main, preload, and lazy-chunked renderer bundles.
4. `npx playwright test` (`BypassSandbox: true` on Windows) -> 100% green across durability, regression, new Workbench E2E flow, and `@axe-core/playwright` WCAG 2.1 AA checks across dark (`Obsidian Studio`) and light (`Archival Vellum`) themes.
5. `antislop` Delivery Gate (`R-35`): recorded element-by-element verification confirming 0 console errors, 0 dead controls, Empty/Loading/Error states present, and copy free of em dashes or ungrounded claims.
