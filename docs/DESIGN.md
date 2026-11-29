# NoteIT Design System (`docs/DESIGN.md`)

> **Design Read**: Desktop engineering, ADE, and active learning workbench for software engineers, in a **Precision Blueprint Studio** visual language (`Obsidian Studio` dark & `Archival Vellum` light).
> **Dial**: `ENERGY 1 / RHYTHM 2 / MOTION 1`
> **Identity Motif**: *Indexed Spec Stamp* (monospace document index stamps such as `PG-101` and `SEC-01`, `1px` recessed hairline tracks, and deliberate rhythm contrast between calm editorial prose columns and full-bleed blueprint frames for DBML, Mermaid, Graphviz, and Project Databases).

---

## 1. Core Decisions & One-Line Reasons (R-31)

- **Why matte neutral graphite (`#141417`) and archival paper (`#F8F8FA`)?**: Long-form technical reading and diagram inspection require low glare without tinted purple/blue casts.
- **Why one deliberate contextual accent (`--accent-cobalt` / `--cta-bg`)?**: Keeping navigation icons monochrome (`ink-secondary`) reserves color strictly for active focus, real operational status, notebook markers, and a single primary CTA per surface.
- **Why Plus Jakarta Sans + Inter + JetBrains Mono?**: Plus Jakarta Sans gives page headings distinct editorial geometry, Inter maximizes 12px-14.5px UI legibility, and JetBrains Mono aligns document codes, timestamps, and code blocks with `tabular-nums`.
- **Why `RHYTHM 2` (editorial column vs wide blueprint frames)?**: Prose stays comfortable at ~740px measure while DBML ERDs, Gantt charts, and spatial canvases expand to full pane width without cramped horizontal scrolling.
- **Why `MOTION 1` (120ms-160ms compositor-only transitions)?**: Desktop workbenches must feel immediate; `@starting-style` fade/translate micro-transitions orient popovers and dialogs without sluggish choreography or scroll-jacking.
- **Why crisp SVG icons by default instead of mandatory emojis?**: Consistent stroke icons keep the sidebar and tabs scannable like an engineering instrument while still supporting user-chosen custom icons on demand.
- **Why compact single-row chrome + in-flow document title?**: Eliminating duplicated controls (`Search`, `Chat`, `Web`, `Settings`, `Terminal`) reclaims vertical reading area and keeps persistent chrome under 12% of viewport height.

---

## 2. Color Token System (`globals.css` & `themes.ts`)

### 2.1 Dark Default: *Obsidian Studio*

| CSS Token | Tailwind Class | Hex Value | Visual Role |
| :--- | :--- | :--- | :--- |
| `--bg-surface-chrome` | `bg-surface-chrome` | `#0E0E11` | Titlebar, sidebar, status bar, recessed tracks |
| `--bg-canvas-primary` | `bg-canvas-primary` | `#141417` | Primary editor, tables, dot-matrix canvas surface |
| `--bg-surface-elevated` | `bg-surface-elevated` | `#1C1C21` | Cards, canvas nodes, dropdowns, dialogs, inputs |
| `--bg-surface-hover` | `bg-surface-hover` | `#24242B` | Hover state, active sidebar row, active segment |
| `--border-hairline` | `border-border-hairline` | `#27272E` | Structural `1px` panel and control borders |
| `--border-subtle` | `border-border-subtle` | `#1F1F25` | Subtle row dividers inside lists and tables |
| `--border-strong` | `border-border-strong` | `#383844` | Hover borders and passive connectors |
| `--text-primary` | `text-ink-primary` | `#EDEDEF` | Headings, body copy, active labels |
| `--text-secondary` | `text-ink-secondary` | `#ACACC0` | Supporting copy, breadcrumbs, monochrome icons |
| `--text-muted` | `text-ink-muted` | `#9393A5` | Metadata, timestamps, index stamps (>= 4.5:1) |
| `--accent-cobalt` | `accent-cobalt` | `#7A86F8` | Active focus ring, selected nodes, primary accent |
| `--cta-bg` / `--cta-fg` | `.btn-primary-sheen` | Dynamic per theme | Theme-adaptive primary CTA fill + WCAG AA ink |
| `--scrollbar-thumb` | Native scrollbar | `#595968` | >= 3:1 contrast thumb on `#141417` canvas |

### 2.2 Light Pair: *Archival Vellum*

| CSS Token | Hex Value | Visual Role |
| :--- | :--- | :--- |
| `--bg-canvas-primary` | `#F8F8FA` | Clean neutral reading surface |
| `--bg-surface-chrome` | `#F1F1F5` | Titlebar, sidebar, status bar |
| `--bg-surface-elevated` | `#FFFFFF` | Cards, nodes, popovers |
| `--border-hairline` | `#DDDDE6` | Structural `1px` borders |
| `--text-primary` | `#141418` | High-contrast body and headings |
| `--accent-cobalt` | `#4A56D4` | Calibrated daylight Periwinkle Indigo |
| `--scrollbar-thumb` | `#8A8A9C` | >= 3:1 contrast thumb on `#F8F8FA` |

All 10 built-in presets (`Obsidian Studio`, `Graphite Slate`, `Orca Carbon`, `Code.Zone Amber`, `Finns Cosmic Nebula`, `Tokyo Night`, `Catppuccin Mocha`, `Nordic Frost`, `Archival Vellum`, `Solarized Studio`) dynamically derive `--cta-bg`, `--cta-fg`, `--pill-cobalt-*`, `--border-strong`, and `<meta name="theme-color">` via `applyThemeToDocument()` and `color-mix(in oklab, ...)`.

---

## 3. Platform & Accessibility Contract

- **Runtime**: Electron 35 (Chromium 134+) native-first; no legacy cross-browser polyfills.
- **Color Mixing**: Always use `color-mix(in oklab, ...)` when mixing with neutrals to avoid Chromium's `in oklch` low-chroma pink shift.
- **Text Selection**: Never set `user-select: none` on `<body>`; apply `select-none` strictly to chrome, handles, and controls so all notes and outputs remain selectable.
- **Interaction & Focus**: Base CSS guarantees `cursor: pointer` on enabled controls and `cursor: not-allowed` on disabled controls; every interactive control keeps a visible `2px` `:focus-visible` outline and Forced Colors Mode (`@media (forced-colors: active)`) fallbacks.
- **Transitions**: Never use `transition-all`; always declare explicit compositor or color properties and honor `prefers-reduced-motion` plus NoteIT's Motion setting.
- **Chrome Budget**: Single-row `Titlebar` (`36px`) + `Tab Strip` (`36px`) + compact `SpecHeader` (`38px`) + quiet `TelemetryStatusBar` (`26px`), with page title and tags living naturally inside the document reading flow in Block mode.
