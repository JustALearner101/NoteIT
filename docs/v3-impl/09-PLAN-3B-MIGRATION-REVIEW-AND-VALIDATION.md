# NoteIT v3 Plan 3B: Database Migration Studio Review UI, PGlite/PG Validation & Bundle Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete **Database Migration Studio** (`database.migration`, `WB-MIG`, `3.0.0-rc.0`) implementing `MIG-008`, `MIG-009`, and `MIG-010`: side-by-side CodeMirror Merge Review with per-hunk accept/reject & rule/warning explanations, Target PostgreSQL Validation Engine executing against embedded `PGlite` or a live PostgreSQL test DB, object-count & schema comparison, Migration Assessment Report generator, and complete Migration Export Bundle.

**Architecture:** Build `MigrationValidationService` in Electron Main to execute converted target objects in topological dependency order (`schemas/types -> sequences -> tables -> constraints/indexes -> views -> routines -> triggers`) against an isolated disposable `PGlite` instance (or a selected non-production `postgres` connection from Plan 2A), introspecting the resulting catalog via Plan 2A's `introspectCatalog` to verify object counts, column data types, and user test queries. Pair it with a focused 4-panel `MigrationStudioView` (`StandardWorkbenchShell`: Object Inventory Explorer, Side-by-Side Merge Diff Editor, Compatibility & Rule Inspector, Validation & Assessment Console).

**Tech Stack:** Electron 35, React 19, TypeScript 5.7, `@codemirror/merge`, `@codemirror/lang-sql`, `@electric-sql/pglite` / `pg` (Plan 2A), Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.2 `MIG-008`..`010`) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A, 0B, 2A, 2B, 3A)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Chromium 134+); work on branch `feat/v3-plan-3b` and bump `package.json` version to `"3.0.0-rc.0"`.
- **Zero New Dependencies in Plan 3B**: Reuse `@codemirror/merge`, `@electric-sql/pglite`, `pg`, `sql-formatter`, and `StandardWorkbenchShell`.
- **Validation & Production-Readiness Honesty (`MIG-005` & `MIG-009`)**:
  - Validation against live `postgres` connections MUST refuse to run if `connection.readOnly === true` AND require explicit confirmation (`"Run validation DDL in isolated transaction / target test schema"`) so users never accidentally run migration DDL against a production database! Embedded disposable `PGlite` is the safe 1-click default.
  - Objects with unreviewed `'needs_semantic_review'`, `'unsupported'`, or `'unanalyzable'` warnings remain flagged `"Requires Semantic Review"` in the Assessment Report even when `PGlite` syntax/DDL execution passes!
- **UI Craft & `antislop` (Mode 1: DURING)**: `ENERGY 1 / RHYTHM 2 / MOTION 1`, clear 4-state status pills using theme semantic tokens (`converted`, `needs_semantic_review`, `unsupported`, `unanalyzable` — never color alone, always paired with icon + text label per `R-39`), Empty/Loading/Error states (`R-27`), zero em dashes (`—`) or `...` in UI copy (`R-02`).
- **One-Line Design Reasons (`R-31`)**:
  - *Why default `MIG-009` validation to an isolated disposable `PGlite` instance?* Gives deterministic PostgreSQL compiler & PL/pgSQL verification in `<500ms` offline with zero risk to external databases.
  - *Why keep immutable Oracle source on the left of `@codemirror/merge` and editable versioned PostgreSQL target on the right?* Preserves ground-truth auditability across multiple manual refinements and rule tweaks.
- **Verification Environment (Windows)**: `npm run typecheck` inside sandbox; `npm test`, `npm run build`, `npx playwright test` with `BypassSandbox: true`.

## Review Focus

1. **Out-of-Order DDL Failing Valid PostgreSQL Migrations (`MIG-009`)**: Validating a project imported alphabetically (`01_emp_view.sql`, `02_emp_table.sql`, `03_emp_seq.sql`) must sort execution topologically (`schemas/types -> sequences -> tables -> constraints/indexes -> views -> functions/procedures -> triggers`) so valid schemas don't fail with false `relation does not exist` errors (pinned in Task 1).
2. **Syntax Passing Treated as Semantic Readiness (`MIG-005` Guardrail)**: When an Oracle table with `DATE` -> `TIMESTAMP(0)` or `WHERE note = ''` compiles cleanly in `PGlite`, `MigrationAssessmentReport.readinessVerdict` must still report `'review_required'` (listing unacknowledged semantic warnings) until the engineer explicitly marks each semantic warning reviewed (pinned in Task 1 & Task 2).
3. **Manual Target Edits Clobbered by Re-Running Rules (`MIG-008`)**: Manually editing a converted PostgreSQL procedure in the Merge Review editor must save a new revision in conversion history and warn/ask before overwriting `hasManualEdits === true` units during a bulk project re-conversion (pinned in Task 2).
4. **Live PostgreSQL Validation Safety Guard**: Selecting a `readOnly: true` PostgreSQL connection as a validation target must reject execution immediately, and live non-PGlite validation must execute inside an isolated `noteit_mig_val_<shortId>` schema or rolled-back savepoint when dry-run mode is selected (pinned in Task 1).
5. **Complete Migration Export Bundle Integrity (`MIG-010`)**: Exporting a Migration Bundle must write dependency-ordered target `.sql` files, `compatibility-report.md`, `assessment-report.json`, `unresolved-objects.md`, `custom-rules.json`, and `noteit-project.json` cleanly to disk (pinned in Task 2 & Task 4).

---

## File Map

- Modify: `package.json:1-4` — Bump version to `"3.0.0-rc.0"`.
- Create: `src/shared/migration-studio/topological-order-and-report.ts` + `topological-order-and-report.test.ts` — Dependency topological sorter (`orderMigrationUnitsForExecution`), assessment report generator (`buildMigrationAssessmentReport` enforcing `MIG-005` review gates), and Markdown report renderer.
- Create: `src/main/services/migration-studio/migration-validator.service.ts` + `migration-validator.service.test.ts` — Disposable `PGlite` & guarded live-`pg` validation runner (`validateMigrationProject`), PostgreSQL error code/line mapper, source-vs-target object & column structure comparator, test-query verifier, manual-edit revision saver, and `exportMigrationDeliverables()` (`MIG-010`).
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts` — Add `validateProject`, `saveReviewedTargetUnit`, `acknowledgeWarning`, and `exportDeliverables` to `window.noteitAPI.migration`.
- Create: `src/renderer/src/workbenches/migration/migration-studio.manifest.ts` — `database.migration` (`WB-MIG`) manifest.
- Create: `src/renderer/src/workbenches/migration/InventoryExplorerPane.tsx` — Object inventory tree grouped by 15 object classes with 4-status badges & search filter.
- Create: `src/renderer/src/workbenches/migration/ConversionMergeReviewPane.tsx` — Side-by-side immutable Oracle vs editable PostgreSQL `@codemirror/merge` editor, hunk accept/reject, manual-edit lock indicator, and revision history picker.
- Create: `src/renderer/src/workbenches/migration/CompatibilityAndRulesPane.tsx` — Line-linked warning cards, rule explanation cards, `"Acknowledge Semantic Review"`, and custom rule editor with live `previewRuleImpact` modal.
- Create: `src/renderer/src/workbenches/migration/ValidationAndExportConsole.tsx` & `MigrationStudioView.tsx` — `PGlite`/PG validation runner, object count & table structure comparison table, unresolved object ledger, `"Save Assessment to Note"`, and `"Export Migration Bundle"`.
- Create: `e2e/v3-migration-studio.spec.ts` — Full E2E + Axe test covering Oracle `.sql` + `.pkb` import -> Compatibility Analysis -> Custom Rule preview -> Merge Review -> `PGlite` Validation -> Note `'artifact'` Assessment Report + Bundle Export.

---

### Task 1: Topological DDL Sorter, `PGlite`/PG Validation Runner & Honest Readiness Assessment (`MIG-009`)

**Files:**
- Modify: `package.json:1-4`
- Create: `src/shared/migration-studio/topological-order-and-report.ts`
- Test: `src/shared/migration-studio/topological-order-and-report.test.ts`
- Create: `src/main/services/migration-studio/migration-validator.service.ts`
- Test: `src/main/services/migration-studio/migration-validator.service.test.ts`

**Interfaces:**
- Produces:
  - `orderMigrationUnitsForExecution(units: ConvertedUnitResult[]): ConvertedUnitResult[]`
  - `validateMigrationProject(input: { projectId: string; targetMode: 'pglite' | 'postgres-connection'; connectionId?: string; dryRunRollback?: boolean; testQueries?: { name: string; sql: string }[] }): Promise<MigrationValidationReport>`
  - `buildMigrationAssessmentReport(input: { project: WorkbenchProject; inventory: SourceInventoryObject[]; units: ConvertedUnitResult[]; validation: MigrationValidationReport | null; acknowledgedWarningIds: ReadonlySet<string> }): MigrationAssessmentReport` (`readinessVerdict: 'blocked_unresolved' | 'review_required' | 'validated_and_reviewed'`).

- [ ] **Step 1: Write failing tests in `topological-order-and-report.test.ts` and `migration-validator.service.test.ts`**

Pin:
1. Reverse-ordered `[view, trigger, table_child_with_fk, table_parent, sequence]` sorts into `[sequence, table_parent, table_child_with_fk, view, trigger]` and executes 100% green on disposable `PGlite`, confirming matching table/column/function counts.
2. Syntax error in one procedure captures exact PostgreSQL SQLSTATE (`42601`) and line number without aborting validation of remaining independent objects, listing the broken procedure in `unresolvedObjects`.
3. Even when `PGlite` validation has 0 SQL errors, `readinessVerdict` stays `'review_required'` while any `'needs_semantic_review'` warning is unacknowledged, transitioning to `'validated_and_reviewed'` only after acknowledgement (and `'blocked_unresolved'` whenever any `'unsupported'` / `'unanalyzable'` / validation-failed unit remains).
4. Passing a `readOnly: true` connection to `validateMigrationProject` rejects immediately before opening a transaction.

- [ ] **Step 2: Run tests to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/topological-order-and-report.test.ts src/main/services/migration-studio/migration-validator.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `topological-order-and-report.ts` and `migration-validator.service.ts`, and bump `package.json` to `"3.0.0-rc.0"`**

- [ ] **Step 4: Run tests to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/migration-studio/topological-order-and-report.test.ts src/main/services/migration-studio/migration-validator.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json src/shared/migration-studio/topological-order-and-report.ts src/shared/migration-studio/topological-order-and-report.test.ts src/main/services/migration-studio/migration-validator.service.ts src/main/services/migration-studio/migration-validator.service.test.ts
git commit -m "feat(v3-migration-validation): add topological DDL sorter, PGlite/PG validator, and honest readiness assessment"
```

---

### Task 2: Manual-Edit Revision Protection, Deliverables Exporter (`MIG-010`) & IPC Bridge

**Files:**
- Modify: `src/main/services/migration-studio/migration-orchestrator.service.ts`
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts`
- Test: `src/main/services/migration-studio/migration-orchestrator.service.test.ts`

**Interfaces:**
- Produces:
  - `saveReviewedTargetUnit(input: { projectId: string; unitId: string; editedTargetSql: string; reviewNote?: string }): ConvertedUnitResult` (sets `hasManualEdits: true`, appends revision artifact, keeps original Oracle source untouched).
  - `acknowledgeCompatibilityWarning(input: { projectId: string; warningId: string; acknowledged: boolean }): void`
  - `exportMigrationDeliverables(projectId: string, targetDir: string): { targetDir: string; filesWritten: string[] }` (writes `sql/01_schemas.sql`..`sql/07_triggers.sql`, `reports/assessment-report.md`, `reports/compatibility-findings.json`, `reports/unresolved-objects.md`, `rules/custom-rules.json`, and portable `noteit-project.json`).

- [ ] **Step 1: Add failing tests for manual-edit protection & full deliverables export in `migration-orchestrator.service.test.ts`**

Verify re-running `runMigrationConversion` skips overwriting units where `hasManualEdits === true` unless `forceOverwriteManualEdits: true` is explicitly passed, and `exportMigrationDeliverables` emits all 5 required deliverable categories cleanly.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/migration-studio/migration-orchestrator.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement revision guard, warning acknowledgement, `exportMigrationDeliverables`, and IPC endpoints**

- [ ] **Step 4: Run typecheck and tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/main/services/migration-studio/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/migration-studio/ src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-migration-export): add manual-edit revision lock, warning acknowledgement, and deliverables exporter"
```

---

### Task 3: Migration Studio 4-Panel UI (`WB-MIG`)

**Files:**
- Create: `src/renderer/src/workbenches/migration/migration-studio.manifest.ts`
- Create: `src/renderer/src/workbenches/migration/InventoryExplorerPane.tsx`
- Create: `src/renderer/src/workbenches/migration/ConversionMergeReviewPane.tsx`
- Create: `src/renderer/src/workbenches/migration/CompatibilityAndRulesPane.tsx`
- Create: `src/renderer/src/workbenches/migration/ValidationAndExportConsole.tsx`
- Create: `src/renderer/src/workbenches/migration/MigrationStudioView.tsx`
- Modify: `src/renderer/src/stores/useWorkbenchStore.ts` & `src/renderer/src/App.tsx`

- [ ] **Step 1: Implement `WB-MIG` manifest and all 4 panels inside `StandardWorkbenchShell`**

Include runtime status pill bar (`Built-in TS Engine: Ready`, `Ora2Pg: Detected / Optional`, `TransQLate: Detected / Optional`), 4-status icon+text badges, side-by-side `@codemirror/merge` diff with click-to-jump from Compatibility Findings, Rule Impact Preview modal, 1-click `"Validate in Local PGlite"`, `"Embed Assessment in Active Note"`, and `"Export Migration Bundle"`.

- [ ] **Step 2: Run `npm run typecheck` and `npm test`**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/src/workbenches/migration/ src/renderer/src/stores/useWorkbenchStore.ts src/renderer/src/App.tsx
git commit -m "feat(v3-migration-ui): add Database Migration Studio review, rule preview, and validation UI"
```

---

### Task 4: End-to-End Oracle-to-PostgreSQL Migration Workflow & Accessibility Gate

**Files:**
- Create: `e2e/v3-migration-studio.spec.ts`

- [ ] **Step 1: Write Playwright + Axe E2E spec in `e2e/v3-migration-studio.spec.ts`**

Execute the full PRD Section 10.1 workflow end-to-end:
1. Create `"HR Oracle Migration"` project in `Migration Studio` (`WB-MIG`), import fixture Oracle `.sql` (tables + sequences + `DATE` + `NVL`) and `.pkb` (PL/SQL function).
2. Inspect Inventory & Compatibility warnings, preview and enable a custom conversion rule, review side-by-side Merge Diff, and acknowledge the `DATE -> TIMESTAMP(0)` semantic warning.
3. Click `"Validate in Local PGlite"`, assert all objects compile and structure comparison passes, embed the `database.migration` Assessment Report into a NoteIT Page, export deliverables to a temp folder and verify exported `.sql` + `assessment-report.md` exist on disk.
4. Run `assertZeroAxeViolations` in both `Obsidian Studio` and `Archival Vellum`.

- [ ] **Step 2: Run full Plan 3B verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 100% unit + build + E2E + Axe WCAG AA green.

- [ ] **Step 3: Commit**

```bash
git add e2e/v3-migration-studio.spec.ts
git commit -m "test(v3-migration-studio): add end-to-end Oracle-to-PostgreSQL migration and accessibility E2E suite"
```
