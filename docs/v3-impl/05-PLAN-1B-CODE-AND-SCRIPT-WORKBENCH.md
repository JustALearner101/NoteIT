# NoteIT v3 Plan 1B: Development, Code & Local Script Workbench Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the **Code & Script Workbench** (`code.workbench`, `WB-CODE`, `3.0.0-alpha.3`) implementing `CODE-001` through `CODE-008`: multi-language CodeMirror 6 Scratchpad, lazy-loaded Formatter, Syntax & Complexity Diagnostics, Merge Diff & Patch Exporter, deterministic JSON/YAML/Schema/DBML-to-DTO Code Generator, Regex & String Laboratory with test suite, and isolated Local Script Runner backed by `ExecutionService`.

**Architecture:** Build deterministic code analysis, DTO/model code generation, unified diff generation, and regex test-case evaluation as pure TypeScript modules under `src/shared/code-workbench/`, lazy-load `prettier/standalone` plugins inside a dedicated async chunk so initial boot size stays untouched, and execute local scripts (`node`, `python`, `pwsh`, `bash`) exclusively through Plan 0A's `ExecutionService` with mandatory pre-run command/cwd/env inspection and project-trust enforcement.

**Tech Stack:** Electron 35, React 19, TypeScript 5.7, CodeMirror 6 (`@codemirror/lang-*` + `@codemirror/merge`), `prettier` (standalone plugins), `diff`, `sql-formatter`, Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.4 `CODE-001`..`008`, Section 13.4) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A, 0B, 1A)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Chromium 134+); work on branch `feat/v3-plan-1b` and bump `package.json` version to `"3.0.0-alpha.3"`.
- **Bundle Discipline**: Isolate `prettier` plugins inside `manualChunks` in `electron.vite.config.ts` and load via dynamic `import()` only when the user formats code inside `Code & Script Workbench`. Install only lightweightCodeMirror language packs needed (`@codemirror/lang-yaml`, `@codemirror/lang-xml`, `@codemirror/lang-java`, `@codemirror/lang-go`) plus `prettier` and `diff` (`@types/diff`).
- **Execution Security (`PRD 13.4`)**:
  - `Local Script Runner` MUST display the resolved executable, exact argument list, working directory (`cwd`), and environment overrides before execution, never auto-run imported scripts, block untrusted projects (`isTrusted === false`), and support instant cancellation + timeout (`1s`–`300s`).
- **UI Craft & `antislop` (Mode 1: DURING)**: Build inside `StandardWorkbenchShell` (`WB-CODE`), `ENERGY 1 / RHYTHM 2 / MOTION 1`, monochrome chrome icons, single `--accent-cobalt` / `--cta-bg` run action, `color-mix(in oklab, ...)`, Empty/Loading/Error states (`R-27`), zero em dashes (`—`) or `...` in UI copy (`R-02`).
- **One-Line Design Reasons (`R-31`)**:
  - *Why 4 focused workspace modes (`Scratchpad & Format`, `Compare & Patch`, `DTO & Schema Generator`, `Regex Lab`) + collapsible bottom `Script Runner Console` inside `StandardWorkbenchShell`?* Keeps all code transformations within one project/artifact context instead of fragmenting them into four disconnected Workbenches.
- **Verification Environment (Windows)**: Install packages and run `npm test`, `npm run build`, `npx playwright test` with `BypassSandbox: true`; run `npm run typecheck` inside sandbox.

## Review Focus

1. **Catastrophic Backtracking (ReDoS) Freezing Renderer in Regex Lab (`CODE-007`)**: Evaluating a pathological regex (`(a+)+$`) against `"aaaaaaaaaaaaaaaaaaaaaaaaaaaa!"` must execute inside a cancellable `Web Worker` / `worker_threads` timeout (`500ms` guard), reporting `"Regex evaluation timed out (backtracking limit)"` instead of hanging the UI thread (pinned in Task 3).
2. **DTO Generator Edge Cases (`null`, Heterogeneous Arrays, Reserved Keywords, Nested Objects)**: Generating TypeScript, Zod, Java DTO, C# POCO, or SQL DDL from JSON containing `null` fields, mixed `[1, "two"]` arrays, nested child objects, or identifiers like `"class"` / `"user-id"` must sanitize property names safely and preserve `@JsonProperty` / `[JsonPropertyName]` annotations without emitting broken syntax (pinned in Task 2).
3. **Untrusted Project & Missing Runtime Handling in Local Script Runner (`CODE-008`)**: Attempting to run a Python or PowerShell script when `project.isTrusted === false` must block with an explicit `"Grant Project Trust"` gate, and missing runtimes (`python` not installed on Windows) must return a clear actionable runtime diagnostic instead of an opaque `ENOENT` crash (pinned in Task 4).
4. **Prettier Bundle Leakage Into Startup Chunk**: `electron-vite build` must keep `prettier` isolated in its own lazy chunk so the startup renderer bundle does not regress (pinned in Task 1).
5. **Three-Pane Diff & Unified Patch Fidelity (`CODE-004`)**: Exporting a `.patch` unified diff from `Compare & Patch` must produce standard unified diff headers/hunks parseable back accurately, including trailing-newline differences (pinned in Task 1).

---

## File Map

- Modify: `package.json` & `electron.vite.config.ts` — Bump to `"3.0.0-alpha.3"`; install `prettier`, `diff`, `@types/diff`, `@codemirror/lang-yaml`, `@codemirror/lang-xml`, `@codemirror/lang-java`, `@codemirror/lang-go`; isolate `prettier` in `manualChunks`.
- Create: `src/shared/code-workbench/code-formatter-analyzer.ts` + `code-formatter-analyzer.test.ts` — Lazy multi-language formatter (`ts`, `js`, `json`, `yaml`, `xml`, `html`, `css`, `markdown`, `sql`), syntax/bracket/JSON/YAML diagnostics, line/function complexity metrics, and `createUnifiedPatch` diff helper.
- Create: `src/shared/code-workbench/dto-generator.ts` + `dto-generator.test.ts` — Deterministic AST inference from JSON sample, JSON Schema, or NoteIT DBML (`parseDBML`) -> TypeScript `interface`, `zod` schema, Java 21 Record / Jackson DTO, C# `record` / `System.Text.Json` class, and PostgreSQL `CREATE TABLE` DDL.
- Create: `src/shared/code-workbench/regex-lab.ts` + `regex-lab.worker.ts` + `regex-lab.test.ts` — Timeout-guarded regex evaluator (`evaluateRegexWithTimeout`), match/capture-group breakdown, replacement preview, multi-case pass/fail assertion suite, deterministic token-by-token regex AST explanation, and built-in curated regex library.
- Create: `src/main/services/script-runner.service.ts` + `src/main/services/script-runner.service.test.ts` — Runtime detector (`node`, `python`, `pwsh`, `bash`), temporary scratch script lifecycle + cleanup, and `ExecutionService` orchestration for `CODE-008`.
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts` — Add `window.noteitAPI.codeWorkbench.detectRuntimes` & `runScratchScript`.
- Create: `src/renderer/src/workbenches/code/code-workbench.manifest.ts`, `CodeWorkbenchView.tsx`, `DtoGeneratorPane.tsx`, `RegexLabPane.tsx`, `ScriptRunnerConsole.tsx` — Full `WB-CODE` UI mounted in `StandardWorkbenchShell`.
- Create: `e2e/v3-code-workbench.spec.ts` — Playwright + Axe E2E suite testing Scratchpad formatting, JSON->TypeScript/Java DTO generation + Artifact save, Regex test cases, and Local Node.js Script execution + cancellation.

---

### Task 1: Multi-Language Formatter, Diagnostics, Unified Diff & Bundle Isolation

**Files:**
- Modify: `package.json`
- Modify: `electron.vite.config.ts`
- Create: `src/shared/code-workbench/code-formatter-analyzer.ts`
- Test: `src/shared/code-workbench/code-formatter-analyzer.test.ts`

**Interfaces:**
- Produces:
  - `SupportedCodeLanguage = 'typescript' | 'javascript' | 'python' | 'java' | 'csharp' | 'go' | 'sql' | 'bash' | 'powershell' | 'html' | 'css' | 'json' | 'yaml' | 'xml' | 'markdown' | 'plaintext'`
  - `formatCodeSnippet(code: string, lang: SupportedCodeLanguage, opts?: { tabWidth?: number; useTabs?: boolean; lineEnding?: 'lf' | 'crlf'; sqlDialect?: 'postgresql' | 'plsql' | 'mysql' | 'sqlite' | 'transactsql' }): Promise<{ ok: boolean; formatted: string; error?: string }>`
  - `analyzeCodeSnippet(code: string, lang: SupportedCodeLanguage): { lineCount: number; nonEmptyLines: number; importCount: number; maxNestingDepth: number; estimatedCyclomaticComplexity: number; diagnostics: { line: number; severity: 'error' | 'warning'; message: string }[] }`
  - `buildUnifiedCodePatch(fileName: string, original: string, modified: string): { patch: string; additions: number; deletions: number }`

- [ ] **Step 1: Install packages and bump `package.json` to `"3.0.0-alpha.3"`**

Run (`BypassSandbox: true`): `npm install prettier diff @codemirror/lang-yaml @codemirror/lang-xml @codemirror/lang-java @codemirror/lang-go && npm install -D @types/diff`

- [ ] **Step 2: Write failing tests in `src/shared/code-workbench/code-formatter-analyzer.test.ts`**

Test formatting TS/JSON/YAML/HTML/CSS/SQL with `lf` vs `crlf` and `tabWidth`, syntax diagnostics on broken JSON/YAML/unbalanced brackets, complexity metrics, and unified patch generation with exact `+`/`-` counts.

- [ ] **Step 3: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/code-workbench/code-formatter-analyzer.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `code-formatter-analyzer.ts` (using dynamic `import('prettier/standalone')` + language plugins) and add `prettier` chunk rule in `electron.vite.config.ts`**

- [ ] **Step 5: Run tests and verify production build chunking**

Run: `npm run typecheck`, (`BypassSandbox: true`) `npx vitest run src/shared/code-workbench/code-formatter-analyzer.test.ts`, and (`BypassSandbox: true`) `npm run build`
Expected: PASS; `out/renderer/assets/` emits separate `prettier-*.js` lazy chunk.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json electron.vite.config.ts src/shared/code-workbench/code-formatter-analyzer.ts src/shared/code-workbench/code-formatter-analyzer.test.ts
git commit -m "feat(v3-code): add lazy Prettier/SQL formatter, code analyzer, and unified patch builder"
```

---

### Task 2: Deterministic Code & DTO Generator (`CODE-005` & `CODE-006`)

**Files:**
- Create: `src/shared/code-workbench/dto-generator.ts`
- Test: `src/shared/code-workbench/dto-generator.test.ts`

**Interfaces:**
- Consumes: `parseDBML` from `@shared/dbml-parser`, `yaml`.
- Produces:
  - `DtoSourceKind = 'json' | 'yaml' | 'json-schema' | 'dbml'`
  - `DtoTargetKind = 'typescript-interface' | 'zod-schema' | 'java-record' | 'csharp-record' | 'postgres-ddl'`
  - `generateCodeModels(input: { sourceKind: DtoSourceKind; targetKind: DtoTargetKind; rootName: string; content: string }): { ok: true; code: string; artifactType: ArtifactType } | { ok: false; error: string }`

- [ ] **Step 1: Write failing tests in `src/shared/code-workbench/dto-generator.test.ts`**

Pin:
1. JSON with nested object, nullable field (`"deleted_at": null`), mixed array (`[1, "a"]`), and kebab/reserved keys (`"user-id"`, `"class"`) generates valid TypeScript interfaces, Zod schemas, Java 21 `@JsonProperty("user-id")` records, and C# `[JsonPropertyName("user-id")]` records.
2. DBML schema input generates strongly typed TypeScript entity interfaces and `zod` validators matching column nullability.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/code-workbench/dto-generator.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/code-workbench/dto-generator.ts` via an intermediate `IrSchemaNode` AST**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/code-workbench/dto-generator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/code-workbench/dto-generator.ts src/shared/code-workbench/dto-generator.test.ts
git commit -m "feat(v3-code): add JSON/YAML/Schema/DBML to TS, Zod, Java, C#, and SQL DTO generator"
```

---

### Task 3: ReDoS-Guarded Regex & String Laboratory (`CODE-007`)

**Files:**
- Create: `src/shared/code-workbench/regex-lab.ts`
- Create: `src/shared/code-workbench/regex-lab.worker.ts`
- Test: `src/shared/code-workbench/regex-lab.test.ts`

**Interfaces:**
- Produces:
  - `evaluateRegexWithTimeout(req: { pattern: string; flags: string; sample: string; replacement?: string; testCases?: { id: string; input: string; shouldMatch: boolean }[]; timeoutMs?: number }): Promise<RegexLabResult>`
  - `explainRegexPattern(pattern: string, flags: string): { token: string; explanation: string }[]`
  - `BUILTIN_REGEX_PRESETS` (ISO 8601 timestamp, IPv4/CIDR, Semantic Version, UUID, Log Severity Line, SQL `:bind_param`).

- [ ] **Step 1: Write failing tests in `src/shared/code-workbench/regex-lab.test.ts`**

Test capture group indices/names (`/d` indices flag), `$1` / `$<name>` replacement preview, test-case pass/fail assertions, deterministic token explanation (`^`, `\d+`, `(?<year>...)`), and `timeoutMs: 120` cleanly terminating catastrophic `(a+)+$` on `"a".repeat(32) + "!"` with `timedOut: true`.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/code-workbench/regex-lab.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `regex-lab.ts` and `regex-lab.worker.ts` (using Node `worker_threads` / Web `Worker` termination on timeout)**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/code-workbench/regex-lab.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/code-workbench/regex-lab.ts src/shared/code-workbench/regex-lab.worker.ts src/shared/code-workbench/regex-lab.test.ts
git commit -m "feat(v3-regex-lab): add worker-isolated ReDoS-safe regex evaluator, test runner, and explainer"
```

---

### Task 4: Local Script Runner Service (`CODE-008`) & IPC Seam

**Files:**
- Create: `src/main/services/script-runner.service.ts`
- Test: `src/main/services/script-runner.service.test.ts`
- Modify: `src/shared/ipc-channels.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`

**Interfaces:**
- Consumes: `startProcessExecution` / `cancelExecution` from `./execution.service`, `getProject` from `../db/repository/workbench.repository`.
- Produces:
  - `ScriptRuntimeId = 'node' | 'python' | 'pwsh' | 'bash'`
  - `detectScriptRuntimes(): Promise<{ id: ScriptRuntimeId; available: boolean; executable: string; version: string | null }[]>`
  - `runLocalScratchScript(input: { projectId?: string | null; runtime: ScriptRuntimeId; code: string; args?: string[]; cwd?: string; envOverrides?: Record<string, string>; timeoutMs?: number }): Promise<WorkbenchExecution>` (writes temp script under `os.tmpdir()/noteit-scripts/<uuid>.<ext>`, runs via `ExecutionService`, and removes temp script in `finally`).

- [ ] **Step 1: Write failing tests in `src/main/services/script-runner.service.test.ts`**

Test:
1. `node` runtime executes a scratch JS script, captures stdout/stderr, cleans up the temp `.mjs` file on completion/failure, and records a `workbench_executions` entry.
2. Untrusted project (`isTrusted: false`) rejects execution before writing/spawning.
3. Unavailable runtime returns a clean error summary `"Runtime '<id>' was not found on PATH"` without crashing.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/script-runner.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `script-runner.service.ts` and expose `window.noteitAPI.codeWorkbench` in IPC/preload/main**

Note: Inside Electron packaged runtime where `process.execPath` is `NoteIT.exe`, set `ELECTRON_RUN_AS_NODE=1` in `envOverrides` when `runtime === 'node'` if system `node` is absent so `node` scripts ALWAYS work out-of-the-box on every Windows user machine!

- [ ] **Step 4: Run test to verify pass**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/main/services/script-runner.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/script-runner.service.ts src/main/services/script-runner.service.test.ts src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-script-runner): add isolated local script runner with runtime detection and cleanup"
```

---

### Task 5: Code & Script Workbench UI (`WB-CODE`) & E2E Gate

**Files:**
- Create: `src/renderer/src/workbenches/code/code-workbench.manifest.ts`
- Create: `src/renderer/src/workbenches/code/DtoGeneratorPane.tsx`
- Create: `src/renderer/src/workbenches/code/RegexLabPane.tsx`
- Create: `src/renderer/src/workbenches/code/ScriptRunnerConsole.tsx`
- Create: `src/renderer/src/workbenches/code/CodeWorkbenchView.tsx`
- Modify: `src/renderer/src/stores/useWorkbenchStore.ts` & `src/renderer/src/App.tsx`
- Create: `e2e/v3-code-workbench.spec.ts`

- [ ] **Step 1: Implement `WB-CODE` manifest and UI panes inside `StandardWorkbenchShell`**

Include explicit pre-execution command preview (`Executable`, `Working Directory`, `Timeout`, `Trust Status`) inside `ScriptRunnerConsole`, `"Save as Artifact"` (`code.source`, `code.diff`, `code.dto`), and `"Embed in Active Note"`.

- [ ] **Step 2: Write Playwright + Axe E2E spec in `e2e/v3-code-workbench.spec.ts`**

Verify opening `Code & Script Workbench` (`WB-CODE`), formatting messy TypeScript, generating a Java Record DTO from JSON and saving as `code.dto` artifact, running Regex Lab test assertions, executing a Node.js scratch script (`console.log(21 * 2)`) and verifying `42` in console history, plus `assertZeroAxeViolations` in dark & light themes.

- [ ] **Step 3: Run full Plan 1B verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 100% green across all unit, build, E2E, and WCAG AA tests.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/src/workbenches/code/ src/renderer/src/stores/useWorkbenchStore.ts src/renderer/src/App.tsx e2e/v3-code-workbench.spec.ts
git commit -m "feat(v3-code-workbench): ship Code & Script Workbench UI and E2E verification"
```
