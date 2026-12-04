# NoteIT v3 Plan 3A: Database Migration Studio Core Engine, Compatibility Analyzer & CLI Adapters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the **Database Migration Studio** (`database.migration`, `WB-MIG`, `3.0.0-beta.2`) backend and domain engine (`MIG-001` through `MIG-007`): Migration Project lifecycle, immutable multi-file/directory & live-DB Oracle source import, 15-class Source Object Inventory, Oracle-to-PostgreSQL Compatibility Analyzer, 4-status Built-in TypeScript DDL & PL/SQL->PL/pgSQL Transpiler, Configurable Rule Engine, and optional local CLI adapters (`Ora2Pg`, `TransQLate`, `SQLGlot`).

**Architecture:** Separate conversion intelligence cleanly from UI and external runtimes through a `MigrationEngineAdapter` seam. Ship a zero-dependency TypeScript core (`OracleLexer`, `extractSourceInventory`, `analyzeOracleCompatibility`, `transpileOracleUnit`, `applyConversionRules`) so Windows users get instant offline inventory, hazard detection, and DDL/PLSQL conversion without Perl or Python installed, while `Ora2PgAdapter`, `TransqlateAdapter`, and `SqlglotAdapter` wrap `ExecutionService` when detected on the host machine.

**Tech Stack:** Electron 35 (Node 22), TypeScript 5.7, Zod 4, `ExecutionService` + `ArtifactService` (Plan 0A), `connection-manager.service.ts` (Plan 2A), Vitest 5.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.2 `MIG-001`..`007`, `D9`) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A, 0B, 2A)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Node 22); work on branch `feat/v3-plan-3a` and bump `package.json` version to `"3.0.0-beta.2"`.
- **Zero New Mandatory Native/Runtime Dependencies**: The built-in TypeScript migration engine uses zero external runtimes. External adapters (`ora2pg`, `transqlate`, `sqlglot`) are strictly optional, auto-detected via `ExecutionService`, and configurable via executable path overrides.
- **Honest 4-Status Classification (`MIG-005` Hard Requirement)**:
  - Every converted object and diagnostic item MUST be classified into one of: `'converted'`, `'needs_semantic_review'`, `'unsupported'`, or `'unanalyzable'`.
  - Never label any converted object `"Production Ready"` automatically; semantic review flags remain open until a human explicitly marks them reviewed in Plan 3B.
- **Source Immutability (`MIG-008`)**: Imported source files (`.sql`, `.pls`, `.pks`, `.pkb`, `.ddl`, `.txt`) are stored with `metadata.role = 'migration-source'` and never overwritten by conversion runs or rule previews.
- **Verification Environment (Windows)**: `npm run typecheck` inside sandbox; `npm test` and `npm run build` with `BypassSandbox: true`.

## Review Focus

1. **Oracle `q'[...]'` Quote Literals, `/` Slash Terminators & Nested `BEGIN..END` Breaking Object Inventory (`MIG-002` & `MIG-003`)**: Splitting multi-object Oracle `.sql`/`.pkb` scripts containing `q'[Don't split; CREATE TABLE fake ...]'`, nested `DECLARE..BEGIN..EXCEPTION..END;` blocks, and SQL*Plus `/` terminators must yield exact object boundaries without inventing phantom objects from strings/comments (pinned in Task 1).
2. **Oracle `NUMBER` Precision/Scale & Empty-String `''` vs `NULL` Semantic Hazards (`MIG-004` & `MIG-006`)**: Bare `NUMBER` -> `NUMERIC`, `NUMBER(10)` -> `BIGINT`, `NUMBER(9,0)` -> `INTEGER`, `NUMBER(18,2)` -> `NUMERIC(18,2)`, `DATE` -> `TIMESTAMP(0)` (flagged `'needs_semantic_review'`), and `WHERE col = ''` / `NVL(col, '')` must emit explicit empty-string vs `NULL` semantic review warnings (pinned in Task 2).
3. **PL/SQL Package Spec + Body Statefulness & Autonomous Transactions (`MIG-005` & `MIG-006`)**: Converting an Oracle `CREATE PACKAGE hr_pkg` + `CREATE PACKAGE BODY hr_pkg` must map routines into PostgreSQL `CREATE SCHEMA IF NOT EXISTS hr_pkg;` + `hr_pkg.<routine>(...)`, flag package-level mutable global variables as `'needs_semantic_review'` (session state mismatch), and classify `PRAGMA AUTONOMOUS_TRANSACTION` as `'unsupported'` and dynamic concatenated `EXECUTE IMMEDIATE v_sql` as `'unanalyzable'` (pinned in Task 3).
4. **Custom Rule Infinite Loops / Invalid User Regex (`MIG-007`)**: A user-defined custom rule with invalid regex syntax (`"[unclosed"`) or a zero-length match pattern (`""` / `^`) must validate safely without throwing uncaught exceptions or hanging conversion preview (pinned in Task 4).
5. **Graceful Missing Runtime & Non-Zero Exit Handling for `Ora2Pg` / `TransQLate` / `SQLGlot` Adapters**: When Perl/`ora2pg` is absent on Windows or returns a non-zero exit code, the CLI adapter must report `{ available: false, diagnostic }` or structured execution stderr via `ExecutionService` without crashing the migration project (pinned in Task 5).

---

## File Map

- Modify: `package.json:1-4` — Bump version to `"3.0.0-beta.2"`.
- Create: `src/shared/migration-studio/types.ts` — `MigrationEngineId` (`'builtin-ts' | 'ora2pg' | 'transqlate' | 'sqlglot'`), `MigrationObjectKind` (15 object types), `ConversionStatus` (`'converted' | 'needs_semantic_review' | 'unsupported' | 'unanalyzable'`), `SourceInventoryObject`, `CompatibilityFinding`, `MigrationConversionRule`, `ConvertedUnitResult`, `MigrationProjectSummary`.
- Create: `src/shared/migration-studio/oracle-inventory-parser.ts` + `oracle-inventory-parser.test.ts` — Block- and `q'[]'`-aware Oracle SQL/PLSQL splitter + 15-class `extractOracleObjectInventory()`.
- Create: `src/shared/migration-studio/oracle-compatibility-analyzer.ts` + `oracle-compatibility-analyzer.test.ts` — 18-rule deterministic compatibility scanner (`MIG-006`) producing line-accurate `CompatibilityFinding[]` + complexity score (`low` / `medium` / `high` / `manual-redesign`).
- Create: `src/shared/migration-studio/builtin-oracle-pg-transpiler.ts` + `builtin-oracle-pg-transpiler.test.ts` — Built-in TypeScript DDL, SQL expression (`NVL`, `DECODE`, `SYSDATE`, `SYSTIMESTAMP`, `seq.NEXTVAL`, `ROWNUM` simple `LIMIT`, `(+) ` warnings, `CONNECT BY` template flag), and PL/SQL (`FUNCTION`, `PROCEDURE`, `PACKAGE` -> `SCHEMA`, `TRIGGER` -> trigger function + `CREATE TRIGGER`, cursors, exceptions) transpiler with 4-status tagging.
- Create: `src/shared/migration-studio/rule-engine.ts` + `rule-engine.test.ts` — Built-in rule catalog + custom rule validator, per-object filter, dry-run `previewRuleImpact()`, and JSON rule-set import/export schema.
- Create: `src/main/services/migration-studio/cli-adapters.ts` + `migration-orchestrator.service.ts` + `migration-orchestrator.service.test.ts` — Runtime detector + `Ora2PgAdapter`, `TransqlateAdapter`, `SqlglotAdapter`, multi-file/directory & live-DB source importer, and project conversion orchestrator persisting immutable source & versioned target `WorkbenchArtifact` rows.
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts` — Expose `window.noteitAPI.migration.*`.

---

### Task 1: Oracle Block/Q-Quote Lexer & 15-Class Source Object Inventory (`MIG-002` & `MIG-003`)

**Files:**
- Modify: `package.json:1-4`
- Create: `src/shared/migration-studio/types.ts`
- Create: `src/shared/migration-studio/oracle-inventory-parser.ts`
- Test: `src/shared/migration-studio/oracle-inventory-parser.test.ts`

**Interfaces:**
- Produces:
  - `extractOracleObjectInventory(files: { fileName: string; content: string }[]): SourceInventoryObject[]` (detecting `table`, `sequence`, `view`, `materialized_view`, `index`, `constraint`, `function`, `procedure`, `package_spec`, `package_body`, `trigger`, `type`, `synonym`, `db_link`, `job`, plus extracted column count, line range, and referenced dependencies).

- [ ] **Step 1: Write failing tests in `src/shared/migration-studio/oracle-inventory-parser.test.ts`**

Feed a multi-statement Oracle script containing `CREATE TABLE`, `ALTER TABLE ... ADD CONSTRAINT`, `CREATE SEQUENCE`, `CREATE MATERIALIZED VIEW`, `CREATE OR REPLACE PACKAGE emp_pkg`, `CREATE OR REPLACE PACKAGE BODY emp_pkg` (with nested `BEGIN..END;` and `q'[CREATE TABLE not_real (x INT)]'` + SQL*Plus `/`), `CREATE PUBLIC DATABASE LINK`, and `DBMS_SCHEDULER.CREATE_JOB`; assert exact object counts, names, types, and line ranges with zero false positives from the `q'[...]'` literal.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/oracle-inventory-parser.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `types.ts` and `oracle-inventory-parser.ts`, and bump `package.json` to `"3.0.0-beta.2"`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/oracle-inventory-parser.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json src/shared/migration-studio/types.ts src/shared/migration-studio/oracle-inventory-parser.ts src/shared/migration-studio/oracle-inventory-parser.test.ts
git commit -m "feat(v3-migration): add q-quote-aware Oracle lexer and 15-class object inventory parser"
```

---

### Task 2: Oracle-to-PostgreSQL Compatibility Analyzer (`MIG-006`)

**Files:**
- Create: `src/shared/migration-studio/oracle-compatibility-analyzer.ts`
- Test: `src/shared/migration-studio/oracle-compatibility-analyzer.test.ts`

**Interfaces:**
- Produces:
  - `analyzeOracleCompatibility(objects: SourceInventoryObject[]): { findings: CompatibilityFinding[]; summaryByRule: Record<string, number>; statusBreakdown: Record<ConversionStatus, number> }`

- [ ] **Step 1: Write failing tests in `src/shared/migration-studio/oracle-compatibility-analyzer.test.ts`**

Verify exact line/rule detection across all `MIG-006` constructs: `VARCHAR2(50 BYTE)`, bare `NUMBER` vs `NUMBER(10,2)`, `DATE`, `''` empty-string comparison, `.NEXTVAL`/`.CURRVAL`, `ROWNUM`, `CONNECT BY PRIOR`, `NVL`/`DECODE`, `SYSDATE`/`SYSTIMESTAMP`, `(+) ` legacy outer join, `DBMS_OUTPUT` / `DBMS_LOCK` / `UTL_FILE`, `PRAGMA AUTONOMOUS_TRANSACTION`, package global variables, `SQLCODE` / `DUP_VAL_ON_INDEX`, and `EXECUTE IMMEDIATE`.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/oracle-compatibility-analyzer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/migration-studio/oracle-compatibility-analyzer.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/oracle-compatibility-analyzer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/migration-studio/oracle-compatibility-analyzer.ts src/shared/migration-studio/oracle-compatibility-analyzer.test.ts
git commit -m "feat(v3-migration): add 18-rule Oracle-to-PostgreSQL compatibility analyzer"
```

---

### Task 3: 4-Status Built-in TypeScript Oracle->PostgreSQL Transpiler (`MIG-004` & `MIG-005`)

**Files:**
- Create: `src/shared/migration-studio/builtin-oracle-pg-transpiler.ts`
- Test: `src/shared/migration-studio/builtin-oracle-pg-transpiler.test.ts`

**Interfaces:**
- Produces:
  - `transpileOracleObjectToPostgres(obj: SourceInventoryObject, customRules?: MigrationConversionRule[]): ConvertedUnitResult` (`targetSql`, `overallStatus: ConversionStatus`, `appliedRules: { ruleId: string; line: number; explanation: string }[]`, `warnings: CompatibilityFinding[]`).

- [ ] **Step 1: Write failing tests in `src/shared/migration-studio/builtin-oracle-pg-transpiler.test.ts`**

Pin:
1. Oracle `CREATE TABLE` with `VARCHAR2(120 CHAR)`, `NUMBER(10)`, `NUMBER(12,2)`, `CLOB`, `BLOB`, `RAW(16)`, `DEFAULT SYSDATE` converts cleanly to PostgreSQL `VARCHAR(120)`, `BIGINT`, `NUMERIC(12,2)`, `TEXT`, `BYTEA`, `BYTEA`, `DEFAULT CURRENT_TIMESTAMP(0)` with `'needs_semantic_review'` note on `DATE` -> `TIMESTAMP(0)`.
2. Simple PL/SQL function (`CREATE OR REPLACE FUNCTION calc_tax(p_amt IN NUMBER) RETURN NUMBER IS v_rate NUMBER := 0.11; BEGIN RETURN NVL(p_amt, 0) * v_rate; END;`) converts to valid executable PostgreSQL PL/pgSQL (`RETURNS NUMERIC LANGUAGE plpgsql AS $$ DECLARE v_rate NUMERIC := 0.11; BEGIN RETURN COALESCE(p_amt, 0) * v_rate; END; $$`) and passes syntax execution on real `PGlite`!
3. Oracle `PACKAGE` + `PACKAGE BODY` decomposes into `CREATE SCHEMA IF NOT EXISTS <pkg>` + schema-qualified PL/pgSQL functions/procedures, tagging package global variables as `'needs_semantic_review'`, `PRAGMA AUTONOMOUS_TRANSACTION` as `'unsupported'`, and `EXECUTE IMMEDIATE v_dynamic_sql` as `'unanalyzable'`.
4. Oracle `TRIGGER` converts into paired `CREATE OR REPLACE FUNCTION <trg>_fn() RETURNS TRIGGER` + `CREATE TRIGGER <trg> ... EXECUTE FUNCTION <trg>_fn()`.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/builtin-oracle-pg-transpiler.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/migration-studio/builtin-oracle-pg-transpiler.ts`**

- [ ] **Step 4: Run test (including executing converted DDL + PL/pgSQL inside `PGlite`!) to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/builtin-oracle-pg-transpiler.test.ts`
Expected: PASS (generated PostgreSQL DDL & PL/pgSQL compile and execute cleanly on `PGlite`).

- [ ] **Step 5: Commit**

```bash
git add src/shared/migration-studio/builtin-oracle-pg-transpiler.ts src/shared/migration-studio/builtin-oracle-pg-transpiler.test.ts
git commit -m "feat(v3-migration): add 4-status Oracle-to-PostgreSQL DDL and PL/SQL transpiler verified on PGlite"
```

---

### Task 4: Configurable Rule Engine & Impact Preview (`MIG-007`)

**Files:**
- Create: `src/shared/migration-studio/rule-engine.ts`
- Test: `src/shared/migration-studio/rule-engine.test.ts`

**Interfaces:**
- Produces:
  - `BUILTIN_CONVERSION_RULES: readonly MigrationConversionRule[]`
  - `validateCustomConversionRule(input: Partial<MigrationConversionRule>): { ok: true; rule: MigrationConversionRule } | { ok: false; error: string }`
  - `previewRuleImpact(rule: MigrationConversionRule, objects: SourceInventoryObject[]): { matchedObjects: number; totalReplacements: number; sampleDiffs: { objectName: string; beforeLine: string; afterLine: string }[] }`
  - `serializeRuleSet(rules: MigrationConversionRule[]): string` & `parseRuleSet(jsonText: string): MigrationConversionRule[]`

- [ ] **Step 1: Write failing tests in `src/shared/migration-studio/rule-engine.test.ts`**

Test enabling/disabling built-in rules, object-scoped custom replacement (`DBMS_RANDOM.VALUE` -> `random()`), `previewRuleImpact` before/after line samples, rejection of malformed regex `"[bad"` or zero-width infinite-loop regex `""`, and JSON rule-set export/import validation.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/rule-engine.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/migration-studio/rule-engine.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/rule-engine.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/migration-studio/rule-engine.ts src/shared/migration-studio/rule-engine.test.ts
git commit -m "feat(v3-migration-rules): add configurable conversion rule engine and impact previewer"
```

---

### Task 5: CLI Adapters (`Ora2Pg`, `TransQLate`, `SQLGlot`), Migration Orchestrator & IPC Seam

**Files:**
- Create: `src/main/services/migration-studio/cli-adapters.ts`
- Create: `src/main/services/migration-studio/migration-orchestrator.service.ts`
- Test: `src/main/services/migration-studio/migration-orchestrator.service.test.ts`
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts`

**Interfaces:**
- Consumes: `startProcessExecution` from `../execution.service`, `saveArtifact`/`readArtifactContent` from `../artifact.service`, `introspectDatabaseCatalog` from `../db-workbench/connection-manager.service`, `workbench.repository.ts`.
- Produces:
  - `detectMigrationEngines(customPaths?: Partial<Record<MigrationEngineId, string>>): Promise<MigrationEngineStatus[]>` (`builtin-ts` always `available: true`; probes `ora2pg --version`, `transqlate --version`, `python -m sqlglot --version` / `sqlglot --version`).
  - `importMigrationSources(projectId: string, paths: string[]): Promise<{ importedFiles: number; inventoryCount: number }>` (supports files & directories `.sql`/`.pls`/`.pks`/`.pkb`/`.ddl`/`.txt`, saving immutable source artifacts).
  - `extractMigrationSourcesFromConnection(projectId: string, connectionId: string, schema?: string): Promise<{ importedObjects: number }>`
  - `runMigrationConversion(input: { projectId: string; engineId: MigrationEngineId; objectIds?: string[] }): Promise<MigrationRunSummary>` (saves versioned converted target artifacts without touching source artifacts).
  - Preload namespace `window.noteitAPI.migration.*`.

- [ ] **Step 1: Write failing orchestrator & mock-CLI adapter tests in `migration-orchestrator.service.test.ts`**

Test directory import of `.sql` + `.pks` + `.pkb` files, preservation of immutable source artifacts across two re-conversion runs with custom rules, and graceful diagnostic return when `ora2pg` executable is missing or exits non-zero.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/migration-studio/migration-orchestrator.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `cli-adapters.ts`, `migration-orchestrator.service.ts`, and wire `window.noteitAPI.migration` IPC handlers**

- [ ] **Step 4: Run full Plan 3A verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
Expected: 0 type errors, 100% Vitest green, clean build.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/migration-studio/ src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-migration-orchestrator): add Ora2Pg/TransQLate/SQLGlot CLI adapters, source importer, and migration IPC"
```
