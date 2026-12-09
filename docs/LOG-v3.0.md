# Engineering Log — NoteIT v3.0.0 (Extensible Engineering Workbench)

**Version:** `3.0.0` (`package.json`)  
**Branch:** `main`  
**Verification Snapshot:** `npm run typecheck` (0 errors), `npm test` (95 test files / 615 unit & integration tests passing), `npm run build` (clean `electron-vite` main/preload/renderer bundles), plus 9 Playwright E2E specs (`e2e/`).

---

## 1. Completed Milestones (Wave 1: Plans 0A–4B + Post-4B Polish)

| Plan | Deliverable | Key Highlights |
|---|---|---|
| **0A** | Platform Foundation & Backend | SQLite v3 migration (`PRAGMA user_version = 300`) with pre-upgrade `VACUUM INTO` safety backup, `workbench_*` tables + `workbench_artifacts_fts`, GC asset protection, `ArtifactService`, `ExecutionService` (secret redaction + stdout spillover), and `.noteit-project` bundle export/import. |
| **0B** | Unified Shell & Diagram POC | Polymorphic Tab URI grammar (`page:`, `wb:`, `tool:`), `'workspace'` view rename, 3-segment sidebar (`Notes | Workbenches | Tools`), `Ctrl+Shift+P` launcher, `StandardWorkbenchShell`, `'artifact'` Note block, and `diagrams.modeling` Workbench (`WB-DIAG`). |
| **1A** | Developer Quick Tools (18 Tools) | Offline Quick-Tool Drawer + Tab views with **"Pipe Output to Tool…"** and **"Save as Artifact"** across Data/Format (6), Encoding/Web (5), and Crypto/ID/Time (7) tools. |
| **1B** | Code & Script Workbench (`WB-CODE`) | Offline Prettier/SQL/XML formatter & analyzer, 3-pane unified `.patch` diff, DTO generator (TS/Zod/Java 21/C#/PG DDL), ReDoS-guarded Regex Lab (Blob Worker under `file://`), and trust-gated Local Script Runner. |
| **2A** | Database Connections & Explorer (`WB-SQL`) | `safeStorage`-backed Connection Manager, built-in Local Sandbox (`PGlite`), 5 additional drivers (`pg`, `oracledb` Thin, `node:sqlite`, `mysql2`, `tedious`), and Catalog Explorer. |
| **2B** | SQL Editor, Grid & Analysis | Schema-aware SQL Editor, parameterized queries, virtualized editable Data Grid with lossless `NULL`/`''`/`0`/`bigint`/`bytes` cells, Explain Plan Visualizer, Schema Diff / DBML export, and SQL Snippets. |
| **3A** | Migration Studio Engine (`WB-MIG`) | Q-quote-aware Oracle lexer, 15-class object inventory, 18-rule compatibility analyzer, 4-status Oracle-to-PostgreSQL transpiler, custom conversion rule engine, and optional `Ora2Pg`/`TransQLate`/`SQLGlot` CLI adapters. |
| **3B** | Migration Review & Validation | Side-by-side CodeMirror Merge Review, manual-edit revision locks, warning acknowledgement, topological DDL sorter, disposable `PGlite` / live PostgreSQL validator, and Deliverables Bundle export. |
| **4A** | API Workbench HTTP Core (`WB-API`) | `undici` HTTP Client with 5 MB artifact spillover, Collections + Git-friendly YAML folder sync, cURL/Postman v2.1 codecs, Environments & encrypted Secrets, OAuth2 Client Credentials, and zero-eval JSONPath Response Inspector. |
| **4B** | API Protocols, Mock & Runner | Offline OpenAPI 3.0/3.1 Studio (`ajv` validation, diff, collection/mock/TS client generators), GraphQL Explorer, WebSocket/SSE Inspector, loopback Mock Server (`127.0.0.1`), and isolated `worker_threads` + `node:vm` Test Runner. |
| **Polish** | UI Token Normalization & Migration Redesign | Normalized Tailwind border/surface tokens across v3 workbenches (`79a1dbd`), redesigned Migration Studio intake/review UI, fixed 200-artifact truncation (raised cap to 5,000), added nested-quantifier ReDoS guard, added 100-object stress & expanded E2E suites (`c358307`), and fixed focus-visible rings on Code Workbench compare editors. |

---

## 2. E2E Test Coverage (`e2e/`)

- `e2e/smoke-durability.spec.ts`
- `e2e/ade-workflow.spec.ts`
- `e2e/a11y-audit.spec.ts`
- `e2e/v3-workbench-foundation.spec.ts`
- `e2e/v3-quick-tools.spec.ts`
- `e2e/v3-code-workbench.spec.ts`
- `e2e/v3-database-workbench.spec.ts`
- `e2e/v3-migration-studio.spec.ts`
- `e2e/v3-api-workbench.spec.ts`

---

## 3. Packaging & Windows Runtime Notes

- `electron-builder.yml` unpacks `@lydell/node-pty`, `@electric-sql/pglite`, and `oracledb` via `asarUnpack`.
- Renderer avoids `React.lazy` inside `<Suspense>` under `file://` and uses inline `Blob` Workers with sync fallback for browser workers.
- Wave 2–5 (`v3.1`–`v3.4`: Data Workbench, Automation/Quality, Document/Infra, AI Experiment Lab) contracts are reserved in `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md`.
