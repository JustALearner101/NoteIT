import type { DocumentBlock } from '@shared/types/domain'
import { createId } from './ids'

/**
 * Resolves an inclusive range of block IDs between anchorId and targetId in document order.
 */
export function resolveBlockSelectionRange(
  blocks: readonly DocumentBlock[],
  anchorId: string,
  targetId: string
): string[] {
  const anchorIdx = blocks.findIndex((b) => b.id === anchorId)
  const targetIdx = blocks.findIndex((b) => b.id === targetId)
  if (targetIdx < 0) return []
  if (anchorIdx < 0) return [blocks[targetIdx].id]

  const start = Math.min(anchorIdx, targetIdx)
  const end = Math.max(anchorIdx, targetIdx)
  return blocks.slice(start, end + 1).map((b) => b.id)
}

/**
 * Toggles a single blockId inside the current selection array without introducing duplicates.
 */
export function toggleBlockSelection(currentIds: readonly string[], targetId: string): string[] {
  if (currentIds.includes(targetId)) {
    return currentIds.filter((id) => id !== targetId)
  }
  return [...currentIds, targetId]
}

function stripColumnMeta(block: DocumentBlock): DocumentBlock {
  if (block.columnGroupId === undefined && block.columnIndex === undefined) return block
  const copy: DocumentBlock = { ...block }
  delete copy.columnGroupId
  delete copy.columnIndex
  return copy
}

/**
 * Normalizes column groups after bulk deletion so no dangling columnGroupId/columnIndex
 * or single-column headers remain.
 */
function repairColumnGroups(blocks: DocumentBlock[]): DocumentBlock[] {
  const liveHeaderIds = new Set(blocks.filter((b) => b.type === 'columns').map((b) => b.id))
  const colsByGroup = new Map<string, Set<number>>()

  for (const b of blocks) {
    if (b.columnGroupId && liveHeaderIds.has(b.columnGroupId) && b.columnIndex !== undefined) {
      const set = colsByGroup.get(b.columnGroupId) ?? new Set<number>()
      set.add(b.columnIndex)
      colsByGroup.set(b.columnGroupId, set)
    }
  }

  const dissolvedGroupIds = new Set<string>()
  for (const hdrId of liveHeaderIds) {
    const activeCols = colsByGroup.get(hdrId)
    if (!activeCols || activeCols.size < 2) {
      dissolvedGroupIds.add(hdrId)
    }
  }

  const repaired: DocumentBlock[] = []
  for (const b of blocks) {
    if (b.type === 'columns' && dissolvedGroupIds.has(b.id)) {
      continue
    }
    if (
      b.columnGroupId &&
      (!liveHeaderIds.has(b.columnGroupId) || dissolvedGroupIds.has(b.columnGroupId))
    ) {
      repaired.push(stripColumnMeta(b))
    } else {
      repaired.push(b)
    }
  }

  return repaired
}

/**
 * Deletes selected blocks while preserving the >=1 block invariant and column-group integrity.
 */
export function deleteSelectedBlocks(
  blocks: readonly DocumentBlock[],
  selectedIds: ReadonlySet<string>,
  idFactory: () => string = () => createId('blk')
): DocumentBlock[] {
  if (selectedIds.size === 0) return blocks as DocumentBlock[]
  const remaining = repairColumnGroups(blocks.filter((b) => !selectedIds.has(b.id)))
  if (remaining.length === 0) {
    return [{ id: idFactory(), type: 'paragraph', content: '' }]
  }
  return remaining
}

/**
 * Duplicates all selected blocks in document order and inserts them immediately after the
 * last selected block. Cloned blocks are detached from column groups to avoid column overflow.
 */
export function duplicateSelectedBlocks(
  blocks: readonly DocumentBlock[],
  selectedIds: ReadonlySet<string>,
  idFactory: () => string = () => createId('blk')
): { blocks: DocumentBlock[]; insertedIds: string[] } {
  if (selectedIds.size === 0) {
    return { blocks: blocks as DocumentBlock[], insertedIds: [] }
  }

  const selectedBlocks: DocumentBlock[] = []
  let lastSelectedIdx = -1
  blocks.forEach((b, idx) => {
    if (selectedIds.has(b.id)) {
      selectedBlocks.push(b)
      lastSelectedIdx = idx
    }
  })

  if (selectedBlocks.length === 0 || lastSelectedIdx < 0) {
    return { blocks: blocks as DocumentBlock[], insertedIds: [] }
  }

  const insertedIds: string[] = []
  const clones = selectedBlocks.map((b) => {
    const id = idFactory()
    insertedIds.push(id)
    const clone: DocumentBlock = {
      ...stripColumnMeta(b),
      id
    }
    return clone
  })

  const nextBlocks = [...blocks]
  nextBlocks.splice(lastSelectedIdx + 1, 0, ...clones)
  return { blocks: nextBlocks, insertedIds }
}

/**
 * Shifts all selected blocks one position up or down while preserving their relative order.
 * Returns the original array unchanged if the selection is already clamped against the edge.
 */
export function moveSelectedBlocks(
  blocks: readonly DocumentBlock[],
  selectedIds: ReadonlySet<string>,
  direction: 'up' | 'down'
): DocumentBlock[] {
  if (selectedIds.size === 0 || blocks.length < 2) return blocks as DocumentBlock[]

  const result = [...blocks]
  if (direction === 'up') {
    if (selectedIds.has(result[0].id)) return blocks as DocumentBlock[]
    for (let i = 1; i < result.length; i += 1) {
      if (selectedIds.has(result[i].id) && !selectedIds.has(result[i - 1].id)) {
        const tmp = result[i - 1]
        result[i - 1] = result[i]
        result[i] = tmp
      }
    }
    return result
  }

  if (selectedIds.has(result[result.length - 1].id)) return blocks as DocumentBlock[]
  for (let i = result.length - 2; i >= 0; i -= 1) {
    if (selectedIds.has(result[i].id) && !selectedIds.has(result[i + 1].id)) {
      const tmp = result[i + 1]
      result[i + 1] = result[i]
      result[i] = tmp
    }
  }
  return result
}

function serializeSingleBlock(block: DocumentBlock): string {
  switch (block.type) {
    case 'h1':
      return `# ${block.content}`
    case 'h2':
      return `## ${block.content}`
    case 'h3':
      return `### ${block.content}`
    case 'checklist':
      return `- [${block.checked ? 'x' : ' '}] ${block.content}`
    case 'callout': {
      const lines: string[] = []
      const title = block.calloutTitle?.trim()
      if (title) {
        lines.push(`> **${title}**`)
        if (block.content) lines.push('>')
      }
      for (const line of (block.content || '').split('\n')) {
        lines.push(line.length > 0 ? `> ${line}` : '>')
      }
      return lines.join('\n')
    }
    case 'toggle': {
      const title = block.toggleTitle?.trim() || 'Details'
      return `<details>\n<summary>${title}</summary>\n\n${block.content}\n</details>`
    }
    case 'code':
      return `\`\`\`${block.language || ''}\n${block.content}\n\`\`\``
    case 'dbml':
      return `\`\`\`dbml\n${block.content}\n\`\`\``
    case 'mermaid':
      return `\`\`\`mermaid\n${block.content}\n\`\`\``
    case 'graphviz':
      return `\`\`\`dot\n${block.content}\n\`\`\``
    case 'math':
      return `$$\n${block.content}\n$$`
    case 'divider':
      return '---'
    case 'image':
      return `![${block.assetName || block.content}](${block.assetName || ''})`
    case 'file':
      return `[${block.assetName || block.content}](${block.assetName || ''})`
    case 'columns':
      return ''
    default:
      return block.content || ''
  }
}

/**
 * Serializes a list of selected DocumentBlocks into clean GitHub-flavored Markdown.
 */
export function serializeBlocksToMarkdown(blocks: readonly DocumentBlock[]): string {
  return blocks
    .map(serializeSingleBlock)
    .filter((chunk) => chunk.length > 0)
    .join('\n\n')
}
