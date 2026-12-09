# ROADMAP — NoteIT v2.1 "Durability & Adoption"

> Dokumen ini adalah hasil sesi grilling. Isinya keputusan yang sudah dikunci, bukan daftar keinginan.
> Aturan tertinggi: **tidak ada fitur baru sampai gate adopsi lolos.**

## Konteks & Posisi Proyek

NoteIT v2.0 adalah **personal supertool + lab belajar**, bukan produk komersial. Tidak ada pengguna lain,
tidak ada deadline, tidak ada onboarding/telemetri/auto-update. Overengineering diperbolehkan selama
tujuannya belajar, bukan menambah luas permukaan.

Karena itu definisi "selesai" bukan rilis, tapi: **berhenti membuka Notion**.

## Keputusan yang Dikunci

| # | Keputusan | Konsekuensi yang diterima |
|---|---|---|
| D1 | Personal supertool + lab belajar | Tanpa onboarding, telemetri, auto-update. Gate = 7 hari tanpa Notion |
| D2 | Durability dulu, Tiptap belakangan | Bulan ini TIDAK ada perubahan model dokumen |
| D3 | Tetap `node:sqlite`, semua SQL lewat repository layer | Swap ke `better-sqlite3` nanti = 1 file, bukan 12 |
| D4 | Target akhir: satu dokumen Tiptap, blok custom jadi node | Dieksekusi setelah data aman, bukan sekarang |
| D5 | Backup `VACUUM INTO` tiap 10 menit, rotasi 7 hari | Aman dari corrupt, TIDAK aman dari disk mati |
| D6 | Undo per halaman, 50 langkah, in-memory | Riwayat undo bertahan per halaman (dibersihkan saat halaman dihapus), bukan hilang saat pindah tab |

## Fase 0 — Bikin "bebas refactor" ada artinya

Bukan fitur. Tanpa ini Fase 1 cuma judi.

- [x] `git init` + `.gitignore` (`node_modules`, `out`, `*.db`, `*.db-wal`, `*.db-shm`, `backups/`, `*.log`, `reference/`)
- [x] Vitest + test untuk `src/shared/dbml-parser.ts` dan fungsi murni di `src/main/db/client.ts`
- [x] Error boundary renderer + `uncaughtException`/`unhandledRejection` di main → log ke file

## Fase 1 — Durability (gerbang adopsi)

- [x] **Repository layer** — semua SQL pindah dari `workspace.service.ts` ke `src/main/db/repository/*.ts`
- [x] **Transaksi** — `withTransaction()`; `updatePage` jadi satu unit (UPDATE + FTS + rebuild link)
- [x] **FTS5 trigger** — buang `DELETE/INSERT` manual di `workspace.service.ts` (sekitar baris 426-427 dan 440)
- [x] **Debounce 350ms** + flush saat blur/quit; hentikan IPC per ketikan
- [x] **Undo per halaman** 50 langkah, coalescing 500ms
- [x] **Backup** `VACUUM INTO backups/noteit-YYYYMMDD-HHmm.db`, interval 10 menit, rotasi 7 hari, saat start + sebelum quit
- [x] **Export markdown** per halaman + seluruh workspace
- [x] **Link by ID** — rename halaman tidak lagi memutus backlink
- [x] Bonus: `rebuildAllPageLinks` hanya jalan kalau judul berubah atau teks mengandung `[[`

## Fase 2 — Satu-satunya fitur baru yang diizinkan

- [x] **Quick capture** — `globalShortcut` Ctrl+Shift+Space → window frameless kecil → simpan ke Inbox
- [x] **Inbox section** otomatis untuk menampung capture mentah
- [x] **Daily note** — hotkey (`Ctrl+Alt+D`) → halaman `YYYY-MM-DD` di section Daily, dibuat otomatis

## Fase 3 — Tiptap (baru boleh mulai setelah gate lolos)

- [ ] Spike di **salinan DB**: satu halaman, satu dokumen Tiptap, `dbml`/`mermaid`/`database` jadi custom node
- [ ] Migrasi `blocks[]` → ProseMirror JSON
- [ ] Switch hanya kalau 20 halaman migrasi bersih; kalau gagal, balik ke salinan

## Yang Ditolak Masuk Roadmap

Graphviz, attachment/PDF, Calendar, multi-kolom, version history UI, multi-tab polish, chart lanjutan.

Alasan: menambah pilar ke-5 sementara DBML solid, Canvas tipis, dan Gantt/Kanban/Chart menumpuk di satu
file 776 baris berarti 5 fitur setengah jadi. Nol nilai untuk lab belajar, maksimal untuk ilusi progres.

## Gate

**7 hari berturut-turut tanpa membuka Notion.**

Kalau gagal: plan berikutnya adalah audit friction (apa yang bikin balik ke Notion), BUKAN menambah fitur.


## v2.2 — Unfreeze 7 Fitur (selesai)

Rencana lengkap: C:/Users/NHQFH/.codebuddy/plans/blazing-beacon-tesla-iu2JHptW.md

Empat gelombang, urut dari risiko data nol ke paling besar:

| Gelombang | Fitur | Risiko data |
|---|---|---|
| 0 | Gate runtime: test, typecheck, build, npm run dev, smoke 10 titik | — |
| 1 ✅ | Chart lanjutan (line/radar/scatter) + Calendar view + pecah ProjectDatabaseBlock | Nol |
| 2 ✅ | Graphviz DOT (@viz-js/viz) + multi-tab polish (drag, context menu, shortcut, divider split) | Nol |
| 3 ✅ | CSP + font self-hosted, version history polish, attachment/PDF | Tinggi (disk + skema) |
| 4 ✅ | Multi-kolom penuh (model flat) | Sedang, diketahui akan dibuang saat Tiptap |

Keputusan kunci: aset = file content-addressed + tabel assets (K1); backup aset = salin folder inkremental (K2); CSP produksi + @fontsource (K3); multi-kolom model flat (K4); Graphviz @viz-js/viz (K5); tab persist localStorage (K6); restore versi pakai snapshot pengaman (K7); bulan Calendar = useState lokal (K8).

Target test: 87 → ≥110 → ≥132 → ≥168 → ≥190. Status: 315 test / 21 berkas (semua target gelombang terlampaui).

### Gelombang 3C — Attachment/PDF (selesai)

- Aset content-addressed di `workspace/assets/<sha256>.<ext>` + tabel `assets` (idempoten, aman untuk DB lama).
- `asset.service.ts`: hash SHA-256, dedupe (isi sama → satu berkas, satu baris), impor dari dialog/path/byte, daftar, hapus, GC aset yatim.
- Protocol `noteit-asset` (standard/secure/supportFetchAPI/stream) didaftarkan sebelum `app.whenReady()`, handler menolak path traversal dan mendukung Range untuk PDF. CSP memuat `noteit-asset:` di img-src/frame-src/object-src.
- IPC: `assets:import`, `assets:importBytes` (paste screenshot), `assets:saveAs`, `assets:openExternal`.
- Blok `image`/`file` + `AssetBlock.tsx`; BlockEditor menerima drop, paste gambar, dan slash entry Gambar/Berkas. `content` = nama berkas supaya ikut FTS.
- Backup: aset disalin inkremental ke `backups/noteit-*.assets/` (tidak menimpa); rotasi menghapus folder pasangannya.
- Ekspor: `image` → `![](assets/<hash>.<ext>)`, `file` → `[](assets/<hash>.<ext>)`; `collectPageAssets`; penyalinan biner lewat `copyFileSync`.
- Verifikasi: `npm test` 271 hijau, `npm run typecheck`, `npm run build` hijau. Smoke manual Electron (drag PNG, paste screenshot, PDF Range, impor 120 MB ditolak) **belum dijalankan**.
- Utang yang diketahui: GC hanya dipicu saat halaman dihapus (menghapus blok aset tidak membersihkan berkas sampai halaman dihapus); impor besar dibaca penuh ke memori setelah cek `stat`; setiap backup menyalin ulang aset ke folder pasangannya (by design, folder terpisah per backup).

### Gelombang 4 — Multi-kolom (selesai)

- Model flat, bukan array bersarang: `BlockType` bertambah `'columns'`, dan `DocumentBlock` bertambah `columnGroupId`, `columnIndex`, `columnWidths` (hanya dibaca di blok header). Konsekuensinya FTS, ekspor, undo, dan snapshot tidak perlu berubah sama sekali — alasan utama model ini dipilih meski akan dibuang saat migrasi Tiptap.
- `lib/columns.ts`: `groupBlocks`, `flattenColumns`, `createColumnGroup`, `removeColumn` (isi kolom dipindah, menolak hapus kolom terakhir), `moveBlockToColumn`, `resolveColumnDrop`, `normalizeWidths`, `resizeColumnPair`, `nudgeDivider`. Lebar minimum efektif = `min(15, floor(100/count))`.
- `ColumnGroup`: grid persen eksplisit, divider `role="separator"` dengan pointer capture, `onChange` hanya saat pointerup (satu entri undo per drag), panah kiri/kanan, empty state, drop target per kolom.
- DnD hanya lewat handle grip. Kalau seluruh blok dibuat draggable, seleksi teks rusak.
- Integrasi domain/editor/ekspor/FTS dibuktikan lewat test, bukan asumsi: 26 + 7 + 5 + 6 test di empat commit (`9da7059`, `a2af1d8`, `c166c56`, `8c2f413`).
- Smoke manual Electron belum dijalankan.

Aturan gate Langkah 0: kalau app gagal boot atau ada kehilangan data saat smoke, BERHENTI — perbaiki durability dulu, 7 fitur ditunda.

---

## v2.3 — Unified AI Providers, Web Workbench & Learn Workbench (selesai)

Log lengkap: [LOG-v2.3.md](./LOG-v2.3.md). Status test: **392 test / 37 berkas** hijau, typecheck & build produksi hijau.

| Gelombang | Fitur | Ringkasan |
|---|---|---|
| 1 ✅ | **Unified AI Provider Registry & Zero-API-Key CLI Bridges** | Profil Custom OpenAI-compat & Anthropic-compat (kredensial terenkripsi `safeStorage`), Model ID dinamis, Model Slots (`primary` / `background`), serta Headless CLI Bridges (`claude`, `gemini`, `codex`, `agy`) dengan token-protected loopback MCP server. |
| 2 ✅ | **Web Workbench (In-App Browser Upgrade)** | Tab & sesi persisten (`persist:noteit-browser` + `ui-state.json`), bookmark editable per notebook, popup-to-tab, Find-in-Page (`Ctrl+F`), Zoom, Smart Markdown & Code-Block Clipper, Localhost Console Inspector, mesin pencari default Google (dapat diubah di Settings → Browser), dan perbaikan loop `ERR_ABORTED (-3)`. |
| 3 ✅ | **Native Learning Workbench & Propositional Knowledge Graph** | Loop pedagogis 4 fase (**Measure → Plan → Teach → Practice**), *Think out loud*, skala *Confidence 1–5*, **Side Questions**, renderer Markdown + Mermaid SVG ter-sanitasi (`LearnMarkdown.tsx`), Knowledge Graph interaktif (`@xyflow/react`) dengan deduplikasi deterministik, dan **Crystallize to NoteIT Page**. |
| 4 ✅ | **Core Polish & Semantic Sidebar** | Warna ikon semantik adaptif untuk 5 menu utama sidebar (expanded & collapsed), entri Command Palette baru, serta verifikasi penuh Quick Capture, Daily Notes, Mermaid strict sanitizer, dan drag-and-drop Kanban/Gantt. |


---

## v2.4 & v2.5 — Unified AI Studio, Side-by-Side Split, & Writing Experience (selesai)

Status test: **420 test / 43 berkas** hijau, typecheck & build produksi hijau.

| Rilis / Wave | Fitur | Ringkasan |
|---|---|---|
| v2.4 ✅ | **Unified AI Studio & Hybrid Intelligent UI** | Menyatukan Chat & Build, Active Learn, dan Knowledge Graph dalam satu shell `AIStudioView`, upgrade Vercel AI SDK v7, serta dukungan OpenUI + sandboxed interactive widgets. |
| v2.5A ✅ | **AI Studio Split Pane & Block-to-AI Loop** | `RightSplitMode = 'ai-studio'` (`Ctrl+Alt+C`, tombol **AI Split** & auto-split **Learn**), menu aksi AI di tiap blok + selection toolbar + `/ai` slash command, pinned Block Context Chip + auto-synced Active Page badge, serta **Insert after block / Replace block / Append to page** dengan parser `markdown-to-blocks.ts` (1 langkah undo). |
| v2.5B ✅ | **Writing Experience Upgrade (3 Wave)** | Pure Live Preview ala Obsidian (`InlineRichText.tsx`), keyboard flow ala Notion (Markdown auto-shortcuts, `Enter`/`Backspace`/`Arrow` antar-blok, auto-grow textarea, Turn Into, `Ctrl+D`, Smart Markdown Paste), Offline KaTeX Math (`math` block + inline `$...$`, lazy-loaded on-demand), Interactive GFM Table (`table` block + `markdown-table.ts`), CodeMirror 6 syntax-highlighted code blocks, serta optimasi clean-slate startup (`BlockEditor` idle preload). |

---

## v3.0.0 — Extensible Workbench (selesai)

Log lengkap: [LOG-v3.0.md](./LOG-v3.0.md). Status test: **615 unit test / 95 berkas** hijau + **9 suite E2E Playwright** (`a11y-audit`, `ade-workflow`, `smoke-durability`, dan 6 suite `v3-*`), typecheck & build produksi hijau.

Arsitektur workbench terpadu offline-first yang menghubungkan 18 Quick Tools, Code & Script Workbench, Database Workbench, Oracle-to-PostgreSQL Migration Studio, dan API Workbench dalam satu aplikasi desktop NoteIT.

| Plan | Fitur | Ringkasan |
|---|---|---|
| 0A & 0B ✅ | **Foundation, Shell, Registry & Artifact Contract** | `WorkbenchRegistry`, `WorkbenchProject`, `Artifact` (content-addressed + spillover), SQLite WAL/FTS5 persistence, permission model, `StandardWorkbenchShell`, `page:`/`wb:`/`tool:` tab routing, serta Artifact Embed Block di Note Editor. |
| 1A & 1B ✅ | **Quick Tools & Code/Script Workbench** | 18 Quick Tools deterministik (JSON, YAML, XML, CSV, SQL, Text Diff, Base64, URL, HTML Entities, Number Base, Text Transform, JWT, Hash/HMAC, ID Generator, Timestamp, Cron, Regex, Color/QR) dengan Drawer & Piping, serta `CodeWorkbenchView` (`wb:code.workbench`) dengan formatter/analyzer, unified `.patch` diff, DTO generator, ReDoS-safe Regex Lab, dan trust-gated local script runner. |
| 2A & 2B ✅ | **Database Workbench (`WB-SQL`)** | Koneksi multi-engine (`PGlite` embedded, `pg`, `oracledb`, `mysql2`, `tedious`, `node:sqlite`), Catalog Explorer, SQL Editor + autocomplete, Virtualized Data Grid, Schema Diff / DBML export, dan Explain Plan. |
| 3A & 3B ✅ | **Database Migration Studio (`WB-MIG`)** | Oracle Q-Quote Lexer, 15-class Inventory, 18-rule Compatibility Analyzer, 4-status Oracle-to-PostgreSQL Transpiler, Rule Engine (dengan ReDoS guard), CLI Adapters (`ora2pg` / `transqlate` / `sqlglot`), Side-by-Side Merge Review, Topological DDL Sorter, `PGlite`/PG Validation Runner, Deliverables Export Bundle, serta redesign UI/UX intake & stress suite 100 objek (`c358307`). |
| 4A & 4B ✅ | **API Workbench (`WB-API`)** | HTTP Client (`undici`) dengan spillover 5 MB, OAuth2 Client Credentials, Env & `safeStorage` Secrets, cURL/Postman v2.1/YAML codecs, zero-eval JSONPath, OpenAPI 3.0/3.1 Studio (validasi `ajv`, generator koleksi + mock + TypeScript client), GraphQL Explorer, WebSocket & SSE client, Loopback Mock Server (`127.0.0.1`), dan Isolated Worker Collection Test Runner (`vm.createContext` + timeout guard). |
| Polish ✅ | **Token Normalization & Post-4B Hardening** | Normalisasi token border/surface Tailwind di seluruh workbench v3 (`79a1dbd`), redesign Migration Studio + perbaikan limit artifak 5.000 baris & ReDoS guard (`c358307`), serta audit focus-ring aksesibilitas dan headroom timeout test PGlite. |
