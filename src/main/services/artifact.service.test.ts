import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, getDb, initDatabase, seedInitialWorkspace } from '../db/client'
import { searchWorkbenchArtifacts } from '../db/repository/workbench.repository'
import { gcOrphanAssets, getAssetFilePath } from './asset.service'
import {
  INLINE_ARTIFACT_MAX_BYTES,
  deleteArtifact,
  exportArtifactToFile,
  readArtifactContent,
  saveArtifact
} from './artifact.service'

let tempDir: string
let sectionId: string

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-artifact-'))
  const db = initDatabase(tempDir)
  seedInitialWorkspace(db)
  const sec = db.prepare('SELECT id FROM sections LIMIT 1').get() as { id: string }
  sectionId = sec.id
})

afterAll(() => {
  closeDb()
  fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('ArtifactService & GC protection', () => {
  it('stores text <= 64 KB inline and indexes it in FTS5', () => {
    const artifact = saveArtifact({
      workbenchId: 'database.studio',
      type: 'database.query',
      name: 'Procurement Top Vendors',
      description: 'Monthly spend rollup SQL',
      contentType: 'application/sql',
      content: 'SELECT vendor_id, SUM(amount) FROM invoices GROUP BY vendor_id;',
      plainTextSummary: 'invoices procurement vendor rollup'
    })

    expect(artifact.assetId).toBeNull()
    expect(artifact.inlineContent).toContain('SELECT vendor_id')
    expect(INLINE_ARTIFACT_MAX_BYTES).toBe(64 * 1024)

    const hits = searchWorkbenchArtifacts('procurement')
    expect(hits.map((h) => h.id)).toContain(artifact.id)

    const loaded = readArtifactContent(artifact.id)
    expect(loaded.text).toContain('SUM(amount)')
    deleteArtifact(artifact.id)
  })

  it('stores payloads > 64 KB or binary via content-addressed asset storage and exports exact bytes', () => {
    const bigText = 'a'.repeat(80_000)
    const artifact = saveArtifact({
      workbenchId: 'database.migration',
      type: 'database.migration',
      name: 'Large Schema Dump',
      contentType: 'application/sql',
      extension: 'sql',
      content: bigText
    })

    expect(artifact.inlineContent).toBeNull()
    expect(artifact.assetId).toMatch(/^[0-9a-f]{64}$/)

    const loaded = readArtifactContent(artifact.id)
    expect(loaded.buffer.length).toBe(80_000)
    expect(loaded.text).toBe(bigText)

    const exportPath = path.join(tempDir, 'exported-dump.sql')
    const exported = exportArtifactToFile(artifact.id, exportPath)
    expect(exported.bytesWritten).toBe(80_000)
    expect(fs.readFileSync(exportPath, 'utf8')).toBe(bigText)

    deleteArtifact(artifact.id)
    gcOrphanAssets()
  })

  it('protects large artifact assets from gcOrphanAssets while referenced by artifact or Note block', () => {
    const payload = Buffer.alloc(80_000, 0x42)
    const artifact = saveArtifact({
      workbenchId: 'code.workbench',
      type: 'code.source',
      name: 'Big Generated Output',
      contentType: 'text/plain',
      extension: 'txt',
      content: payload
    })
    const assetId = artifact.assetId!
    const assetPath = getAssetFilePath(assetId)!
    expect(fs.existsSync(assetPath)).toBe(true)

    // GC must keep asset while workbench_artifacts references it
    gcOrphanAssets()
    expect(fs.existsSync(assetPath)).toBe(true)

    // Also embed as 'artifact' block in a Note page with assetId reference (surviving snapshot/block check)
    const pageId = `pg-art-${crypto.randomUUID()}`
    const now = Date.now()
    const blocksJson = JSON.stringify([
      {
        id: 'b-art-1',
        type: 'artifact',
        content: 'Big Generated Output',
        artifactId: artifact.id,
        artifactType: artifact.type,
        assetId
      }
    ])
    getDb()
      .prepare(
        `INSERT INTO pages (
           id, code, section_id, parent_page_id, title, icon, mode,
           blocks_json, canvas_json, plain_text, tags_json,
           is_favorite, is_pinned, sort_order, version_count, created_at, updated_at
         ) VALUES (?, 'PG-ART', ?, NULL, 'Artifact Note', 'File', 'block', ?, '{"nodes":[],"edges":[]}', 'Artifact Note', '[]', 0, 0, 0, 1, ?, ?)`
      )
      .run(pageId, sectionId, blocksJson, now, now)

    deleteArtifact(artifact.id)
    // Still referenced by the Note page block -> must NOT be GC'd
    gcOrphanAssets()
    expect(fs.existsSync(assetPath)).toBe(true)

    // Remove the Note page -> now unreferenced -> GC reclaims it
    getDb().prepare('DELETE FROM pages WHERE id = ?').run(pageId)
    gcOrphanAssets()
    expect(fs.existsSync(assetPath)).toBe(false)
  })
})
