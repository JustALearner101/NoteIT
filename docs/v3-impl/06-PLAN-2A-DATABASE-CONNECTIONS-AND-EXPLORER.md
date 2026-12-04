# NoteIT v3 Plan 2A: Database Workbench Connections, Drivers, Embedded PGlite & Catalog Explorer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the **Database Workbench** (`database.studio`, `WB-SQL`, `3.0.0-beta.0`) connection and catalog foundation (`DB-001` & `DB-002`): OS-encrypted Connection Manager (`safeStorage`), zero-setup embedded `PGlite` (WASM PostgreSQL), 5 relational driver adapters (`pg`, `oracledb` v6 Thin Mode, `node:sqlite`, `mysql2`, `tedious`), read-only connection enforcement, temporary unsaved sessions, and the Schema/Catalog Object Explorer.

**Architecture:** Place a single deep `DatabaseDriverAdapter` seam in Electron Main (`src/main/services/db-workbench/`). Credentials live exclusively in `secret.service.ts` (`wb.conn.<connectionId>`) or ephemeral Main-process memory for temporary connections — never in SQLite `configuration_json` or renderer state. Tier-1 deep catalog introspection (`schemas`, `tables`, `views`, `columns`, `primaryKeys`, `foreignKeys`, `indexes`, `constraints`, `routines`, `packages`, `triggers`) ships for `postgres`/`pglite`, `oracle`, and `sqlite`, while `mysql`/`mariadb` and `mssql` implement full connectivity, query execution, and `INFORMATION_SCHEMA` table/column/key introspection behind the exact same `DatabaseCatalogSnapshot` contract.

**Tech Stack:** Electron 35, React 19, TypeScript 5.7, `pg`, `@electric-sql/pglite`, `oracledb` (Thin mode default), `mysql2`, `tedious`, `node:sqlite`, Vitest 5.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.1 `DB-001`..`002`, `D8`) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A & 0B)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Node 22); work on branch `feat/v3-plan-2a` and bump `package.json` version to `"3.0.0-beta.0"`.
- **ASAR Packaging Safety**: Add `node_modules/@electric-sql/pglite/**` and `node_modules/oracledb/**` to `asarUnpack` in `electron-builder.yml` so WASM assets and optional Thick-mode bindings resolve cleanly in packaged Windows builds.
- **Credential & Read-Only Safety**:
  - Connection strings pasted with embedded passwords (`postgres://user:s3cr3t@host:5432/db`) MUST parse and strip the password out of `configuration_json` before saving, moving `s3cr3t` into `secret.service.ts`.
  - When `connection.readOnly === true`, block mutating statements (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `GRANT`, `MERGE`, `CALL` / anonymous PL/SQL `BEGIN..END`) at BOTH a pre-flight SQL lexer check AND driver session level (`SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY` on PG/PGlite, `DatabaseSync(..., { readOnly: true })` on SQLite, `READ ONLY` transaction wrapper where supported).
- **UI Craft & `antislop` (Mode 1: DURING)**: Mount inside `StandardWorkbenchShell` (`WB-SQL`), `ENERGY 1 / RHYTHM 2 / MOTION 1`, monochrome object icons (`Table`, `Eye`, `Key`, `Code`), Empty/Loading/Error states (`R-27`), zero em dashes (`—`) or `...` in UI copy (`R-02`).
- **Verification Environment (Windows)**: Install drivers and run `npm test`, `npm run build` with `BypassSandbox: true`; run `npm run typecheck` inside sandbox.

## Review Focus

1. **Password Leakage via Pasted Connection URI (`DB-001` / `PRD 9.3`)**: Creating or updating a connection profile from a full URI (`postgresql://admin:MyPass!23@10.0.0.5:5432/erp`) must never write `MyPass!23` into `workbench_connections.configuration_json` or return it over IPC, and driver connection errors echoing the URI must pass through `redactSecrets()` (pinned in Task 1).
2. **Read-Only Bypass via CTEs, Multi-Statement Queries, or Leading Comments**: A `readOnly: true` connection profile must reject `/* comment */ WITH del AS (DELETE FROM users RETURNING *) SELECT * FROM del;` and `SELECT 1; DROP TABLE users;` before execution and enforce engine-level read-only session state on `pglite` and `sqlite` (pinned in Task 2).
3. **`BigInt`, `Buffer`, `Date`, & Oracle `NUMBER` Serialization Across Electron IPC**: Querying `BIGINT` (`9007199254740993`), `NUMERIC(38,10)`, `BYTEA`/`BLOB`, or `TIMESTAMPTZ` columns must normalize cleanly into structured JSON-safe cell values (`string` for arbitrary-precision decimals / > `MAX_SAFE_INTEGER` ints, hex preview badge for binary buffers, ISO string for dates) without throwing `DataCloneError` or silently losing float precision (pinned in Task 3).
4. **Temporary Connection Cleanup on Tab Close / App Quit**: Ephemeral credentials created with `"Temporary session (do not save password)"` must live only in an in-memory `Map` in Main, never touch SQLite `secrets`, and be purged on disconnect/quit (pinned in Task 1).
5. **Packaged Build WASM Resolution for `PGlite`**: `electron-vite build` must externalize `pg`, `@electric-sql/pglite`, `oracledb`, `mysql2`, and `tedious` in the Main bundle and keep `electron-builder.yml` `asarUnpack` valid (pinned in Task 2).

---

## File Map

- Modify: `package.json` & `electron-builder.yml` — Bump to `"3.0.0-beta.0"`; install `pg`, `@types/pg`, `@electric-sql/pglite`, `oracledb`, `mysql2`, `tedious`, `@types/tedious`; unpack `@electric-sql/pglite` & `oracledb`.
- Create: `src/shared/db-workbench/types.ts` — Shared `DatabaseConnectionConfig`, `DatabaseCatalogSnapshot`, `DatabaseSchemaNode`, `DatabaseTableInfo`, `DatabaseColumnInfo`, `DatabaseForeignKeyInfo`, `DatabaseIndexInfo`, `DatabaseRoutineInfo`, `DatabaseCellValue`, `DatabaseQueryResult`, `NormalizedExplainNode`.
- Create: `src/shared/db-workbench/connection-uri.ts` + `connection-uri.test.ts` — Connection URI parser/redactor (`parseAndStripConnectionUri`) & SQL read-only pre-flight classifier (`assertReadOnlySafeSql`).
- Create: `src/main/services/db-workbench/driver-types.ts` & `cell-normalizer.ts` + `cell-normalizer.test.ts` — `DatabaseDriverAdapter` interface + lossless cell normalizer (`BigInt`, `Buffer`, `Date`, `null`, `''`, `0`).
- Create: `src/main/services/db-workbench/adapters/pglite-postgres.adapter.ts` + `sqlite.adapter.ts` + `pglite-sqlite.adapter.test.ts` — Real integration-tested PostgreSQL (`pg` + embedded `@electric-sql/pglite` stored per workspace/project or `:memory:`) and `node:sqlite` adapters with full catalog & routine/trigger/explain queries.
- Create: `src/main/services/db-workbench/adapters/oracle.adapter.ts` + `mysql.adapter.ts` + `mssql.adapter.ts` + `enterprise-adapters.test.ts` — `oracledb` Thin-default adapter (`ALL_TABLES`, `ALL_TAB_COLUMNS`, `ALL_CONSTRAINTS`, `ALL_IND_COLUMNS`, `ALL_OBJECTS` / `ALL_PROCEDURES` / `ALL_SOURCE` for packages & triggers), `mysql2` (`mysql` + `mariadb`), and `tedious` (`mssql`) adapters with unit-tested SQL catalog mappers and mock/driver error redaction.
- Create: `src/main/services/db-workbench/connection-manager.service.ts` + `connection-manager.service.test.ts` — Profile CRUD, temporary session store, connection pooling & cancellation registry (`AbortController` / `conn.break()` / `cancel`), and `DatabaseDriverAdapter` dispatch.
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts` — Expose `window.noteitAPI.database.*` (`listConnections`, `saveConnection`, `deleteConnection`, `testConnection`, `introspectCatalog`, `executeQuery`, `cancelQuery`, `explainQuery`).
- Create: `src/renderer/src/workbenches/database/database-workbench.manifest.ts`, `ConnectionModal.tsx`, `CatalogExplorerTree.tsx`, `ObjectInspectorPane.tsx`, `DatabaseWorkbenchView.tsx` — `WB-SQL` Connection Manager + Explorer + Object Relationship Inspector shell (ready for Plan 2B's SQL Editor & Data Grid).

---

### Task 1: Shared DB Types, Connection URI Secret Stripper & Read-Only SQL Guard

**Files:**
- Modify: `package.json` & `electron-builder.yml`
- Create: `src/shared/db-workbench/types.ts`
- Create: `src/shared/db-workbench/connection-uri.ts`
- Test: `src/shared/db-workbench/connection-uri.test.ts`

**Interfaces:**
- Produces:
  - `parseAndStripConnectionUri(uri: string): { engine: DatabaseEngine; sanitizedConfig: Record<string, unknown>; extractedSecret: string | null }`
  - `assertReadOnlySafeSql(sql: string): { allowed: true } | { allowed: false; reason: string }` (strips single-line `--`, block `/* */`, and single/double-quoted literals before scanning all statement tokens & CTE bodies).

- [ ] **Step 1: Install DB packages, bump `package.json` to `"3.0.0-beta.0"`, and update `electron-builder.yml` `asarUnpack`**

Run (`BypassSandbox: true`): `npm install pg @electric-sql/pglite oracledb mysql2 tedious && npm install -D @types/pg @types/tedious`

- [ ] **Step 2: Write failing tests in `src/shared/db-workbench/connection-uri.test.ts`**

Test:
1. `parseAndStripConnectionUri("postgresql://hr_user:S3cr3t%401@db.internal:5432/hrprod?sslmode=require")` extracts `extractedSecret: "S3cr3t@1"` and omits password from `sanitizedConfig`.
2. `assertReadOnlySafeSql` allows `SELECT`, `SHOW`, `EXPLAIN`, `PRAGMA table_info(...)`, and read-only `WITH cte AS (SELECT ...) SELECT ...`, while blocking `WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d`, `SELECT 1; UPDATE t SET x=1`, and Oracle `BEGIN proc(); END;`.

- [ ] **Step 3: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/connection-uri.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `types.ts` and `connection-uri.ts` and verify tests pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/connection-uri.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json electron-builder.yml src/shared/db-workbench/
git commit -m "feat(v3-db): add shared DB contracts, URI secret stripper, and read-only SQL lexer guard"
```

---

### Task 2: Lossless Cell Normalizer, `PGlite` / `pg` Adapter & `node:sqlite` Adapter

**Files:**
- Create: `src/main/services/db-workbench/driver-types.ts`
- Create: `src/main/services/db-workbench/cell-normalizer.ts`
- Test: `src/main/services/db-workbench/cell-normalizer.test.ts`
- Create: `src/main/services/db-workbench/adapters/pglite-postgres.adapter.ts`
- Create: `src/main/services/db-workbench/adapters/sqlite.adapter.ts`
- Test: `src/main/services/db-workbench/adapters/pglite-sqlite.adapter.test.ts`

**Interfaces:**
- Produces:
  - `normalizeDbCell(raw: unknown): DatabaseCellValue` (`{ kind: 'null' } | { kind: 'empty-string' } | { kind: 'number'; value: number } | { kind: 'bigint'; text: string } | { kind: 'boolean'; value: boolean } | { kind: 'string'; text: string } | { kind: 'bytes'; byteLength: number; hexPreview: string } | { kind: 'json'; text: string }`)
  - `pgliteAdapter`, `postgresAdapter`, `sqliteAdapter` implementing `DatabaseDriverAdapter`.

- [ ] **Step 1: Write failing integration tests in `cell-normalizer.test.ts` and `pglite-sqlite.adapter.test.ts`**

Using real in-process `PGlite` and temp-file `node:sqlite`:
1. Create 2 tables with PK, FK, index, view, and PL/pgSQL function in `PGlite`; assert `introspectCatalog` discovers every table, column type, PK, FK relationship, index, view, and function signature.
2. Insert `(NULL, '', 0, 9007199254740995, '\xDEADBEEF'::bytea)` and assert `executeQuery` distinguishes `'null'`, `'empty-string'`, `'number'` (`0`), `'bigint'` (`"9007199254740995"`), and `'bytes'` (`hexPreview: "deadbeef"`).
3. Assert `readOnly: true` connection rejects `INSERT` both pre-flight and via session transaction mode.

- [ ] **Step 2: Run tests to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/db-workbench/cell-normalizer.test.ts src/main/services/db-workbench/adapters/pglite-sqlite.adapter.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `driver-types.ts`, `cell-normalizer.ts`, `pglite-postgres.adapter.ts`, and `sqlite.adapter.ts`**

Share identical PostgreSQL `pg_catalog` introspection SQL between `pgliteAdapter` and `postgresAdapter`!

- [ ] **Step 4: Run tests to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/db-workbench/cell-normalizer.test.ts src/main/services/db-workbench/adapters/pglite-sqlite.adapter.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/db-workbench/driver-types.ts src/main/services/db-workbench/cell-normalizer.ts src/main/services/db-workbench/cell-normalizer.test.ts src/main/services/db-workbench/adapters/pglite-postgres.adapter.ts src/main/services/db-workbench/adapters/sqlite.adapter.ts src/main/services/db-workbench/adapters/pglite-sqlite.adapter.test.ts
git commit -m "feat(v3-db-adapters): add lossless cell normalizer and PGlite, PostgreSQL, and SQLite adapters"
```

---

### Task 3: Oracle (`oracledb` Thin), MySQL/MariaDB (`mysql2`) & SQL Server (`tedious`) Adapters

**Files:**
- Create: `src/main/services/db-workbench/adapters/oracle.adapter.ts`
- Create: `src/main/services/db-workbench/adapters/mysql.adapter.ts`
- Create: `src/main/services/db-workbench/adapters/mssql.adapter.ts`
- Test: `src/main/services/db-workbench/adapters/enterprise-adapters.test.ts`

**Interfaces:**
- Produces:
  - `oracleAdapter` (`oracledb.fetchAsString = [oracledb.NUMBER]` when precision > 15 or lossless mode, Thin mode by default, `ALL_TABLES` / `ALL_VIEWS` / `ALL_TAB_COLUMNS` / `ALL_CONSTRAINTS` / `ALL_CONS_COLUMNS` / `ALL_INDEXES` / `ALL_OBJECTS` for `PACKAGE`, `PACKAGE BODY`, `PROCEDURE`, `FUNCTION`, `TRIGGER`, `SEQUENCE`, plus `conn.break()` on `AbortSignal`).
  - `mysqlAdapter` (handles `'mysql'` & `'mariadb'` via `mysql2/promise`, `supportBigNumbers: true`, `bigNumberStrings: true`, `INFORMATION_SCHEMA` tables/columns/key_column_usage/statistics/routines + `KILL QUERY <threadId>` cancellation).
  - `mssqlAdapter` (`tedious` connection/request wrapper, `sys.tables`/`sys.columns`/`sys.foreign_keys`/`sys.indexes`/`sys.procedures` catalog mapper + `request.cancel()`).

- [ ] **Step 1: Write failing unit & mock-driver tests in `enterprise-adapters.test.ts`**

Verify catalog row-to-`DatabaseCatalogSnapshot` mapping for Oracle packages/procedures/FKs, MySQL `INFORMATION_SCHEMA` columns/indexes, and MSSQL `sys.*` metadata, parameter binding (`:param` for Oracle, `?` for MySQL, `@param` for MSSQL), cancellation hooks, and secret redaction on connection failures.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/db-workbench/adapters/enterprise-adapters.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `oracle.adapter.ts`, `mysql.adapter.ts`, and `mssql.adapter.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/db-workbench/adapters/enterprise-adapters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/db-workbench/adapters/oracle.adapter.ts src/main/services/db-workbench/adapters/mysql.adapter.ts src/main/services/db-workbench/adapters/mssql.adapter.ts src/main/services/db-workbench/adapters/enterprise-adapters.test.ts
git commit -m "feat(v3-db-adapters): add Oracle Thin, MySQL/MariaDB, and SQL Server driver adapters"
```

---

### Task 4: Connection Manager Service (`safeStorage` + Ephemeral Store) & IPC Bridge

**Files:**
- Create: `src/main/services/db-workbench/connection-manager.service.ts`
- Test: `src/main/services/db-workbench/connection-manager.service.test.ts`
- Modify: `src/shared/ipc-channels.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`

**Interfaces:**
- Consumes: `workbench.repository.ts`, `secret.service.ts`, all 6 engine adapters (`pglite`, `postgres`, `sqlite`, `oracle`, `mysql`/`mariadb`, `mssql`).
- Produces:
  - Built-in zero-config `"Local Sandbox (PGlite)"` default connection profile auto-available in every workspace.
  - `saveDatabaseConnection(input: SaveDbConnectionInput): WorkbenchConnection` (supports `ephemeralSecret?: boolean` storing secret in RAM only; otherwise encrypts into `secret.service` under `wb.conn.<id>`).
  - `testDatabaseConnection`, `introspectDatabaseCatalog`, `executeDatabaseQuery` (records `workbench_executions` row with redacted SQL summary & row count), `cancelDatabaseQuery(queryRunId: string)`, `disposeAllDatabaseSessions()` (wired to `app.on('before-quit')`).
  - Preload namespace `window.noteitAPI.database.*`.

- [ ] **Step 1: Write failing tests in `connection-manager.service.test.ts`**

Test:
1. Built-in `PGlite` sandbox profile connects, runs DDL/DML, and introspects catalog out-of-the-box with zero user configuration.
2. Persistent profile stores secret in `secret.service` (`hasSecret: true`, zero plaintext in `workbench_connections` table); `ephemeralSecret: true` keeps secret out of SQLite `secrets` table and clears it on `disposeAllDatabaseSessions()`.
3. Deleting a connection profile deletes both its `workbench_connections` row and its `wb.conn.<id>` encrypted secret.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/db-workbench/connection-manager.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `connection-manager.service.ts` and register `window.noteitAPI.database` IPC handlers**

- [ ] **Step 4: Run typecheck and tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/main/services/db-workbench/connection-manager.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/db-workbench/connection-manager.service.ts src/main/services/db-workbench/connection-manager.service.test.ts src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-db-manager): add encrypted Connection Manager, built-in PGlite sandbox, and database IPC"
```

---

### Task 5: Connection Manager UI, Catalog Explorer & Object Inspector (`WB-SQL` Shell)

**Files:**
- Create: `src/renderer/src/workbenches/database/database-workbench.manifest.ts`
- Create: `src/renderer/src/workbenches/database/ConnectionModal.tsx`
- Create: `src/renderer/src/workbenches/database/CatalogExplorerTree.tsx`
- Create: `src/renderer/src/workbenches/database/ObjectInspectorPane.tsx`
- Create: `src/renderer/src/workbenches/database/DatabaseWorkbenchView.tsx`
- Modify: `src/renderer/src/stores/useWorkbenchStore.ts` & `src/renderer/src/App.tsx`

- [ ] **Step 1: Implement `WB-SQL` manifest, Connection Profile Dialog (Form + Paste URI + Read-Only toggle + Ephemeral Secret checkbox + Test Connection feedback), searchable `CatalogExplorerTree`, and `ObjectInspectorPane` (Columns, PK/FK relationships, Indexes, Routine DDL)**

- [ ] **Step 2: Run full Plan 2A verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 0 type errors, 100% Vitest + build + existing E2E green.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/src/workbenches/database/ src/renderer/src/stores/useWorkbenchStore.ts src/renderer/src/App.tsx
git commit -m "feat(v3-db-explorer): add Database Workbench Connection Manager and Catalog Explorer UI"
```
