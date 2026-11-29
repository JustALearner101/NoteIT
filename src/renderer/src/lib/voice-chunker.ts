/**
 * Strips Markdown formatting and fenced code blocks so TTS reads natural prose aloud
 * rather than spelling out backticks, URLs, or syntax punctuation.
 */
export function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~>|]+/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const ABBREVIATIONS = /(?:^|\s)(?:e\.g|i\.e|vs|dr|mr|mrs|ms|prof|etc|fig|no|v\d+)\.$/i

/**
 * Stateful streaming sentence chunker for low-latency TTS.
 * Accumulates streamed markdown deltas and emits clean spoken sentences at
 * natural boundaries (. ! ? \n) while avoiding false splits on decimals or abbreviations.
 */
export function createSentenceChunker(minChunkChars = 24): {
  push: (delta: string) => string[]
  flush: () => string | null
  reset: () => void
} {
  let buffer = ''
  let inCodeFence = false

  const tryExtract = (): string[] => {
    const emitted: string[] = []

    while (buffer.length > 0) {
      // Skip fenced code blocks cleanly during streaming
      const fenceIdx = buffer.indexOf('```')
      if (inCodeFence) {
        if (fenceIdx === -1) {
          buffer = ''
          break
        }
        buffer = buffer.slice(fenceIdx + 3)
        inCodeFence = false
        continue
      }
      if (fenceIdx !== -1) {
        const before = stripMarkdownForSpeech(buffer.slice(0, fenceIdx))
        if (before) emitted.push(before)
        buffer = buffer.slice(fenceIdx + 3)
        inCodeFence = true
        continue
      }

      // Look for a natural sentence boundary
      let splitAt = -1
      for (let i = 0; i < buffer.length; i++) {
        const ch = buffer[i]
        const next = buffer[i + 1]
        if (ch === '\n' && buffer.slice(0, i).trim().length >= minChunkChars) {
          splitAt = i + 1
          break
        }
        if ((ch === '.' || ch === '!' || ch === '?') && (next === undefined || /\s/.test(next))) {
          const prev = buffer[i - 1]
          const after = buffer[i + 1]
          // Avoid splitting decimal numbers like 3.14 or version strings
          if (ch === '.' && prev && /\d/.test(prev) && after && /\d/.test(after)) {
            continue
          }
          const candidate = buffer.slice(0, i + 1).trim()
          if (ABBREVIATIONS.test(candidate)) continue
          if (candidate.length >= minChunkChars) {
            splitAt = i + 1
            break
          }
        }
      }

      if (splitAt === -1) break

      const clean = stripMarkdownForSpeech(buffer.slice(0, splitAt))
      buffer = buffer.slice(splitAt)
      if (clean) emitted.push(clean)
    }

    return emitted
  }

  return {
    push(delta: string): string[] {
      if (!delta) return []
      buffer += delta
      return tryExtract()
    },
    flush(): string | null {
      if (inCodeFence) {
        buffer = ''
        inCodeFence = false
        return null
      }
      const clean = stripMarkdownForSpeech(buffer)
      buffer = ''
      return clean || null
    },
    reset(): void {
      buffer = ''
      inCodeFence = false
    }
  }
}
