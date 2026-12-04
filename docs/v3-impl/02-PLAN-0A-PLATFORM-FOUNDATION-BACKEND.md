# NoteIT v3 Plan 0A: Platform Persistence, Execution & Project Bundle Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build NoteIT v3's platform backend foundation (`3.0.0-alpha.0`): pre-upgrade safety backup, `workbench_*` SQLite tables + FTS5 triggers, orphan-asset GC protection for artifacts, static Workbench/QuickTool registry validation, secret-redacting `ExecutionService`, content-addressed `ArtifactService`, portable `.noteit-project` bundle export/import, and typed preload/IPC channels.

**Architecture:** Introduce canonical domain types in `src/shared/types/workbench.ts` and pure registry validators in `src/shared/workbench-registry.ts`, then migrate `noteit-v2.db` atomically to `PRAGMA user_version = 300` after a `VACUUM INTO` safety snapshot. Encapsulate SQLite access inside `src/main/db/repository/workbench.repository.ts`, route large (> 64 KB) or binary artifacts through existing `asset.service.ts` SHA-256 content-addressed storage, run external processes via `ExecutionService` (`shell: false`, timeout, tree-kill, `redactSecrets()`), and expose Zod-validated `window.noteitAPI.workbench.*` IPC handlers.

**Tech Stack:** Electron 35 (Node 22 `node:sqlite`, `node:child_process`, `node:zlib`), TypeScript 5.7, Zod 4, Vitest 5.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md`

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Chromium 134+, Node 22); work on branch `feat/v3-plan-0a` and bump `package.json` version to `"3.0.0-alpha.0"`.
- **Zero New Dependencies in Plan 0A**: Use built-in `node:sqlite`, `node:child_process`, `node:crypto`, `node:fs`, `node:zlib`, and existing `zod`.
- **Data Durability**: Always execute `VACUUM INTO backups/noteit-pre-v3-<timestamp>.db` before migrating an existing DB with `PRAGMA user_version < 300` when any user rows exist.
- **Secret Safety**: Raw secret values from `secret.service.ts` must never be stored in `workbench_*` JSON columns, returned over IPC, or left unredacted in `workbench_executions` previews.
- **Verification Environment (Windows)**: Run `npm run typecheck` inside sandbox; run `npm test` and `npm run build` with `BypassSandbox: true`.

## Review Focus

1. **Orphan GC Deleting Live Workbench Artifacts**: Running `gcOrphanAssets()` after saving a > 64 KB `WorkbenchArtifact` or embedding an `'artifact'` block in a Note page/version snapshot must NEVER delete the backing `assets/<sha256>.<ext>` file (pinned in Task 3).
2. **Path Traversal (Zip-Slip) on `.noteit-project` Bundle Import**: Importing an untrusted project bundle manifest containing `../` or absolute `storagePath` entries must reject the import before writing any file outside the target directory, and imported projects must always default to `isTrusted: false` (pinned in Task 5).
3. **Secret Leakage in Execution History & Crash Recovery**: If a child process echoes an encrypted secret value to `stdout` or `stderr` or fails mid-run, `ExecutionService` must scrub the secret via `redactSecrets()` before persisting to `workbench_executions`, and any `'running'` row from a prior crash must transition to `'interrupted'` on startup (pinned in Task 4).
4. **Duplicate or Malformed Workbench Manifest Registration**: Registering a duplicate `manifest.id` or an invalid ID/permission token in `WorkbenchRegistry` must fail safely with a typed validation error without corrupting previously registered modules (pinned in Task 1).
5. **Idempotent v2 -> v3 Database Upgrade**: Calling `initDatabase()` twice on a populated v2 database must create the `noteit-pre-v3-*` backup once, migrate to `user_version = 300` without losing existing pages/assets/secrets, and treat subsequent boots as a fast no-op (pinned in Task 2).

---

## File Map

- Modify: `package.json:1-6` — Bump version `"2.0.0"` -> `"3.0.0-alpha.0"` and update description for NoteIT v3.
- Create: `src/shared/types/workbench.ts` — Canonical TypeScript interfaces locked in `01-V3-ARCHITECTURE-AND-ROADMAP.md` Section 2.
- Modify: `src/shared/types/domain.ts:45-107` — Add `'artifact'` to `BlockType`, optional `artifactId` / `artifactType` to `DocumentBlock`, and re-export `./workbench`.
- Create: `src/shared/workbench-registry.ts` + `src/shared/workbench-registry.test.ts` — Zod schemas + `createWorkbenchRegistry()` for first-party Workbenches and Quick Tools.
- Create: `src/main/db/migrations/v3.migration.ts` + `src/main/db/migrations/v3.migration.test.ts` — Pre-v3 `VACUUM INTO` safety snapshot, `workbench_*` tables, `workbench_artifacts_fts` triggers, `PRAGMA user_version = 300`, and `markInterruptedExecutions()`.
- Modify: `src/main/db/client.ts:11-39,72-165` — Include `'artifact'` blocks in `extractPlainTextFromPage()` and invoke `applyV3Migration(db, currentDbPath)` inside `initDatabase()`.
- Create: `src/main/db/repository/workbench.repository.ts` — Pure SQLite CRUD + FTS5 search (`searchWorkbenchArtifacts`) for projects, sessions, artifacts, executions, connections, templates, and rules.
- Create: `src/main/services/artifact.service.ts` + `src/main/services/artifact.service.test.ts` — Inline (<= 64 KB UTF-8) vs content-addressed (> 64 KB / binary via `asset.service.ts`) storage, read/resolve, export, and GC integration.
- Modify: `src/main/services/asset.service.ts:264-296` — Extend `collectReferencedAssetIds()` to include `workbench_artifacts.asset_id` and `'artifact'` block transitive asset references.
- Create: `src/main/services/execution.service.ts` + `src/main/services/execution.service.test.ts` — Centralized process runner (`shell: false`, `cwd` check, timeout, cancellation/tree-kill, 16 KB preview cap + artifact spillover, `redactSecrets()`, trust check).
- Create: `src/main/services/project-bundle.service.ts` + `src/main/services/project-bundle.service.test.ts` — Portable folder & `.noteit-project.json` (+ gzipped tar/bundle directory) export/import without SQLite dependency, path-traversal guard, and `linkedFolderPath` validation.
- Modify: `src/shared/ipc-channels.ts` & `src/preload/index.ts` & `src/main/index.ts` — Expose and register `window.noteitAPI.workbench.*` IPC endpoints + live execution stream events.

---

### Task 1: Canonical Workbench Types & Safe Registry Module

**Files:**
- Modify: `package.json:1-6`
- Create: `src/shared/types/workbench.ts`
- Modify: `src/shared/types/domain.ts:45-107`
- Create: `src/shared/workbench-registry.ts`
- Test: `src/shared/workbench-registry.test.ts`

**Interfaces:**
- Consumes: `zod`
- Produces:
  - All shared types in `01-V3-ARCHITECTURE-AND-ROADMAP.md` Section 2 (`WorkbenchManifest`, `QuickToolManifest`, `WorkbenchProject`, `WorkbenchSession`, `WorkbenchArtifact`, `WorkbenchExecution`, `WorkbenchConnection`, `WorkbenchTemplate`, `WorkbenchRule`, `ArtifactType`, `WorkbenchPermission`, `DatabaseEngine`).
  - `createWorkbenchRegistry(): WorkbenchRegistry` with methods:
    - `registerWorkbench(manifest: WorkbenchManifest): { ok: true } | { ok: false; error: string }`
    - `registerQuickTool(manifest: QuickToolManifest): { ok: true } | { ok: false; error: string }`
    - `getWorkbench(id: string): WorkbenchManifest | undefined`
    - `listWorkbenches(filter?: { category?: WorkbenchCategory; consumesArtifact?: ArtifactType }): WorkbenchManifest[]`
    - `getQuickTool(id: string): QuickToolManifest | undefined`
    - `listQuickTools(filter?: { category?: QuickToolCategory }): QuickToolManifest[]`

- [ ] **Step 1: Write the failing registry validation tests in `src/shared/workbench-registry.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { createWorkbenchRegistry } from './workbench-registry'

describe('WorkbenchRegistry', () => {
  it('registers valid workbench and filters compatible consumers by artifact type', () => {
    const reg = createWorkbenchRegistry()
    const res = reg.registerWorkbench({
      id: 'diagrams.modeling',
      name: 'Diagram & Schema Studio',
      shortName: 'Diagrams',
      code: 'WB-DIAG',
      description: 'DBML, Mermaid, and Graphviz modeling studio.',
      version: '3.0.0',
      category: 'diagrams',
      icon: 'Network',
      capabilities: ['diagram:edit'],
      permissions: ['artifacts:read', 'artifacts:write'],
      producedArtifacts: ['diagram.dbml', 'diagram.svg'],
      consumedArtifacts: ['diagram.dbml', 'database.schema']
    })
    expect(res).toEqual({ ok: true })
    expect(reg.listWorkbenches({ consumesArtifact: 'database.schema' }).map((w) => w.id)).toEqual([
      'diagrams.modeling'
    ])
  })

  it('rejects duplicate IDs and malformed ID tokens safely without corrupting registry', () => {
    const reg = createWorkbenchRegistry()
    reg.registerQuickTool({
      id: 'qt.json-format',
      name: 'JSON Formatter',
      code: 'QT-JSON',
      description: 'Format and validate JSON.',
      category: 'conversion',
      keywords: ['json', 'prettify'],
      inputContentTypes: ['application/json', 'text/plain'],
      outputContentTypes: ['application/json']
    })
    const dup = reg.registerQuickTool({
      id: 'qt.json-format',
      name: 'Duplicate',
      code: 'QT-DUP',
      description: 'Duplicate ID.',
      category: 'conversion',
      keywords: [],
      inputContentTypes: ['text/plain'],
      outputContentTypes: ['text/plain']
    })
    const badId = reg.registerQuickTool({
      id: 'INVALID ID!',
      name: 'Bad',
      code: 'QT-BAD',
      description: 'Invalid slug.',
      category: 'text',
      keywords: [],
      inputContentTypes: ['text/plain'],
      outputContentTypes: ['text/plain']
    })
    expect(dup.ok).toBe(false)
    expect(badId.ok).toBe(false)
    expect(reg.listQuickTools()).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run (`BypassSandbox: true`): `npx vitest run src/shared/workbench-registry.test.ts`
Expected: FAIL (`Cannot find module './workbench-registry'`).

- [ ] **Step 3: Implement `src/shared/types/workbench.ts`, update `domain.ts` & `package.json`, and implement `src/shared/workbench-registry.ts`**

Enforce ID pattern `/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/` and stamp code pattern `/^[A-Z]{2,4}-[A-Z0-9]{2,8}$/` via Zod `safeParse`; never throw uncaught errors from `registerWorkbench` / `registerQuickTool`. Bump `package.json` `"version"` to `"3.0.0-alpha.0"`.

- [ ] **Step 4: Run test and typecheck to verify pass**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/shared/workbench-registry.test.ts`
Expected: PASS (0 type errors, all assertions green).

- [ ] **Step 5: Commit**

```bash
git add package.json src/shared/types/workbench.ts src/shared/types/domain.ts src/shared/workbench-registry.ts src/shared/workbench-registry.test.ts
git commit -m "feat(v3-foundation): add canonical workbench contracts and validated registry"
```

---

### Task 2: SQLite v3 Schema Migration, Pre-Upgrade Backup & Workbench Repository

**Files:**
- Create: `src/main/db/migrations/v3.migration.ts`
- Modify: `src/main/db/client.ts:11-39,72-165`
- Create: `src/main/db/repository/workbench.repository.ts`
- Test: `src/main/db/migrations/v3.migration.test.ts`

**Interfaces:**
- Consumes: `DatabaseSync` from `node:sqlite`, `formatLocalTimestamp` from `@shared/date`, types from `@shared/types/workbench`.
- Produces:
  - `V3_SCHEMA_USER_VERSION = 300`
  - `applyV3Migration(db: DatabaseSync, dbFilePath: string): { migrated: boolean; backupPath: string | null }`
  - `markInterruptedExecutions(db: DatabaseSync, now?: number): number`
  - `workbench.repository.ts`:
    - `upsertProject(project: WorkbenchProject): WorkbenchProject`
    - `getProject(id: string): WorkbenchProject | null`
    - `listProjects(workbenchId?: string): WorkbenchProject[]`
    - `deleteProject(id: string): void`
    - `upsertSession(session: WorkbenchSession): WorkbenchSession`
    - `getSession(id: string): WorkbenchSession | null`
    - `listSessions(filter?: { workbenchId?: string; projectId?: string }): WorkbenchSession[]`
    - `deleteSession(id: string): void`
    - `insertOrUpdateArtifactRow(artifact: WorkbenchArtifact): WorkbenchArtifact`
    - `getArtifactRow(id: string): WorkbenchArtifact | null`
    - `listArtifactRows(filter?: { projectId?: string; workbenchId?: string; type?: ArtifactType; limit?: number }): WorkbenchArtifact[]`
    - `searchWorkbenchArtifacts(query: string, limit?: number): WorkbenchArtifact[]`
    - `deleteArtifactRow(id: string): void`
    - `insertExecution(exec: WorkbenchExecution): void`
    - `updateExecution(id: string, patch: Partial<WorkbenchExecution>): void`
    - `getExecution(id: string): WorkbenchExecution | null`
    - `listExecutions(filter?: { projectId?: string; workbenchId?: string; limit?: number }): WorkbenchExecution[]`
    - `upsertConnection(conn: Omit<WorkbenchConnection, 'hasSecret'>): void`
    - `getConnectionRow(id: string): Omit<WorkbenchConnection, 'hasSecret'> | null`
    - `listConnectionRows(workbenchId?: string, projectId?: string): Omit<WorkbenchConnection, 'hasSecret'>[]`
    - `deleteConnectionRow(id: string): void`
    - `upsertRule(rule: WorkbenchRule): WorkbenchRule`
    - `listRules(workbenchId: string, projectId?: string | null): WorkbenchRule[]`
    - `deleteRule(id: string): void`

- [ ] **Step 1: Write failing migration, FTS5 trigger & crash-sweep tests in `src/main/db/migrations/v3.migration.test.ts`**

Test three exact scenarios in a temp directory:
1. An existing v2 SQLite DB (`user_version = 0`) containing 1 `notebooks` row upgrades to `user_version = 300`, creates `backups/noteit-pre-v3-*.db`, preserves the notebook row, and is a no-op (`migrated: false, backupPath: null`) on a second `applyV3Migration` call.
2. Inserting, updating, and deleting a row in `workbench_artifacts` keeps `workbench_artifacts_fts` synchronized via SQLite triggers (`searchWorkbenchArtifacts('ora2pg')` returns the artifact on insert/update and `[]` after delete).
3. `markInterruptedExecutions(db, 1700000005000)` transitions rows with `status = 'running'` to `status = 'interrupted'` while leaving `'succeeded'` and `'failed'` rows untouched.

- [ ] **Step 2: Run test to verify it fails**

Run (`BypassSandbox: true`): `npx vitest run src/main/db/migrations/v3.migration.test.ts`
Expected: FAIL (`Cannot find module './v3.migration'`).

- [ ] **Step 3: Implement `v3.migration.ts`, `workbench.repository.ts`, and wire into `src/main/db/client.ts`**

In `v3.migration.ts`: check `PRAGMA user_version`; if `< 300` and existing `notebooks` or `pages` table has `COUNT(*) > 0`, run `VACUUM INTO '<dir>/backups/noteit-pre-v3-<timestamp>.db'` before executing the DDL transaction creating the 8 `workbench_*` tables + `workbench_artifacts_fts` triggers + indexes + `PRAGMA user_version = 300`. Call `applyV3Migration` and `markInterruptedExecutions` at the end of `initDatabase()` in `src/main/db/client.ts`.

- [ ] **Step 4: Run tests to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/main/db/migrations/v3.migration.test.ts src/main/services/workspace.service.test.ts`
Expected: PASS (all v3 migration + existing workspace persistence tests green).

- [ ] **Step 5: Commit**

```bash
git add src/main/db/migrations/v3.migration.ts src/main/db/migrations/v3.migration.test.ts src/main/db/repository/workbench.repository.ts src/main/db/client.ts
git commit -m "feat(v3-db): add pre-upgrade backup, workbench_* schema, FTS5 triggers, and repository"
```

---

### Task 3: Content-Addressed Artifact Service & Orphan Asset GC Protection

**Files:**
- Create: `src/main/services/artifact.service.ts`
- Modify: `src/main/services/asset.service.ts:264-296`
- Test: `src/main/services/artifact.service.test.ts`

**Interfaces:**
- Consumes: `importAssetFromBytes` / `getAssetFilePath` / `copyAssetFile` from `./asset.service`, `workbench.repository.ts`.
- Produces:
  - `INLINE_ARTIFACT_MAX_BYTES = 64 * 1024`
  - `saveArtifact(input: { id?: string; projectId?: string | null; workbenchId: string; type: ArtifactType; name: string; description?: string; contentType: string; content: string | Buffer; extension?: string; plainTextSummary?: string; metadata?: Record<string, unknown> }): WorkbenchArtifact`
  - `readArtifactContent(artifactId: string): { artifact: WorkbenchArtifact; buffer: Buffer; text: string | null }`
  - `exportArtifactToFile(artifactId: string, targetPath: string): { filePath: string; bytesWritten: number }`
  - `deleteArtifact(artifactId: string): { ok: true }`

- [ ] **Step 1: Write failing tests in `src/main/services/artifact.service.test.ts`**

Pin four cases:
1. Text payload `<= 64 KB` stores `inlineContent` directly (`assetId: null`) and is searchable via `searchWorkbenchArtifacts`.
2. Text or binary payload `> 64 KB` (e.g. `Buffer.alloc(80_000, 'a')`) stores `inlineContent: null` and a valid SHA-256 `assetId` in `assets/`.
3. Calling `gcOrphanAssets()` does NOT delete the `assets/<sha256>.<ext>` file while referenced by `workbench_artifacts.asset_id` OR while referenced by a `pages` / `page_versions` `'artifact'` block after the `workbench_artifacts` row is checked; deleting the artifact and having zero page references allows `gcOrphanAssets()` to reclaim the file.
4. `exportArtifactToFile` writes exact binary/UTF-8 bytes to disk without corruption.

- [ ] **Step 2: Run test to verify it fails**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/artifact.service.test.ts`
Expected: FAIL (`Cannot find module './artifact.service'`).

- [ ] **Step 3: Implement `artifact.service.ts` and extend `collectReferencedAssetIds()` in `asset.service.ts`**

In `asset.service.ts`: iterate `SELECT asset_id FROM workbench_artifacts WHERE asset_id IS NOT NULL` via `.iterate()` and add to `referenced`; also in `extractAssetIdsFromBlocksJson`, when `block.type === 'artifact'` and `typeof block.artifactId === 'string'`, lookup `asset_id` for that `artifactId` so historical `page_versions` snapshots remain protected. If `importAssetFromBytes` helper does not yet exist as a clean internal export in `asset.service.ts`, expose `importAssetBuffer(bytes: Buffer, fileName: string): AssetRecord`.

- [ ] **Step 4: Run tests to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/artifact.service.test.ts src/main/services/asset.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/artifact.service.ts src/main/services/artifact.service.test.ts src/main/services/asset.service.ts
git commit -m "feat(v3-artifacts): add hybrid inline/content-addressed ArtifactService and GC protection"
```

---

### Task 4: Centralized Execution Service with Secret Redaction, Timeout & Cancellation

**Files:**
- Create: `src/main/services/execution.service.ts`
- Test: `src/main/services/execution.service.test.ts`

**Interfaces:**
- Consumes: `spawn` from `node:child_process`, `redactSecrets` from `./secret.service`, `saveArtifact` from `./artifact.service`, `workbench.repository.ts`.
- Produces:
  - `EXECUTION_PREVIEW_MAX_BYTES = 16 * 1024`
  - `ExecuteProcessRequest`:
    ```ts
    export interface ExecuteProcessRequest {
      projectId?: string | null
      workbenchId: string
      operationType: ExecutionOperationType
      executable: string
      args: string[]
      cwd?: string
      envOverrides?: Record<string, string>
      stdinText?: string
      timeoutMs?: number // default 60_000, max 600_000
      requireTrustedProject?: boolean // default true when projectId is set
      secretValuesToRedact?: string[]
      onChunk?: (stream: 'stdout' | 'stderr', redactedText: string) => void
    }
    ```
  - `startProcessExecution(req: ExecuteProcessRequest): { executionId: string; completion: Promise<WorkbenchExecution> }`
  - `cancelExecution(executionId: string): boolean`
  - `listActiveExecutionIds(): string[]`

- [ ] **Step 1: Write failing execution tests in `src/main/services/execution.service.test.ts`**

Use `process.execPath` (`node -e "..."`) so tests run cross-platform without external CLIs:
1. Captures stdout/stderr, records `status: 'succeeded'`, `exitCode: 0`, and redacts both stored `secret.service` secrets and `secretValuesToRedact` from `commandSummary`, `stdoutPreview`, and `stderrPreview`.
2. Enforces `timeoutMs: 150` on a sleeping `node -e "setTimeout(()=>{}, 5000)"` process, killing it and recording `status: 'timed_out'`.
3. Supports mid-flight `cancelExecution(executionId)` -> `status: 'cancelled'`.
4. Rejects execution before spawning when `projectId` points to a project with `isTrusted === false` and `requireTrustedProject !== false`.
5. Spills stdout `> 16 KB` into a `WorkbenchArtifact` (`outputArtifactId !== null`) while keeping `stdoutPreview.length <= 16_384`.

- [ ] **Step 2: Run test to verify it fails**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/execution.service.test.ts`
Expected: FAIL (`Cannot find module './execution.service'`).

- [ ] **Step 3: Implement `src/main/services/execution.service.ts`**

Always call `spawn(req.executable, req.args, { cwd, env: sanitizedEnv, shell: false, windowsHide: true })`. Whitelist safe base environment variables (`PATH`, `SystemRoot`, `TEMP`, `TMP`, `HOME`, `USERPROFILE`, `LANG`) merged with `req.envOverrides` so random parent process secrets do not leak into child processes. On Windows cancellation/timeout, terminate child and invoke `taskkill /PID <pid> /T /F` best-effort if still alive.

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/execution.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/execution.service.ts src/main/services/execution.service.test.ts
git commit -m "feat(v3-execution): add isolated ExecutionService with timeout, cancellation, and secret redaction"
```

---

### Task 5: Portable `.noteit-project` Bundle Export/Import & Typed Workbench IPC Seam

**Files:**
- Create: `src/main/services/project-bundle.service.ts`
- Test: `src/main/services/project-bundle.service.test.ts`
- Modify: `src/shared/ipc-channels.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`

**Interfaces:**
- Consumes: `workbench.repository.ts`, `artifact.service.ts`, `execution.service.ts`, `zod`.
- Produces:
  - `exportProjectToDirectory(projectId: string, targetDir: string): { manifestPath: string; artifactCount: number }` (writes `noteit-project.json` + `artifacts/<safe-file>` + `rules.json` — zero SQLite dependency, zero secrets exported)
  - `importProjectFromDirectory(sourceDir: string): WorkbenchProject` (validates manifest via Zod, blocks `..` / absolute paths / symlinks escaping `sourceDir`, sets `isTrusted: false`)
  - `setProjectTrust(projectId: string, isTrusted: boolean): WorkbenchProject`
  - `linkProjectFolder(projectId: string, folderPath: string | null): WorkbenchProject`
  - Preload namespace `window.noteitAPI.workbench`:
    - `listProjects`, `upsertProject`, `deleteProject`, `setProjectTrust`, `linkProjectFolder`, `exportProject`, `importProject`
    - `listSessions`, `upsertSession`, `deleteSession`
    - `saveArtifact`, `readArtifact`, `listArtifacts`, `searchArtifacts`, `exportArtifact`, `deleteArtifact`
    - `runExecution`, `cancelExecution`, `listExecutions`, `onExecutionChunk`

- [ ] **Step 1: Write failing bundle & zip-slip tests in `src/main/services/project-bundle.service.test.ts`**

Pin three cases:
1. Round-trip export -> wipe DB -> import restores project metadata, rules, and both inline + large binary artifacts with `isTrusted: false` and strips `secretKeyRef` from exported metadata.
2. Tampered `noteit-project.json` with `relativePath: "../../evil.sql"` or `"C:\\Windows\\win.ini"` throws `Invalid bundle artifact path` and writes zero records to SQLite.
3. `setProjectTrust(project.id, true)` flips `isTrusted` to `true` persistently.

- [ ] **Step 2: Run test to verify it fails**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/project-bundle.service.test.ts`
Expected: FAIL (`Cannot find module './project-bundle.service'`).

- [ ] **Step 3: Implement `project-bundle.service.ts` and wire `window.noteitAPI.workbench` across `ipc-channels.ts`, `preload/index.ts`, and `main/index.ts`**

Validate every incoming IPC payload with Zod schemas before calling repository/service functions, and verify `event.senderFrame` matches the local renderer origin pattern used in `src/main/index.ts`.

- [ ] **Step 4: Run full Plan 0A verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
Expected: 0 type errors, 100% Vitest green (existing + 5 new suites), clean `electron-vite` build.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/project-bundle.service.ts src/main/services/project-bundle.service.test.ts src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-ipc): add portable project bundle export/import and workbench IPC bridge"
```
