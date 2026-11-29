import { describe, expect, it } from 'vitest'
import type { Page } from '@shared/types/domain'
import {
  chunkPageForEmbedding,
  computeLocalVector256,
  cosineInt8,
  fuseRanksRrf,
  quantizeNormalizedToInt8
} from './chunker'

function makePage(blocks: Page['blocks']): Page {
  return {
    id: 'pg-1',
    code: 'ARC-01',
    sectionId: 'sec-1',
    parentPageId: null,
    title: 'Authentication Architecture',
    icon: '📄',
    mode: 'block',
    blocks,
    canvasData: { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } },
    tags: ['auth', 'security'],
    isFavorite: false,
    isPinned: false,
    sortOrder: 0,
    versionCount: 1,
    createdAt: 1,
    updatedAt: 1
  }
}

describe('chunkPageForEmbedding', () => {
  it('splits on headings with contextual prefix and blockId anchor', () => {
    const page = makePage([
      { id: 'b1', type: 'paragraph', content: 'Introductory overview of auth.' },
      { id: 'b2', type: 'h2', content: 'Token Rotation' },
      { id: 'b3', type: 'paragraph', content: 'Refresh tokens rotate on every use.' }
    ])

    const chunks = chunkPageForEmbedding(page, {
      notebookName: 'Core',
      sectionName: 'Backend'
    })
    expect(chunks).toHaveLength(2)
    expect(chunks[0].heading).toBe('')
    expect(chunks[0].blockId).toBe('b1')
    expect(chunks[0].embedText).toContain('[Core · Backend · ARC-01: Authentication Architecture · Tags: auth, security]')

    expect(chunks[1].heading).toBe('Token Rotation')
    expect(chunks[1].blockId).toBe('b2')
    expect(chunks[1].embedText).toContain('§ Token Rotation')
    expect(chunks[1].embedText).toContain('Refresh tokens rotate')
  })

  it('sub-splits long sections with 160-char overlap', () => {
    const longBody = Array.from({ length: 120 }, (_, i) => `word${i} token`).join(' ')
    const page = makePage([
      { id: 'b1', type: 'h1', content: 'Long Spec' },
      { id: 'b2', type: 'paragraph', content: longBody }
    ])
    const chunks = chunkPageForEmbedding(page)
    expect(chunks.length).toBeGreaterThanOrEqual(2)
    expect(chunks[0].blockId).toBe('b1')
    expect(chunks[1].blockId).toBe('b1')
  })
})

describe('Int8 scalar quantization & 256-dim local vectors', () => {
  it('preserves cosine similarity within tight error vs Float32', () => {
    const a = computeLocalVector256('JWT refresh token rotation and revocation')
    const b = computeLocalVector256('Token rotation policy for JWT sessions')
    const c = computeLocalVector256('Banana smoothie recipe with oats')

    let floatSimAB = 0
    for (let i = 0; i < a.length; i++) floatSimAB += a[i] * b[i]

    const qa = quantizeNormalizedToInt8(a)
    const qb = quantizeNormalizedToInt8(b)
    const qc = quantizeNormalizedToInt8(c)

    const intSimAB = cosineInt8(qa.int8, qa.scale, qb.int8, qb.scale)
    const intSimAC = cosineInt8(qa.int8, qa.scale, qc.int8, qc.scale)

    expect(Math.abs(intSimAB - floatSimAB)).toBeLessThan(0.03)
    expect(intSimAB).toBeGreaterThan(intSimAC)
  })
})

describe('fuseRanksRrf', () => {
  it('merges FTS5 and Vector ranks via RRF k=60 with source attribution', () => {
    const fused = fuseRanksRrf(
      ['p-fts-only', 'p-both'],
      [
        { id: 'p-both', multiChunkBoost: 0.002 },
        { id: 'p-vec-only', multiChunkBoost: 0 }
      ],
      60
    )

    expect(fused[0].id).toBe('p-both')
    expect(fused[0].source).toBe('hybrid')
    expect(fused.find((x) => x.id === 'p-fts-only')?.source).toBe('fts5')
    expect(fused.find((x) => x.id === 'p-vec-only')?.source).toBe('vector')
  })
})
