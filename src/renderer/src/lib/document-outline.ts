import type { DocumentBlock } from '@shared/types/domain'

export interface OutlineEntry {
  blockId: string
  level: 1 | 2 | 3
  text: string
}

const HEADING_LEVEL: Partial<Record<DocumentBlock['type'], 1 | 2 | 3>> = {
  h1: 1,
  h2: 2,
  h3: 3
}

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) =>
      (alias || target).trim()
    )
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Extracts H1-H3 headings in document order for the Document Outline / TOC popover.
 */
export function extractDocumentOutline(blocks: readonly DocumentBlock[]): OutlineEntry[] {
  const entries: OutlineEntry[] = []
  for (const block of blocks) {
    const level = HEADING_LEVEL[block.type]
    if (!level) continue
    const text = stripInlineMarkdown(block.content || '') || 'Untitled heading'
    entries.push({
      blockId: block.id,
      level,
      text
    })
  }
  return entries
}
