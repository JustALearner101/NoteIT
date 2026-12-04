# NoteIT v3 Plan 4A: API Workbench HTTP Core, Collections, Environments & Response Inspector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the **API Workbench** (`api.studio`, `WB-API`, `3.0.0-rc.1`) core HTTP environment (`API-001` through `API-005`): Main-process `undici` HTTP Client, Environment & `safeStorage` Secret Manager with `{{variable}}` interpolation, hierarchical Authentication Manager, Collection Manager with Git-friendly folder sync + Postman v2.1 / cURL import & export, and Response Inspector with safe JSONPath querying and response diffing.

**Architecture:** Execute all outbound HTTP requests in Electron Main via `undici` (`api-http.service.ts`) so desktop requests bypass browser CORS limits, honor custom TLS/mTLS/redirect/timeout options, support `AbortController` cancellation, and cap IPC inline payload size at `5 MB` (streaming oversized responses directly to artifacts/disk). Keep variable interpolation, auth-header derivation, safe JSONPath evaluation (no `eval`/`vm`), Postman v2.1 conversion, and cURL parsing/generation as pure unit-tested modules under `src/shared/api-workbench/`.

**Tech Stack:** Electron 35 (Node 22), React 19, TypeScript 5.7, `undici`, `yaml` (Plan 1A), `jose` (Plan 1A), CodeMirror 6 + `@codemirror/merge`, Vitest 5.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Section 6.3 `API-001`..`005`, `D10`) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A, 0B, 1A)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Node 22); work on branch `feat/v3-plan-4a` and bump `package.json` version to `"3.0.0-rc.1"`.
- **Dependency Discipline**: Install `undici` (if external options beyond Node built-in are needed) and avoid `jsonpath-plus` (implement pure deterministic AST `evaluateSafeJsonPath` with zero `eval`/`Function` constructors).
- **Secret & Oversized Response Safety**:
  - Secret environment variables and auth tokens (`Bearer`, `API Key`, `Basic` password, OAuth `client_secret` / `access_token`, mTLS passphrase) are stored exclusively in `secret.service.ts` (`wb.api.<scope>.<id>`), never exported into `Copy as cURL`, Postman JSON, or Git-linked `.yaml` collection files unless explicitly masked (`<REDACTED>`).
  - Responses `> 5 MB` stream to disk/artifact and return `{ truncatedForInlinePreview: true, previewText, fullBodyArtifactId, byteLength }` so renderer RAM never spikes.
- **UI Craft & `antislop` (Mode 1: DURING)**: Mount inside `StandardWorkbenchShell` (`WB-API`), `ENERGY 1 / RHYTHM 2 / MOTION 1`, `JetBrains Mono` `tabular-nums` for status codes (`200 OK`), latency (`38 ms`), and payload size (`14.2 KB`), Empty/Loading/Error states (`R-27`), zero em dashes (`—`) or `...` in UI copy (`R-02`).
- **Verification Environment (Windows)**: `npm run typecheck` inside sandbox; `npm test` and `npm run build` with `BypassSandbox: true`.

## Review Focus

1. **Circular Variable Interpolation & Secret Leakage in `Copy as cURL` / Collection Export (`API-002` & `API-004`)**: An environment defining `a = "{{b}}"` and `b = "{{a}}"` must terminate with a deterministic circular-reference error (max depth 10), and `Copy as cURL` / Postman / linked-folder YAML export must replace secret values with `{{VAR_NAME}}` or `<REDACTED>` by default (pinned in Task 1 & Task 2).
2. **cURL Import Edge Cases (Single/Double Quotes, `-d` / `--data-raw`, `-u`, `-H`, Multiline `\` Continuations)**: Pasting a real multiline `curl -X POST 'https://api.example.com/v1/items?limit=10' -H 'Authorization: Bearer tok' --data-raw '{"name":"A & B"}'` must parse method, query params, auth/headers, and raw JSON body accurately without mangling escaped quotes (pinned in Task 2).
3. **Auth Inheritance Override Semantics (`Collection -> Folder -> Request`, `API-003` & `API-004`)**: A request set to `auth.mode = 'inherit'` inside a nested folder must walk up `folder -> parentFolder -> collection` to resolve effective auth, while `auth.mode = 'none'` explicitly suppresses inherited parent auth headers (pinned in Task 1).
4. **Oversized Binary / 50 MB JSON Response Renderer Freeze (`API-001` & `API-005`)**: Receiving a `> 5 MB` or `application/octet-stream` response must stream to temp/artifact storage without buffering a 50 MB UTF-8 string across Electron IPC (pinned in Task 4).
5. **Safe JSONPath Evaluation Without Code Execution (`API-005`)**: Evaluating JSONPath expressions (`$.store.books[0:2].title`, `$..price`, `$.items[?(@.status == "active")].id`) must run via a pure deterministic parser that rejects arbitrary JS expressions (`@.constructor`) (pinned in Task 3).

---

## File Map

- Modify: `package.json` — Bump version to `"3.0.0-rc.1"`; install `undici`.
- Create: `src/shared/api-workbench/types.ts` — `ApiRequestSpec`, `ApiCollectionItem`, `ApiFolderItem`, `ApiEnvironment`, `ApiAuthConfig`, `ApiHttpResponse`, `ApiTimingBreakdown`.
- Create: `src/shared/api-workbench/env-and-auth.ts` + `env-and-auth.test.ts` — Cycle-safe `interpolateTemplate()`, unresolved-variable detector, hierarchical `resolveEffectiveAuth()`, and Basic/Bearer/JWT/API-Key/Custom-Header injector.
- Create: `src/shared/api-workbench/curl-postman-codec.ts` + `curl-postman-codec.test.ts` — Shell-quote-aware `parseCurlCommand()`, secret-redacting `toCurlCommand()`, Postman Collection v2.1 importer/exporter, and Git-friendly YAML collection serializer (`yaml`).
- Create: `src/shared/api-workbench/safe-jsonpath.ts` + `safe-jsonpath.test.ts` — Pure zero-`eval` JSONPath evaluator (`$`, `.key`, `['key']`, `[*]`, `[0]`, `[start:end]`, `..key`, simple comparison filter `[?(@.field == val)]`).
- Create: `src/main/services/api-workbench/api-http.service.ts` + `oauth2-helper.service.ts` + `api-http.service.test.ts` — `undici` HTTP dispatcher (methods, multipart/urlencoded/raw bodies, custom TLS/mTLS, redirect control, timeout, cancellation, timing metrics, 5 MB preview cap + artifact stream), OAuth 2.0 Client Credentials & loopback PKCE token exchanger storing tokens in `secret.service.ts`, and linked-folder `.yaml` collection sync.
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts` — Expose `window.noteitAPI.apiWorkbench.*`.
- Create: `src/renderer/src/workbenches/api/api-workbench.manifest.ts`, `CollectionExplorerTree.tsx`, `EnvironmentManagerModal.tsx`, `HttpRequestComposer.tsx`, `HttpResponseInspector.tsx`, `ApiWorkbenchView.tsx` — Full `WB-API` HTTP Client, Collection/Environment/Auth UI, JSONPath tree, and Response Merge Diff.

---

### Task 1: Cycle-Safe Variable Interpolation & Hierarchical Auth Resolver (`API-002` & `API-003`)

**Files:**
- Modify: `package.json`
- Create: `src/shared/api-workbench/types.ts`
- Create: `src/shared/api-workbench/env-and-auth.ts`
- Test: `src/shared/api-workbench/env-and-auth.test.ts`

**Interfaces:**
- Produces:
  - `interpolateTemplate(template: string, vars: ReadonlyMap<string, string>): { text: string; unresolvedVars: string[]; circularVars: string[] }`
  - `resolveEffectiveAuth(chain: readonly ApiAuthConfig[]): ApiAuthConfig`
  - `applyResolvedAuthToRequest(req: InterpolatedHttpRequest, auth: ApiAuthConfig, resolveSecret: (ref: string) => string | null): InterpolatedHttpRequest`

- [ ] **Step 1: Install `undici` and bump `package.json` to `"3.0.0-rc.1"`**

Run (`BypassSandbox: true`): `npm install undici`

- [ ] **Step 2: Write failing tests in `src/shared/api-workbench/env-and-auth.test.ts`**

Test nested variable resolution (`baseUrl = "https://{{host}}/v1"`), circular loop detection (`a -> b -> a`), unresolved variable reporting, `collection -> folder -> request` `inherit` vs explicit `none` override, and Bearer / Basic / API-Key (header vs query param) / JWT (`jose` HS256 auto-signed dev token) injection.

- [ ] **Step 3: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/env-and-auth.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `types.ts` and `env-and-auth.ts` and run tests**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/env-and-auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/shared/api-workbench/types.ts src/shared/api-workbench/env-and-auth.ts src/shared/api-workbench/env-and-auth.test.ts
git commit -m "feat(v3-api): add cycle-safe environment interpolation and hierarchical auth resolver"
```

---

### Task 2: cURL Parser/Generator, Postman v2.1 Converter & Git-Friendly YAML Collection Codec (`API-004`)

**Files:**
- Create: `src/shared/api-workbench/curl-postman-codec.ts`
- Test: `src/shared/api-workbench/curl-postman-codec.test.ts`

**Interfaces:**
- Produces:
  - `parseCurlCommand(curlText: string): { ok: true; request: ApiRequestSpec } | { ok: false; error: string }`
  - `toCurlCommand(request: ApiRequestSpec, opts?: { maskSecrets?: boolean }): string`
  - `importPostmanV21Collection(jsonText: string): { collectionName: string; folders: ApiFolderItem[]; requests: ApiRequestSpec[]; warnings: string[] }`
  - `exportPostmanV21Collection(input: { name: string; folders: ApiFolderItem[]; requests: ApiRequestSpec[] }): string`
  - `serializeOpenCollectionYaml(request: ApiRequestSpec): string` & `parseOpenCollectionYaml(yamlText: string): ApiRequestSpec`

- [ ] **Step 1: Write failing tests in `src/shared/api-workbench/curl-postman-codec.test.ts`**

Test multiline bash `\` and PowerShell `` ` `` cURL commands with `-H`, `-u user:pass`, `--data-raw`, `-F`, secret masking in `toCurlCommand`, Postman v2.1 nested folder + Bearer auth import/export round-trip, and YAML collection round-trip without leaking raw secrets.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/curl-postman-codec.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/api-workbench/curl-postman-codec.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/curl-postman-codec.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/api-workbench/curl-postman-codec.ts src/shared/api-workbench/curl-postman-codec.test.ts
git commit -m "feat(v3-api-collections): add cURL, Postman v2.1, and Git-friendly YAML collection codecs"
```

---

### Task 3: Zero-`eval` Safe JSONPath Engine (`API-005`)

**Files:**
- Create: `src/shared/api-workbench/safe-jsonpath.ts`
- Test: `src/shared/api-workbench/safe-jsonpath.test.ts`

**Interfaces:**
- Produces:
  - `evaluateSafeJsonPath(root: unknown, expression: string): { ok: true; matches: unknown[] } | { ok: false; error: string }`

- [ ] **Step 1: Write failing tests in `src/shared/api-workbench/safe-jsonpath.test.ts`**

Pin root `$`, dot/bracket access, wildcard `[*]`, slice `[0:2]`, recursive descent `$..id`, comparison filter `$.items[?(@.price < 50)]`, and strict rejection of prototype/code-execution attempts (`$..['__proto__']`, `$.items[?(@.constructor())]`).

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/safe-jsonpath.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/api-workbench/safe-jsonpath.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/api-workbench/safe-jsonpath.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/api-workbench/safe-jsonpath.ts src/shared/api-workbench/safe-jsonpath.test.ts
git commit -m "feat(v3-api-jsonpath): add zero-eval deterministic JSONPath query engine"
```

---

### Task 4: Main-Process `undici` HTTP Service, OAuth 2.0 Helper, Folder Sync & IPC Seam

**Files:**
- Create: `src/main/services/api-workbench/api-http.service.ts`
- Create: `src/main/services/api-workbench/oauth2-helper.service.ts`
- Test: `src/main/services/api-workbench/api-http.service.test.ts`
- Modify: `src/shared/ipc-channels.ts`, `src/preload/index.ts`, `src/main/index.ts`

**Interfaces:**
- Consumes: `undici`, `secret.service.ts`, `artifact.service.ts`, `workbench.repository.ts`.
- Produces:
  - `MAX_INLINE_RESPONSE_BYTES = 5 * 1024 * 1024`
  - `sendApiHttpRequest(input: SendApiHttpInput): Promise<ApiHttpResponse>` (records redacted `workbench_executions` entry, supports `cancelApiHttpRequest(requestRunId)`).
  - `exchangeOAuth2ClientCredentials(...)` & `startOAuth2PkceFlow(...)` (stores resulting token in `secret.service`).
  - `syncCollectionWithLinkedFolder(projectId: string): Promise<{ imported: number; exported: number }>`
  - Preload namespace `window.noteitAPI.apiWorkbench.*`.

- [ ] **Step 1: Write failing HTTP integration tests in `src/main/services/api-workbench/api-http.service.test.ts` against an ephemeral local `node:http` test server**

Test:
1. `GET`, `POST` JSON, `multipart/form-data`, custom headers, cookies, redirect following vs manual redirect stop (`followRedirects: false`), timeout cancellation, and secret redaction in recorded execution logs.
2. Streaming a `6 MB` payload caps `previewText` and saves full payload as an `api.response` `WorkbenchArtifact` (`truncatedForInlinePreview: true`).
3. Linked-folder sync writes `.yaml` request definitions cleanly without plaintext secrets.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/api-workbench/api-http.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `api-http.service.ts`, `oauth2-helper.service.ts`, and wire `window.noteitAPI.apiWorkbench` IPC**

- [ ] **Step 4: Run typecheck and tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/main/services/api-workbench/api-http.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/api-workbench/ src/shared/ipc-channels.ts src/preload/index.ts src/main/index.ts
git commit -m "feat(v3-api-http): add undici HTTP client, 5MB stream spillover, OAuth2 helper, and folder sync IPC"
```

---

### Task 5: API Workbench Core UI (`WB-API`)

**Files:**
- Create: `src/renderer/src/workbenches/api/api-workbench.manifest.ts`
- Create: `src/renderer/src/workbenches/api/CollectionExplorerTree.tsx`
- Create: `src/renderer/src/workbenches/api/EnvironmentManagerModal.tsx`
- Create: `src/renderer/src/workbenches/api/HttpRequestComposer.tsx`
- Create: `src/renderer/src/workbenches/api/HttpResponseInspector.tsx`
- Create: `src/renderer/src/workbenches/api/ApiWorkbenchView.tsx`
- Modify: `src/renderer/src/stores/useWorkbenchStore.ts` & `src/renderer/src/App.tsx`

- [ ] **Step 1: Implement `WB-API` manifest, Collection Tree (with Import cURL / Postman / Folder Link), Environment Switcher & Secret Editor, Request Composer (`Params`, `Headers`, `Auth`, `Body`, `Settings`), and Response Inspector (`JSON Tree + JSONPath`, `Raw`, `Headers/Cookies`, `Compare Snapshot` via `@codemirror/merge`, `"Save Response Artifact"` / `"Embed in Active Note"`)**

- [ ] **Step 2: Run full Plan 4A verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 0 type errors, 100% Vitest + build + existing E2E green.

- [ ] **Step 3: Commit**

```bash
git add src/renderer/src/workbenches/api/ src/renderer/src/stores/useWorkbenchStore.ts src/renderer/src/App.tsx
git commit -m "feat(v3-api-ui): add API Workbench HTTP Client, Collections, Environments, and Response Inspector UI"
```
