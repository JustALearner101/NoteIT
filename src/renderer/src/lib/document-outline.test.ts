import { describe, expect, it } from 'vitest'
import type { DocumentBlock } from '@shared/types/domain'
import { extractDocumentOutline } from './document-outline'

describe('extractDocumentOutline', () => {
  it('extracts only H1-H3 headings in document order and ignores non-heading blocks', () => {
    const blocks: DocumentBlock[] = [
      { id: 'b1', type: 'paragraph', content: 'Intro text' },
      { id: 'b2', type: 'h1', content: 'Architecture Overview' },
      { id: 'b3', type: 'code', content: 'const x = 1' },
      { id: 'b4', type: 'h2', content: 'Storage **Engine** & `WAL`' },
      { id: 'b5', type: 'divider', content: '' },
      { id: 'b6', type: 'h3', content: 'See [[Indexing Spec]]' }
    ]

    expect(extractDocumentOutline(blocks)).toEqual([
      { blockId: 'b2', level: 1, text: 'Architecture Overview' },
      { blockId: 'b4', level: 2, text: 'Storage Engine & WAL' },
      { blockId: 'b6', level: 3, text: 'See Indexing Spec' }
    ])
  })

  it('uses "Untitled heading" fallback for empty headings and keeps duplicate titles uniquely keyed by blockId', () => {
    const blocks: DocumentBlock[] = [
      { id: 'h-empty', type: 'h1', content: '   ' },
      { id: 'h-dup-1', type: 'h2', content: 'Summary' },
      { id: 'h-dup-2', type: 'h2', content: 'Summary' }
    ]

    expect(extractDocumentOutline(blocks)).toEqual([
      { blockId: 'h-empty', level: 1, text: 'Untitled heading' },
      { blockId: 'h-dup-1', level: 2, text: 'Summary' },
      { blockId: 'h-dup-2', level: 2, text: 'Summary' }
    ])
  })
})
