# NoteIT v3 Plan 2B: Database Workbench SQL Editor, Data Grid, Schema Diff & Query Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the **Database Workbench** (`database.studio`, `WB-SQL`, `3.0.0-beta.1`) implementing `DB-003` through `DB-008`: multi-tab schema-aware SQL Editor with parameterized queries & cancellation, virtualized Data Grid (`NULL` vs `''` vs `0`, inline PK-safe CRUD, CSV/JSON/SQL export), Visual Schema Designer & Schema Comparison DDL generator, Explain-Plan Visualizer, and SQL Snippet Library.

**Architecture:** Map `DatabaseCatalogSnapshot` from Plan 2A directly into `@codemirror/lang-sql` schema completion, extract parameterized bind tokens (`:param` / `$1`) via a pure SQL lexer that ignores string literals and comments, render result sets through a custom fixed-row-height viewport virtualizer (`VirtualizedDataGrid`) capable of smooth 50,000-row scrolling without extra npm packages, stage inline cell edits as previewable parameterized `UPDATE`/`INSERT`/`DELETE` transactions gated by primary keys and `readOnly === false`, and bridge `DatabaseCatalogSnapshot <-> DBML` so Schema Designer (`DB-005`) and Schema Comparison (`DB-006`) reuse NoteIT's proven ERD engine.

**Tech Stack:** Electron 35, React 19, TypeScript 5.7, `@codemirror/lang-sql`, `@codemirror/merge`, `@xyflow/react` / `DBMLStudio`, `sql-formatter`, Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.1 `DB-003`..`008`) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A, 0B, 2A)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Chromium 134+); work on branch `feat/v3-plan-2b` and bump `package.json` version to `"3.0.0-beta.1"`.
- **Zero New Dependencies in Plan 2B**: Build on `@codemirror/lang-sql`, `@codemirror/merge`, `sql-formatter`, and existing UI/diagram primitives.
- **Data Safety in Editable Data Grid (`DB-004`)**:
  - Inline cell editing/row deletion MUST require a discovered Primary Key on the target table AND `connection.readOnly === false`; tables/ad-hoc joins without a unique PK stay strictly read-only in the grid with a clear tooltip explaining why.
  - Staged edits show a `"Review & Apply Changes (N)"` SQL diff preview before committing inside a transaction.
- **UI Craft & `antislop` (Mode 1: DURING)**: `ENERGY 1 / RHYTHM 2 / MOTION 1`, `JetBrains Mono` `tabular-nums` for row indices, execution duration (`14.2 ms`), and numeric columns; distinct visual tokens for `NULL` (muted italic badge), empty string `''` (subtle `""` glyph), and `0`; Empty/Loading/Error states (`R-27`); zero em dashes (`—`) or `...` in UI copy (`R-02`).
- **One-Line Design Reasons (`R-31`)**:
  - *Why stage grid edits into a previewable SQL batch instead of committing on cell blur?* Accidental cell blurs on production databases cause silent data corruption; explicit batch review matches DataGrip/Beekeeper safety.
  - *Why convert `DatabaseCatalogSnapshot <-> DBML` for `DB-005`?* Reuses NoteIT's existing ERD layout/rendering engine and allows 1-click saving of any live database schema as a `diagram.dbml` or `database.schema` artifact.
- **Verification Environment (Windows)**: `npm run typecheck` inside sandbox; `npm test`, `npm run build`, `npx playwright test` with `BypassSandbox: true`.

## Review Focus

1. **False-Positive Bind Parameter Extraction Inside SQL Strings, Casts, & Comments (`DB-003`)**: Running `SELECT '2026-12-04T10:20:30'::timestamptz, ':not_a_param' -- :also_not` must detect **0** bind parameters (ignoring PostgreSQL `::type` casts, quoted strings, and comments) while accurately extracting `:customer_id` and `$1` in real predicates (pinned in Task 1).
2. **`NULL` vs Empty String `''` vs `0` Confusion on Grid Render, Copy, & Export (`DB-004`)**: Rendering, inline-editing, and exporting rows containing `NULL`, `''`, and `0` to CSV/JSON/SQL `INSERT` must preserve exact value semantics (`NULL` vs `''` vs `0`) without coercing `''` to `NULL` or `0` to empty (pinned in Task 2).
3. **Destructive Unscoped `UPDATE`/`DELETE` in Data Grid**: Attempting to generate a mutation batch for a view or a table lacking primary key columns must refuse mutation generation rather than emitting a broad `WHERE col1 = ... AND col2 = ...` statement that could affect duplicate rows (pinned in Task 2).
4. **Schema Diff Ordering & Destructive Drop Warnings (`DB-006`)**: Comparing two `DatabaseCatalogSnapshot` schemas must generate dependency-ordered DDL (create parent tables / add columns before FKs; drop FKs before dropped columns/tables) and explicitly flag destructive `DROP TABLE` / `DROP COLUMN` / narrowing type changes with warnings (pinned in Task 3).
5. **Explain Plan Cost & Full-Scan Highlighting Across Dialects (`DB-007`)**: Parsing PostgreSQL/`PGlite` `EXPLAIN (ANALYZE, FORMAT JSON)`, SQLite `EXPLAIN QUERY PLAN`, and Oracle `DBMS_XPLAN` text output must normalize into `NormalizedExplainNode[]`, accurately flagging `Seq Scan` / `TABLE ACCESS FULL` and `actualRows >> planRows` estimation skew (pinned in Task 4).

---

## File Map

- Modify: `package.json:1-4` — Bump version to `"3.0.0-beta.1"`.
- Create: `src/shared/db-workbench/sql-editor-utils.ts` + `sql-editor-utils.test.ts` — Statement splitter (selected statement vs statement-at-cursor), `extractSqlBindParameters()` (ignoring `::cast`, `'...'`, `"..."`, `$$...$$`, `--`, `/* */`), and `catalogToCodeMirrorSchema()`.
- Create: `src/shared/db-workbench/grid-mutations-export.ts` + `grid-mutations-export.test.ts` — PK-scoped staged edit SQL generator (`buildGridMutationBatch` per dialect), CSV / JSON / SQL `INSERT` result exporter preserving `NULL` vs `''` vs `0`, and `truncateLargeCellPreview()`.
- Create: `src/shared/db-workbench/schema-diff-dbml.ts` + `schema-diff-dbml.test.ts` — `catalogToDbml()`, `compareDatabaseCatalogs(source, target): SchemaDiffReport`, and dialect-aware migration DDL generator (`generateSchemaDiffSql`).
- Create: `src/shared/db-workbench/explain-parser.ts` + `explain-parser.test.ts` — Parsers for PostgreSQL JSON `EXPLAIN`, SQLite `EXPLAIN QUERY PLAN`, and Oracle `DBMS_XPLAN` -> `NormalizedExplainPlan` with scan/join/skew warnings.
- Modify: `src/main/services/db-workbench/connection-manager.service.ts` & `src/shared/ipc-channels.ts` & `src/preload/index.ts` & `src/main/index.ts` — Add transactional batch execution (`applyGridMutationBatch`), explain execution (`explainDatabaseQuery`), and SQL snippet CRUD (`workbench_templates`).
- Create: `src/renderer/src/workbenches/database/SqlEditorPane.tsx` — Multi-tab SQL editor (`Ctrl+Enter` execute, Cancel button, parameter prompt popover, Save Query / Save Snippet, Explain button).
- Create: `src/renderer/src/workbenches/database/VirtualizedDataGrid.tsx` — Viewport-virtualized data grid with column sort/filter, server pagination bar, `NULL`/`''`/`0` badges, large-field drawer inspector, staged edit review dialog, and CSV/JSON/SQL export + `"Save Result Artifact"`.
- Create: `src/renderer/src/workbenches/database/ExplainPlanPane.tsx`, `SchemaComparePane.tsx`, `SnippetLibraryPane.tsx` — Visual Explain tree, Schema Designer/Live Diff (`@codemirror/merge` + ERD), and searchable dialect Snippet Library.
- Modify: `src/renderer/src/workbenches/database/DatabaseWorkbenchView.tsx` — Integrate all `DB-003`..`008` panels cleanly inside `StandardWorkbenchShell`.
- Create: `e2e/v3-database-workbench.spec.ts` — Full E2E + Axe test against the built-in `PGlite` sandbox (DDL creation, catalog refresh, parameterized SQL query, grid inline edit + review commit, explain plan, schema export to Note `'artifact'` block).

---

### Task 1: SQL Statement Splitter, Bind-Parameter Lexer & CodeMirror Schema Mapper

**Files:**
- Modify: `package.json:1-4`
- Create: `src/shared/db-workbench/sql-editor-utils.ts`
- Test: `src/shared/db-workbench/sql-editor-utils.test.ts`

**Interfaces:**
- Produces:
  - `resolveActiveSqlStatement(docText: string, cursorOffset: number, selection?: { from: number; to: number }): { sql: string; startLine: number }` (respecting PL/SQL & PL/pgSQL `$$ ... $$` and `BEGIN ... END;` blocks without splitting mid-procedure!).
  - `extractSqlBindParameters(sql: string): string[]`
  - `catalogToCodeMirrorSchema(catalog: DatabaseCatalogSnapshot): { schema: Record<string, readonly string[]>; defaultSchema?: string }`

- [ ] **Step 1: Write failing tests in `src/shared/db-workbench/sql-editor-utils.test.ts`**

Pin PostgreSQL `::timestamptz` cast exclusion, dollar-quoted `$$ BEGIN ... END; $$` statement preservation, Oracle `CREATE OR REPLACE PROCEDURE ... BEGIN ... END;` preservation, and `:bind_name` / `$1` extraction outside quotes/comments.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/sql-editor-utils.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `sql-editor-utils.ts` and bump `package.json` to `"3.0.0-beta.1"`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/sql-editor-utils.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json src/shared/db-workbench/sql-editor-utils.ts src/shared/db-workbench/sql-editor-utils.test.ts
git commit -m "feat(v3-sql-editor): add block-aware SQL splitter, bind parameter lexer, and schema autocomplete mapper"
```

---

### Task 2: PK-Safe Grid Mutation Generator & Lossless Result Exporter (`DB-004`)

**Files:**
- Create: `src/shared/db-workbench/grid-mutations-export.ts`
- Test: `src/shared/db-workbench/grid-mutations-export.test.ts`

**Interfaces:**
- Produces:
  - `buildGridMutationBatch(input: { engine: DatabaseEngine; schema?: string; table: string; primaryKeyColumns: string[]; edits: GridRowMutation[] }): { ok: true; statements: { sql: string; params: unknown[]; previewSql: string }[] } | { ok: false; error: string }`
  - `serializeQueryResult(result: DatabaseQueryResult, format: 'csv' | 'json' | 'sql-insert', tableName?: string): string`

- [ ] **Step 1: Write failing tests in `src/shared/db-workbench/grid-mutations-export.test.ts`**

Pin:
1. Empty `primaryKeyColumns: []` returns `{ ok: false, error: 'Primary key required for inline editing.' }`.
2. `UPDATE` / `INSERT` / `DELETE` statements quote identifiers safely per engine (`"col"` for PG/Oracle/SQLite, `` `col` `` for MySQL, `[col]` for MSSQL) and distinguish setting a cell to `NULL` vs `''` vs `0`.
3. `serializeQueryResult` exports `NULL` as `NULL` in SQL / `null` in JSON / unquoted empty in CSV vs `""` quoted empty string, and preserves 64-bit `bigint` text cleanly.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/grid-mutations-export.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/db-workbench/grid-mutations-export.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/grid-mutations-export.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/db-workbench/grid-mutations-export.ts src/shared/db-workbench/grid-mutations-export.test.ts
git commit -m "feat(v3-data-grid): add PK-guarded grid mutation SQL builder and lossless CSV/JSON/SQL exporter"
```

---

### Task 3: Catalog <-> DBML Bridge & Dependency-Ordered Schema Comparison (`DB-005` & `DB-006`)

**Files:**
- Create: `src/shared/db-workbench/schema-diff-dbml.ts`
- Test: `src/shared/db-workbench/schema-diff-dbml.test.ts`

**Interfaces:**
- Consumes: `parseDBML`, `generateSQLFromDBML` from `@shared/dbml-parser`.
- Produces:
  - `catalogToDbml(catalog: DatabaseCatalogSnapshot, schemaFilter?: string): string`
  - `compareDatabaseCatalogs(source: DatabaseCatalogSnapshot, target: DatabaseCatalogSnapshot): SchemaDiffReport` (added/removed/modified tables, columns, data types, nullability, PK/FK constraints, indexes, plus `warnings: SchemaDiffWarning[]` for destructive drops/narrowing)
  - `generateSchemaDiffSql(diff: SchemaDiffReport, targetEngine: DatabaseEngine): string`

- [ ] **Step 1: Write failing tests in `src/shared/db-workbench/schema-diff-dbml.test.ts`**

Verify `catalogToDbml` round-trips tables + FKs into valid `parseDBML` AST, and `compareDatabaseCatalogs` + `generateSchemaDiffSql` emits FKs *after* newly created tables/columns, drops FKs *before* dropped tables/columns, and emits destructive-change warnings on `DROP COLUMN`.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/schema-diff-dbml.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/db-workbench/schema-diff-dbml.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/schema-diff-dbml.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/db-workbench/schema-diff-dbml.ts src/shared/db-workbench/schema-diff-dbml.test.ts
git commit -m "feat(v3-schema-diff): add catalog-to-DBML bridge and dependency-ordered schema diff DDL generator"
```

---

### Task 4: Multi-Dialect Explain Plan Analyzer (`DB-007`) & Transactional Batch/Snippet IPC

**Files:**
- Create: `src/shared/db-workbench/explain-parser.ts`
- Test: `src/shared/db-workbench/explain-parser.test.ts`
- Modify: `src/main/services/db-workbench/connection-manager.service.ts`
- Modify: `src/shared/ipc-channels.ts` & `src/preload/index.ts` & `src/main/index.ts`

**Interfaces:**
- Produces:
  - `parseExplainPlan(engine: DatabaseEngine, rawPayload: unknown): NormalizedExplainPlan` (tree of `NormalizedExplainNode` with `operation`, `relation`, `estimatedCost`, `estimatedRows`, `actualRows`, `actualTimeMs`, `filter`, and `badges: ('full-scan' | 'expensive-join' | 'row-estimate-skew' | 'index-hit')[]`).
  - IPC methods on `window.noteitAPI.database`: `applyMutationBatch`, `explainQuery`, `listSnippets`, `saveSnippet`, `deleteSnippet`.

- [ ] **Step 1: Write failing tests in `src/shared/db-workbench/explain-parser.test.ts`**

Pin PostgreSQL JSON `EXPLAIN (ANALYZE, FORMAT JSON)` (`Seq Scan` + `Nested Loop` with 20x actual-vs-plan row skew), SQLite `EXPLAIN QUERY PLAN` (`SCAN orders` vs `SEARCH orders USING INDEX`), and Oracle `DBMS_XPLAN` tabular output (`TABLE ACCESS FULL`).

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/db-workbench/explain-parser.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `explain-parser.ts` and wire `applyMutationBatch`, `explainQuery`, and SQL snippet CRUD (`workbench_templates`) in `connection-manager.service.ts` + IPC**

- [ ] **Step 4: Run typecheck and tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/shared/db-workbench/explain-parser.test.ts src/main/services/db-workbench/connection-manager.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/db-workbench/explain-parser.ts src/shared/db-workbench/explain-parser.test.ts src/main/services/db-workbench/connection-manager.service.ts src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-explain): add multi-dialect Explain Plan parser, transactional grid apply, and SQL snippet IPC"
```

---

### Task 5: SQL Editor, Virtualized Data Grid, Schema Designer/Diff & E2E Gate

**Files:**
- Create: `src/renderer/src/workbenches/database/SqlEditorPane.tsx`
- Create: `src/renderer/src/workbenches/database/VirtualizedDataGrid.tsx`
- Create: `src/renderer/src/workbenches/database/ExplainPlanPane.tsx`
- Create: `src/renderer/src/workbenches/database/SchemaComparePane.tsx`
- Create: `src/renderer/src/workbenches/database/SnippetLibraryPane.tsx`
- Modify: `src/renderer/src/workbenches/database/DatabaseWorkbenchView.tsx`
- Create: `e2e/v3-database-workbench.spec.ts`

- [ ] **Step 1: Implement `SqlEditorPane`, `VirtualizedDataGrid`, `ExplainPlanPane`, `SchemaComparePane`, and `SnippetLibraryPane` in `DatabaseWorkbenchView`**

Ensure `VirtualizedDataGrid` renders only visible rows (`overscan = 12`), exposes proper ARIA grid/table roles, displays `NULL` / `''` / `0` distinctly, and disables mutation controls when `connection.readOnly` is true or PK is absent.

- [ ] **Step 2: Write Playwright + Axe E2E spec in `e2e/v3-database-workbench.spec.ts`**

Against the built-in `PGlite` sandbox connection:
1. Execute `CREATE TABLE customers (id INT PRIMARY KEY, name TEXT, note TEXT); INSERT INTO customers VALUES (1, 'Ada', NULL), (2, 'Grace', '');`
2. Verify Catalog Explorer shows `customers`, run `SELECT * FROM customers WHERE id >= :min_id` with parameter `min_id = 1`, verify Data Grid distinguishes `NULL` vs `''`.
3. Stage an inline cell edit (`name: 'Ada Lovelace'`), review generated `UPDATE` SQL in the preview modal, commit, and verify persisted value.
4. Run `Explain Plan` (`Seq Scan` badge visible), export schema to DBML `'artifact'` block in the active Note page, and assert `assertZeroAxeViolations` in dark & light themes.

- [ ] **Step 3: Run full Plan 2B verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 100% unit + build + E2E + Axe WCAG AA green.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/src/workbenches/database/ e2e/v3-database-workbench.spec.ts
git commit -m "feat(v3-database-workbench): ship SQL Editor, virtualized Data Grid, Explain Plan, Schema Diff, and E2E suite"
```
