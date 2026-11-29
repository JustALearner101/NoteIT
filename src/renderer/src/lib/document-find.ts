import type { BlockType, DocumentBlock } from '@shared/types/domain'

export interface DocumentFindMatch {
  blockId: string
  field: 'content' | 'calloutTitle'
  start: number
  end: number
}

export interface FindOptions {
  caseSensitive?: boolean
}

const SKIPPED_BLOCK_TYPES: ReadonlySet<BlockType> = new Set([
  'divider',
  'image',
  'file',
  'columns',
  'database'
])

function findAllInString(
  haystack: string,
  needle: string,
  caseSensitive: boolean
): Array<{ start: number; end: number }> {
  if (!haystack || !needle) return []
  const source = caseSensitive ? haystack : haystack.toLowerCase()
  const target = caseSensitive ? needle : needle.toLowerCase()
  const matches: Array<{ start: number; end: number }> = []
  let cursor = 0

  while (cursor <= source.length - target.length) {
    const idx = source.indexOf(target, cursor)
    if (idx < 0) break
    matches.push({ start: idx, end: idx + target.length })
    cursor = idx + target.length
  }

  return matches
}

/**
 * Literal (regex-safe) find across all searchable document blocks in visual order.
 */
export function findBlockMatches(
  blocks: readonly DocumentBlock[],
  query: string,
  options: FindOptions = {}
): DocumentFindMatch[] {
  if (!query) return []
  const caseSensitive = Boolean(options.caseSensitive)
  const results: DocumentFindMatch[] = []

  for (const block of blocks) {
    if (SKIPPED_BLOCK_TYPES.has(block.type)) continue

    if (block.type === 'callout' && typeof block.calloutTitle === 'string' && block.calloutTitle) {
      for (const hit of findAllInString(block.calloutTitle, query, caseSensitive)) {
        results.push({ blockId: block.id, field: 'calloutTitle', ...hit })
      }
    }

    if (typeof block.content === 'string' && block.content.length > 0) {
      for (const hit of findAllInString(block.content, query, caseSensitive)) {
        results.push({ blockId: block.id, field: 'content', ...hit })
      }
    }
  }

  return results
}

/**
 * Replaces a single matched slice in the targeted block without mutating unrelated blocks.
 */
export function replaceSingleMatch(
  blocks: readonly DocumentBlock[],
  match: DocumentFindMatch,
  replacement: string
): DocumentBlock[] {
  return blocks.map((block) => {
    if (block.id !== match.blockId) return block
    const current = match.field === 'calloutTitle' ? block.calloutTitle || '' : block.content
    const nextValue = current.slice(0, match.start) + replacement + current.slice(match.end)
    return match.field === 'calloutTitle'
      ? { ...block, calloutTitle: nextValue }
      : { ...block, content: nextValue }
  })
}

function replaceAllInString(
  haystack: string,
  needle: string,
  replacement: string,
  caseSensitive: boolean
): { value: string; count: number } {
  const hits = findAllInString(haystack, needle, caseSensitive)
  if (hits.length === 0) return { value: haystack, count: 0 }

  let out = ''
  let lastEnd = 0
  for (const hit of hits) {
    out += haystack.slice(lastEnd, hit.start) + replacement
    lastEnd = hit.end
  }
  out += haystack.slice(lastEnd)
  return { value: out, count: hits.length }
}

/**
 * Single-pass literal replace across all searchable blocks (never loops infinitely even
 * when replacement contains the search query).
 */
export function replaceAllMatches(
  blocks: readonly DocumentBlock[],
  query: string,
  replacement: string,
  options: FindOptions = {}
): { blocks: DocumentBlock[]; count: number } {
  if (!query) {
    return { blocks: blocks as DocumentBlock[], count: 0 }
  }
  const caseSensitive = Boolean(options.caseSensitive)
  let total = 0
  let changed = false

  const nextBlocks = blocks.map((block) => {
    if (SKIPPED_BLOCK_TYPES.has(block.type)) return block
    let nextCalloutTitle = block.calloutTitle
    let nextContent = block.content
    let blockChanged = false

    if (block.type === 'callout' && typeof block.calloutTitle === 'string' && block.calloutTitle) {
      const res = replaceAllInString(block.calloutTitle, query, replacement, caseSensitive)
      if (res.count > 0) {
        nextCalloutTitle = res.value
        total += res.count
        blockChanged = true
      }
    }

    if (typeof block.content === 'string' && block.content.length > 0) {
      const res = replaceAllInString(block.content, query, replacement, caseSensitive)
      if (res.count > 0) {
        nextContent = res.value
        total += res.count
        blockChanged = true
      }
    }

    if (!blockChanged) return block
    changed = true
    return {
      ...block,
      content: nextContent,
      ...(nextCalloutTitle !== undefined ? { calloutTitle: nextCalloutTitle } : {})
    }
  })

  return {
    blocks: changed ? nextBlocks : (blocks as DocumentBlock[]),
    count: total
  }
}
