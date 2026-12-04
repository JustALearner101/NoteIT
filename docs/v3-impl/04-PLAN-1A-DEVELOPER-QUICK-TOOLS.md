# NoteIT v3 Plan 1A: Developer Quick Tools Hub, Slide-Over Drawer & Pipe Chaining Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship 18 deterministic offline Developer Quick Tools (`3.0.0-alpha.2`) accessible via an instant slide-over Quick-Tool Drawer (`Ctrl+Shift+P`), full polymorphic tabs, 1-click `"Pipe Output to Tool…"` chaining, and `"Save as Artifact"` / `"Insert into Active Note"`.

**Architecture:** Implement every Quick Tool as a pure, synchronous or `Promise`-returning TypeScript engine module (`QuickToolEngine`) with zero React/DOM coupling so all 18 utilities are exhaustively unit-tested in Node/Vitest. Wrap them in a unified `QuickToolSurface` rendered identically inside both the Radix `QuickToolDrawer` (zero layout disruption) and polymorphic `tool:<toolId>:<instanceId>` tabs (`App.tsx`), wired with content-type-filtered `"Pipe Output to Tool…"` menus and zero network calls.

**Tech Stack:** Electron 35 (Chromium 134+ Web Crypto / `Intl` / `CompressionStream`), React 19, TypeScript 5.7, CodeMirror 6 + `@codemirror/merge`, `yaml`, `jose`, `sql-formatter`, `qrcode`, Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` (Sections 4.1, 6.9 SEC-001..003, 6.15, 19 Phase 1) & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A & Plan 0B)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Chromium 134+); work on branch `feat/v3-plan-1a` and bump `package.json` version to `"3.0.0-alpha.2"`.
- **Dependency Discipline**: Install ONLY MIT-licensed `yaml`, `jose`, `sql-formatter`, and `qrcode` (+ `@types/qrcode`). Implement UUID v4/v7 (RFC 9562), ULID, NanoID, RFC 4180 CSV<->JSON, Cron parser, Hex/Base64/UTF-8, and WCAG contrast/color conversions directly in pure TypeScript + Web/Node Crypto.
- **Privacy & Security (`SEC-002` / `SEC-003`)**:
  - JWT Inspector MUST visually and structurally separate **Decoded Payload (Unverified)** from **Signature Verification Result (Verified / Invalid / No Key Provided)**.
  - Private keys, HMAC secrets, and JWT tokens entered in Quick Tools are never persisted to SQLite history or sent to AI context unless the user explicitly clicks `"Save as Artifact"`.
- **UI Craft & `antislop` (Mode 1: DURING)**: `ENERGY 1 / RHYTHM 2 / MOTION 1`, monochrome chrome icons, single `--accent-cobalt` / `--cta-bg` primary CTA, `color-mix(in oklab, ...)`, `JetBrains Mono` `tabular-nums`, explicit Empty/Loading/Error states (`R-27`), `Escape` closes Drawer (`R-32`), zero em dashes (`—`) or `...` in UI copy (`R-02`).
- **One-Line Design Reasons (`R-31`)**:
  - *Why a slide-over Drawer by default with `"Open as Tab"`?* Formatting a JSON payload or decoding a JWT mid-debugging should not force switching away from the active Note or Workbench tab unless the user promotes it.
  - *Why `"Pipe Output to Tool…"` filtered by `outputContentTypes -> inputContentTypes`?* Delivers 95% of CyberChef multi-step chaining (`Base64 -> Gzip -> JSON Format`) without duplicating Phase 6's node-graph editor.
- **Verification Environment (Windows)**: Install new packages and run `npm test`, `npm run build`, `npx playwright test` with `BypassSandbox: true`; run `npm run typecheck` inside sandbox.

## Review Focus

1. **JWT Decoding Confused With Signature Verification (`SEC-003`)**: Pasting a tampered JWT (`alg: "HS256"` or `"none"`) without a verification secret/public key must show badge `"Decoded only (signature not verified)"` — never `"Valid"` — and supplying the wrong secret/PEM key must explicitly report `"Signature invalid"` (pinned in Task 3).
2. **UTF-8 Multi-Byte & Binary Corruption in Base64 / URL / Gzip Chaining**: Encoding/decoding non-ASCII UTF-8 strings (`"Halo 🚀 — café"`) through Base64 -> URL Encode -> URL Decode -> Base64 Decode (unlike naive `window.atob`/`btoa`) must round-trip byte-accurately without `InvalidCharacterError` (pinned in Task 2).
3. **Malformed Input Resilience Across Formatters & Converters**: Pasting truncated JSON, duplicate-key or tab-indented YAML, unclosed XML tags, invalid Cron expressions (`"99 * * * *"`), or out-of-range Unix timestamps (`1e20`) must return structured line/column error diagnostics instead of throwing unhandled render exceptions (pinned in Tasks 1, 2, and 3).
4. **Incompatible Pipe Chaining & Large Payload Freezing**: `"Pipe Output to Tool…"` must list compatible target tools first and cap synchronous auto-run previews at `256 KB` (switching to explicit `"Run Transform"` button above `256 KB` so pasting a 5 MB JSON log never freezes keystrokes) (pinned in Task 4).
5. **Drawer Keyboard Trap, Escape Dismissal & Theme Parity**: Opening Quick Tools via `Ctrl+Shift+P`, piping output to a second tool, and promoting to a split tab must preserve keyboard focus order, dismiss cleanly on `Escape`, and pass `@axe-core/playwright` in both dark and light themes (pinned in Task 5).

---

## File Map

- Modify: `package.json` — Bump version to `"3.0.0-alpha.2"`; add `yaml`, `jose`, `sql-formatter`, `qrcode`, `@types/qrcode`.
- Create: `src/shared/quick-tools/types.ts` — `QuickToolDefinition`, `QuickToolRunInput`, `QuickToolRunResult`, `AUTO_RUN_MAX_BYTES = 256 * 1024`, and compatibility pipe matcher `getCompatiblePipeTargets()`.
- Create: `src/shared/quick-tools/data-format.tools.ts` + `data-format.tools.test.ts` — Tools 1–6: `qt.json-format` (Format/Minify/Validate/Sort Keys), `qt.yaml-json` (YAML <-> JSON), `qt.xml-json` (XML Formatter & XML <-> JSON), `qt.csv-json` (RFC 4180 CSV/TSV <-> JSON), `qt.sql-format` (PostgreSQL/Oracle/MySQL/SQLite/TSQL via `sql-formatter`), `qt.text-diff` (Unified Text & Canonical JSON Diff stats).
- Create: `src/shared/quick-tools/encoding-web.tools.ts` + `encoding-web.tools.test.ts` — Tools 7–11: `qt.base64` (UTF-8 & URL-safe Base64 + Gzip Base64), `qt.url-codec` (URL Encode/Decode + full URL & query-string breakdown), `qt.html-entities` (HTML entity encode/decode), `qt.number-base` (Hex / Binary / Octal / Decimal + Byte-size converter), `qt.text-transform` (Case converter, Slugify, Sort/Dedupe/Trim lines, Word/Char/Byte stats).
- Create: `src/shared/quick-tools/crypto-id-time.tools.ts` + `crypto-id-time.tools.test.ts` — Tools 12–18: `qt.jwt-inspect` (`jose` header/claims/exp/iat + explicit HS/RS/ES signature verification), `qt.hash-hmac` (SHA-256/SHA-384/SHA-512/HMAC + constant-time hash comparison), `qt.id-generator` (UUID v4, RFC 9562 UUID v7, ULID, NanoID, cryptographic token), `qt.timestamp` (Unix s/ms/ns <-> ISO 8601 <-> UTC/IANA Timezones + relative duration), `qt.cron-parser` (5-field Cron human explanation + next 5 UTC/local fire times), `qt.regex-quick` (Quick pattern match & capture table), `qt.color-qr` (HEX/RGB/HSL/OKLCH-OKLAB converter + WCAG AA/AAA contrast checker + offline SVG QR generator).
- Create: `src/shared/quick-tools/index.ts` — Exports all 18 `QUICK_TOOLS` manifests + engines and registers them into `WorkbenchRegistry`.
- Create: `src/renderer/src/components/quick-tools/QuickToolSurface.tsx` — Unified tool UI (options bar, CodeMirror input/output or custom side-by-side Merge diff / JWT / Color-QR inspector, `"Copy"`, `"Pipe Output to Tool…"`, `"Save as Artifact"`, `"Insert into Active Note"`, `"Open as Tab"`).
- Create: `src/renderer/src/components/quick-tools/QuickToolDrawer.tsx` — Accessible Radix Dialog slide-over drawer mounted in `App.tsx`.
- Modify: `src/renderer/src/App.tsx`, `src/renderer/src/stores/useWorkbenchStore.ts`, `src/renderer/src/components/layout/SidebarQuickToolsPane.tsx` — Register all 18 Quick Tools, render `QuickToolDrawer` and `tool:*` tabs, and support pinning/favorites.
- Create: `e2e/v3-quick-tools.spec.ts` — Playwright + Axe E2E spec verifying Drawer launch, Base64 -> JSON Format pipe chaining, JWT unverified vs verified badges, tab promotion, and theme accessibility.

---

### Task 1: Quick Tool Engine Contract & Data/Format Utilities (Tools 1–6)

**Files:**
- Modify: `package.json`
- Create: `src/shared/quick-tools/types.ts`
- Create: `src/shared/quick-tools/data-format.tools.ts`
- Test: `src/shared/quick-tools/data-format.tools.test.ts`

**Interfaces:**
- Produces:
  - `QuickToolRunResult`:
    ```ts
    export interface QuickToolRunResult {
      ok: boolean
      outputText: string
      outputContentType: string
      structuredMeta?: Record<string, unknown>
      warnings?: string[]
      error?: { message: string; line?: number; column?: number }
    }
    ```
  - `QuickToolDefinition`: `{ manifest: QuickToolManifest; options: readonly QuickToolOptionField[]; sampleInput: string; run: (input: string, options: Record<string, unknown>) => Promise<QuickToolRunResult> | QuickToolRunResult }`
  - `getCompatiblePipeTargets(source: QuickToolManifest, all: readonly QuickToolManifest[]): QuickToolManifest[]`
  - 6 engines: `jsonFormatTool`, `yamlJsonTool`, `xmlJsonTool`, `csvJsonTool`, `sqlFormatTool`, `textDiffTool`.

- [ ] **Step 1: Install dependencies (`yaml`, `jose`, `sql-formatter`, `qrcode`, `@types/qrcode`) and bump `package.json` to `"3.0.0-alpha.2"`**

Run (`BypassSandbox: true`): `npm install yaml jose sql-formatter qrcode && npm install -D @types/qrcode`
Expected: Clean install, lockfile updated.

- [ ] **Step 2: Write failing tests in `src/shared/quick-tools/data-format.tools.test.ts`**

Test:
1. `jsonFormatTool` pretty-prints, minifies, sorts keys deterministically, and returns `{ ok: false, error: { message, line } }` on invalid JSON `{"a": 1,}`.
2. `yamlJsonTool` converts YAML <-> JSON round-trip and surfaces line error on invalid indentation.
3. `csvJsonTool` handles quoted commas, escaped `""`, and embedded newlines per RFC 4180.
4. `sqlFormatTool` formats Oracle PL/SQL and PostgreSQL queries cleanly by dialect option.
5. `getCompatiblePipeTargets` ranks `application/json`-accepting tools when piping out of `yamlJsonTool` (YAML -> JSON).

- [ ] **Step 3: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/quick-tools/data-format.tools.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `types.ts` and `data-format.tools.ts` and run tests**

Run (`BypassSandbox: true`): `npx vitest run src/shared/quick-tools/data-format.tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/shared/quick-tools/types.ts src/shared/quick-tools/data-format.tools.ts src/shared/quick-tools/data-format.tools.test.ts
git commit -m "feat(v3-quick-tools): add quick-tool engine contract and data/SQL formatters"
```

---

### Task 2: UTF-8 Encoding, Web & Text Utilities (Tools 7–11)

**Files:**
- Create: `src/shared/quick-tools/encoding-web.tools.ts`
- Test: `src/shared/quick-tools/encoding-web.tools.test.ts`

**Interfaces:**
- Produces: `base64Tool` (Standard, URL-safe, Gzip+Base64 encode/decode via UTF-8 `Uint8Array` + `zlib`), `urlCodecTool` (encode/decode + structured protocol/host/path/query table), `htmlEntitiesTool`, `numberBaseTool` (bases 2/8/10/16 + IEC/SI byte sizes via `BigInt`), `textTransformTool` (`camelCase`, `snake_case`, `kebab-case`, `PascalCase`, `CONSTANT_CASE`, slugify, line dedupe/sort/trim, char/word/line/UTF-8 byte count).

- [ ] **Step 1: Write failing UTF-8 & edge-case tests in `src/shared/quick-tools/encoding-web.tools.test.ts`**

Pin multi-byte emoji/accent round-trip (`"NoteIT 🚀 — डेटा"`), URL-safe Base64 (`-` and `_` without padding), Gzip+Base64 decompression (with 10 MB zip-bomb cap!), `BigInt` 64-bit hex <-> binary conversion without precision loss, and invalid hex/base64 error diagnostics.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/quick-tools/encoding-web.tools.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/shared/quick-tools/encoding-web.tools.ts` (cap gunzip output at 10 MB `maxOutputLength` to prevent zip bombs)**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/quick-tools/encoding-web.tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/quick-tools/encoding-web.tools.ts src/shared/quick-tools/encoding-web.tools.test.ts
git commit -m "feat(v3-quick-tools): add UTF-8 safe Base64/Gzip, URL, HTML, BigInt base, and text utilities"
```

---

### Task 3: Security, Identifiers, Date/Cron & Color/QR Utilities (Tools 12–18)

**Files:**
- Create: `src/shared/quick-tools/crypto-id-time.tools.ts`
- Create: `src/shared/quick-tools/index.ts`
- Test: `src/shared/quick-tools/crypto-id-time.tools.test.ts`

**Interfaces:**
- Produces:
  - `jwtInspectTool` (`structuredMeta.verificationStatus: 'unverified' | 'verified' | 'invalid_signature' | 'alg_none_rejected'`, decoded header, payload, `exp`/`nbf`/`iat` human status, HS256/384/512 secret or RS/ES PEM/JWK verification via `jose`).
  - `hashHmacTool` (SHA-256, SHA-384, SHA-512, HMAC-SHA256/512, timing-safe expected-hash comparison).
  - `idGeneratorTool` (UUID v4, monotonic RFC 9562 UUID v7, ULID, NanoID, batch count 1..100).
  - `timestampTool` (auto-detect Unix seconds/ms/µs or ISO 8601 -> UTC, local, configurable IANA timezone, relative delta).
  - `cronParserTool` (5-field Cron validator, plain-English summary, next 5 occurrences from a reference timestamp).
  - `regexQuickTool` (match array with index, length, named & numbered capture groups).
  - `colorQrTool` (HEX/RGB/HSL converter + exact WCAG 2.1 relative luminance contrast ratio `AA`/`AAA` verdict + sanitized SVG QR code via `qrcode.toString(..., { type: 'svg' })`).
  - `QUICK_TOOL_DEFINITIONS` & `registerBuiltinQuickTools(registry)`.

- [ ] **Step 1: Write failing tests in `src/shared/quick-tools/crypto-id-time.tools.test.ts`**

Pin:
1. `jwtInspectTool` returns `verificationStatus: 'unverified'` when no key is supplied, `'verified'` with matching HS256 secret, `'invalid_signature'` with wrong secret, and `'alg_none_rejected'` on `alg: "none"` tokens even if user tries to verify.
2. `idGeneratorTool` produces RFC 9562 compliant UUID v7 (`version === '7'`, lexicographically ordered across increasing timestamps) and 26-char Crockford Base32 ULIDs.
3. `cronParserTool` computes exact next 5 UTC timestamps for `"*/15 9-17 * * 1-5"` and rejects `"61 * * * *"`.
4. `colorQrTool` reports `21:1` contrast for `#000000` vs `#FFFFFF` and valid `<svg` output for QR strings.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/quick-tools/crypto-id-time.tools.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `crypto-id-time.tools.ts` and `src/shared/quick-tools/index.ts`**

- [ ] **Step 4: Run test to verify pass**

Run (`BypassSandbox: true`): `npx vitest run src/shared/quick-tools/crypto-id-time.tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/quick-tools/crypto-id-time.tools.ts src/shared/quick-tools/crypto-id-time.tools.test.ts src/shared/quick-tools/index.ts
git commit -m "feat(v3-quick-tools): add JWT verifier, crypto hashes, UUIDv7/ULID, Cron, timestamp, and Color/QR tools"
```

---

### Task 4: `QuickToolSurface`, `QuickToolDrawer`, Pipe Chaining & Payload Guard

**Files:**
- Create: `src/renderer/src/components/quick-tools/QuickToolSurface.tsx`
- Create: `src/renderer/src/components/quick-tools/QuickToolDrawer.tsx`
- Modify: `src/renderer/src/stores/useWorkbenchStore.ts`
- Modify: `src/renderer/src/components/layout/SidebarQuickToolsPane.tsx`
- Modify: `src/renderer/src/App.tsx`

**Interfaces:**
- Consumes: `QUICK_TOOL_DEFINITIONS`, `AUTO_RUN_MAX_BYTES`, `getCompatiblePipeTargets`, `useWorkbenchStore`, `useWorkspaceStore`, `window.noteitAPI.workbench.saveArtifact`.
- Produces:
  - `QuickToolSurface` supporting auto-run under `256 KB` (150ms debounce) and manual `"Run Transform"` button over `256 KB`, dedicated visual sub-inspectors for `qt.jwt-inspect` (amber `"Unverified"` vs emerald `"Signature Verified"` vs red `"Invalid Signature"` banners), `qt.text-diff` (`@codemirror/merge`), and `qt.color-qr` (contrast swatches + SVG QR preview), plus `"Pipe Output to Tool…"`, `"Save as Artifact"`, `"Insert into Active Note"`, and `"Open as Tab"`.
  - `QuickToolDrawer` slide-over right panel (`max-w-[760px]`) closable via `Escape` or outside click.

- [ ] **Step 1: Implement `QuickToolSurface.tsx`, `QuickToolDrawer.tsx`, and wire into `useWorkbenchStore.ts`, `SidebarQuickToolsPane.tsx`, and `App.tsx`**

Ensure every icon-only button has `aria-label`, every form option has a `<label>`, `cursor: pointer` / `:focus-visible` rules hold, and no em dashes (`—`) or `...` appear in labels/descriptions.

- [ ] **Step 2: Run `npm run typecheck` and `npm test`**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npm test`
Expected: PASS (0 type errors, all unit suites green).

- [ ] **Step 3: Commit**

```bash
git add src/renderer/src/components/quick-tools/ src/renderer/src/stores/useWorkbenchStore.ts src/renderer/src/components/layout/SidebarQuickToolsPane.tsx src/renderer/src/App.tsx
git commit -m "feat(v3-quick-tools-ui): add QuickToolSurface, slide-over drawer, tab view, and pipe chaining"
```

---

### Task 5: Quick Tools End-to-End & Accessibility Gate

**Files:**
- Create: `e2e/v3-quick-tools.spec.ts`

- [ ] **Step 1: Write Playwright + Axe E2E spec in `e2e/v3-quick-tools.spec.ts`**

Verify:
1. Open Command Palette (`Ctrl+Shift+P`), launch `Base64 Encoder / Decoder` in Drawer, decode a Base64 JSON payload (`eyJzdGF0dXMiOiJvayIsImNvdW50Ijo0Mn0=`), click `"Pipe Output to Tool…"` -> `JSON Formatter`, assert pretty-printed JSON output.
2. Promote the Quick Tool from Drawer to a full polymorphic Tab (`"Open as Tab"`), then switch to `JWT Inspector`, paste a signed JWT without key (assert `"Decoded only"` unverified badge), enter matching secret (assert `"Signature verified"` badge).
3. Run `assertZeroAxeViolations` on `QuickToolDrawer` and Quick Tool Tab in both `Obsidian Studio` and `Archival Vellum`.

- [ ] **Step 2: Run full Plan 1A verification gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 100% unit + E2E + Axe suites green.

- [ ] **Step 3: Commit**

```bash
git add e2e/v3-quick-tools.spec.ts
git commit -m "test(v3-quick-tools): add Playwright E2E and WCAG AA accessibility coverage for Quick Tools"
```
