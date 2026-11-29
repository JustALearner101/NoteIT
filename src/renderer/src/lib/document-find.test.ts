import { describe, expect, it } from 'vitest'
import type { DocumentBlock } from '@shared/types/domain'
import { findBlockMatches, replaceAllMatches, replaceSingleMatch } from './document-find'

const SAMPLE_BLOCKS: DocumentBlock[] = [
  { id: 'b1', type: 'h1', content: 'Auth Service Spec' },
  { id: 'b2', type: 'paragraph', content: 'Use auth tokens and foo(bar)[0].*$ literals.' },
  {
    id: 'b3',
    type: 'callout',
    calloutTitle: 'Auth Warning',
    content: 'Never log auth secrets.'
  },
  { id: 'b4', type: 'divider', content: 'auth should be skipped' },
  { id: 'b5', type: 'image', content: 'auth.png', assetId: 'abc' },
  { id: 'b6', type: 'code', content: 'const auth = "aba"' }
]

describe('document-find', () => {
  it('finds case-insensitive matches across searchable text blocks and calloutTitle while skipping divider/image/file', () => {
    const matches = findBlockMatches(SAMPLE_BLOCKS, 'auth')
    expect(matches).toEqual([
      { blockId: 'b1', field: 'content', start: 0, end: 4 },
      { blockId: 'b2', field: 'content', start: 4, end: 8 },
      { blockId: 'b3', field: 'calloutTitle', start: 0, end: 4 },
      { blockId: 'b3', field: 'content', start: 10, end: 14 },
      { blockId: 'b6', field: 'content', start: 6, end: 10 }
    ])

    const sensitive = findBlockMatches(SAMPLE_BLOCKS, 'Auth', { caseSensitive: true })
    expect(sensitive.map((m) => `${m.blockId}:${m.field}`)).toEqual([
      'b1:content',
      'b3:calloutTitle'
    ])
  })

  it('matches regex metacharacters literally without throwing and handles empty queries', () => {
    const literal = findBlockMatches(SAMPLE_BLOCKS, 'foo(bar)[0].*$')
    expect(literal).toHaveLength(1)
    expect(literal[0]).toEqual({ blockId: 'b2', field: 'content', start: 20, end: 34 })

    expect(findBlockMatches(SAMPLE_BLOCKS, '')).toEqual([])
    expect(replaceAllMatches(SAMPLE_BLOCKS, '', 'x')).toEqual({
      blocks: SAMPLE_BLOCKS,
      count: 0
    })
  })

  it('replaceSingleMatch replaces only the targeted range without mutating other blocks', () => {
    const matches = findBlockMatches(SAMPLE_BLOCKS, 'auth')
    const updated = replaceSingleMatch(SAMPLE_BLOCKS, matches[2], 'OAuth')
    expect(updated[2].calloutTitle).toBe('OAuth Warning')
    expect(updated[2].content).toBe('Never log auth secrets.')
    expect(updated[0]).toBe(SAMPLE_BLOCKS[0])
  })

  it('replaceAllMatches terminates in a single linear pass even when replacement contains the needle', () => {
    const blocks: DocumentBlock[] = [{ id: 'x', type: 'paragraph', content: 'aba' }]
    const res = replaceAllMatches(blocks, 'a', 'aa')
    expect(res.count).toBe(2)
    expect(res.blocks[0].content).toBe('aabaa')
  })
})
