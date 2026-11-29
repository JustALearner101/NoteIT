import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase, seedInitialWorkspace } from '../db/client'
import {
  clearEmbeddingMemoryCaches,
  computeLocalTrigramVector,
  getEmbeddingConfig,
  getEmbeddingStatus,
  hybridSemanticSearch,
  rebuildEmbeddingIndex,
  saveEmbeddingConfig,
  setEmbeddingFetchForTests,
  syncWorkspaceEmbeddings
} from './embedding.service'
import { createPage, deletePage } from './workspace.service'
import { getDb } from '../db/client'

describe('embedding.service (Hybrid SQLite Vector + FTS5 Search)', () => {
  let tmpDir: string

  beforeEach(() => {
    clearEmbeddingMemoryCaches()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-embed-test-'))
    const db = initDatabase(tmpDir)
    seedInitialWorkspace(db)
  })

  afterEach(() => {
    setEmbeddingFetchForTests(null)
    clearEmbeddingMemoryCaches()
    closeDb()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('produces normalized 128-dim local trigram vectors and indexes workspace pages incrementally', async () => {
    const v1 = computeLocalTrigramVector('SQLite WAL concurrency')
    expect(v1).toHaveLength(128)
    const mag = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0))
    expect(mag).toBeCloseTo(1, 3)

    const first = await syncWorkspaceEmbeddings()
    expect(first.total).toBeGreaterThan(0)
    expect(first.indexed).toBe(first.total)

    // Second run skips unchanged pages
    const second = await syncWorkspaceEmbeddings()
    expect(second.indexed).toBe(0)
  })

  it('returns ranked hybrid semantic search hits across seeded pages', async () => {
    const hits = await hybridSemanticSearch('architecture database schema', 5)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].score).toBeGreaterThan(0)
    expect(hits[0].matchedBlockId).toBeTruthy()
  })

  it('persists config, supports Ollama /api/embed batching + 404 fallback, and invalidates on model switch', async () => {
    const calls: string[] = []
    setEmbeddingFetchForTests(async (input, init) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/api/embed')) {
        const body = JSON.parse(String(init?.body || '{}')) as { input: string[] }
        return new Response(
          JSON.stringify({
            embeddings: body.input.map(() => [0.5, 0.5, 0.5, 0.5])
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response('not found', { status: 404 })
    })

    const saved = saveEmbeddingConfig({
      provider: 'ollama',
      baseUrl: 'http://localhost:11434/',
      model: 'nomic-embed-text'
    })
    expect(saved.provider).toBe('ollama')
    expect(saved.baseUrl).toBe('http://localhost:11434')

    const rebuilt = await rebuildEmbeddingIndex()
    expect(rebuilt.modelId).toBe('ollama:nomic-embed-text')
    expect(rebuilt.indexedChunks).toBeGreaterThan(0)
    expect(calls.some((u) => u.endsWith('/api/embed'))).toBe(true)

    // Verify 64-entry LRU query cache avoids duplicate /api/embed calls for identical query
    const countBefore = calls.length
    await hybridSemanticSearch('database schema design', 4)
    const countAfterFirst = calls.length
    await hybridSemanticSearch('database schema design', 4)
    expect(calls.length).toBe(countAfterFirst)
    expect(countAfterFirst).toBeGreaterThan(countBefore)

    // Switching model invalidates mismatched chunks cleanly
    saveEmbeddingConfig({ provider: 'local' })
    expect(getEmbeddingConfig().provider).toBe('local')
    const status = getEmbeddingStatus()
    expect(status.activeModelId).toBe('local:hash-256')
    expect(status.indexedChunks).toBe(0)
  })

  it('returns exact matchedHeading & blockId via MaxSim and cascades delete', async () => {
    const secRow = getDb().prepare('SELECT id FROM sections LIMIT 1').get() as { id: string }
    const created = createPage({
      sectionId: secRow.id,
      title: 'Zero Trust Spec',
      template: 'blank'
    })

    getDb()
      .prepare('UPDATE pages SET blocks_json = ? WHERE id = ?')
      .run(
        JSON.stringify([
          { id: 'blk-intro', type: 'paragraph', content: 'General overview.' },
          { id: 'blk-h-rot', type: 'h2', content: 'Ephemeral Key Rotation' },
          {
            id: 'blk-body-rot',
            type: 'paragraph',
            content: 'Ephemeral key rotation mitigates credential theft across microservices.'
          }
        ]),
        created.id
      )

    await rebuildEmbeddingIndex()
    const hits = await hybridSemanticSearch('ephemeral key rotation credential theft', 5)
    const targetHit = hits.find((h) => h.pageId === created.id)
    expect(targetHit).toBeDefined()
    expect(targetHit?.matchedHeading).toBe('Ephemeral Key Rotation')
    expect(targetHit?.matchedBlockId).toBe('blk-h-rot')

    deletePage(created.id)
    const remaining = getDb()
      .prepare('SELECT COUNT(*) as cnt FROM page_embedding_chunks WHERE page_id = ?')
      .get(created.id) as { cnt: number }
    expect(remaining.cnt).toBe(0)
  })
})
