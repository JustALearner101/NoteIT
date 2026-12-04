# NoteIT v3 Plan 4B: API Workbench OpenAPI Studio, GraphQL, WS/SSE, Mock Server, Sandboxed Test Runner & v3.0.0 Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete **API Workbench** (`api.studio`, `WB-API`) and finalize the **`NoteIT v3.0.0`** milestone (`API-006` through `API-010`): OpenAPI 3.0/3.1 Studio (validation, interactive reference, version diff, collection & TypeScript SDK stub generator), GraphQL Explorer, WebSocket & SSE Inspector, Local Loopback Mock Server (`127.0.0.1`), and the Declarative + Worker-Sandboxed API Test Runner.

**Architecture:** Validate and dereference OpenAPI 3.0/3.1 specs locally (blocking external remote `$ref` SSRF by default), compose OpenAPI schemas with Plan 1B's `dto-generator.ts` to emit client stubs and request collections, run WebSocket (`ws`) / SSE streams and the Loopback Mock Server (`node:http` bound strictly to `127.0.0.1`) inside Electron Main with automatic lifecycle disposal, and execute pre/post-response JS test scripts inside a disposable `worker_threads` worker running a frozen `node:vm` context (`timeout: 3000ms`, zero Node I/O globals, gated by `project.isTrusted === true`) alongside always-safe Declarative Assertions.

**Tech Stack:** Electron 35 (Node 22 `node:http`, `node:vm`, `node:worker_threads`), React 19, TypeScript 5.7, `ajv`, `ajv-formats`, `graphql`, `ws`, Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.3 `API-006`..`010`, Section 10.1, `D10`, `D11`) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plans 0A–4A)

## Global Constraints

- **Target Runtime, Branch & Release Milestone**: Electron 35 (Chromium 134+); work on branch `feat/v3-plan-4b` and bump `package.json` version to **`"3.0.0"`** (`description: "NoteIT v3.0 — Offline-First Extensible Engineering & Knowledge Workbench"`).
- **Dependency Discipline**: Install ONLY MIT-licensed `ajv`, `ajv-formats`, `graphql`, `ws`, and `@types/ws`. Isolate `graphql` inside `manualChunks` in `electron.vite.config.ts` so initial renderer boot stays lean.
- **Security Hard Gates (`PRD 13.4` & `D10`)**:
  - **Untrusted Script Block**: Pre-request and post-response JS scripts MUST refuse execution when `project.isTrusted === false` (while Declarative Assertions continue working safely).
  - **VM + Worker Escape & Hang Protection**: Script sandbox runs in a spawned `worker_threads` `Worker` (`resourceLimits: { maxOldGenerationSizeMb: 64 }`) with `vm.runInNewContext` (`timeout: 3000`, `microtaskMode: 'afterEvaluate'`), null-prototype sandbox exposing ONLY frozen `req`, `res`, `env` (`get`/`set`), and `expect`; if a script spins in a tight loop, `worker.terminate()` kills the OS thread cleanly after `3200ms`.
  - **Mock Server Binding & SSRF Guard**: Mock server binds strictly to `'127.0.0.1'` (never `'0.0.0.0'`), and OpenAPI `$ref` resolution resolves ONLY internal `#/...` pointers (rejecting `http://` / `file://` external `$ref`s).
- **UI Craft & `antislop` (Mode 1: DURING)**: `ENERGY 1 / RHYTHM 2 / MOTION 1`, monochrome chrome icons, single `--accent-cobalt` / `--cta-bg` primary CTA, Empty/Loading/Error states (`R-27`), zero em dashes (`—`) or `...` in UI copy (`R-02`), full dark/light theme parity (`R-34`).
- **Verification Environment (Windows)**: Install packages and run `npm test`, `npm run build`, `npx playwright test` with `BypassSandbox: true`; run `npm run typecheck` inside sandbox.

## Review Focus

1. **Sandbox Breakout or Infinite Loop in Pre/Post Test Scripts (`API-006` / `PRD 13.4`)**: Running `while(true){}` or `this.constructor.constructor('return process')()` inside a post-response test script must neither access Node `process`/`require` nor hang Electron Main, terminating cleanly within `3.5s` with `status: 'script_error'` or `'timed_out'` (pinned in Task 3).
2. **External `$ref` SSRF / Recursive Circular `$ref` Stack Overflow in OpenAPI Studio (`API-007`)**: Validating an OpenAPI spec containing recursive `#/components/schemas/TreeNode` self-references or an external `$ref: "http://169.254.169.254/latest"` must detect cycles gracefully without `RangeError: Maximum call stack size exceeded` and reject external `$ref`s without making network calls (pinned in Task 1).
3. **Orphaned Mock Server Port & WebSocket Leak on Tab Close / App Quit (`API-008` & `API-010`)**: Stopping a mock project, closing its session, or quitting NoteIT must close active `node:http` listeners and open `ws` sockets cleanly so port `EADDRINUSE` leaks never occur (pinned in Task 2).
4. **OpenAPI Breaking-Change Diff Accuracy (`API-007`)**: Comparing OpenAPI v1 vs v2 must classify removed endpoints, removed enum variants, or newly required request fields as `'breaking'`, while classifying newly added optional response fields or new endpoints as `'non-breaking'` (pinned in Task 1).
5. **Cross-Workbench Composability End-to-End (`PRD Section 10.1`)**: Importing an OpenAPI spec -> generating an API Collection + Mock routes -> running the API Test Runner against the local Mock Server -> saving `api.test-report` and embedding it into a NoteIT Page must work 100% offline with 0 `@axe-core/playwright` violations (pinned in Task 5).

---

## File Map

- Modify: `package.json` & `electron.vite.config.ts` — Bump version to `"3.0.0"`; install `ajv`, `ajv-formats`, `graphql`, `ws`, `@types/ws`; isolate `graphql` in `manualChunks`.
- Create: `src/shared/api-workbench/openapi-studio.ts` + `openapi-studio.test.ts` — Local-only cycle-safe OpenAPI 3.0/3.1 validator, example request & `ApiRequestSpec` collection generator, TypeScript typed fetch client generator (reusing `dto-generator.ts`), and `compareOpenApiSpecs()` breaking/non-breaking diff engine.
- Create: `src/shared/api-workbench/graphql-utils.ts` + `graphql-utils.test.ts` — GraphQL syntax validator/formatter (`graphql`), operation selector, and introspection response -> `GraphqlSchemaSummary` mapper.
- Create: `src/main/services/api-workbench/mock-and-realtime.service.ts` + `mock-and-realtime.service.test.ts` — `127.0.0.1` loopback Mock Server (`startMockServer`, `stopMockServer`, template interpolation `{{$uuid}}`/`{{$isoTimestamp}}`/`{{req.params.*}}`, latency simulation, live request log), `ws` WebSocket session manager, and `undici` SSE stream reader + `disposeAllApiSessions()`.
- Create: `src/main/services/api-workbench/test-script.worker.ts` + `api-test-runner.service.ts` + `api-test-runner.service.test.ts` — Declarative assertion evaluator (`status`, `latencyMs`, `header`, `jsonPath` via `evaluateSafeJsonPath`, `jsonSchema` via `ajv`) + worker-isolated frozen-`vm` script runner + sequential/parallel collection runner emitting `api.test-report` `WorkbenchArtifact`.
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts` — Wire OpenAPI, GraphQL, Mock Server, WS/SSE events, and Test Runner endpoints on `window.noteitAPI.apiWorkbench`, and call `disposeAllApiSessions()` on `before-quit`.
- Create: `src/renderer/src/workbenches/api/OpenApiStudioPane.tsx`, `GraphqlExplorerPane.tsx`, `RealtimeWsSsePane.tsx`, `MockServerPane.tsx`, `ApiTestRunnerPane.tsx` — UI sub-studios integrated into `ApiWorkbenchView.tsx`.
- Modify: `docs/ROADMAP.md` — Record NoteIT `v3.0.0` Extensible Workbench architecture & shipped capabilities summary.
- Create: `e2e/v3-api-workbench.spec.ts` — Full offline E2E + Axe composability verification (`OpenAPI -> Collection + Mock Server -> Test Runner -> Note Artifact Report`).

---

### Task 1: Cycle-Safe Offline OpenAPI 3.0/3.1 Validator, Diff, Collection & SDK Generator (`API-007`)

**Files:**
- Modify: `package.json` & `electron.vite.config.ts`
- Create: `src/shared/api-workbench/openapi-studio.ts`
- Test: `src/shared/api-workbench/openapi-studio.test.ts`

**Interfaces:**
- Consumes: `yaml` (Plan 1A), `ajv`, `ajv-formats`, `generateCodeModels` from `@shared/code-workbench/dto-generator` (Plan 1B).
- Produces:
  - `parseAndValidateOpenApi(rawText: string): OpenApiValidationResult` (supports YAML & JSON OpenAPI `3.0.x` / `3.1.x`, resolves internal `#/...` `$ref`s with cycle-detection memoization, rejects external `http://` / `file://` `$ref`s).
  - `generateCollectionFromOpenApi(spec: ParsedOpenApiSpec, baseUrlVar?: string): { folders: ApiFolderItem[]; requests: ApiRequestSpec[]; mockRoutes: MockRouteDefinition[] }`
  - `generateTypeScriptClientFromOpenApi(spec: ParsedOpenApiSpec): string`
  - `compareOpenApiSpecs(beforeText: string, afterText: string): OpenApiDiffReport` (`breakingChanges`, `nonBreakingChanges`).

- [ ] **Step 1: Install packages (`ajv`, `ajv-formats`, `graphql`, `ws`, `@types/ws`), update `electron.vite.config.ts`, and bump `package.json` to `"3.0.0"`**

Run (`BypassSandbox: true`): `npm install ajv ajv-formats graphql ws && npm install -D @types/ws`

- [ ] **Step 2: Write failing tests in `src/shared/api-workbench/openapi-studio.test.ts`**

Pin:
1. Valid OpenAPI 3.1 YAML with recursive `TreeNode` `$ref` validates cleanly and generates sample requests + mock routes + typed TypeScript fetch client without infinite recursion.
2. External `$ref: "http://internal/secret.yaml"` returns a validation error without network access.
3. `compareOpenApiSpecs` flags removed `DELETE /users/{id}` and newly required `email` property as `'breaking'`, and added `GET /health` as `'non-breaking'`.

- [ ] **Step 3: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/openapi-studio.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `src/shared/api-workbench/openapi-studio.ts` and verify tests pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/openapi-studio.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json electron.vite.config.ts src/shared/api-workbench/openapi-studio.ts src/shared/api-workbench/openapi-studio.test.ts
git commit -m "feat(v3-openapi): add cycle-safe offline OpenAPI 3.0/3.1 validator, diff, collection, and TS client generator"
```

---

### Task 2: GraphQL Utilities, Loopback Mock Server & WebSocket/SSE Service (`API-008`..`010`)

**Files:**
- Create: `src/shared/api-workbench/graphql-utils.ts`
- Test: `src/shared/api-workbench/graphql-utils.test.ts`
- Create: `src/main/services/api-workbench/mock-and-realtime.service.ts`
- Test: `src/main/services/api-workbench/mock-and-realtime.service.test.ts`

**Interfaces:**
- Produces:
  - `formatAndValidateGraphql(query: string): { ok: true; formatted: string; operations: string[] } | { ok: false; error: string; line?: number }`
  - `summarizeIntrospectionSchema(introspectionData: unknown): GraphqlSchemaSummary`
  - `startLoopbackMockServer(config: { serverId: string; port?: number; routes: MockRouteDefinition[]; onRequestLogged?: (entry: MockRequestLogEntry) => void }): Promise<{ serverId: string; host: '127.0.0.1'; port: number }>` (`port: 0` auto-assigns free OS port in tests/default!)
  - `stopLoopbackMockServer(serverId: string): Promise<void>`
  - `openWebSocketSession`, `sendWebSocketFrame`, `closeWebSocketSession`, `startSseStream`, `stopSseStream`, `disposeAllApiSessions()`.

- [ ] **Step 1: Write failing tests in `graphql-utils.test.ts` and `mock-and-realtime.service.test.ts`**

Test:
1. `formatAndValidateGraphql` formats queries/mutations, extracts multiple named operations, and reports line numbers on syntax errors.
2. `startLoopbackMockServer` binds strictly to `127.0.0.1`, matches `/users/:id` path params, interpolates `{{req.params.id}}` and `{{$uuid}}`, honors simulated latency, logs incoming requests, and releases the port immediately on `stopLoopbackMockServer` / `disposeAllApiSessions`.
3. `openWebSocketSession` connects to an ephemeral local `WebSocketServer`, exchanges frames bidirectionally, exports session transcript artifact, and closes cleanly.

- [ ] **Step 2: Run tests to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/graphql-utils.test.ts src/main/services/api-workbench/mock-and-realtime.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `graphql-utils.ts` and `mock-and-realtime.service.ts`**

- [ ] **Step 4: Run tests to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/graphql-utils.test.ts src/main/services/api-workbench/mock-and-realtime.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/api-workbench/graphql-utils.ts src/shared/api-workbench/graphql-utils.test.ts src/main/services/api-workbench/mock-and-realtime.service.ts src/main/services/api-workbench/mock-and-realtime.service.test.ts
git commit -m "feat(v3-api-realtime-mock): add GraphQL utilities, 127.0.0.1 Mock Server, and WebSocket/SSE session manager"
```

---

### Task 3: Declarative Assertions & Worker-Sandboxed API Test Runner (`API-006`)

**Files:**
- Create: `src/main/services/api-workbench/test-script.worker.ts`
- Create: `src/main/services/api-workbench/api-test-runner.service.ts`
- Test: `src/main/services/api-workbench/api-test-runner.service.test.ts`
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts`

**Interfaces:**
- Consumes: `sendApiHttpRequest` (`api-http.service.ts`), `evaluateSafeJsonPath`, `ajv`, `saveArtifact`, `getProject`.
- Produces:
  - `runApiTestCollection(input: { projectId: string | null; requests: ApiRequestSpec[]; environment?: ApiEnvironment; executionMode: 'sequential' | 'parallel'; maxConcurrency?: number }): Promise<ApiCollectionTestReport>` (saves `api.test-report` `WorkbenchArtifact` + `workbench_executions` row).

- [ ] **Step 1: Write failing security & runner tests in `src/main/services/api-workbench/api-test-runner.service.test.ts`**

Pin:
1. Declarative assertions (`status === 200`, `jsonPath $.user.id === "42"`, `jsonSchema` match) execute and pass on an untrusted project (`isTrusted: false`), whereas a request containing a `postResponseScript` on an untrusted project refuses script execution with `scriptBlockedReason: 'untrusted_project'`.
2. On a trusted project (`isTrusted: true`), a `postResponseScript` updates an environment variable (`env.set('userId', res.json.id)`) consumed by the second sequential request (`GET /users/{{userId}}`) against the Loopback Mock Server!
3. Malicious sandbox escape `this.constructor.constructor("return process")()` throws/fails safely with zero access to `process.env` or `require`, and `while (true) {}` terminates within `3500ms` via `worker.terminate()` without hanging the test runner.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/api-workbench/api-test-runner.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `test-script.worker.ts` (bundled as clean worker entry or inline data/blob worker script in Electron Main), `api-test-runner.service.ts`, and wire IPC + `before-quit` cleanup**

Ensure `test-script.worker` works reliably both in Vitest (`src/`) and built `out/main/` without broken relative path assumptions (use an isolated worker script string or `electron-vite` worker entry).

- [ ] **Step 4: Run typecheck, unit tests, and production build check**

Run: `npm run typecheck`, (`BypassSandbox: true`) `npx vitest run src/main/services/api-workbench/api-test-runner.service.test.ts`, and (`BypassSandbox: true`) `npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/api-workbench/ src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-api-runner): add declarative and worker-sandboxed API Test Runner with trust enforcement"
```

---

### Task 4: OpenAPI Studio, GraphQL, Realtime WS/SSE, Mock Server & Test Runner UI (`WB-API`)

**Files:**
- Create: `src/renderer/src/workbenches/api/OpenApiStudioPane.tsx`
- Create: `src/renderer/src/workbenches/api/GraphqlExplorerPane.tsx`
- Create: `src/renderer/src/workbenches/api/RealtimeWsSsePane.tsx`
- Create: `src/renderer/src/workbenches/api/MockServerPane.tsx`
- Create: `src/renderer/src/workbenches/api/ApiTestRunnerPane.tsx`
- Modify: `src/renderer/src/workbenches/api/ApiWorkbenchView.tsx`
- Modify: `docs/ROADMAP.md`

- [ ] **Step 1: Implement all 5 advanced mode panes inside `ApiWorkbenchView.tsx` and update `docs/ROADMAP.md` with the NoteIT `v3.0.0` release milestone ledger**

Include 1-click actions: `"Generate Collection & Mock Routes"` in `OpenApiStudioPane`, `"Export TypeScript Client to Code Workbench"` (creating a `code.source` artifact openable directly in `WB-CODE`!), and `"Embed Test Report in Active Note"` in `ApiTestRunnerPane`.

- [ ] **Step 2: Run `npm run typecheck` and `npm test`**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/src/workbenches/api/ docs/ROADMAP.md
git commit -m "feat(v3-api-protocols): add OpenAPI Studio, GraphQL, WS/SSE, Loopback Mock Server, and Test Runner UI"
```

---

### Task 5: End-to-End Cross-Workbench Composability & Final `v3.0.0` Release Gate

**Files:**
- Create: `e2e/v3-api-workbench.spec.ts`

- [ ] **Step 1: Write Playwright + Axe E2E composability spec in `e2e/v3-api-workbench.spec.ts`**

Execute the complete offline PRD Section 1.2 / 10.1 flow:
1. Open `API Workbench` (`WB-API`), import a sample OpenAPI 3.1 YAML specification (`Orders Service`), assert 0 validation errors.
2. Click `"Generate Collection & Mock Routes"`, start the Local Loopback Mock Server on `127.0.0.1`, and verify live status badge.
3. Run the generated API Collection in `API Test Runner` with declarative status + JSON Schema assertions against the running Mock Server; assert 100% pass report.
4. Click `"Generate TypeScript Client"` -> open resulting `code.source` artifact inside `Code & Script Workbench` (`WB-CODE`), and click `"Embed Test Report in Active Note"` -> verify live `'artifact'` block renders inside the Note page.
5. Run `assertZeroAxeViolations` across `OpenApiStudioPane`, `MockServerPane`, and `ApiTestRunnerPane` in both `Obsidian Studio` (dark) and `Archival Vellum` (light), and verify clean restart restoration.

- [ ] **Step 2: Run full NoteIT `v3.0.0` Release Verification & Regression Gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test` (all v2 durability/ADE/a11y specs + all 5 new `e2e/v3-*.spec.ts` suites!)
Expected: 100% pass across every unit, integration, build, E2E, and WCAG 2.1 AA suite; 0 console/CSP errors.

- [ ] **Step 3: Commit**

```bash
git add e2e/v3-api-workbench.spec.ts
git commit -m "release(v3.0.0): complete API Workbench composability E2E suite and v3.0.0 core wave gate"
```
