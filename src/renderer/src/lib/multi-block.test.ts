import { describe, expect, it } from 'vitest'
import type { DocumentBlock } from '@shared/types/domain'
import {
  deleteSelectedBlocks,
  duplicateSelectedBlocks,
  moveSelectedBlocks,
  resolveBlockSelectionRange,
  serializeBlocksToMarkdown,
  toggleBlockSelection
} from './multi-block'

const BLOCKS: DocumentBlock[] = [
  { id: 'b1', type: 'h1', content: 'System Spec' },
  { id: 'b2', type: 'paragraph', content: 'Core paragraph.' },
  { id: 'b3', type: 'checklist', content: 'Write tests', checked: true },
  { id: 'b4', type: 'code', language: 'ts', content: 'export const ok = true' },
  { id: 'b5', type: 'divider', content: '' }
]

describe('multi-block pure engine', () => {
  it('resolveBlockSelectionRange selects inclusive range in both forward and backward directions', () => {
    expect(resolveBlockSelectionRange(BLOCKS, 'b2', 'b4')).toEqual(['b2', 'b3', 'b4'])
    expect(resolveBlockSelectionRange(BLOCKS, 'b4', 'b2')).toEqual(['b2', 'b3', 'b4'])
    expect(resolveBlockSelectionRange(BLOCKS, 'missing', 'b2')).toEqual(['b2'])
  })

  it('toggleBlockSelection adds or removes membership without duplicates', () => {
    expect(toggleBlockSelection(['b1'], 'b3')).toEqual(['b1', 'b3'])
    expect(toggleBlockSelection(['b1', 'b3'], 'b1')).toEqual(['b3'])
  })

  it('deleteSelectedBlocks leaves at least 1 valid empty paragraph when all blocks are deleted', () => {
    const remaining = deleteSelectedBlocks(BLOCKS, new Set(BLOCKS.map((b) => b.id)))
    expect(remaining).toHaveLength(1)
    expect(remaining[0].type).toBe('paragraph')
    expect(remaining[0].content).toBe('')
  })

  it('deleteSelectedBlocks cleans up dangling columnGroupId metadata when a column group loses its header or drops below 2 columns', () => {
    const colBlocks: DocumentBlock[] = [
      { id: 'hdr', type: 'columns', content: '', columnWidths: [50, 50] },
      { id: 'c0', type: 'paragraph', content: 'Left', columnGroupId: 'hdr', columnIndex: 0 },
      { id: 'c1', type: 'paragraph', content: 'Right', columnGroupId: 'hdr', columnIndex: 1 },
      { id: 'tail', type: 'paragraph', content: 'After' }
    ]

    // Deleting the entire right column leaves only 1 active column -> header removed & c0 ungrouped cleanly
    const afterColDelete = deleteSelectedBlocks(colBlocks, new Set(['c1']))
    expect(afterColDelete.map((b) => b.id)).toEqual(['c0', 'tail'])
    expect(afterColDelete[0].columnGroupId).toBeUndefined()
    expect(afterColDelete[0].columnIndex).toBeUndefined()

    // Deleting the header itself also ungroups surviving children
    const afterHeaderDelete = deleteSelectedBlocks(colBlocks, new Set(['hdr']))
    expect(afterHeaderDelete.map((b) => b.id)).toEqual(['c0', 'c1', 'tail'])
    expect(afterHeaderDelete.every((b) => b.columnGroupId === undefined)).toBe(true)
  })

  it('duplicateSelectedBlocks inserts cloned blocks after the last selected block with unique IDs', () => {
    let seq = 0
    const res = duplicateSelectedBlocks(BLOCKS, new Set(['b2', 'b3']), () => `dup-${++seq}`)
    expect(res.insertedIds).toEqual(['dup-1', 'dup-2'])
    expect(res.blocks.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'dup-1', 'dup-2', 'b4', 'b5'])
    expect(res.blocks[3].content).toBe('Core paragraph.')
    expect(res.blocks[4].checked).toBe(true)
  })

  it('moveSelectedBlocks shifts contiguous or non-contiguous selection up/down and clamps at boundaries', () => {
    const movedUp = moveSelectedBlocks(BLOCKS, new Set(['b3', 'b4']), 'up')
    expect(movedUp.map((b) => b.id)).toEqual(['b1', 'b3', 'b4', 'b2', 'b5'])

    // Already at top edge -> no-op
    const topClamped = moveSelectedBlocks(BLOCKS, new Set(['b1', 'b3']), 'up')
    expect(topClamped.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5'])

    const movedDown = moveSelectedBlocks(BLOCKS, new Set(['b2', 'b4']), 'down')
    expect(movedDown.map((b) => b.id)).toEqual(['b1', 'b3', 'b2', 'b5', 'b4'])

    // Already at bottom edge -> no-op
    const bottomClamped = moveSelectedBlocks(BLOCKS, new Set(['b4', 'b5']), 'down')
    expect(bottomClamped.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5'])
  })

  it('serializeBlocksToMarkdown formats headings, checklists, callouts, code, math, and dividers', () => {
    const md = serializeBlocksToMarkdown([
      { id: '1', type: 'h2', content: 'Overview' },
      { id: '2', type: 'checklist', content: 'Ship', checked: false },
      { id: '3', type: 'callout', calloutTitle: 'Note', content: 'Line 1\nLine 2' },
      { id: '4', type: 'code', language: 'ts', content: 'const a = 1' },
      { id: '5', type: 'math', content: 'E = mc^2' },
      { id: '6', type: 'divider', content: '' }
    ])

    expect(md).toContain('## Overview')
    expect(md).toContain('- [ ] Ship')
    expect(md).toContain('> **Note**\n>\n> Line 1\n> Line 2')
    expect(md).toContain('```ts\nconst a = 1\n```')
    expect(md).toContain('$$\nE = mc^2\n$$')
    expect(md).toContain('---')
  })
})
