# NoteIT v3 Plan 0B: Unified Polymorphic Shell, Segmented Sidebar & Diagram Workbench PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver NoteIT v3's Unified Renderer Shell (`3.0.0-alpha.1`): polymorphic tab & split-pane support (`page`, `workbench`, `quick-tool`), rename legacy `'workbench'` view token to `'workspace'`, 3-segment `IndexRailSidebar` (`Notes | Workbenches | Tools`), `Ctrl+K` / `Ctrl+Shift+P` Command Palette artifact & tool discovery, `StandardWorkbenchShell`, live `'artifact'` Note blocks, and the **Diagram & Schema Modeling Workbench** (`diagrams.modeling`) wrapping `DBMLStudio`, `MermaidStudio`, and `GraphvizStudio`.

**Architecture:** Extend `src/renderer/src/lib/tabs.ts` with canonical Tab URIs (`page:<id>`, `wb:<workbenchId>:<sessionId>`, `tool:<toolId>:<instanceId>`) so existing pure tab operations (`reorderTabs`, `closeTabIds`, `nextTabId`, reopen stack, split pane) work across Notes, Workbenches, and Quick Tools while keeping `activePageId` synced for legacy selectors. Introduce a dedicated `useWorkbenchStore` (`useShallow`) alongside `StandardWorkbenchShell` layout primitives, add `'artifact'` rendering/export to `BlockBodyRenderer` + `export.service.ts`, and mount `DiagramWorkbenchView` as the end-to-end proof of the Phase 0 architecture.

**Tech Stack:** Electron 35 (Chromium 134+), React 19, TypeScript 5.7, Zustand 5 (`useShallow`), Tailwind CSS 3.4, Radix UI, Vitest 5, Playwright + `@axe-core/playwright`.

**Spec:** `docs/v3-impl/00-PRD-EXTENSIBLE-WORKBENCH.md` & `docs/v3-impl/01-V3-ARCHITECTURE-AND-ROADMAP.md` (Consumes Plan 0A backend & IPC contracts)

## Global Constraints

- **Target Runtime & Branch**: Electron 35 (Chromium 134+); work on branch `feat/v3-plan-0b` and bump `package.json` version to `"3.0.0-alpha.1"`.
- **UI Craft & `antislop` (Mode 1: DURING)**: Follow `docs/DESIGN.md` (`Precision Blueprint Studio`, `ENERGY 1 / RHYTHM 2 / MOTION 1`), monochrome `ink-secondary` icons, one contextual primary accent (`--accent-cobalt` / `--cta-bg`), `color-mix(in oklab, ...)` neutral mixes (never `in oklch`), zero hardcoded `#4A56D4`, zero em dashes (`—`) or ASCII `...` in UI copy, explicit Empty/Loading/Error states (`R-27`), `2px` `:focus-visible` rings (`R-32`/`R-39`), zero dead controls (`R-26`), and full dark/light theme parity (`R-34`).
- **One-Line Design Reasons (`R-31`)**:
  - *Why canonical Tab URIs in a single Tab Strip?* Splitting a Note spec on the left and a Workbench on the right eliminates window-thrashing without adding a second nested tab bar.
  - *Why 3-segment header (`Notes | Workbenches | Tools`) inside `IndexRailSidebar`?* Preserves the 248px rail width and `<12%` chrome budget instead of adding a second 40px activity rail.
  - *Why collapsible Explorer / Inspector / Console panels in `StandardWorkbenchShell`?* Gives dense 4-panel power when inspecting objects/logs while collapsing cleanly to 100% editor/canvas width inside a 50% split pane.
- **Performance**: Lazy-load all Workbench views (`React.lazy`) and subscribe to Zustand stores exclusively via `useShallow`.
- **Verification Environment (Windows)**: `npm run typecheck` inside sandbox; `npm test`, `npm run build`, and `npx playwright test` with `BypassSandbox: true`.

## Review Focus

1. **`localStorage` `noteit:tabs:v1` -> `v2` Upgrade & Last-Page Sync**: Upgrading existing `localStorage` bare page IDs (`["pg-1", "pg-2"]`) must seamlessly normalize to `["page:pg-1", "page:pg-2"]` without losing open tabs, and focusing a `wb:*` tab must NOT wipe `activePageId` to `""` in a way that breaks sidebar page highlighting or `"Insert into Active Note"` actions (pinned in Task 1).
2. **Workbench Error Isolation (`Acceptance Criteria: Workbench Lifecycle`)**: If a Workbench component throws during render or session restore, `WorkbenchErrorBoundary` must isolate the crash to that tab with a `"Reset Session"` recovery button without crashing the NoteIT shell or open Note tabs (pinned in Task 3).
3. **Deleted or Missing Artifact in `'artifact'` Note Block**: Rendering or exporting a Note page containing an `'artifact'` block whose backing `WorkbenchArtifact` was deleted must render a clear `"Artifact unavailable"` state (still exposing the cached `block.content` fallback text) and export clean Markdown without throwing (pinned in Task 4).
4. **Keyboard Accessibility & Focus Management Across Segmented Sidebar and Resizable Panels**: Switching `Notes | Workbenches | Tools` segments, navigating tabs (`Ctrl+Tab`), opening `Ctrl+Shift+P`, and resizing `StandardWorkbenchShell` splitters via arrow keys (`role="separator"`) must have accessible names, `aria-valuenow`, and 0 `@axe-core/playwright` critical/serious violations in both dark and light themes (pinned in Tasks 2, 3, and 5).
5. **Bidirectional Diagram Artifact Round-Trip**: Editing a DBML/Mermaid/Graphviz artifact inside `diagrams.modeling` Workbench, inserting it as a live `'artifact'` block into a Note page, clicking `"Open in Diagram Studio"`, and updating it must persist across full Electron restart (pinned in Task 5).

---

## File Map

- Modify: `package.json:1-4` — Bump version `"3.0.0-alpha.0"` -> `"3.0.0-alpha.1"`.
- Modify: `src/renderer/src/lib/tabs.ts` + `src/renderer/src/lib/tabs.test.ts` — Add `TabUri`, `ParsedTabTarget`, `toPageTabUri`, `toWorkbenchTabUri`, `toQuickToolTabUri`, `parseTabUri`, and v1->v2 `parseTabs` migration.
- Modify: `src/renderer/src/lib/shortcuts.ts` — Rename scope `'workbench'` -> `'workspace'` (keeping alias tolerance if needed) and add `'command-palette-actions'` (`Ctrl+Shift+P`).
- Create: `src/renderer/src/stores/useWorkbenchStore.ts` + `src/renderer/src/stores/useWorkbenchStore.test.ts` — Zustand store managing registered first-party Workbenches/QuickTools, pinned favorites, recent tools/artifacts, active Workbench sessions, and Quick-Tool Drawer state.
- Modify: `src/renderer/src/stores/useWorkspaceStore.ts` — Rename `MainViewMode` `'workbench'` -> `'workspace'`, upgrade `openTabIds` / `activeTabUri` / `splitTabUri` polymorphic tab actions while maintaining backward-compatible `openPageInTab` & `activePageId`.
- Create: `src/shared/workbench-ai-context.ts` + `src/shared/workbench-ai-context.test.ts` — Pure `prepareWorkbenchAiContext()` builder classifying active provider locality (`'local-endpoint' | 'remote-provider' | 'cli-bridge'`), scrubbing PEM keys / secrets, and enforcing zero silent remote fallback (`PRD 9.7` & `13.2`).
- Create: `src/renderer/src/components/workbench/AIContextPreviewModal.tsx` — Explicit outbound payload inspector modal before dispatching optional Workbench AI assistance to `AIChatView`.
- Create: `src/renderer/src/components/workbench/WorkbenchErrorBoundary.tsx` — Per-tab error boundary with diagnostics and session reset.
- Create: `src/renderer/src/components/workbench/StandardWorkbenchShell.tsx` — Shared 4-region layout (`Toolbar` with Indexed Spec Stamp + Project Selector + Optional `"Ask AI"` Context Inspector trigger + Actions, collapsible `Explorer`, `Main Workspace`, collapsible `Inspector`, collapsible bottom `Console / History` with accessible keyboard splitters).
- Create: `src/renderer/src/components/layout/SidebarWorkbenchesPane.tsx` & `src/renderer/src/components/layout/SidebarQuickToolsPane.tsx` — Focused sidebar panes for the `Workbenches` and `Tools` segments (pinned favorites, categories, active projects, recent artifacts).
- Modify: `src/renderer/src/components/layout/IndexRailSidebar.tsx` & `Titlebar.tsx` & `CommandPalette.tsx` & `App.tsx` — Wire 3-segment sidebar, polymorphic tab rendering (icons, stamp badges, dirty indicators) + split-pane routing, and `Ctrl+K` (Pages + Artifacts + Tools) / `Ctrl+Shift+P` (`>` command mode).
- Create: `src/renderer/src/components/editor-block/ArtifactEmbedBlock.tsx` — Live `'artifact'` Note block renderer (Empty/Loading/Missing/Preview states + `"Open in Workbench"` + `"Convert to Static Block"`).
- Modify: `src/renderer/src/components/editor-block/BlockBodyRenderer.tsx` & `src/main/services/export.service.ts` — Render `'artifact'` blocks in `BlockEditor` and serialize `'artifact'` blocks cleanly in `pageToMarkdown()`.
- Create: `src/renderer/src/workbenches/diagrams/diagram-workbench.manifest.ts` & `DiagramWorkbenchView.tsx` — First-party `diagrams.modeling` (`WB-DIAG`) Workbench wrapping `DBMLStudio`, `MermaidStudio`, and `GraphvizStudio` with project artifact list, SVG/SQL export, and `"Embed in Active Note"`.
- Create: `e2e/v3-workbench-foundation.spec.ts` — End-to-end Playwright + Axe verification of polymorphic split tabs, `Ctrl+Shift+P`, Diagram Workbench artifact creation, `'artifact'` Note block round-trip, and restart durability.

---

### Task 1: Polymorphic Tab URI Grammar, Store Upgrade & `'workspace'` View Rename

**Files:**
- Modify: `package.json:1-4`
- Modify: `src/renderer/src/lib/tabs.ts`
- Test: `src/renderer/src/lib/tabs.test.ts`
- Modify: `src/renderer/src/lib/shortcuts.ts`
- Create: `src/renderer/src/stores/useWorkbenchStore.ts`
- Test: `src/renderer/src/stores/useWorkbenchStore.test.ts`
- Modify: `src/renderer/src/stores/useWorkspaceStore.ts`

**Interfaces:**
- Consumes: `WorkbenchRegistry`, `window.noteitAPI.workbench`.
- Produces:
  - `parseTabUri(raw: string): ParsedTabTarget` (`'page:pg-1'` or legacy `'pg-1'` -> `{ kind: 'page', uri: 'page:pg-1', pageId: 'pg-1' }`; `'wb:diagrams.modeling:sess-1'` -> `{ kind: 'workbench', uri, workbenchId: 'diagrams.modeling', sessionId: 'sess-1' }`; `'tool:qt.json-format:inst-1'` -> `{ kind: 'quick-tool', uri, toolId: 'qt.json-format', instanceId: 'inst-1' }`).
  - `useWorkspaceStore`: `activeMainView: MainViewMode` (`'workspace'` replaces `'workbench'`), `openTabIds: string[]` (canonical Tab URIs), `activeTabUri: string`, `splitTabUri: string | null`, `activePageId: string` (tracks active or most-recently-active page), `openWorkbenchTab(workbenchId: string, opts?: { sessionId?: string; projectId?: string; artifactId?: string; inSplitPane?: boolean }): Promise<string>`, `openQuickToolTab(toolId: string, opts?: { initialInput?: string; inSplitPane?: boolean }): string`.
  - `useWorkbenchStore`: `sidebarSegment: 'notes' | 'workbenches' | 'tools'`, `pinnedToolIds: string[]`, `recentToolIds: string[]`, `drawerToolState: { isOpen: boolean; toolId: string | null; initialInput: string }`, `projects: WorkbenchProject[]`, `recentArtifacts: WorkbenchArtifact[]`.

- [ ] **Step 1: Write failing unit tests in `src/renderer/src/lib/tabs.test.ts` and `src/renderer/src/stores/useWorkbenchStore.test.ts`**

Pin:
1. `parseTabs` upgrades a `v: 1` `localStorage` payload `{"v":1,"openTabIds":["p1","p2"],"activePageId":"p2","splitPageId":"p1","splitRatio":0.45}` into `openTabIds: ["page:p1", "page:p2"]`, `activeTabUri: "page:p2"`, `splitTabUri: "page:p1"`.
2. Opening a Workbench tab `wb:diagrams.modeling:s1` updates `activeTabUri` while preserving `activePageId === "p2"` as last active Note target.
3. `useWorkbenchStore` persists `pinnedToolIds` & `recentToolIds` (capped at 8) and opens/promotes Quick-Tool Drawer state cleanly.

- [ ] **Step 2: Run tests to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/renderer/src/lib/tabs.test.ts src/renderer/src/stores/useWorkbenchStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement polymorphic tab functions, `Ctrl+Shift+P` shortcut, `useWorkbenchStore`, and `useWorkspaceStore` updates**

Update all internal references of `activeMainView === 'workbench'` / `setActiveMainView('workbench')` across `src/renderer/src/` to `'workspace'`. Bump `package.json` version to `"3.0.0-alpha.1"`.

- [ ] **Step 4: Run typecheck and unit tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/renderer/src/lib/tabs.test.ts src/renderer/src/stores/useWorkbenchStore.test.ts src/renderer/src/lib/shortcuts.test.ts`
Expected: PASS (0 type errors).

- [ ] **Step 5: Commit**

```bash
git add package.json src/renderer/src/
git commit -m "feat(v3-shell): add polymorphic tab URIs, workbench store, Ctrl+Shift+P, and workspace view rename"
```

---

### Task 2: Segmented Sidebar (`Notes | Workbenches | Tools`) & Unified Command Palette

**Files:**
- Create: `src/renderer/src/components/layout/SidebarWorkbenchesPane.tsx`
- Create: `src/renderer/src/components/layout/SidebarQuickToolsPane.tsx`
- Modify: `src/renderer/src/components/layout/IndexRailSidebar.tsx`
- Modify: `src/renderer/src/components/command/CommandPalette.tsx`
- Modify: `src/renderer/src/components/layout/Titlebar.tsx`

**Interfaces:**
- Consumes: `useWorkbenchStore`, `useWorkspaceStore`, `window.noteitAPI.workbench.searchArtifacts`.
- Produces:
  - 3-segment header control in `IndexRailSidebar` (`Notes`, `Workbenches`, `Tools`) using `SegmentedControl`.
  - `CommandPalette` supporting `initialMode?: 'search' | 'command'` (triggered with `'command'` via `Ctrl+Shift+P`), searching Note Pages + `WorkbenchArtifact` FTS5 hits + registered Workbenches & Quick Tools.

- [ ] **Step 1: Write component/logic tests for palette artifact+tool ranking and sidebar segment state**

Add unit tests verifying `CommandPalette` query filtering surfaces matching Workbenches (`WB-DIAG`), Quick Tools, and `WorkbenchArtifact` FTS results, and `Ctrl+Shift+P` opens with `>` prefix active.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/renderer/src/stores/useWorkbenchStore.test.ts`
Expected: FAIL on new palette helper assertions.

- [ ] **Step 3: Implement `SidebarWorkbenchesPane.tsx`, `SidebarQuickToolsPane.tsx`, and update `IndexRailSidebar.tsx`, `CommandPalette.tsx`, and `Titlebar.tsx`**

Ensure empty states in `SidebarWorkbenchesPane` (no projects/artifacts yet) and `SidebarQuickToolsPane` (no tools registered/matched) are purposeful, keyboard-accessible, and free of placeholder fluff (`R-27`, `R-38`).

- [ ] **Step 4: Run typecheck and unit tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/components/layout/ src/renderer/src/components/command/CommandPalette.tsx
git commit -m "feat(v3-nav): add 3-segment sidebar switcher and artifact/tool search in CommandPalette"
```

---

### Task 3: `StandardWorkbenchShell`, `AIContextPreviewModal`, `WorkbenchErrorBoundary` & Polymorphic `App.tsx` Routing

**Files:**
- Create: `src/shared/workbench-ai-context.ts`
- Test: `src/shared/workbench-ai-context.test.ts`
- Create: `src/renderer/src/components/workbench/AIContextPreviewModal.tsx`
- Create: `src/renderer/src/components/workbench/WorkbenchErrorBoundary.tsx`
- Create: `src/renderer/src/components/workbench/StandardWorkbenchShell.tsx`
- Create: `src/renderer/src/components/workbench/StandardWorkbenchShell.test.tsx`
- Modify: `src/renderer/src/App.tsx`

**Interfaces:**
- Produces:
  - `prepareWorkbenchAiContext(input: { workbenchId: string; projectName?: string; selectedCode?: string; activeArtifact?: Pick<WorkbenchArtifact, 'name' | 'type' | 'plainText'>; errorOutput?: string; providerBaseUrl?: string; providerKind: string }): { redactedPayload: string; locality: 'local-endpoint' | 'remote-provider' | 'cli-bridge'; hadRedactions: boolean }` (detects loopback `localhost`/`127.0.0.1` local models vs remote providers, scrubs PEM blocks `-----BEGIN * PRIVATE KEY-----` and Bearer/API tokens, and never auto-sends without explicit user confirmation in `AIContextPreviewModal`).
  - `StandardWorkbenchShellProps`:
    ```ts
    export interface StandardWorkbenchShellProps {
      manifest: WorkbenchManifest
      project: WorkbenchProject | null
      projects: WorkbenchProject[]
      onSelectProject: (projectId: string | null) => void
      onCreateProject: (name: string) => Promise<void>
      aiContextGetter?: () => { selectedCode?: string; errorOutput?: string }
      toolbarActions?: React.ReactNode
      explorer?: React.ReactNode
      inspector?: React.ReactNode
      consolePane?: React.ReactNode
      statusText?: string
      children: React.ReactNode
    }
    ```
  - `WorkbenchErrorBoundary` catching child render errors with `"Reset Session"` and `"Close Tab"` recovery buttons.
  - Polymorphic pane renderer in `App.tsx` dispatching `ParsedTabTarget` (`page` -> `WorkbenchPane`, `workbench` -> lazy Workbench component wrapped in `WorkbenchErrorBoundary`, `quick-tool` -> lazy QuickTool view) in both primary and right split panes.

- [ ] **Step 1: Write failing tests in `src/shared/workbench-ai-context.test.ts` and `src/renderer/src/components/workbench/StandardWorkbenchShell.test.tsx`**

Test:
1. `prepareWorkbenchAiContext` classifies `http://127.0.0.1:11434/v1` (Ollama) as `'local-endpoint'`, `https://api.openai.com/v1` as `'remote-provider'`, and strips `-----BEGIN RSA PRIVATE KEY-----...` blocks with `hadRedactions: true`.
2. `WorkbenchErrorBoundary` catches a throwing child component, renders the error diagnostic panel with `"Reset Session"`, and recovers cleanly once reset.
3. `StandardWorkbenchShell` toggles Explorer, Inspector, and Console panels and adjusts splitter width/height via keyboard `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown` on `role="separator"`.

- [ ] **Step 2: Run tests to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/shared/workbench-ai-context.test.ts src/renderer/src/components/workbench/StandardWorkbenchShell.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `workbench-ai-context.ts`, `AIContextPreviewModal.tsx`, `WorkbenchErrorBoundary.tsx`, `StandardWorkbenchShell.tsx`, and polymorphic tab/split rendering in `App.tsx`**

Follow `docs/DESIGN.md` chrome heights (`38px` compact Workbench header matching `SpecHeader`, `1px` `border-border-hairline` dividers, `JetBrains Mono` Indexed Spec Stamp badge e.g. `WB-DIAG`). Ensure `AIContextPreviewModal` shows exact outbound text + provider locality badge (`Local Model` vs `Remote Provider`) and disables silent fallback when a local endpoint is unreachable (`PRD 13.2`).

- [ ] **Step 4: Run typecheck and tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/shared/workbench-ai-context.test.ts src/renderer/src/components/workbench/StandardWorkbenchShell.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/workbench-ai-context.ts src/shared/workbench-ai-context.test.ts src/renderer/src/components/workbench/ src/renderer/src/App.tsx
git commit -m "feat(v3-workbench-shell): add StandardWorkbenchShell, AIContextPreviewModal, error boundary, and polymorphic pane router"
```

---

### Task 4: Dual-Mode `'artifact'` Note Block & Markdown Export Support

**Files:**
- Create: `src/renderer/src/components/editor-block/ArtifactEmbedBlock.tsx`
- Modify: `src/renderer/src/components/editor-block/BlockBodyRenderer.tsx`
- Modify: `src/main/services/export.service.ts`
- Test: `src/main/services/export.service.test.ts`

**Interfaces:**
- Consumes: `window.noteitAPI.workbench.readArtifact`, `useWorkspaceStore.openWorkbenchTab`, `DBMLStudio` / `MermaidStudio` / `GraphvizStudio` / code previewers.
- Produces:
  - `ArtifactEmbedBlock` with Loading, Error/Unavailable (falling back to `block.content`), and Live Preview states + `"Open in Workbench"` & `"Convert to Static Block"` buttons.
  - Markdown export serialization in `pageToMarkdown()` emitting fenced `dbml`/`mermaid`/`dot`/`sql`/`json` or formatted Markdown section from `block.content` with artifact provenance comment.

- [ ] **Step 1: Write failing Markdown export tests for `'artifact'` blocks in `src/main/services/export.service.test.ts`**

Verify `pageToMarkdown` exports an `'artifact'` block (`artifactType: 'diagram.mermaid'`, `content: 'graph TD; A-->B;'`) as a valid ` ```mermaid ` fenced block without throwing even if the artifact row was later removed.

- [ ] **Step 2: Run test to verify failure**

Run (`BypassSandbox: true`): `npx vitest run src/main/services/export.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `ArtifactEmbedBlock.tsx`, wire `case 'artifact':` in `BlockBodyRenderer.tsx`, and update `export.service.ts`**

Ensure `"Convert to Static Block"` replaces the `'artifact'` block in-place with the corresponding native block (`'dbml'`, `'mermaid'`, `'graphviz'`, or `'code'`) in a single undoable `onUpdateBlock` action.

- [ ] **Step 4: Run tests**

Run: `npm run typecheck` and (`BypassSandbox: true`) `npx vitest run src/main/services/export.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/components/editor-block/ArtifactEmbedBlock.tsx src/renderer/src/components/editor-block/BlockBodyRenderer.tsx src/main/services/export.service.ts src/main/services/export.service.test.ts
git commit -m "feat(v3-interop): add live artifact embed block in BlockEditor and Markdown export"
```

---

### Task 5: Diagram & Schema Modeling Workbench PoC (`diagrams.modeling`) & E2E Gate

**Files:**
- Create: `src/renderer/src/workbenches/diagrams/diagram-workbench.manifest.ts`
- Create: `src/renderer/src/workbenches/diagrams/DiagramWorkbenchView.tsx`
- Create: `e2e/v3-workbench-foundation.spec.ts`

**Interfaces:**
- Consumes: `StandardWorkbenchShell`, `DBMLStudio`, `MermaidStudio`, `GraphvizStudio`, `window.noteitAPI.workbench`.
- Produces:
  - Registered first-party Workbench `diagrams.modeling` (`WB-DIAG`) supporting `diagram.dbml`, `diagram.mermaid`, `diagram.graphviz`, and `diagram.svg` artifacts, SQL DDL generation preview (`generateSQLFromDBML`), SVG file export, and 1-click `"Embed in Active Note"` (live `'artifact'` block or static copy).

- [ ] **Step 1: Write E2E & accessibility spec in `e2e/v3-workbench-foundation.spec.ts`**

Test end-to-end:
1. Launch isolated NoteIT, bootstrap 1 Note page, press `Ctrl+Shift+P`, select `Diagram & Schema Studio` (`WB-DIAG`) in Split Pane next to the Note page.
2. Create a project `"Billing Architecture"`, author a DBML diagram, click `"Save Artifact"` and `"Embed in Active Note"`.
3. Verify the `'artifact'` block renders in the left Note pane, passes `assertZeroAxeViolations` in both `Obsidian Studio` (dark) and `Archival Vellum` (light), and restores both polymorphic split tabs and the artifact after full Electron restart.

- [ ] **Step 2: Implement `diagram-workbench.manifest.ts` and `DiagramWorkbenchView.tsx`, and register in `useWorkbenchStore`**

Keep existing inline `dbml`, `mermaid`, and `graphviz` Note blocks 100% functional by reusing `DBMLStudio`, `MermaidStudio`, and `GraphvizStudio` without duplicating diagram parsers.

- [ ] **Step 3: Build and run full Plan 0B verification & E2E gate**

Run:
1. `npm run typecheck`
2. (`BypassSandbox: true`) `npm test`
3. (`BypassSandbox: true`) `npm run build`
4. (`BypassSandbox: true`) `npx playwright test`
Expected: 100% unit + E2E + Axe WCAG 2.1 AA tests green, 0 console/CSP errors.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/src/workbenches/diagrams/ src/renderer/src/stores/useWorkbenchStore.ts e2e/v3-workbench-foundation.spec.ts
git commit -m "feat(v3-diagrams-poc): ship Diagram & Schema Modeling Workbench and Phase 0 E2E suite"
```
