# NoteIT Workbench Next-Phase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (user-selected Native inline wave-by-wave execution) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver E2E regression stability, four daily-driver workbench UX upgrades (Find & Replace, Document Outline TOC, Cross-Section Sidebar DnD, Snapshot-Safe Asset GC), aggressive AI Studio bundle splitting + hot-path performance refactoring, and BlockEditor v2 multi-block ergonomics across four independently verifiable waves.

**Architecture:** Preserve NoteIT's Electron 35 + SQLite WAL + Zustand + BlockEditor v2 architecture (honoring the NO-GO Tiptap decision in `docs/TIPTAP-SPIKE-REPORT.md`). All new domain logic (sidebar DnD ordering, outline extraction, find/replace, multi-block bulk ops) is built as pure, unit-tested TypeScript modules before wiring thin React UI and atomic SQLite IPC layers, paired with `React.lazy` code-splitting, `useShallow` Zustand selectors, `React.memo`, and zero added npm dependencies.

**Tech Stack:** Electron 35 (Chromium 134+), React 19, TypeScript 5.7, Tailwind CSS 3.4, Radix UI Primitives, Zustand 5 (`zustand/react/shallow`), `better-sqlite3` / Node SQLite WAL, Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** Settled `/grill-me` design decisions (2026-11-29) anchored by `AGENTS.md`, `docs/DESIGN.md`, `docs/ROADMAP.md`, and `docs/TIPTAP-SPIKE-REPORT.md`.

## Global Constraints

- **Target Runtime**: Electron 35 (Chromium 134+) native-first; guard DOM APIs gracefully for Vitest/node tests.
- **Zero New Dependencies**: Do not add npm packages (`@dnd-kit`, virtualization libs, etc.); use native HTML5 Drag-and-Drop, `React.lazy`, `zustand/react/shallow`, and Chromium 134 CSS (`content-visibility: auto`, `color-mix(in oklab, ...)`).
- **Color Mixing Gotcha**: Always use `color-mix(in oklab, ...)` when mixing with neutrals (never `in oklch`).
- **UI Craft & Copywriting (`AGENTS.md` / `docs/DESIGN.md`)**: `ENERGY 1 / RHYTHM 2 / MOTION 1`; neutral monochrome chrome with one primary accent token (`--accent-cobalt` / `--cta-bg`); never hardcode `#4A56D4`; no em dashes (`—`), ASCII `...` (use `…`), AI buzzwords, or internal stack labels (`SQLite WAL`, `FTS5`, `Vercel AI SDK`) in user-facing UI; no `transition-all`; no `outline-none` without `:focus-visible`.
- **Performance Guardrails**:
  - `AIStudioView` main production chunk must drop well below its current **2.68 MB** baseline by lazy-loading `AIChatView`, `LearnWorkbenchView`, `KnowledgeGraphView`, and `OpenUiArtifactRenderer` (`@openuidev/react-lang`).
  - Hot-path renderer components touched in Waves 2–4 (`IndexRailSidebar`, `BlockEditor`, `BlockItem`, `AIStudioView`, `AIChatView`, `SpecHeader`) must use fine-grained `useShallow` Zustand selectors (never whole-store `useWorkspaceStore()` destructuring).
  - Orphan Asset GC must add **0ms** to cold boot (deferred idle timer >= 15s or `before-quit`) and iterate SQLite rows via `stmt.iterate()` (O(1) row buffer, not `.all()`).
- **Windows Verification Environment**: Run `npm run typecheck` inside the sandbox; run `npm test`, `npm run build`, and `npx playwright test` with `BypassSandbox: true` on Windows due to Vitest API token / electron-vite config / Electron launch sandbox restrictions.

## Review Focus

1. **Snapshot-Referenced Asset Protection**: Deleting an image/file block from a live page and running `gcOrphanAssets()` must NOT delete the asset from SQLite or disk while any `page_versions` snapshot still references that `assetId` (pinned in Task 3).
2. **Cross-Section DnD Contiguity & Edge Drops**: Reordering within a section, dropping onto an empty target section, or dropping a page onto itself must leave contiguous 0-based `sortOrder` values in both affected sections with zero lost pages or stale `sectionId` (pinned in Tasks 4 & 5).
3. **Find & Replace Metacharacters & Termination**: Searching literal regex characters (`foo(bar)[0].*$`), empty queries, or running Replace All where replacement contains the needle (`a` → `aa`) must never throw, never loop infinitely, and terminate in a single pass (pinned in Task 7).
4. **Multi-Block Delete All & Column-Group Integrity**: Bulk-deleting every block on a page must always leave 1 valid empty `paragraph` block, and bulk-deleting/duplicating/moving blocks inside a `columnGroupId` must preserve valid column structure without leaving orphaned column metadata (pinned in Task 11).
5. **Outline / TOC Accessibility on Empty & Duplicate Headings**: H1–H3 blocks with blank text must fall back to `"Untitled heading"` (never an empty accessible button name), duplicate heading titles must remain uniquely keyed/scrollable by `blockId`, and non-heading blocks must be excluded (pinned in Task 6).

---

## File Map

### Wave 1 — E2E Regression & Accessibility Safety Net
- Create: `e2e/helpers/bootstrap.ts` — Shared Electron launch + clean-slate workspace bootstrap helper (`launchIsolatedNoteIT`, `bootstrapWorkspaceViaUI`, `assertZeroAxeViolations`).
- Modify: `e2e/smoke-durability.spec.ts` — Use bootstrap helper to create 2 pages via UI on clean slate before testing tab switching, asset import, and restart persistence.
- Modify: `e2e/ade-workflow.spec.ts` — Bootstrap 1 notebook/section/page before binding temp git repo and compiling spec bundle.
- Modify: `e2e/a11y-audit.spec.ts` — Audit clean-slate empty state + 9 core views (Dark workbench, Light `Archival Vellum`, `Orca Carbon` dynamic CTA, Command Palette, Mission Briefing Drawer, AI Studio Chat, AI Studio Active Learn, Mission Control, Settings) with 0 critical/serious WCAG 2.1 AA violations.

### Wave 2 — Daily-Driver UX & Snapshot-Safe Asset GC
- Modify: `src/main/services/asset.service.ts` — Stream `pages` + `page_versions` via `stmt.iterate()` in `collectReferencedAssetIds()`; add `scheduleIdleAssetGc()` / `cancelIdleAssetGc()`.
- Modify: `src/main/index.ts` — Schedule deferred idle GC (15s after ready, unref'd timer) and best-effort `gcOrphanAssets()` on `before-quit`; register `workspace:reorderPages` IPC handler.
- Modify: `src/main/services/asset.service.test.ts` — Pin snapshot protection and streaming orphan GC tests.
- Modify: `src/shared/ipc-channels.ts` — Add `ReorderPagesInput` and `reorderPages` to `NoteItAPI`.
- Modify: `src/main/db/repository/page.repository.ts` — Add `updatePageOrderAndSection(id, sectionId, sortOrder, updatedAt)`.
- Modify: `src/main/services/workspace.service.ts` — Add transactional `reorderPages(input: ReorderPagesInput)` normalizing `sort_order` across source and target sections.
- Modify: `src/preload/index.ts` — Expose `reorderPages` bridge.
- Modify: `src/renderer/src/stores/useWorkspaceStore.ts` — Add optimistic `reorderPages` store action with rollback on IPC failure.
- Modify: `src/main/services/workspace.service.test.ts` — Pin transactional reorder, cross-section move, and empty-section drop tests.
- Create: `src/renderer/src/lib/sidebar-dnd.ts` + `src/renderer/src/lib/sidebar-dnd.test.ts` — Pure page reorder/move target calculation (`computePageReorder`).
- Modify: `src/renderer/src/components/layout/IndexRailSidebar.tsx` — Wire native HTML5 drag-and-drop on page rows and section drop zones with accessible drop indicator lines.
- Create: `src/renderer/src/lib/document-outline.ts` + `src/renderer/src/lib/document-outline.test.ts` — Pure H1–H3 outline extractor (`extractDocumentOutline`).
- Modify: `src/renderer/src/components/layout/SpecHeader.tsx` — Add floating Radix `Popover` Document Outline / TOC button with click-to-scroll.
- Create: `src/renderer/src/lib/document-find.ts` + `src/renderer/src/lib/document-find.test.ts` — Pure literal case-insensitive match finder, single replace, and single-pass replace-all (`findBlockMatches`, `replaceSingleMatch`, `replaceAllMatches`).
- Create: `src/renderer/src/components/editor-block/DocumentFindBar.tsx` — Floating compact Find & Replace bar (`Ctrl+F` / `Ctrl+H`, match counter, Next/Prev, Replace toggle, `Esc`).
- Modify: `src/renderer/src/lib/shortcuts.ts` — Register `find-in-document` (`Ctrl+F`, scope `'workbench'`) and `replace-in-document` (`Ctrl+H`, scope `'workbench'`).
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx` — Mount `DocumentFindBar`, handle `Ctrl+F`/`Ctrl+H`, scroll active match block into view, and expose `data-block-id` anchors for TOC & Find.

### Wave 3 — Bundle Splitting, Performance & Monolith Decomposition
- Create: `src/renderer/src/components/ai-ui/OpenUiArtifactRenderer.tsx` — Lazy boundary owning `@openuidev/react-lang` + `noteitOpenUiLibrary`.
- Modify: `src/renderer/src/components/ai-ui/IntelligentUiCard.tsx` — `React.lazy` import of `OpenUiArtifactRenderer` with `Suspense` fallback.
- Modify: `src/renderer/src/components/ai-studio/AIStudioView.tsx` — `React.lazy` import of `AIChatView`, `LearnWorkbenchView`, and `KnowledgeGraphView` + `useShallow` selector.
- Modify: `electron.vite.config.ts` — Add dedicated `manualChunks` isolation for `@openuidev`, `@xyflow`, and `recharts` so heavy optional runtimes never merge into shared chunks.
- Create: `src/renderer/src/components/chat/chat-types.ts`, `ChatThreadSidebar.tsx`, `ChatMessageList.tsx`, `ChatComposer.tsx` — Extracted cohesive sub-modules of `AIChatView`.
- Modify: `src/renderer/src/components/chat/AIChatView.tsx` — Slim coordinator using extracted chat sub-modules + `useShallow` selectors.
- Create: `src/renderer/src/components/layout/SidebarNotebookHeader.tsx`, `SidebarSectionTree.tsx` — Extracted cohesive sub-modules of `IndexRailSidebar`.
- Modify: `src/renderer/src/components/layout/IndexRailSidebar.tsx` — Slim shell using extracted sub-modules + `useShallow` selectors.
- Create: `src/renderer/src/components/editor-block/BlockToolbar.tsx`, `BlockBodyRenderer.tsx` — Extracted cohesive sub-modules of `BlockItem`.
- Modify: `src/renderer/src/components/editor-block/BlockItem.tsx` — Wrap in `React.memo`, use `useShallow` selector, delegate toolbar & body rendering.
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx` — Switch to `useShallow` selectors + `useCallback` stable handlers so sibling `BlockItem`s skip re-render while typing; apply `content-visibility: auto` class on heavy non-focused block containers.
- Modify: `src/renderer/src/styles/globals.css` — Add `.block-cv-auto` (`content-visibility: auto; contain-intrinsic-size: auto 64px;`) utility with Chromium 134 safe scoping.

### Wave 4 — BlockEditor v2 Multi-Block Ergonomics
- Create: `src/renderer/src/lib/multi-block.ts` + `src/renderer/src/lib/multi-block.test.ts` — Pure multi-block selection range resolution, bulk delete (preserving >=1 paragraph & valid column groups), bulk duplicate, bulk move up/down, and `blocksToMarkdown` serializer.
- Create: `src/renderer/src/components/editor-block/BulkSelectionBar.tsx` — Floating accessible action bar (count, Move Up, Move Down, Duplicate, Copy Markdown, Delete, Clear/`Esc`).
- Modify: `src/renderer/src/components/editor-block/BlockItem.tsx` — Visual selection state (`aria-selected`, cobalt selection ring), handle click / `Shift+Click` / `Ctrl+Click` selection triggers, and `Shift+ArrowUp/Down` boundary extension.
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx` — Hold `selectedBlockIds` + `selectionAnchorId`, mount `BulkSelectionBar`, wire single-`updatePage` atomic undo for all bulk mutations, and `Esc` / outside-click clear.

---

## Wave 1: E2E Regression & Accessibility Safety Net

### Task 1: Shared Clean-Slate E2E Bootstrap Helper & Durability/ADE Spec Fixes

**Files:**
- Create: `e2e/helpers/bootstrap.ts`
- Modify: `e2e/smoke-durability.spec.ts:1-115`
- Modify: `e2e/ade-workflow.spec.ts:1-97`

**Interfaces:**
- Consumes: Electron main bundle `out/main/index.js`, `window.noteitAPI` preload contract, NoteIT clean-slate empty-state UI buttons.
- Produces:
  - `launchIsolatedNoteIT(tempUserDataDir: string): Promise<{ app: ElectronApplication; page: Page; consoleErrors: string[] }>`
  - `bootstrapCleanWorkspace(page: Page, opts?: { pageCount?: number }): Promise<{ notebookId: string; sectionId: string; pageIds: string[] }>`
  - `assertZeroAxeViolations(page: Page, contextName: string): Promise<void>`

- [ ] **Step 1: Confirm current E2E failure mode on clean slate**

Run (outside sandbox): `npx playwright test e2e/smoke-durability.spec.ts e2e/ade-workflow.spec.ts`
Expected: FAIL with timeout waiting for `[role="tablist"][aria-label="Open pages"]` on fresh `NOTEIT_USER_DATA_DIR`.

- [ ] **Step 2: Create `e2e/helpers/bootstrap.ts`**

Implement:
- `launchIsolatedNoteIT(tempUserDataDir)` — launches Electron with `NOTEIT_USER_DATA_DIR`, attaches `console` error + `pageerror` listeners, waits for `#root` and sidebar/main shell (`[data-testid="app-shell"], nav, main`) to mount (NOT `[role="tablist"]`, which is empty on clean slate).
- `bootstrapCleanWorkspace(page, opts = { pageCount: 2 })` — uses `window.noteitAPI.createNotebook` + `createSection` + `createPage` (or drives the clean-slate CTA for the first notebook/page) and triggers `loadWorkspace` / opens the created pages so `[role="tablist"][aria-label="Open pages"] [role="tab"]` becomes visible with `pageCount` tabs.
- `assertZeroAxeViolations(page, contextName)` — runs `AxeBuilder({ page }).setLegacyMode(true).withTags(['wcag2a', 'wcag2aa']).exclude('.react-flow__renderer').exclude('.xterm').analyze()` and asserts 0 `critical` or `serious` violations with formatted HTML details.

- [ ] **Step 3: Update `e2e/smoke-durability.spec.ts` and `e2e/ade-workflow.spec.ts` to use `e2e/helpers/bootstrap.ts`**

In `smoke-durability.spec.ts`: call `launchIsolatedNoteIT` + `bootstrapCleanWorkspace(first.page, { pageCount: 2 })` on first boot; on second boot verify tabs/ui-state persist without re-bootstrapping.
In `ade-workflow.spec.ts`: call `launchIsolatedNoteIT` + `bootstrapCleanWorkspace(page, { pageCount: 1 })` before reading `snap.notebooks[0]` / `snap.pages[0]`.

- [ ] **Step 4: Run durability & ADE E2E specs to verify pass**

Run (outside sandbox): `npm run build && npx playwright test e2e/smoke-durability.spec.ts e2e/ade-workflow.spec.ts`
Expected: PASS (2/2 tests green, 0 console/CSP errors).

- [ ] **Step 5: Commit**

```bash
git add e2e/helpers/bootstrap.ts e2e/smoke-durability.spec.ts e2e/ade-workflow.spec.ts
git commit -m "test(e2e): add clean-slate bootstrap helper and fix durability/ADE specs"
```

---

### Task 2: 9-View WCAG 2.1 AA Accessibility Regression Spec

**Files:**
- Modify: `e2e/a11y-audit.spec.ts:1-92`

**Interfaces:**
- Consumes: `launchIsolatedNoteIT`, `bootstrapCleanWorkspace`, `assertZeroAxeViolations` from `e2e/helpers/bootstrap.ts`.
- Produces: Automated Playwright WCAG 2.1 AA regression gate covering empty state + 9 core workbench/theme views.

- [ ] **Step 1: Expand `e2e/a11y-audit.spec.ts` to audit empty state + all 9 views**

Audit sequence inside the isolated Electron launch:
1. Clean-slate empty state (before bootstrap) — `assertZeroAxeViolations(page, 'Clean-Slate Empty State')`.
2. Bootstrap 1 notebook/section/page via `bootstrapCleanWorkspace(page, { pageCount: 1 })` → audit `Workbench Dark (Default)`.
3. Command Palette (`Ctrl+K`) → audit `Command Palette Modal` → `Escape`.
4. Mission Briefing Drawer (`Ctrl+Shift+D`) → audit `Mission Briefing Drawer` → `Escape`.
5. AI Studio Chat (`Ctrl+Shift+C`) → audit `AI Studio Chat`.
6. AI Studio Active Learn tab click → audit `AI Studio Active Learn`.
7. Mission Control (`Ctrl+Shift+A`) → audit `Agent Mission Control`.
8. Settings (`Ctrl+,`) → audit `Settings View`, then switch to `Archival Vellum` light theme + return to workbench → audit `Workbench Light (Archival Vellum)`, and switch to `Orca Carbon` theme → audit `Workbench Dark (Orca Carbon)`.

- [ ] **Step 2: Run the full E2E suite**

Run (outside sandbox): `npx playwright test e2e/a11y-audit.spec.ts e2e/smoke-durability.spec.ts e2e/ade-workflow.spec.ts`
Expected: PASS (all 3 specs green, 0 critical/serious axe violations across all audited views).

- [ ] **Step 3: Commit**

```bash
git add e2e/a11y-audit.spec.ts
git commit -m "test(e2e): cover clean-slate and 9 workbench/theme views in axe-core a11y audit"
```

---

## Wave 2: Daily-Driver UX & Snapshot-Safe Asset GC

### Task 3: Snapshot-Safe Streaming Orphan Asset GC

**Files:**
- Modify: `src/main/services/asset.service.ts:264-340`
- Modify: `src/main/index.ts:995-1030`
- Test: `src/main/services/asset.service.test.ts`

**Interfaces:**
- Consumes: `getDb()` from `src/main/db/client.ts`, `page_versions` table (`blocks_json` column).
- Produces:
  - `collectReferencedAssetIds(): Set<string>` (now scans BOTH `pages.blocks_json` and `page_versions.blocks_json` using streaming `stmt.iterate()`)
  - `scheduleIdleAssetGc(delayMs?: number, log?: (level: 'INFO' | 'WARN' | 'ERROR', msg: string, detail?: unknown) => void): void`
  - `cancelIdleAssetGc(): void`

- [ ] **Step 1: Write the failing tests in `src/main/services/asset.service.test.ts`**

Add tests pinning Review Focus #1:
- `retains asset referenced only in page_versions snapshot when removed from live page`: create page with image block, create snapshot, remove image block from live page, call `gcOrphanAssets()`, assert asset row + file still exist (`deleted` does not contain `asset.id`).
- `deletes orphan asset once neither live pages nor page_versions reference it`: delete that snapshot (or replace with clean snapshot), call `gcOrphanAssets()`, assert `deleted` includes `asset.id` and file is removed from disk.

- [ ] **Step 2: Run test to verify it fails**

Run (outside sandbox): `npx vitest run src/main/services/asset.service.test.ts`
Expected: FAIL on the snapshot-retention test because `collectReferencedAssetIds()` currently ignores `page_versions`.

- [ ] **Step 3: Update `collectReferencedAssetIds()` and add `scheduleIdleAssetGc` / `cancelIdleAssetGc` in `src/main/services/asset.service.ts`**

Use `db.prepare('SELECT blocks_json FROM pages').iterate()` and `db.prepare('SELECT blocks_json FROM page_versions').iterate()` with a shared helper `extractAssetIdsFromBlocksJson(blocksJson: string, out: Set<string>): void` so memory stays O(1) regardless of snapshot count.
Add `scheduleIdleAssetGc(delayMs = 15_000, log)` using `setTimeout` + `.unref?.()` so it adds **0ms** to cold boot and never keeps the process alive; clear it in `cancelIdleAssetGc()`.

- [ ] **Step 4: Wire `scheduleIdleAssetGc` & `before-quit` GC in `src/main/index.ts`**

Call `scheduleIdleAssetGc(15_000, writeLog)` inside `app.whenReady()` after `createWindow()`.
In `app.on('before-quit')`: call `cancelIdleAssetGc()` and run best-effort `gcOrphanAssets()` inside a `try/catch` before `runBackup()`.

- [ ] **Step 5: Run tests & typecheck to verify pass**

Run: `npm run typecheck` (sandbox) and `npx vitest run src/main/services/asset.service.test.ts` (outside sandbox).
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/main/services/asset.service.ts src/main/services/asset.service.test.ts src/main/index.ts
git commit -m "feat(assets): make orphan asset GC snapshot-safe, streaming, and idle/quit scheduled"
```

---

### Task 4: Atomic Cross-Section Page Reorder & Move IPC

**Files:**
- Modify: `src/shared/ipc-channels.ts:182-235`
- Modify: `src/main/db/repository/page.repository.ts:110-123`
- Modify: `src/main/services/workspace.service.ts:550-570`
- Modify: `src/main/index.ts` (IPC registration block)
- Modify: `src/preload/index.ts` (expose `reorderPages`)
- Modify: `src/renderer/src/stores/useWorkspaceStore.ts` (add `reorderPages` action)
- Test: `src/main/services/workspace.service.test.ts`

**Interfaces:**
- Consumes: `withTransaction`, `findSectionById`, `listPages`, `findPageById` in `workspace.service.ts`.
- Produces:
  - `export interface ReorderPagesInput { pageId: string; targetSectionId: string; targetIndex: number }`
  - `export interface ReorderPagesResult { pages: Array<{ id: string; sectionId: string; sortOrder: number }> }`
  - IPC channel `'workspace:reorderPages'` exposed as `window.noteitAPI.reorderPages(input: ReorderPagesInput): Promise<ReorderPagesResult>`
  - Store action `reorderPages(input: ReorderPagesInput): Promise<void>` in `useWorkspaceStore`.

- [ ] **Step 1: Write the failing tests in `src/main/services/workspace.service.test.ts`**

Add tests pinning Review Focus #2:
- `reorders pages within the same section with contiguous 0-based sortOrder`
- `moves a page across sections and normalizes sortOrder in both source and target sections`
- `moves a page into an empty target section without losing the page`
- `throws when pageId or targetSectionId does not exist`

- [ ] **Step 2: Run test to verify it fails**

Run (outside sandbox): `npx vitest run src/main/services/workspace.service.test.ts`
Expected: FAIL with `reorderPages` not exported.

- [ ] **Step 3: Implement repository, service, IPC, preload, and Zustand store action**

- In `page.repository.ts`: add `updatePageOrderAndSection(id: string, sectionId: string, sortOrder: number, updatedAt: number): void`.
- In `workspace.service.ts`: implement `reorderPages(input: ReorderPagesInput): ReorderPagesResult` inside `withTransaction()`:
  1. Validate `pageId` and `targetSectionId` exist.
  2. Partition affected section(s) ordered by `(sort_order ASC, created_at ASC)`.
  3. Remove `pageId` from source list, clamp `targetIndex` to `[0, targetList.length]`, splice `pageId` into target list.
  4. Re-index `sort_order = 0..n-1` on both source (if different) and target lists using `updatePageOrderAndSection`, returning all updated `{ id, sectionId, sortOrder }` entries.
- Wire `'workspace:reorderPages'` in `src/main/index.ts`, `src/preload/index.ts`, and `src/shared/ipc-channels.ts`.
- In `useWorkspaceStore.ts`: add `reorderPages(input)` with optimistic local `pages` update sorted by `sortOrder` and rollback + error toast if IPC rejects.

- [ ] **Step 4: Run tests & typecheck to verify pass**

Run: `npm run typecheck` and `npx vitest run src/main/services/workspace.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/ipc-channels.ts src/main/db/repository/page.repository.ts src/main/services/workspace.service.ts src/main/services/workspace.service.test.ts src/main/index.ts src/preload/index.ts src/renderer/src/stores/useWorkspaceStore.ts
git commit -m "feat(workspace): add atomic cross-section reorderPages IPC and store action"
```

---

### Task 5: Native HTML5 Sidebar Page Drag-and-Drop

**Files:**
- Create: `src/renderer/src/lib/sidebar-dnd.ts`
- Test: `src/renderer/src/lib/sidebar-dnd.test.ts`
- Modify: `src/renderer/src/components/layout/IndexRailSidebar.tsx`

**Interfaces:**
- Consumes: `reorderPages(input: ReorderPagesInput)` from `useWorkspaceStore` (Task 4).
- Produces:
  - `export type PageDropPosition = 'before' | 'after' | 'into-section'`
  - `export function computePageDropTarget(pages: readonly Pick<Page, 'id' | 'sectionId' | 'sortOrder'>[], draggedPageId: string, targetSectionId: string, targetPageId: string | null, position: PageDropPosition): ReorderPagesInput | null`

- [ ] **Step 1: Write the failing unit tests in `src/renderer/src/lib/sidebar-dnd.test.ts`**

Test cases (pinning Review Focus #2):
- Reordering down within same section (`before` / `after` accounts for removal index shift).
- Reordering up within same section.
- Dropping a page onto itself returns `null` (no-op).
- Dropping a page into an empty section (`targetPageId: null, position: 'into-section'`) returns `{ pageId, targetSectionId, targetIndex: 0 }`.
- Dropping a page onto a target page in a different section computes exact `targetIndex` in target section.

- [ ] **Step 2: Run test to verify it fails**

Run (outside sandbox): `npx vitest run src/renderer/src/lib/sidebar-dnd.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `src/renderer/src/lib/sidebar-dnd.ts` and wire native HTML5 DnD in `IndexRailSidebar.tsx`**

- Implement `computePageDropTarget`.
- In `IndexRailSidebar.tsx`: make each page row `draggable`, set `dataTransfer.setData('text/x-noteit-page-id', page.id)`, compute `'before' | 'after'` from pointer Y relative to row midpoint, allow dropping onto section headers / empty-section areas (`'into-section'`), render a crisp 2px `--accent-cobalt` insertion line (zero `transition-all`), and call `reorderPages(plan)` on drop.

- [ ] **Step 4: Run tests & typecheck to verify pass**

Run: `npm run typecheck` and `npx vitest run src/renderer/src/lib/sidebar-dnd.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/sidebar-dnd.ts src/renderer/src/lib/sidebar-dnd.test.ts src/renderer/src/components/layout/IndexRailSidebar.tsx
git commit -m "feat(sidebar): add native HTML5 drag-and-drop page reordering and cross-section moves"
```

---

### Task 6: Document Outline / TOC Floating Popover in `SpecHeader`

**Files:**
- Create: `src/renderer/src/lib/document-outline.ts`
- Test: `src/renderer/src/lib/document-outline.test.ts`
- Modify: `src/renderer/src/components/layout/SpecHeader.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx` (ensure each block wrapper exposes `data-block-id={block.id}`)

**Interfaces:**
- Consumes: `Popover`, `PopoverTrigger`, `PopoverContent` from `@renderer/components/ui`, `DocumentBlock` from `@shared/types/domain`.
- Produces:
  - `export interface OutlineEntry { blockId: string; level: 1 | 2 | 3; text: string }`
  - `export function extractDocumentOutline(blocks: readonly DocumentBlock[]): OutlineEntry[]`

- [ ] **Step 1: Write the failing unit tests in `src/renderer/src/lib/document-outline.test.ts`**

Test cases (pinning Review Focus #5):
- Extracts only `h1`, `h2`, `h3` in document order with levels `1 | 2 | 3`.
- Trims whitespace and strips inline markdown markers (`**bold**`, `` `code` ``, `[[Link]]`).
- Blank heading content falls back to `'Untitled heading'` (never empty string).
- Duplicate heading titles preserve distinct `blockId` entries.
- Non-heading blocks (`paragraph`, `code`, `dbml`, `divider`) are excluded.

- [ ] **Step 2: Run test to verify it fails**

Run (outside sandbox): `npx vitest run src/renderer/src/lib/document-outline.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `document-outline.ts` and wire Outline Popover in `SpecHeader.tsx`**

- Implement `extractDocumentOutline` in `src/renderer/src/lib/document-outline.ts`.
- In `SpecHeader.tsx`: when `page.mode === 'document'`, memoize `useMemo(() => extractDocumentOutline(page.blocks), [page.blocks])` and add a subtle icon trigger button (`ListTree`, `aria-label="Document outline"`, disabled-styled hint when 0 headings) opening a Radix `Popover` (`w-[260px] max-h-[340px] overflow-y-auto overscroll-contain`).
- Clicking an item scrolls `[data-block-id="${entry.blockId}"]` smoothly into view (`scrollIntoView({ behavior: 'smooth', block: 'center' })` respecting `prefers-reduced-motion`) and closes the popover.

- [ ] **Step 4: Run tests & typecheck to verify pass**

Run: `npm run typecheck` and `npx vitest run src/renderer/src/lib/document-outline.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/document-outline.ts src/renderer/src/lib/document-outline.test.ts src/renderer/src/components/layout/SpecHeader.tsx src/renderer/src/components/editor-block/BlockEditor.tsx
git commit -m "feat(editor): add floating Document Outline TOC popover in SpecHeader"
```

---

### Task 7: In-Document Find & Replace (`Ctrl+F` / `Ctrl+H`)

**Files:**
- Create: `src/renderer/src/lib/document-find.ts`
- Test: `src/renderer/src/lib/document-find.test.ts`
- Modify: `src/renderer/src/lib/shortcuts.ts`
- Create: `src/renderer/src/components/editor-block/DocumentFindBar.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx`

**Interfaces:**
- Consumes: `matchesShortcutEvent` from `@renderer/lib/shortcuts`, `DocumentBlock` from `@shared/types/domain`.
- Produces:
  - `export interface DocumentFindMatch { blockId: string; field: 'content' | 'calloutTitle'; start: number; end: number }`
  - `export function findBlockMatches(blocks: readonly DocumentBlock[], query: string, options?: { caseSensitive?: boolean }): DocumentFindMatch[]`
  - `export function replaceSingleMatch(blocks: readonly DocumentBlock[], match: DocumentFindMatch, replacement: string): DocumentBlock[]`
  - `export function replaceAllMatches(blocks: readonly DocumentBlock[], query: string, replacement: string, options?: { caseSensitive?: boolean }): { blocks: DocumentBlock[]; count: number }`
  - `DocumentFindBar` React component.

- [ ] **Step 1: Write the failing unit tests in `src/renderer/src/lib/document-find.test.ts`**

Test cases (pinning Review Focus #3):
- Finds multiple case-insensitive matches across `paragraph`, `h1`-`h3`, `checklist`, `callout` (`content` + `calloutTitle`), `toggle`, `code`, `dbml`, `mermaid`, `graphviz`, `table`, `math` while skipping `divider`/`image`/`file`.
- Literal regex metacharacters (`foo(bar)[0].*$`) match cleanly without throwing.
- Empty or whitespace-only? Empty string `''` returns `[]` and `replaceAllMatches` returns `{ blocks, count: 0 }`.
- `replaceSingleMatch` replaces only the exact `[start, end)` slice in the target block without mutating other blocks.
- `replaceAllMatches` replacing `'a'` with `'aa'` in `'aba'` yields `'aabaa'` (`count: 2`) in a single linear pass (never infinite loop).

- [ ] **Step 2: Run test to verify it fails**

Run (outside sandbox): `npx vitest run src/renderer/src/lib/document-find.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `document-find.ts`, register shortcuts, build `DocumentFindBar.tsx`, and wire into `BlockEditor.tsx`**

- Implement `findBlockMatches`, `replaceSingleMatch`, `replaceAllMatches` using literal index scanning (`toLowerCase().indexOf(...)`, zero `new RegExp` hazards).
- Add `'find-in-document'` (`Ctrl+F`, scope `'workbench'`) and `'replace-in-document'` (`Ctrl+H`, scope `'workbench'`) in `src/renderer/src/lib/shortcuts.ts` (update `shortcuts.test.ts` if any shortcut count assertion exists).
- Build `DocumentFindBar.tsx`: sticky top-right floating card inside `BlockEditor`, search input (`aria-label="Find in document"`), `X of Y` match counter (`aria-live="polite"`), case-sensitive toggle (`Aa`), Prev/Next buttons (`Shift+Enter` / `Enter`), collapsible Replace input + Replace + Replace All buttons, and `Esc` close.
- In `BlockEditor.tsx`: bind `Ctrl+F` (open Find) and `Ctrl+H` (open Find + Replace), scroll active match block (`[data-block-id="..."]`) into view, pass `activeSearchQuery` / `isActiveSearchMatch` indicator to matched block, and apply Replace / Replace All via single `updatePage({ id: page.id, blocks })` call (atomic `Ctrl+Z` undo).

- [ ] **Step 4: Run tests, typecheck & Wave 2 E2E sanity**

Run: `npm run typecheck` and `npx vitest run src/renderer/src/lib/document-find.test.ts src/renderer/src/lib/shortcuts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/document-find.ts src/renderer/src/lib/document-find.test.ts src/renderer/src/lib/shortcuts.ts src/renderer/src/components/editor-block/DocumentFindBar.tsx src/renderer/src/components/editor-block/BlockEditor.tsx
git commit -m "feat(editor): add in-document Find and Replace bar (Ctrl+F / Ctrl+H)"
```

---

## Wave 3: Bundle Splitting, Performance & Monolith Decomposition

### Task 8: Aggressive Code-Splitting for AI Studio & OpenUI (`React.lazy`)

**Files:**
- Create: `src/renderer/src/components/ai-ui/OpenUiArtifactRenderer.tsx`
- Modify: `src/renderer/src/components/ai-ui/IntelligentUiCard.tsx:1-101`
- Modify: `src/renderer/src/components/ai-studio/AIStudioView.tsx:1-143`
- Modify: `electron.vite.config.ts:30-54`

**Interfaces:**
- Consumes: `@openuidev/react-lang`, `./noteit-openui-library`, `AIChatView`, `LearnWorkbenchView`, `KnowledgeGraphView`.
- Produces:
  - Lazy-loaded `OpenUiArtifactRenderer` chunk (only fetched when an `artifact.kind === 'openui'` card actually mounts).
  - Lazy-loaded `AIChatView`, `LearnWorkbenchView`, and `KnowledgeGraphView` chunks inside `AIStudioView`.
  - Isolated `manualChunks` in `electron.vite.config.ts` for `vendor-openui`, `vendor-xyflow`, and `vendor-recharts`.

- [ ] **Step 1: Record pre-split build chunk sizes**

Run (outside sandbox): `npm run build`
Record the `AIStudioView-*.js` size (currently ~2.68 MB) in commit notes/verification log.

- [ ] **Step 2: Extract `OpenUiArtifactRenderer.tsx` and lazy-load inside `IntelligentUiCard.tsx`**

Move `{ Renderer } from '@openuidev/react-lang'` and `{ noteitOpenUiLibrary } from './noteit-openui-library'` into `OpenUiArtifactRenderer.tsx`.
In `IntelligentUiCard.tsx`, import `OpenUiArtifactRenderer` via `React.lazy(...)` wrapped in `<Suspense fallback={...}>` only when `artifact.kind === 'openui' && !showOpenUiSource`.

- [ ] **Step 3: Lazy-load sub-views & apply `useShallow` selector in `AIStudioView.tsx`, and tune `electron.vite.config.ts`**

Convert `AIChatView`, `LearnWorkbenchView`, and `KnowledgeGraphView` imports in `AIStudioView.tsx` to `React.lazy(...)` inside `<Suspense>`. Replace whole-store `useWorkspaceStore()` with `useWorkspaceStore(useShallow((s) => ({ ... })))`.
In `electron.vite.config.ts`, split `node_modules/@openuidev/`, `node_modules/@xyflow/`, and `node_modules/recharts/` into dedicated async-friendly vendor chunks (`vendor-openui`, `vendor-xyflow`, `vendor-recharts`).

- [ ] **Step 4: Build and verify bundle size reduction + tests**

Run: `npm run typecheck` (sandbox), `npm run build` & `npm test` (outside sandbox).
Expected: `AIStudioView-*.js` drops dramatically (target < 150 KB; OpenUI & React Flow isolated into on-demand chunks), 0 type errors, all Vitest suites pass.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/components/ai-ui/OpenUiArtifactRenderer.tsx src/renderer/src/components/ai-ui/IntelligentUiCard.tsx src/renderer/src/components/ai-studio/AIStudioView.tsx electron.vite.config.ts
git commit -m "perf(bundle): lazy-load OpenUI renderer and AI Studio sub-views with isolated vendor chunks"
```

---

### Task 9: Decompose `AIChatView.tsx` + `useShallow` Selectors

**Files:**
- Create: `src/renderer/src/components/chat/chat-types.ts`
- Create: `src/renderer/src/components/chat/ChatThreadSidebar.tsx`
- Create: `src/renderer/src/components/chat/ChatMessageList.tsx`
- Create: `src/renderer/src/components/chat/ChatComposer.tsx`
- Modify: `src/renderer/src/components/chat/AIChatView.tsx`

**Interfaces:**
- Consumes: `IntelligentUiCard`, `LearnMarkdown`, Radix UI primitives from `@renderer/components/ui`, `useWorkspaceStore` via `useShallow`.
- Produces: Focused chat sub-components with explicit typed props (`ChatThreadSidebarProps`, `ChatMessageListProps`, `ChatComposerProps`) and `AIChatView` reduced from 1,706 lines to a slim stateful coordinator (< 550 lines) with zero behavioral changes.

- [ ] **Step 1: Extract shared types & constants into `src/renderer/src/components/chat/chat-types.ts`**

Move `ToolCallBadge`, `ChatMessage`, `ChatSession`, `UI_MODES`, `CHAT_MODES`, starter prompts, and helper formatters.

- [ ] **Step 2: Extract `ChatThreadSidebar.tsx`, `ChatMessageList.tsx`, and `ChatComposer.tsx`**

- `ChatThreadSidebar.tsx`: thread list, create/delete thread actions, active thread highlight.
- `ChatMessageList.tsx`: empty starter prompt state, message bubbles, reasoning accordion, tool-call badges, approval proposal cards, `IntelligentUiCard` mount, and auto-scroll anchor (memoized with `React.memo` so typing in `ChatComposer` does NOT re-render the full message history!).
- `ChatComposer.tsx`: textarea, attachment chips, `@` page mention popover, provider/model/mode/UI-mode Radix pickers, and send/stop button.

- [ ] **Step 3: Refactor `AIChatView.tsx` to coordinate extracted modules with `useShallow`**

Replace whole-store `useWorkspaceStore()` with `useWorkspaceStore(useShallow((s) => ({ ... })))`. Keep all IPC streaming, thread persistence, and approval handlers intact.

- [ ] **Step 4: Run typecheck, unit tests, and build**

Run: `npm run typecheck` (sandbox), `npm test && npm run build` (outside sandbox).
Expected: PASS (0 errors, zero regression in chat/AI views).

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/components/chat/
git commit -m "refactor(chat): decompose AIChatView into memoized sub-components with useShallow selectors"
```

---

### Task 10: Decompose `IndexRailSidebar.tsx` & `BlockItem.tsx` + Hot-Path Render Optimization

**Files:**
- Create: `src/renderer/src/components/layout/SidebarNotebookHeader.tsx`
- Create: `src/renderer/src/components/layout/SidebarSectionTree.tsx`
- Modify: `src/renderer/src/components/layout/IndexRailSidebar.tsx`
- Create: `src/renderer/src/components/editor-block/BlockToolbar.tsx`
- Create: `src/renderer/src/components/editor-block/BlockBodyRenderer.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockItem.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx`
- Modify: `src/renderer/src/components/layout/SpecHeader.tsx`
- Modify: `src/renderer/src/styles/globals.css`

**Interfaces:**
- Consumes: `computePageDropTarget` (Task 5), `useWorkspaceStore` (`useShallow`), `useAgentStore` (`useShallow`).
- Produces:
  - `SidebarNotebookHeader`, `SidebarSectionTree` (preserving native HTML5 DnD + monochrome nav).
  - `BlockToolbar`, `BlockBodyRenderer`, and `React.memo(BlockItem)` with stable callback props from `BlockEditor`.
  - `.block-cv-auto` CSS utility (`content-visibility: auto; contain-intrinsic-size: auto 64px;`) applied selectively to off-screen heavy block containers (non-focused diagram/database/table/code blocks) to reduce layout/paint cost on long pages.

- [ ] **Step 1: Split `IndexRailSidebar.tsx` into `SidebarNotebookHeader.tsx` + `SidebarSectionTree.tsx` with `useShallow` & `React.memo`**

Replace whole-store `useWorkspaceStore()` and `useAgentStore()` with `useShallow` selectors and wrap `IndexRailSidebar` in `React.memo` (so keystrokes updating `activePage` in `App.tsx` do not cascade re-renders into the sidebar tree). Extract notebook switcher + inline create-notebook form into `SidebarNotebookHeader.tsx`, and sections + favorites + native DnD page rows into `SidebarSectionTree.tsx`.

- [ ] **Step 2: Split `BlockItem.tsx` into `BlockToolbar.tsx` + `BlockBodyRenderer.tsx` and wrap `BlockItem` in `React.memo`**

- `BlockToolbar.tsx`: drag handle, quick-add `+`, Turn Into Radix `DropdownMenu`, Ask AI Radix `DropdownMenu`, and inline formatting toolbar.
- `BlockBodyRenderer.tsx`: switch renderer for all block types (text/heading/checklist/callout/toggle/code/math/table/dbml/mermaid/graphviz/database/asset/divider) with existing `React.lazy` studios preserved.
- Wrap `BlockItem` in `React.memo` and switch its store usage to `useShallow`.

- [ ] **Step 3: Optimize `BlockEditor.tsx` & `SpecHeader.tsx` with `useShallow` + `useCallback` + `.block-cv-auto`**

- Switch `BlockEditor.tsx` and `SpecHeader.tsx` from whole-store `useWorkspaceStore()` to `useShallow` selectors (so typing in a block does not re-render unrelated consumers).
- Stabilize block mutation callbacks in `BlockEditor.tsx` using `useCallback` / `pageRef` pattern so `React.memo(BlockItem)` skips re-rendering untouched sibling blocks.
- Add `.block-cv-auto` to `src/renderer/src/styles/globals.css` and apply it on non-focused heavy blocks (`dbml`, `mermaid`, `graphviz`, `database`, `code`, `table`).

- [ ] **Step 4: Run typecheck, unit tests, build, and full E2E suite**

Run: `npm run typecheck` (sandbox), `npm test && npm run build && npx playwright test` (outside sandbox).
Expected: PASS across all Vitest + Playwright suites (0 console errors, 0 axe violations).

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/components/layout/ src/renderer/src/components/editor-block/ src/renderer/src/styles/globals.css
git commit -m "perf(renderer): decompose IndexRailSidebar & BlockItem with React.memo, useShallow, and content-visibility"
```

---

## Wave 4: BlockEditor v2 Multi-Block Ergonomics

### Task 11: Pure Multi-Block Selection, Bulk Operations & Copy-as-Markdown Engine

**Files:**
- Create: `src/renderer/src/lib/multi-block.ts`
- Test: `src/renderer/src/lib/multi-block.test.ts`

**Interfaces:**
- Consumes: `DocumentBlock` from `@shared/types/domain`, `createId` from `@renderer/lib/ids`.
- Produces:
  - `export function resolveBlockSelectionRange(blocks: readonly DocumentBlock[], anchorId: string, targetId: string): string[]`
  - `export function toggleBlockSelection(currentIds: readonly string[], targetId: string): string[]`
  - `export function deleteSelectedBlocks(blocks: readonly DocumentBlock[], selectedIds: ReadonlySet<string>): DocumentBlock[]`
  - `export function duplicateSelectedBlocks(blocks: readonly DocumentBlock[], selectedIds: ReadonlySet<string>, idFactory?: () => string): { blocks: DocumentBlock[]; insertedIds: string[] }`
  - `export function moveSelectedBlocks(blocks: readonly DocumentBlock[], selectedIds: ReadonlySet<string>, direction: 'up' | 'down'): DocumentBlock[]`
  - `export function serializeBlocksToMarkdown(blocks: readonly DocumentBlock[]): string`

- [ ] **Step 1: Write the failing unit tests in `src/renderer/src/lib/multi-block.test.ts`**

Test cases (pinning Review Focus #4):
- `resolveBlockSelectionRange` selects inclusive slice regardless of forward (`idx 1 -> 4`) or backward (`idx 4 -> 1`) order.
- `deleteSelectedBlocks` removes selected blocks; when **all** blocks are selected, returns a single fresh empty `paragraph` block (never empty array).
- `deleteSelectedBlocks` on a partial selection inside a `columnGroupId` strips dangling `columnGroupId`/`columnIndex` when only 1 column remains in that group so layout never corrupts.
- `duplicateSelectedBlocks` inserts cloned blocks immediately after the last selected block with fresh unique IDs (stripping `columnGroupId` on cloned standalone copies or cloning intact cleanly) and returns `insertedIds`.
- `moveSelectedBlocks` moves contiguous or non-contiguous selected blocks up/down by 1 slot without out-of-bounds corruption (no-op when already at top/bottom edge).
- `serializeBlocksToMarkdown` converts headings, paragraphs, checklists (`- [x]` / `- [ ]`), code fences, callouts, dividers, math (`$$`), tables, and diagram fences (`dbml`/`mermaid`/`dot`) into clean Markdown.

- [ ] **Step 2: Run test to verify it fails**

Run (outside sandbox): `npx vitest run src/renderer/src/lib/multi-block.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `src/renderer/src/lib/multi-block.ts`**

Implement all 6 pure functions strictly satisfying the unit tests and column-group cleanup invariants.

- [ ] **Step 4: Run tests & typecheck to verify pass**

Run: `npm run typecheck` and `npx vitest run src/renderer/src/lib/multi-block.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/multi-block.ts src/renderer/src/lib/multi-block.test.ts
git commit -m "feat(editor): add pure multi-block selection, bulk mutations, and markdown copy engine"
```

---

### Task 12: Multi-Block Selection UI, Keyboard Ergonomics & Floating Bulk Action Bar

**Files:**
- Create: `src/renderer/src/components/editor-block/BulkSelectionBar.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockToolbar.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockItem.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockEditor.tsx`

**Interfaces:**
- Consumes: `resolveBlockSelectionRange`, `toggleBlockSelection`, `deleteSelectedBlocks`, `duplicateSelectedBlocks`, `moveSelectedBlocks`, `serializeBlocksToMarkdown` from `@renderer/lib/multi-block` (Task 11).
- Produces:
  - `BulkSelectionBar` floating bottom toolbar (fixed inside editor scroll container, monochrome chrome + single accent count pill, buttons: Move Up, Move Down, Duplicate, Copy Markdown, Delete, Clear/`Esc`).
  - Handle click / `Shift+Click` / `Ctrl+Click` selection & `Shift+ArrowUp/Down` boundary selection extension in `BlockEditor`/`BlockItem`.
  - Atomic single-step `Ctrl+Z` undo for every bulk operation (each calls `updatePage` exactly once).

- [ ] **Step 1: Build `src/renderer/src/components/editor-block/BulkSelectionBar.tsx`**

Accessible floating bar (`role="toolbar" aria-label="Selected blocks actions"`) showing `<N> blocks selected` and icon+label buttons (`Move up`, `Move down`, `Duplicate`, `Copy Markdown`, `Delete`, `Clear`). Zero `transition-all`, theme-token colors only, visible `:focus-visible` ring.

- [ ] **Step 2: Wire handle selection, `Shift+Arrow` boundary extension, and `BulkSelectionBar` in `BlockItem.tsx` / `BlockToolbar.tsx` / `BlockEditor.tsx`**

- Pass `isSelected: boolean` and `onSelectBlockHandle(blockId, { shiftKey, ctrlKey })` to `BlockItem` → `BlockToolbar`.
- Clicking a drag handle toggles single selection (sets `selectionAnchorId`); `Shift+Click` extends via `resolveBlockSelectionRange`; `Ctrl/Cmd+Click` toggles membership via `toggleBlockSelection`.
- In `BlockItem` keydown: when caret is at start (`Shift+ArrowUp`) or end (`Shift+ArrowDown`) of a block, extend multi-block selection to the adjacent block.
- When `selectedBlockIds.length > 0`:
  - `Escape` clears selection.
  - `Backspace` / `Delete` (when focus is not inside an editing textarea) runs `deleteSelectedBlocks` in 1 `updatePage` call + toast (`"Deleted N blocks · Ctrl+Z to undo"`).
  - `Ctrl+C` (when no native text selection is active) copies `serializeBlocksToMarkdown(selectedBlocks)` to clipboard + toast (`"Copied N blocks as Markdown"`).
  - Reset `selectedBlockIds` whenever `page.id` changes.

- [ ] **Step 3: Full Final Verification Gate (All Waves Complete)**

Run:
1. `npm run typecheck` (sandbox) — Expected: 0 errors.
2. `npm test` (outside sandbox) — Expected: 100% pass across all unit test files.
3. `npm run build` (outside sandbox) — Expected: clean build, verify `AIStudioView` chunk reduction.
4. `npx playwright test` (outside sandbox) — Expected: all 3 E2E suites (`a11y-audit`, `smoke-durability`, `ade-workflow`) PASS with 0 critical/serious WCAG violations and 0 console/CSP errors.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/src/components/editor-block/BulkSelectionBar.tsx src/renderer/src/components/editor-block/BlockToolbar.tsx src/renderer/src/components/editor-block/BlockItem.tsx src/renderer/src/components/editor-block/BlockEditor.tsx
git commit -m "feat(editor): add multi-block selection, keyboard extension, and floating bulk action bar"
```
