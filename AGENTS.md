# NoteIT Agent & UI Guidelines (`AGENTS.md`)

For any UI work in this repository, read `docs/DESIGN.md` for visual direction first, then apply `.agents/skills/antislop/SKILL.md` as the filter and consult `modern-web-guidance` before authoring HTML/CSS or client DOM code.

## Platform & Browser Support Policy
- **Target Runtime**: Electron 35 (Chromium 134+) desktop renderer.
- **Policy**: Native-first for Chromium 134+ CSS and HTML features (`color-mix(in oklab, ...)`, `light-dark()`, `scrollbar-color`, `text-wrap: balance/pretty`, `@starting-style`, `overscroll-behavior`, native `<dialog>` / Radix top-layer portals). Do not ship heavy legacy cross-browser polyfills; guard DOM APIs gracefully for Vitest/node tests.
- **Color Mixing Gotcha**: Always use `color-mix(in oklab, ...)` when mixing with neutrals (never `in oklch`, which triggers Chromium bug 565837690 pink/red shifts on low-chroma neutrals).

## UI Craft Guardrails
- **Dials**: `ENERGY 1 / RHYTHM 2 / MOTION 1` ("Precision Blueprint Studio").
- **Color Discipline**: Neutral monochrome chrome (`ink-secondary` icons) with one deliberate primary accent (`--accent-cobalt` / `--cta-bg`) per context. Never hardcode `#4A56D4` inside components; always read theme tokens so all 10 built-in and custom themes work cleanly.
- **Copywriting**: Product-first plain English without em dashes (`—`), ASCII `...` (use `…`), AI buzzwords, ungrounded placeholder stats, or internal stack labels (`Vercel AI SDK`, `SQLite WAL`, `FTS5`) in user-facing chrome.
- **Accessibility & Interaction**: Base CSS enforces `cursor: pointer` / `cursor: not-allowed`; never use `transition-all` or `outline-none` without a `:focus-visible` ring; keep every popover/dropdown keyboard-accessible with `Escape` and outside-click dismissal.
