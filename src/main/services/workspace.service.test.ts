import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, getDb, initDatabase, seedInitialWorkspace } from '../db/client'
import {
  createNotebook,
  createPage,
  createPageSnapshot,
  createSection,
  deletePage,
  deletePageSnapshot,
  getBacklinks,
  getPageVersion,
  getPageVersions,
  getWorkspaceSnapshot,
  renamePageSnapshot,
  reorderPages,
  resetWorkspace,
  restorePageSnapshot,
  searchWorkspace,
  updatePage
} from './workspace.service'
import { hasSecret, setSecret } from './secret.service'

let tempDir: string
let notebookId: string
let sectionId: string
let pageId: string

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-test-'))
  const db = initDatabase(tempDir)
  // Verify fresh production DB starts 100% empty before seeding test fixture data
  expect(getWorkspaceSnapshot().notebooks).toHaveLength(0)
  seedInitialWorkspace(db)
})

afterAll(() => {
  closeDb()
  fs.rmSync(tempDir, { recursive: true, force: true })
})

function countRows(table: 'pages' | 'pages_fts'): number {
  const row = getDb().prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get() as { cnt: number }
  return row?.cnt ?? 0
}

describe('workspace.service (integration)', () => {
  it('getWorkspaceSnapshot mengembalikan data seed dan path database sementara', () => {
    const snapshot = getWorkspaceSnapshot()

    expect(snapshot.notebooks.length).toBeGreaterThanOrEqual(2)
    expect(snapshot.sections.length).toBeGreaterThanOrEqual(4)
    expect(snapshot.pages.length).toBeGreaterThanOrEqual(4)
    expect(snapshot.notebooks.map((n) => n.id)).toContain('nb-eng-core')
    expect(snapshot.pages.map((p) => p.id)).toContain('pg-101')
    expect(snapshot.stats.dbPath).toBe(path.join(tempDir, 'noteit-v2.db'))
    expect(snapshot.stats.dbPath.startsWith(tempDir)).toBe(true)
    expect(snapshot.stats.sqliteWalActive).toBe(true)
    expect(snapshot.stats.ftsIndexedPages).toBe(snapshot.pages.length)
  })

  it('createNotebook -> createSection -> createPage (block) muncul di snapshot', () => {
    const notebook = createNotebook({ name: 'Notebook Uji', icon: '🧪', color: 'teal' })
    notebookId = notebook.id
    expect(notebook.name).toBe('Notebook Uji')
    expect(notebook.sortOrder).toBe(3)

    const section = createSection({
      notebookId: notebook.id,
      name: 'Section Uji',
      color: 'amber'
    })
    sectionId = section.id
    expect(section.notebookId).toBe(notebook.id)
    // createNotebook otomatis membuat satu section, jadi section berikutnya adalah SEC-06.
    expect(section.code).toBe('SEC-06')

    const page = createPage({
      sectionId: section.id,
      title: '  Halaman Uji Block  ',
      mode: 'block'
    })
    pageId = page.id
    expect(page.title).toBe('Halaman Uji Block')
    expect(page.mode).toBe('block')
    expect(page.sectionId).toBe(section.id)
    expect(page.code).toBe('PG-105')

    const snapshot = getWorkspaceSnapshot()
    const fromSnapshot = snapshot.pages.find((p) => p.id === page.id)
    expect(fromSnapshot).toBeDefined()
    expect(fromSnapshot?.title).toBe('Halaman Uji Block')
    expect(snapshot.notebooks.map((n) => n.id)).toContain(notebook.id)
    expect(snapshot.sections.map((s) => s.id)).toContain(section.id)
  })

  it('updatePage mengubah judul dan blocks serta menaikkan updatedAt', () => {
    const before = getWorkspaceSnapshot().pages.find((p) => p.id === pageId)
    expect(before).toBeDefined()

    const updated = updatePage({
      id: pageId,
      title: 'Halaman Uji Revisi',
      blocks: [
        {
          id: 'blk-uji-1',
          type: 'paragraph',
          content: 'Catatan tentang zettelkasten dan ketahanan data.'
        }
      ],
      tags: ['uji', 'revisi']
    })

    expect(updated.id).toBe(pageId)
    expect(updated.title).toBe('Halaman Uji Revisi')
    expect(updated.blocks).toHaveLength(1)
    expect(updated.blocks[0].content).toContain('zettelkasten')
    expect(updated.tags).toEqual(['uji', 'revisi'])
    expect(updated.updatedAt).toBeGreaterThan(before!.updatedAt)

    const persisted = getWorkspaceSnapshot().pages.find((p) => p.id === pageId)
    expect(persisted?.title).toBe('Halaman Uji Revisi')
    expect(persisted?.blocks[0].content).toContain('zettelkasten')
  })

  it('searchWorkspace menemukan kata di dalam block setelah update (FTS ter-update)', () => {
    const results = searchWorkspace('zettelkasten')
    const hit = results.find((r) => r.pageId === pageId)
    expect(hit).toBeDefined()
    expect(hit?.title).toBe('Halaman Uji Revisi')
    expect(hit?.snippet).toContain('zettelkasten')
  })

  it('searchWorkspace memakai snippet di sekitar match prefix, bukan 150 karakter awal', () => {
    const page = createPage({ sectionId, title: 'Halaman Snippet Prefix', mode: 'block' })
    const prefix = 'pengantar panjang tanpa kata kunci. '.repeat(10)

    updatePage({
      id: page.id,
      blocks: [
        {
          id: 'blk-snippet-1',
          type: 'paragraph',
          content: `${prefix}zettelkasten adalah metode catatan`
        }
      ]
    })

    // FTS5 prefix match: "zettel" cocok dengan "zettelkasten" walau indexOf gagal.
    const hit = searchWorkspace('zettel').find((r) => r.pageId === page.id)
    expect(hit).toBeDefined()
    expect(hit?.snippet).toContain('zettelkasten')
    expect(hit?.snippet.startsWith('...')).toBe(true)
  })

  it('getBacklinks mengembalikan link ketika page berisi [[Judul]] page lain', () => {
    const target = createPage({
      sectionId,
      title: 'Halaman Target Backlink',
      mode: 'block'
    })

    const source = createPage({
      sectionId,
      title: 'Halaman Sumber Backlink',
      mode: 'block'
    })
    updatePage({
      id: source.id,
      blocks: [
        {
          id: 'blk-link-1',
          type: 'paragraph',
          content: 'Rujukan ke [[Halaman Target Backlink]] untuk detail.'
        }
      ]
    })

    const backlinks = getBacklinks(target.id)
    expect(backlinks).toHaveLength(1)
    expect(backlinks[0].sourcePageId).toBe(source.id)
    expect(backlinks[0].sourcePageTitle).toBe('Halaman Sumber Backlink')
    expect(backlinks[0].contextSnippet).toContain('[[Halaman Target Backlink]]')
  })

  it('createPageSnapshot lalu restorePageSnapshot mengembalikan blocks versi snapshot', () => {
    const snapshot = createPageSnapshot(pageId, 'Snapshot Uji')
    expect(snapshot.pageId).toBe(pageId)
    expect(snapshot.label).toBe('Snapshot Uji')
    expect(snapshot.blocks[0].content).toContain('zettelkasten')

    updatePage({
      id: pageId,
      title: 'Halaman Uji Setelah Snapshot',
      blocks: [{ id: 'blk-uji-2', type: 'paragraph', content: 'Konten yang salah.' }]
    })

    const restored = restorePageSnapshot(pageId, snapshot.id)
    expect(restored.id).toBe(pageId)
    expect(restored.title).toBe('Halaman Uji Revisi')
    expect(restored.blocks).toHaveLength(1)
    expect(restored.blocks[0].content).toContain('zettelkasten')

    const persisted = getWorkspaceSnapshot().pages.find((p) => p.id === pageId)
    expect(persisted?.blocks[0].content).toContain('zettelkasten')
  })

  it('createPageSnapshot menyimpan tags dan restore mengembalikan tags lama', () => {
    const page = createPage({ sectionId, title: 'Halaman Tags Snapshot', mode: 'block' })
    updatePage({ id: page.id, tags: ['lama', 'arsip'] })

    const snapshot = createPageSnapshot(page.id, 'Snapshot Tags')
    const stored = getDb()
      .prepare('SELECT tags_json FROM page_versions WHERE id = ?')
      .get(snapshot.id) as { tags_json: string | null }
    expect(JSON.parse(stored.tags_json || 'null')).toEqual(['lama', 'arsip'])

    updatePage({ id: page.id, tags: ['baru'] })
    const restored = restorePageSnapshot(page.id, snapshot.id)

    expect(restored.tags).toEqual(['lama', 'arsip'])
    expect(getWorkspaceSnapshot().pages.find((p) => p.id === page.id)?.tags).toEqual([
      'lama',
      'arsip'
    ])
  })

  it('restore snapshot legacy (tags_json NULL) tidak menghapus tags halaman', () => {
    const page = createPage({ sectionId, title: 'Halaman Tags Legacy', mode: 'block' })
    updatePage({ id: page.id, tags: ['sekarang'] })

    const snapshot = createPageSnapshot(page.id, 'Snapshot Legacy')
    // Simulasikan snapshot yang dibuat sebelum kolom tags_json ada.
    getDb().prepare('UPDATE page_versions SET tags_json = NULL WHERE id = ?').run(snapshot.id)

    updatePage({ id: page.id, tags: ['tetap'] })
    const restored = restorePageSnapshot(page.id, snapshot.id)

    expect(restored.tags).toEqual(['tetap'])
  })

  it('snapshot v1 dari createPage menyimpan tags dan restore memulihkannya', () => {
    const page = createPage({ sectionId, title: 'Halaman V1 Tags', mode: 'block' })

    const v1 = getDb()
      .prepare('SELECT tags_json FROM page_versions WHERE page_id = ? AND version_number = 1')
      .get(page.id) as { tags_json: string | null }
    expect(v1.tags_json).not.toBeNull()
    expect(JSON.parse(v1.tags_json as string)).toEqual(['draft'])

    updatePage({ id: page.id, tags: ['diubah'] })
    const restored = restorePageSnapshot(page.id, `ver-${page.id}-1`)

    expect(restored.tags).toEqual(['draft'])
    expect(getWorkspaceSnapshot().pages.find((p) => p.id === page.id)?.tags).toEqual(['draft'])
  })

  it('seed baseline menyimpan tags halaman, bukan NULL', () => {
    const seeded = getWorkspaceSnapshot().pages.find((p) => p.id === 'pg-101')
    expect(seeded).toBeDefined()

    const row = getDb()
      .prepare('SELECT tags_json FROM page_versions WHERE id = ?')
      .get('ver-pg-101-1') as { tags_json: string | null }

    expect(row.tags_json).not.toBeNull()
    expect(JSON.parse(row.tags_json as string)).toEqual(seeded!.tags)
  })

  it('deletePage menghapus page dan hasil search-nya', () => {
    expect(searchWorkspace('zettelkasten').some((r) => r.pageId === pageId)).toBe(true)

    const result = deletePage(pageId)
    expect(result).toEqual({ ok: true })

    expect(getWorkspaceSnapshot().pages.some((p) => p.id === pageId)).toBe(false)
    expect(searchWorkspace('zettelkasten').some((r) => r.pageId === pageId)).toBe(false)
  })

  it('dua page yang dibuat tanpa jeda tidak bentrok ID', () => {
    const first = createPage({ sectionId, title: 'Halaman Tanpa Jeda A', mode: 'block' })
    const second = createPage({ sectionId, title: 'Halaman Tanpa Jeda B', mode: 'block' })

    expect(first.id).not.toBe(second.id)
    expect(first.code).not.toBe(second.code)
    expect(getWorkspaceSnapshot().pages.filter((p) => p.id === first.id)).toHaveLength(1)
    expect(getWorkspaceSnapshot().pages.filter((p) => p.id === second.id)).toHaveLength(1)
  })

  it('kode page tetap unik setelah sebuah page dihapus', () => {
    const removed = createPage({ sectionId, title: 'Halaman Kode Dihapus', mode: 'block' })
    const kept = createPage({ sectionId, title: 'Halaman Kode Tetap', mode: 'block' })

    deletePage(removed.id)
    const created = createPage({ sectionId, title: 'Halaman Kode Baru', mode: 'block' })

    const codes = getWorkspaceSnapshot().pages.map((p) => p.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(created.code).not.toBe(removed.code)
    expect(created.code).not.toBe(kept.code)
    expect(created.code).toBe(`PG-${Number(kept.code.slice(3)) + 1}`)
  })

  it('createPageSnapshot tidak mengubah pages.updatedAt', () => {
    const page = createPage({ sectionId, title: 'Halaman Snapshot Waktu', mode: 'block' })
    const before = getWorkspaceSnapshot().pages.find((p) => p.id === page.id)
    expect(before).toBeDefined()

    const snapshot = createPageSnapshot(page.id, 'Snapshot Tanpa Ubah Waktu')
    const after = getWorkspaceSnapshot().pages.find((p) => p.id === page.id)

    expect(after?.updatedAt).toBe(before!.updatedAt)
    expect(after?.versionCount).toBe(before!.versionCount + 1)
    expect(snapshot.versionNumber).toBe(before!.versionCount + 1)
  })

  it('updatePage dengan judul spasi saja memakai judul fallback', () => {
    const page = createPage({ sectionId, title: 'Halaman Judul Fallback', mode: 'block' })
    const updated = updatePage({ id: page.id, title: '   ' })

    expect(updated.title).toBe('Halaman Tanpa Judul')
    expect(getWorkspaceSnapshot().pages.find((p) => p.id === page.id)?.title).toBe(
      'Halaman Tanpa Judul'
    )
  })

  it('searchWorkspace mengikuti kata yang ditambah dan dihapus dari block', () => {
    const page = createPage({ sectionId, title: 'Halaman FTS Trigger', mode: 'block' })

    updatePage({
      id: page.id,
      blocks: [{ id: 'blk-fts-1', type: 'paragraph', content: 'kata kunci lamamenu' }]
    })
    expect(searchWorkspace('lamamenu').some((r) => r.pageId === page.id)).toBe(true)

    updatePage({
      id: page.id,
      blocks: [{ id: 'blk-fts-1', type: 'paragraph', content: 'kata kunci barumenux' }]
    })

    expect(searchWorkspace('lamamenu').some((r) => r.pageId === page.id)).toBe(false)
    expect(searchWorkspace('barumenux').some((r) => r.pageId === page.id)).toBe(true)

    const ftsRows = getDb()
      .prepare('SELECT COUNT(*) as cnt FROM pages_fts WHERE page_id = ? AND pages_fts MATCH ?')
      .get(page.id, '"barumenux"*') as { cnt: number }
    expect(ftsRows.cnt).toBe(1)
  })

  it('searchWorkspace menemukan kata di dalam kolom dan mengabaikan header kosong', () => {
    const page = createPage({ sectionId, title: 'Halaman Kolom FTS', mode: 'block' })

    updatePage({
      id: page.id,
      blocks: [
        { id: 'grp-fts', type: 'columns', content: '', columnWidths: [50, 50] },
        {
          id: 'col-fts-1',
          type: 'paragraph',
          content: 'Kolom kiri berisi kalkulasi margin',
          columnGroupId: 'grp-fts',
          columnIndex: 0
        },
        {
          id: 'col-fts-2',
          type: 'paragraph',
          content: 'Kolom kanan berisi rencana rilis',
          columnGroupId: 'grp-fts',
          columnIndex: 1
        }
      ]
    })

    const hits = searchWorkspace('kalkulasi').filter((r) => r.pageId === page.id)
    expect(hits).toHaveLength(1)
    expect(hits[0].snippet).toContain('kalkulasi')
    expect(searchWorkspace('rencana').some((r) => r.pageId === page.id)).toBe(true)

    // Header grup (content '') tidak menambah baris kosong ke plain_text.
    const plainText = getDb()
      .prepare('SELECT plain_text FROM pages WHERE id = ?')
      .get(page.id) as { plain_text: string }
    const lines = plainText.plain_text.split('\n')
    expect(lines[0]).toBe('Halaman Kolom FTS')
    expect(lines).toContain('Kolom kiri berisi kalkulasi margin')
    expect(lines).toContain('Kolom kanan berisi rencana rilis')
    expect(lines.filter((line) => line.trim() === '')).toEqual([])
  })

  it('setiap page punya tepat satu row pages_fts setelah create/update/delete', () => {
    const a = createPage({ sectionId, title: 'Halaman Hitung FTS A', mode: 'block' })
    const b = createPage({ sectionId, title: 'Halaman Hitung FTS B', mode: 'block' })

    const single = getDb()
      .prepare('SELECT COUNT(*) as cnt FROM pages_fts WHERE page_id = ?')
      .get(a.id) as { cnt: number }
    expect(single.cnt).toBe(1)

    updatePage({
      id: a.id,
      title: 'Halaman Hitung FTS A Revisi',
      blocks: [{ id: 'blk-hitung-1', type: 'paragraph', content: 'revisi hitung fts' }]
    })
    // Update yang tidak menyentuh kolom FTS tidak boleh menggandakan row index.
    updatePage({ id: b.id, isFavorite: true })

    deletePage(b.id)

    expect(countRows('pages_fts')).toBe(countRows('pages'))
    const singleAfter = getDb()
      .prepare('SELECT COUNT(*) as cnt FROM pages_fts WHERE page_id = ?')
      .get(a.id) as { cnt: number }
    expect(singleAfter.cnt).toBe(1)
  })
})

describe('page_aliases — backlink stabil saat rename', () => {
  function aliasRowsFor(pageId: string): Array<{ alias: string; page_id: string }> {
    return getDb()
      .prepare('SELECT alias, page_id FROM page_aliases WHERE page_id = ? ORDER BY alias ASC')
      .all(pageId) as unknown as Array<{ alias: string; page_id: string }>
  }

  function countOrphanAliases(): number {
    const row = getDb()
      .prepare(
        'SELECT COUNT(*) as cnt FROM page_aliases a LEFT JOIN pages p ON p.id = a.page_id WHERE p.id IS NULL'
      )
      .get() as { cnt: number }
    return row?.cnt ?? 0
  }

  function createLinkSource(title: string, targetTitle: string): string {
    const source = createPage({ sectionId, title, mode: 'block' })
    updatePage({
      id: source.id,
      blocks: [
        {
          id: `blk-alias-${source.id}`,
          type: 'paragraph',
          content: `Rujukan ke [[${targetTitle}]] dari catatan ini.`
        }
      ]
    })
    return source.id
  }

  it('rename page tidak memutus backlink [[judul lama]]', () => {
    const target = createPage({ sectionId, title: 'Arsitektur', mode: 'block' })
    const sourceId = createLinkSource('Catatan Arsitektur', 'Arsitektur')

    expect(getBacklinks(target.id).map((b) => b.sourcePageId)).toEqual([sourceId])

    updatePage({ id: target.id, title: 'Arsitektur Baru' })

    const backlinks = getBacklinks(target.id)
    expect(backlinks.map((b) => b.sourcePageId)).toEqual([sourceId])
    expect(backlinks[0].contextSnippet).toContain('[[Arsitektur]]')
    expect(aliasRowsFor(target.id).map((a) => a.alias)).toContain('arsitektur')
  })

  it('setelah rename, [[judul baru]] juga resolve ke page yang sama', () => {
    const target = createPage({ sectionId, title: 'Arsitektur Dua', mode: 'block' })
    const oldRefSource = createLinkSource('Catatan Arsitektur Dua Lama', 'Arsitektur Dua')

    updatePage({ id: target.id, title: 'Arsitektur Dua Baru' })
    const newRefSource = createLinkSource('Catatan Arsitektur Dua Baru', 'Arsitektur Dua Baru')

    const sourceIds = getBacklinks(target.id).map((b) => b.sourcePageId)
    expect(sourceIds).toContain(oldRefSource)
    expect(sourceIds).toContain(newRefSource)
  })

  it('rename berantai: [[A]], [[B]], dan [[C]] menunjuk page yang sama', () => {
    const target = createPage({ sectionId, title: 'Rantai Satu', mode: 'block' })

    updatePage({ id: target.id, title: 'Rantai Dua' })
    updatePage({ id: target.id, title: 'Rantai Tiga' })

    const firstId = createLinkSource('Rantai Sumber Satu', 'Rantai Satu')
    const secondId = createLinkSource('Rantai Sumber Dua', 'Rantai Dua')
    const thirdId = createLinkSource('Rantai Sumber Tiga', 'Rantai Tiga')

    const sourceIds = getBacklinks(target.id).map((b) => b.sourcePageId)
    expect(sourceIds).toContain(firstId)
    expect(sourceIds).toContain(secondId)
    expect(sourceIds).toContain(thirdId)
  })

  it('judul aktif menang atas alias saat dua page bertabrakan judul', () => {
    const incumbent = createPage({ sectionId, title: 'Tabrakan Judul', mode: 'block' })
    const renamer = createPage({ sectionId, title: 'Tabrakan Sumber', mode: 'block' })
    const sourceId = createLinkSource('Catatan Tabrakan', 'Tabrakan Judul')

    updatePage({ id: renamer.id, title: 'Tabrakan Judul' })

    expect(getBacklinks(incumbent.id).map((b) => b.sourcePageId)).toContain(sourceId)
    expect(getBacklinks(renamer.id).map((b) => b.sourcePageId)).not.toContain(sourceId)
    expect(aliasRowsFor(renamer.id).map((a) => a.alias)).toEqual(['tabrakan sumber'])
  })

  it('menghapus page ikut menghapus alias miliknya', () => {
    const page = createPage({ sectionId, title: 'Alias Akan Hilang', mode: 'block' })
    updatePage({ id: page.id, title: 'Alias Akan Hilang Baru' })

    expect(aliasRowsFor(page.id)).toHaveLength(1)

    deletePage(page.id)

    expect(aliasRowsFor(page.id)).toHaveLength(0)
    expect(countOrphanAliases()).toBe(0)
  })

  it('rename ke judul kosong tidak membuat alias dan memakai judul fallback', () => {
    const page = createPage({ sectionId, title: 'Judul Kosong Uji', mode: 'block' })

    const updated = updatePage({ id: page.id, title: '   ' })

    expect(updated.title).toBe('Halaman Tanpa Judul')
    expect(aliasRowsFor(page.id)).toHaveLength(0)
    expect(getWorkspaceSnapshot().pages.find((p) => p.id === page.id)?.title).toBe(
      'Halaman Tanpa Judul'
    )
  })
})

describe('page_versions — listing metadata-only, hapus, rename', () => {
  it('getPageVersions hanya mengembalikan metadata dan blockCount', () => {
    const page = createPage({ sectionId, title: 'Halaman Listing Versi', mode: 'block' })
    createPageSnapshot(page.id, 'Snapshot Listing')

    const versions = getPageVersions(page.id)

    expect(versions.length).toBeGreaterThanOrEqual(2)
    const latest = versions[0]
    expect(latest.id).toBeTruthy()
    expect(latest.pageId).toBe(page.id)
    expect(latest.versionNumber).toBe(2)
    expect(latest.label).toBe('Snapshot Listing')
    expect(latest.blockCount).toBe(1)
    expect(latest.tags).toEqual(['draft'])
    expect(latest.createdAt).toBeGreaterThan(0)
    // Kontrak metadata-only: blocks/canvas tidak boleh ikut.
    expect(Object.keys(latest).sort()).toEqual(
      ['blockCount', 'createdAt', 'id', 'label', 'pageId', 'tags', 'title', 'versionNumber'].sort()
    )
  })

  it('getPageVersions menandai snapshot legacy dengan tags null', () => {
    const page = createPage({ sectionId, title: 'Halaman Listing Legacy', mode: 'block' })
    const snapshot = createPageSnapshot(page.id, 'Snapshot Legacy Listing')
    getDb().prepare('UPDATE page_versions SET tags_json = NULL WHERE id = ?').run(snapshot.id)

    const legacy = getPageVersions(page.id).find((ver) => ver.id === snapshot.id)
    expect(legacy?.tags).toBeNull()
  })

  it('getPageVersion mengembalikan blocks penuh dan menolak versi asing', () => {
    const page = createPage({ sectionId, title: 'Halaman Versi Penuh', mode: 'block' })
    updatePage({
      id: page.id,
      blocks: [
        { id: 'blk-full-1', type: 'h2', content: 'Judul Bagian' },
        { id: 'blk-full-2', type: 'paragraph', content: 'Isi bagian.' }
      ],
      tags: ['penuh']
    })
    const snapshot = createPageSnapshot(page.id, 'Snapshot Penuh')

    const full = getPageVersion(page.id, snapshot.id)
    expect(full.blocks).toHaveLength(2)
    expect(full.blocks[1].content).toBe('Isi bagian.')
    expect(full.tags).toEqual(['penuh'])
    expect(full.canvasData.nodes.length).toBeGreaterThan(0)

    expect(() => getPageVersion(page.id, 'ver-tidak-ada')).toThrow()
  })

  it('deletePageSnapshot menolak versi terakhir dan menghapus versi lain', () => {
    const page = createPage({ sectionId, title: 'Halaman Hapus Versi', mode: 'block' })
    const first = getPageVersions(page.id)[0]

    expect(() => deletePageSnapshot(page.id, first.id)).toThrow(/terakhir/i)

    const extra = createPageSnapshot(page.id, 'Snapshot Akan Dihapus')
    expect(deletePageSnapshot(page.id, extra.id)).toEqual({ ok: true })

    const remaining = getPageVersions(page.id)
    expect(remaining).toHaveLength(1)
    expect(remaining[0].id).toBe(first.id)
    expect(() => deletePageSnapshot(page.id, 'ver-tidak-ada')).toThrow()
  })

  it('renamePageSnapshot memperbarui label dan menolak label kosong', () => {
    const page = createPage({ sectionId, title: 'Halaman Rename Versi', mode: 'block' })
    const snapshot = createPageSnapshot(page.id, 'Label Lama')

    const renamed = renamePageSnapshot(page.id, snapshot.id, '  Label Baru  ')
    expect(renamed.id).toBe(snapshot.id)
    expect(renamed.label).toBe('Label Baru')
    expect(getPageVersions(page.id).find((ver) => ver.id === snapshot.id)?.label).toBe('Label Baru')

    expect(() => renamePageSnapshot(page.id, snapshot.id, '   ')).toThrow(/kosong/i)
    expect(() => renamePageSnapshot(page.id, 'ver-tidak-ada', 'X')).toThrow()
  })

  it('restore membuat snapshot pengaman berisi kondisi sebelum restore', () => {
    const page = createPage({ sectionId, title: 'Halaman Pengaman Restore', mode: 'block' })
    updatePage({
      id: page.id,
      title: 'Judul Sebelum Restore',
      blocks: [{ id: 'blk-safety-1', type: 'paragraph', content: 'Isi yang akan ditimpa.' }],
      tags: ['sebelum']
    })

    const target = createPageSnapshot(page.id, 'Target Restore')
    updatePage({
      id: page.id,
      title: 'Judul Setelah Snapshot',
      blocks: [{ id: 'blk-safety-2', type: 'paragraph', content: 'Isi terbaru.' }],
      tags: ['sesudah']
    })

    const before = getWorkspaceSnapshot().pages.find((p) => p.id === page.id)
    const restored = restorePageSnapshot(page.id, target.id)

    expect(restored.title).toBe('Judul Sebelum Restore')
    expect(restored.versionCount).toBe(before!.versionCount + 1)

    const versions = getPageVersions(page.id)
    const safety = versions.find((ver) => ver.label === `Sebelum restore v${target.versionNumber}`)
    expect(safety).toBeDefined()
    expect(safety!.versionNumber).toBe(before!.versionCount + 1)

    const safetyFull = getPageVersion(page.id, safety!.id)
    expect(safetyFull.title).toBe('Judul Setelah Snapshot')
    expect(safetyFull.blocks[0].content).toBe('Isi terbaru.')
    expect(safetyFull.tags).toEqual(['sesudah'])

    // Snapshot pengaman cukup satu, tidak berlipat lewat jalur updatePage.
    expect(
      versions.filter((ver) => ver.label === `Sebelum restore v${target.versionNumber}`)
    ).toHaveLength(1)
    expect(getWorkspaceSnapshot().pages.find((p) => p.id === page.id)?.versionCount).toBe(
      before!.versionCount + 1
    )
  })

  it('nomor versi tetap naik setelah versi lama dihapus', () => {
    const page = createPage({ sectionId, title: 'Halaman Nomor Versi', mode: 'block' })
    const second = createPageSnapshot(page.id, 'Snapshot Kedua')
    deletePageSnapshot(page.id, second.id)

    const third = createPageSnapshot(page.id, 'Snapshot Ketiga')
    expect(third.versionNumber).toBe(3)
    expect(getWorkspaceSnapshot().pages.find((p) => p.id === page.id)?.versionCount).toBe(3)
  })
})

describe('migrasi page_versions.tags_json', () => {
  const versionColumns = (): string[] =>
    (getDb().prepare('PRAGMA table_info(page_versions)').all() as Array<{ name: string }>).map(
      (column) => column.name
    )

  it('idempoten saat database dibuka ulang', () => {
    expect(versionColumns()).toContain('tags_json')

    closeDb()
    initDatabase(tempDir)

    expect(versionColumns().filter((name) => name === 'tags_json')).toHaveLength(1)
  })
})

describe('reorderPages (within-section & cross-section atomic reorder)', () => {
  it('reorders pages within the same section with contiguous 0-based sortOrder', () => {
    const sec = createSection({ notebookId, name: 'Reorder Sec A', color: 'cobalt' })
    const p1 = createPage({ sectionId: sec.id, title: 'Page One', mode: 'block' })
    const p2 = createPage({ sectionId: sec.id, title: 'Page Two', mode: 'block' })
    const p3 = createPage({ sectionId: sec.id, title: 'Page Three', mode: 'block' })

    const res = reorderPages({ pageId: p3.id, targetSectionId: sec.id, targetIndex: 0 })
    const ordered = getWorkspaceSnapshot()
      .pages.filter((p) => p.sectionId === sec.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)

    expect(ordered.map((p) => p.id)).toEqual([p3.id, p1.id, p2.id])
    expect(ordered.map((p) => p.sortOrder)).toEqual([0, 1, 2])
    expect(res.pages.map((p) => p.id)).toEqual([p3.id, p1.id, p2.id])
  })

  it('moves a page across sections, normalizes both sections, and supports empty target sections', () => {
    const srcSec = createSection({ notebookId, name: 'Move Src', color: 'teal' })
    const emptySec = createSection({ notebookId, name: 'Move Empty Target', color: 'amber' })
    const a = createPage({ sectionId: srcSec.id, title: 'Src A', mode: 'block' })
    const b = createPage({ sectionId: srcSec.id, title: 'Src B', mode: 'block' })

    reorderPages({ pageId: a.id, targetSectionId: emptySec.id, targetIndex: 0 })

    const snap = getWorkspaceSnapshot()
    const srcPages = snap.pages
      .filter((p) => p.sectionId === srcSec.id)
      .sort((x, y) => x.sortOrder - y.sortOrder)
    const dstPages = snap.pages
      .filter((p) => p.sectionId === emptySec.id)
      .sort((x, y) => x.sortOrder - y.sortOrder)

    expect(srcPages.map((p) => [p.id, p.sortOrder])).toEqual([[b.id, 0]])
    expect(dstPages.map((p) => [p.id, p.sortOrder])).toEqual([[a.id, 0]])
  })

  it('throws when pageId or targetSectionId does not exist', () => {
    expect(() =>
      reorderPages({ pageId: 'pg-missing', targetSectionId: sectionId, targetIndex: 0 })
    ).toThrow()
    expect(() =>
      reorderPages({ pageId, targetSectionId: 'sec-missing', targetIndex: 0 })
    ).toThrow()
  })
})

describe('resetWorkspace (Content Reset vs Factory Reset)', () => {
  it('clears all content while preserving encrypted secrets in Content Reset, and wipes secrets in Factory Reset', () => {
    setSecret('ai.provider.gemini', 'AIzaSyTestResetKey_1234567890')
    expect(hasSecret('ai.provider.gemini')).toBe(true)
    expect(getWorkspaceSnapshot().notebooks.length).toBeGreaterThan(0)

    resetWorkspace({ includeSecretsAndProviders: false })
    expect(getWorkspaceSnapshot().notebooks).toHaveLength(0)
    expect(getWorkspaceSnapshot().pages).toHaveLength(0)
    expect(hasSecret('ai.provider.gemini')).toBe(true)

    resetWorkspace({ includeSecretsAndProviders: true })
    expect(hasSecret('ai.provider.gemini')).toBe(false)
  })
})
