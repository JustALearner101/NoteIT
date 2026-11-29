import { describe, expect, it } from 'vitest'
import { computePageDropTarget } from './sidebar-dnd'

const SAMPLE_PAGES = [
  { id: 'p1', sectionId: 's1', sortOrder: 0 },
  { id: 'p2', sectionId: 's1', sortOrder: 1 },
  { id: 'p3', sectionId: 's1', sortOrder: 2 },
  { id: 'p4', sectionId: 's2', sortOrder: 0 },
  { id: 'p5', sectionId: 's2', sortOrder: 1 }
]

describe('computePageDropTarget', () => {
  it('reorders down within the same section accounting for removal index shift', () => {
    expect(computePageDropTarget(SAMPLE_PAGES, 'p1', 's1', 'p3', 'after')).toEqual({
      pageId: 'p1',
      targetSectionId: 's1',
      targetIndex: 2
    })
    expect(computePageDropTarget(SAMPLE_PAGES, 'p1', 's1', 'p3', 'before')).toEqual({
      pageId: 'p1',
      targetSectionId: 's1',
      targetIndex: 1
    })
  })

  it('reorders up within the same section', () => {
    expect(computePageDropTarget(SAMPLE_PAGES, 'p3', 's1', 'p1', 'before')).toEqual({
      pageId: 'p3',
      targetSectionId: 's1',
      targetIndex: 0
    })
  })

  it('returns null when dropping a page onto itself or into a no-op adjacent position', () => {
    expect(computePageDropTarget(SAMPLE_PAGES, 'p2', 's1', 'p2', 'before')).toBeNull()
    expect(computePageDropTarget(SAMPLE_PAGES, 'p2', 's1', 'p1', 'after')).toBeNull()
    expect(computePageDropTarget(SAMPLE_PAGES, 'p2', 's1', 'p3', 'before')).toBeNull()
  })

  it('supports dropping into an empty target section', () => {
    expect(computePageDropTarget(SAMPLE_PAGES, 'p1', 's-empty', null, 'into-section')).toEqual({
      pageId: 'p1',
      targetSectionId: 's-empty',
      targetIndex: 0
    })
  })

  it('computes exact targetIndex when moving across sections onto a target page', () => {
    expect(computePageDropTarget(SAMPLE_PAGES, 'p1', 's2', 'p4', 'before')).toEqual({
      pageId: 'p1',
      targetSectionId: 's2',
      targetIndex: 0
    })
    expect(computePageDropTarget(SAMPLE_PAGES, 'p1', 's2', 'p4', 'after')).toEqual({
      pageId: 'p1',
      targetSectionId: 's2',
      targetIndex: 1
    })
  })
})
