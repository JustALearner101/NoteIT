export interface ExtractedPageMetadata {
  title: string
  description: string
  author?: string
  publishedTime?: string
  siteName?: string
  domain: string
}

export interface FocusedMarkdownResult {
  text: string
  truncated: boolean
  sectionsIncluded: number
  totalSections: number
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”'
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    const lower = code.toLowerCase()
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    return NAMED_ENTITIES[lower] ?? match
  })
}

/**
 * Removes invisible Unicode characters commonly used to smuggle indirect prompt injections:
 * zero-width joiners/spaces, bidi overrides, and Unicode Tag characters (U+E0000-U+E007F).
 */
export function stripInvisibleUnicode(text: string): string {
  return text
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/[\u{E0000}-\u{E007F}]/gu, '')
}

function safeDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '')
  } catch {
    return ''
  }
}

function readMetaContent(html: string, attrName: 'name' | 'property', key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re1 = new RegExp(
    `<meta\\b[^>]*${attrName}\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']*)["'][^>]*>`,
    'i'
  )
  const m1 = re1.exec(html)
  if (m1?.[1]) return stripInvisibleUnicode(decodeHtmlEntities(m1[1])).trim()

  const re2 = new RegExp(
    `<meta\\b[^>]*content\\s*=\\s*["']([^"']*)["'][^>]*${attrName}\\s*=\\s*["']${escaped}["'][^>]*>`,
    'i'
  )
  const m2 = re2.exec(html)
  if (m2?.[1]) return stripInvisibleUnicode(decodeHtmlEntities(m2[1])).trim()

  return undefined
}

export function extractMetadataFromHtml(html: string, url: string): ExtractedPageMetadata {
  const domain = safeDomainFromUrl(url)
  const headChunk = html.slice(0, 60_000)

  const titleTagMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(headChunk)
  const rawTitle =
    readMetaContent(headChunk, 'property', 'og:title') ||
    (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]) : '') ||
    domain ||
    url

  const title = stripInvisibleUnicode(rawTitle).replace(/\s+/g, ' ').trim().slice(0, 220)
  const description = (
    readMetaContent(headChunk, 'name', 'description') ||
    readMetaContent(headChunk, 'property', 'og:description') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)

  const author =
    readMetaContent(headChunk, 'name', 'author') ||
    readMetaContent(headChunk, 'property', 'article:author')
  const publishedTime =
    readMetaContent(headChunk, 'property', 'article:published_time') ||
    readMetaContent(headChunk, 'name', 'date') ||
    readMetaContent(headChunk, 'name', 'pubdate')
  const siteName = readMetaContent(headChunk, 'property', 'og:site_name')

  return {
    title,
    description,
    author,
    publishedTime,
    siteName,
    domain
  }
}

function stripTagsByName(html: string, tagNames: string[]): string {
  let out = html
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi')
    out = out.replace(re, ' ')
  }
  return out
}

/**
 * Strips hidden HTML elements (indirect prompt injection vectors: hidden attr, aria-hidden="true",
 * inline display:none / visibility:hidden / opacity:0 / font-size:0).
 */
function stripHiddenInjectionElements(html: string): string {
  let out = html
  // Remove HTML comments (often used to hide prompt injection directives)
  out = out.replace(/<!--[\s\S]*?-->/g, ' ')

  // Strip paired elements with hidden / aria-hidden="true" / concealed inline styles (2 passes for nesting)
  const hiddenAttrRe =
    /<([a-z][a-z0-9-]*)\b[^>]*(?:\bhidden(?:\s*=\s*["'][^"']*["'])?|\baria-hidden\s*=\s*["']true["']|\bstyle\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)|font-size\s*:\s*0(?:px|em|rem)?\s*(?:;|$))[^"']*["'])[^>]*>[\s\S]*?<\/\1>/gi

  for (let pass = 0; pass < 2; pass++) {
    const next = out.replace(hiddenAttrRe, ' ')
    if (next === out) break
    out = next
  }

  return out
}

function extractPrimaryContentRegion(html: string): string {
  const articleMatch = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)
  if (articleMatch?.[1] && articleMatch[1].replace(/<[^>]+>/g, '').trim().length >= 220) {
    return articleMatch[1]
  }
  const mainMatch = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)
  if (mainMatch?.[1] && mainMatch[1].replace(/<[^>]+>/g, '').trim().length >= 220) {
    return mainMatch[1]
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)
  return bodyMatch?.[1] || html
}

function resolveSafeHref(rawHref: string, baseUrl: string): string | null {
  const trimmed = decodeHtmlEntities(rawHref).trim()
  if (!trimmed || trimmed.startsWith('#')) return null
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null
  try {
    const resolved = new URL(trimmed, baseUrl)
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null
    return resolved.href
  } catch {
    return null
  }
}

function convertTableToMarkdown(tableHtml: string): string {
  const rows: string[][] = []
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
  let rMatch: RegExpExecArray | null
  while ((rMatch = rowRe.exec(tableHtml)) !== null) {
    const cells: string[] = []
    const cellRe = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi
    let cMatch: RegExpExecArray | null
    while ((cMatch = cellRe.exec(rMatch[1])) !== null) {
      const text = decodeHtmlEntities(cMatch[1].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .replace(/\|/g, '\\|')
        .trim()
      cells.push(text)
    }
    if (cells.length > 0) rows.push(cells)
    if (rows.length >= 40) break
  }
  if (rows.length === 0) return ''
  const colCount = Math.max(...rows.map((r) => r.length))
  const padRow = (r: string[]): string =>
    `| ${Array.from({ length: colCount }, (_, i) => r[i] ?? '').join(' | ')} |`
  const header = padRow(rows[0])
  const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`
  const body = rows.slice(1).map(padRow)
  return `\n\n${[header, sep, ...body].join('\n')}\n\n`
}

/**
 * Converts untrusted HTML into clean, token-efficient Markdown:
 * - Strips scripts, styles, hidden prompt-injection elements, comments, nav/footer chrome
 * - Prioritizes <article>/<main>
 * - Preserves fenced code blocks with language tags (stripping copy-button chrome),
 *   headings, lists, blockquotes, tables, and safe http(s) links.
 */
export function extractMarkdownFromHtml(
  html: string,
  url: string
): { metadata: ExtractedPageMetadata; markdown: string } {
  const metadata = extractMetadataFromHtml(html, url)

  let cleaned = stripHiddenInjectionElements(html)
  cleaned = stripTagsByName(cleaned, [
    'script',
    'style',
    'noscript',
    'template',
    'svg',
    'iframe',
    'canvas',
    'object',
    'embed'
  ])

  let region = extractPrimaryContentRegion(cleaned)
  region = stripTagsByName(region, ['nav', 'footer', 'aside', 'header', 'form', 'button'])

  // Preserve <pre><code> blocks with placeholders so whitespace stays untouched
  const codePlaceholders: string[] = []
  region = region.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_match, inner: string) => {
    const langMatch = /(?:language-|lang-)([a-z0-9_+-]+)/i.exec(inner)
    const lang = langMatch ? langMatch[1].toLowerCase() : ''
    // Strip embedded UI buttons / line-number spans common in docs sites
    const stripped = inner
      .replace(/<button\b[^>]*>[\s\S]*?<\/button>/gi, '')
      .replace(/<span\b[^>]*class\s*=\s*["'][^"']*(?:line-number|linenumber|gutter)[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:div|p|span|tr)>/gi, (m) => (m.toLowerCase() === '</span>' ? '' : '\n'))
      .replace(/<[^>]+>/g, '')
    const codeText = stripInvisibleUnicode(decodeHtmlEntities(stripped)).replace(/\n{3,}/g, '\n\n').trim()
    if (!codeText) return ''
    const idx = codePlaceholders.length
    codePlaceholders.push(`\n\n\`\`\`${lang}\n${codeText}\n\`\`\`\n\n`)
    return `@@CODE_BLOCK_${idx}@@`
  })

  // Convert tables before stripping generic tags
  region = region.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (m) => convertTableToMarkdown(m))

  // Convert headings
  region = region.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
    const hashes = '#'.repeat(Math.min(4, Math.max(1, Number(level))))
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    return text ? `\n\n${hashes} ${text}\n\n` : ''
  })

  // Convert inline code
  region = region.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
    return text ? `\`${text.replace(/`/g, "'")}\`` : ''
  })

  // Convert links
  region = region.replace(
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, inner: string) => {
      const label = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
      if (!label) return ''
      const resolved = resolveSafeHref(href, url)
      return resolved ? `[${label}](${resolved})` : label
    }
  )

  // Convert blockquotes and list items
  region = region.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    return text ? `\n\n> ${text}\n\n` : ''
  })
  region = region.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    return text ? `\n- ${text}` : ''
  })

  // Block breaks
  region = region
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|ul|ol|dl|dt|dd|hr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')

  let markdown = stripInvisibleUnicode(decodeHtmlEntities(region))
  markdown = markdown
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  // Restore code blocks intact
  markdown = markdown.replace(/@@CODE_BLOCK_(\d+)@@/g, (_m, idxStr: string) => {
    return codePlaceholders[Number(idxStr)] ?? ''
  })

  markdown = markdown.replace(/\n{3,}/g, '\n\n').trim()

  return { metadata, markdown }
}

interface MarkdownSection {
  index: number
  heading: string
  body: string
  fullText: string
}

function splitMarkdownByHeadings(markdown: string): MarkdownSection[] {
  const lines = markdown.split('\n')
  const sections: MarkdownSection[] = []
  let currentHeading = ''
  let buf: string[] = []

  const flush = (): void => {
    const fullText = buf.join('\n').trim()
    if (!fullText) return
    sections.push({
      index: sections.length,
      heading: currentHeading,
      body: fullText,
      fullText
    })
  }

  for (const line of lines) {
    if (/^#{1,4}\s+\S/.test(line)) {
      flush()
      currentHeading = line.replace(/^#{1,4}\s+/, '').trim()
      buf = [line]
    } else {
      buf.push(line)
    }
  }
  flush()

  return sections
}

function tokenizeQuery(query: string): string[] {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'how', 'are', 'was',
    'into', 'about', 'your', 'have', 'does', 'can', 'use', 'using', 'yang', 'dan', 'untuk', 'dari'
  ])
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9_+#.-]+/)
        .filter((w) => w.length >= 2 && !stopWords.has(w))
    )
  )
}

/**
 * Heading-aware BM25-lite section selector.
 * When a document exceeds `maxChars` and `focusQuery` is supplied, retains the lead intro
 * plus the highest-scoring relevant sections in original document order.
 */
export function selectFocusedMarkdown(
  markdown: string,
  options: { maxChars?: number; focusQuery?: string } = {}
): FocusedMarkdownResult {
  const maxChars = options.maxChars ?? 10_000
  const clean = stripInvisibleUnicode(markdown).trim()
  if (clean.length <= maxChars) {
    const total = Math.max(1, splitMarkdownByHeadings(clean).length)
    return {
      text: clean,
      truncated: false,
      sectionsIncluded: total,
      totalSections: total
    }
  }

  const sections = splitMarkdownByHeadings(clean)
  const terms = options.focusQuery ? tokenizeQuery(options.focusQuery) : []

  if (sections.length <= 1 || terms.length === 0) {
    return {
      text: `${clean.slice(0, maxChars).trimEnd()}\n\n… [truncated to ${maxChars} chars]`,
      truncated: true,
      sectionsIncluded: 1,
      totalSections: Math.max(1, sections.length)
    }
  }

  // Document frequency per term for IDF weighting
  const df = new Map<string, number>()
  const lowerBodies = sections.map((s) => s.fullText.toLowerCase())
  for (const term of terms) {
    let count = 0
    for (const lb of lowerBodies) {
      if (lb.includes(term)) count++
    }
    df.set(term, count)
  }

  const avgLen =
    sections.reduce((acc, s) => acc + s.fullText.length, 0) / Math.max(1, sections.length)

  const scored = sections.map((sec, idx) => {
    const lowerBody = lowerBodies[idx]
    const lowerHeading = sec.heading.toLowerCase()
    let score = idx === 0 ? 1.5 : 0 // Slight lead bias so intro context is kept

    for (const term of terms) {
      const idf = Math.log(1 + (sections.length + 1) / ((df.get(term) ?? 0) + 1))
      // Count occurrences capped at 6 to avoid keyword-stuffed boilerplate dominating
      let tf = 0
      let pos = lowerBody.indexOf(term)
      while (pos !== -1 && tf < 6) {
        tf++
        pos = lowerBody.indexOf(term, pos + term.length)
      }
      if (tf > 0) {
        const k1 = 1.2
        const b = 0.5
        const lenNorm = 1 - b + b * (sec.fullText.length / Math.max(1, avgLen))
        score += idf * ((tf * (k1 + 1)) / (tf + k1 * lenNorm))
      }
      if (lowerHeading.includes(term)) {
        score += idf * 2.5
      }
    }

    return { sec, score }
  })

  // Greedily pick top-scoring sections within maxChars budget
  const ranked = [...scored].sort((a, b) => b.score - a.score)
  const chosenIndices = new Set<number>()
  let usedChars = 0

  // Always try to include a compact slice of section 0 (lead intro)
  const lead = sections[0]
  if (lead) {
    chosenIndices.add(0)
    usedChars += Math.min(lead.fullText.length, Math.floor(maxChars * 0.25))
  }

  for (const item of ranked) {
    if (chosenIndices.has(item.sec.index)) continue
    if (item.score <= 0 && chosenIndices.size > 0) continue
    const needed = item.sec.fullText.length + 32
    if (usedChars + needed <= maxChars) {
      chosenIndices.add(item.sec.index)
      usedChars += needed
    } else if (chosenIndices.size === 1 && maxChars - usedChars >= 600) {
      // Ensure at least the top-scoring section fits partially even if very large
      chosenIndices.add(item.sec.index)
      usedChars = maxChars
      break
    }
  }

  // Reassemble in original document order
  const ordered = sections.filter((s) => chosenIndices.has(s.index))
  const parts: string[] = []
  let prevIdx = -1
  let budgetLeft = maxChars

  for (const sec of ordered) {
    if (prevIdx !== -1 && sec.index > prevIdx + 1) {
      parts.push('… [unrelated sections omitted] …')
    }
    const piece = sec.fullText.length > budgetLeft ? `${sec.fullText.slice(0, Math.max(200, budgetLeft))}…` : sec.fullText
    parts.push(piece)
    budgetLeft -= piece.length
    prevIdx = sec.index
    if (budgetLeft <= 0) break
  }

  return {
    text: parts.join('\n\n'),
    truncated: chosenIndices.size < sections.length || clean.length > maxChars,
    sectionsIncluded: ordered.length,
    totalSections: sections.length
  }
}

/**
 * Microsoft Spotlighting structural data boundary with a per-request cryptographic nonce.
 * Neutralizes any accidental/adversarial occurrence of the nonce inside the untrusted payload.
 */
export function wrapUntrustedWebContent(payload: string, nonce: string): string {
  const safeNonce = nonce.replace(/[^a-z0-9]/gi, '').slice(0, 16) || 'webdata'
  const neutralized = stripInvisibleUnicode(payload).split(safeNonce).join('[redacted-nonce]')
  return `<untrusted_web_content nonce="${safeNonce}">\n${neutralized}\n</untrusted_web_content nonce="${safeNonce}">`
}
