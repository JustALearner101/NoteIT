import type { ReorderPagesInput } from '@shared/ipc-channels'
import type { Page } from '@shared/types/domain'

export type PageDropPosition = 'before' | 'after' | 'into-section'

export const SIDEBAR_PAGE_MIME = 'text/x-noteit-page-id'

/**
 * Computes the normalized targetSectionId and 0-based post-removal targetIndex for
 * a sidebar drag-and-drop operation, returning null for no-op drops.
 */
export function computePageDropTarget(
  pages: readonly Pick<Page, 'id' | 'sectionId' | 'sortOrder'>[],
  draggedPageId: string,
  targetSectionId: string,
  targetPageId: string | null,
  position: PageDropPosition
): ReorderPagesInput | null {
  const dragged = pages.find((p) => p.id === draggedPageId)
  if (!dragged) return null
  if (targetPageId && targetPageId === draggedPageId) return null

  const targetSectionOrdered = pages
    .filter((p) => p.sectionId === targetSectionId)
    .sort((a, b) => a.sortOrder - b.sortOrder)

  const currentIdxInTarget = targetSectionOrdered.findIndex((p) => p.id === draggedPageId)
  const targetWithoutDragged = targetSectionOrdered.filter((p) => p.id !== draggedPageId)

  let targetIndex: number
  if (position === 'into-section' || !targetPageId) {
    targetIndex = targetWithoutDragged.length
  } else {
    const idxInWithout = targetWithoutDragged.findIndex((p) => p.id === targetPageId)
    if (idxInWithout < 0) return null
    targetIndex = position === 'before' ? idxInWithout : idxInWithout + 1
  }

  // No-op check when staying in the same section at the exact same final index.
  if (dragged.sectionId === targetSectionId && currentIdxInTarget === targetIndex) {
    return null
  }

  return {
    pageId: draggedPageId,
    targetSectionId,
    targetIndex
  }
}
