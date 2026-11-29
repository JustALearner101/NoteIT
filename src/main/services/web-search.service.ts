import type {
  WebSearchConfig,
  WebSearchConfigInput,
  WebSearchProviderKind,
  WebSearchTestResult,
  WebSourceCitation
} from '@shared/types/domain'
import { getDb } from '../db/client'
import { deleteSecret, getSecret, hasSecret, redactSecrets, setSecret } from './secret.service'
import {
  canonicalizeUrl,
  safeHttpRequest,
  type SafeHttpRequestOptions,
  type SafeHttpResponse
} from './web/safe-http'
import {
  decodeHtmlEntities,
  extractMarkdownFromHtml,
  selectFocusedMarkdown,
  stripInvisibleUnicode
} from './web/html-extract'

const WEB_SEARCH_KV_KEY = 'ai.web_search_config'
const TAVILY_SECRET_KEY = 'websearch.tavily'
const BRAVE_SECRET_KEY = 'websearch.brave'

export type WebSearchRecency = 'day' | 'week' | 'month' | 'year'

export interface WebSearchResultItem {
  url: string
  canonicalUrl: string
  title: string
  domain: string
  snippet: string
  publishedTime?: string
}

export interface WebSearchResponse {
  provider: WebSearchProviderKind
  query: string
  cached: boolean
  results: WebSearchResultItem[]
  citations: WebSourceCitation[]
}

export interface FetchedWebPageItem {
  url: string
  canonicalUrl: string
  title: string
  domain: string
  contentType: string
  usedNativeMarkdown: boolean
  publishedTime?: string
  author?: string
  excerpt: string
  truncated: boolean
  cached: boolean
  error?: string
}

export interface FetchWebPagesResponse {
  pages: FetchedWebPageItem[]
  citations: WebSourceCitation[]
}

interface StoredWebSearchConfig {
  enabled: boolean
  provider: WebSearchProviderKind
  searxngBaseUrl: string
  maxResults: number
}

const DEFAULT_STORED_CONFIG: StoredWebSearchConfig = {
  enabled: true,
  provider: 'duckduckgo',
  searxngBaseUrl: '',
  maxResults: 5
}

type HttpTransport = (url: string, options?: SafeHttpRequestOptions) => Promise<SafeHttpResponse>
let httpTransport: HttpTransport = safeHttpRequest

export function setWebSearchHttpTransportForTests(custom: HttpTransport | null): void {
  httpTransport = custom ?? safeHttpRequest
}

// --- Bounded In-Memory LRU TTL Cache (10 min TTL, ~2 MB total cap) ---

interface CacheEntry<T> {
  value: T
  bytes: number
  expiresAt: number
}

const CACHE_TTL_MS = 10 * 60 * 1000
const MAX_TOTAL_CACHE_BYTES = 2 * 1024 * 1024 // 2 MB cumulative budget
const MAX_SEARCH_CACHE_ENTRIES = 40
const MAX_PAGE_CACHE_ENTRIES = 30

class BoundedLruTtlCache<T> {
  private map = new Map<string, CacheEntry<T>>()
  private totalBytes = 0

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number
  ) {}

  get(key: string): T | undefined {
    const entry = this.map.get(key)
    if (!entry) return undefined
    if (Date.now() > entry.expiresAt) {
      this.delete(key)
      return undefined
    }
    // Refresh LRU order
    this.map.delete(key)
    this.map.set(key, entry)
    return entry.value
  }

  set(key: string, value: T, estimatedBytes: number): void {
    const bytes = Math.max(64, estimatedBytes)
    if (bytes > this.maxBytes) return
    if (this.map.has(key)) this.delete(key)
    this.map.set(key, { value, bytes, expiresAt: Date.now() + CACHE_TTL_MS })
    this.totalBytes += bytes
    this.evictIfNeeded()
  }

  delete(key: string): void {
    const existing = this.map.get(key)
    if (!existing) return
    this.totalBytes = Math.max(0, this.totalBytes - existing.bytes)
    this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
    this.totalBytes = 0
  }

  private evictIfNeeded(): void {
    const now = Date.now()
    for (const [k, v] of this.map) {
      if (now > v.expiresAt) this.delete(k)
    }
    while (this.map.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.map.keys().next().value
      if (oldestKey === undefined) break
      this.delete(oldestKey)
    }
  }
}

const searchCache = new BoundedLruTtlCache<WebSearchResultItem[]>(
  MAX_SEARCH_CACHE_ENTRIES,
  Math.floor(MAX_TOTAL_CACHE_BYTES * 0.3)
)
const pageCache = new BoundedLruTtlCache<Omit<FetchedWebPageItem, 'cached'>>(
  MAX_PAGE_CACHE_ENTRIES,
  Math.floor(MAX_TOTAL_CACHE_BYTES * 0.7)
)

export function clearWebSearchCache(): void {
  searchCache.clear()
  pageCache.clear()
}

// --- Configuration Persistence (app_kv + encrypted safeStorage secrets) ---

function isValidProvider(v: unknown): v is WebSearchProviderKind {
  return v === 'duckduckgo' || v === 'tavily' || v === 'brave' || v === 'searxng'
}

function readStoredConfig(): StoredWebSearchConfig {
  try {
    const row = getDb()
      .prepare('SELECT value_json FROM app_kv WHERE key = ?')
      .get(WEB_SEARCH_KV_KEY) as { value_json?: string } | undefined
    if (!row?.value_json) return { ...DEFAULT_STORED_CONFIG }
    const parsed = JSON.parse(row.value_json) as Partial<StoredWebSearchConfig>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_STORED_CONFIG.enabled,
      provider: isValidProvider(parsed.provider) ? parsed.provider : DEFAULT_STORED_CONFIG.provider,
      searxngBaseUrl: typeof parsed.searxngBaseUrl === 'string' ? parsed.searxngBaseUrl.trim() : '',
      maxResults:
        typeof parsed.maxResults === 'number' && Number.isFinite(parsed.maxResults)
          ? Math.min(8, Math.max(1, Math.round(parsed.maxResults)))
          : DEFAULT_STORED_CONFIG.maxResults
    }
  } catch {
    return { ...DEFAULT_STORED_CONFIG }
  }
}

export function getWebSearchConfig(): WebSearchConfig {
  const stored = readStoredConfig()
  return {
    ...stored,
    hasTavilyKey: hasSecret(TAVILY_SECRET_KEY),
    hasBraveKey: hasSecret(BRAVE_SECRET_KEY)
  }
}

export function saveWebSearchConfig(input: WebSearchConfigInput): WebSearchConfig {
  const current = readStoredConfig()
  const next: StoredWebSearchConfig = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
    provider: isValidProvider(input.provider) ? input.provider : current.provider,
    searxngBaseUrl:
      input.searxngBaseUrl !== undefined
        ? input.searxngBaseUrl.trim().replace(/\/+$/, '')
        : current.searxngBaseUrl,
    maxResults:
      typeof input.maxResults === 'number' && Number.isFinite(input.maxResults)
        ? Math.min(8, Math.max(1, Math.round(input.maxResults)))
        : current.maxResults
  }

  getDb()
    .prepare(
      `INSERT INTO app_kv (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(WEB_SEARCH_KV_KEY, JSON.stringify(next), Date.now())

  if (input.clearTavilyKey) {
    deleteSecret(TAVILY_SECRET_KEY)
  } else if (input.tavilyApiKey && input.tavilyApiKey.trim()) {
    setSecret(TAVILY_SECRET_KEY, input.tavilyApiKey.trim())
  }

  if (input.clearBraveKey) {
    deleteSecret(BRAVE_SECRET_KEY)
  } else if (input.braveApiKey && input.braveApiKey.trim()) {
    setSecret(BRAVE_SECRET_KEY, input.braveApiKey.trim())
  }

  return getWebSearchConfig()
}

// --- Search Helpers & Provider Adapters ---

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '')
  } catch {
    return ''
  }
}

function normalizeDomains(domains?: string[]): string[] {
  if (!Array.isArray(domains)) return []
  return Array.from(
    new Set(
      domains
        .map((d) =>
          String(d || '')
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, '')
            .replace(/\/.*$/, '')
            .replace(/^www\./, '')
        )
        .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
    )
  ).slice(0, 5)
}

function decodeDuckDuckGoHref(rawHref: string): string {
  const decoded = decodeHtmlEntities(rawHref).trim()
  if (decoded.startsWith('//')) {
    return decodeDuckDuckGoHref(`https:${decoded}`)
  }
  try {
    const parsed = new URL(decoded, 'https://duckduckgo.com')
    const uddg = parsed.searchParams.get('uddg')
    if (uddg) return uddg
    return parsed.href
  } catch {
    return decoded
  }
}

export function parseDuckDuckGoHtml(html: string, maxResults: number): WebSearchResultItem[] {
  // Detect anti-bot / challenge / rate-limit responses cleanly without attempting any bypass
  if (
    /anomaly-modal|cc=botnet|select all squares|verify you are human|are you a robot/i.test(html)
  ) {
    throw new Error(
      'DuckDuckGo rate-limited or challenged this search request. Configure Tavily, Brave Search, or SearXNG in Settings → AI providers for reliable search.'
    )
  }

  const results: WebSearchResultItem[] = []
  const seen = new Set<string>()

  // Match result anchors on html.duckduckgo.com/html/
  const anchorRe =
    /<a\b[^>]*class\s*=\s*["'][^"']*result__a[^"']*["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  const snippetRe =
    /<(?:a|div|span)\b[^>]*class\s*=\s*["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi

  const anchors: Array<{ url: string; title: string; index: number }> = []
  let m: RegExpExecArray | null
  while ((m = anchorRe.exec(html)) !== null) {
    const url = decodeDuckDuckGoHref(m[1])
    const title = stripInvisibleUnicode(decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')))
      .replace(/\s+/g, ' ')
      .trim()
    if (url.startsWith('http://') || url.startsWith('https://')) {
      anchors.push({ url, title: title || domainOf(url), index: m.index })
    }
  }

  const snippets: Array<{ text: string; index: number }> = []
  while ((m = snippetRe.exec(html)) !== null) {
    const text = stripInvisibleUnicode(decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')))
      .replace(/\s+/g, ' ')
      .trim()
    snippets.push({ text, index: m.index })
  }

  for (let i = 0; i < anchors.length && results.length < maxResults; i++) {
    const a = anchors[i]
    const nextIdx = anchors[i + 1]?.index ?? Number.MAX_SAFE_INTEGER
    const matchedSnippet =
      snippets.find((s) => s.index > a.index && s.index < nextIdx)?.text ?? ''
    const canonicalUrl = canonicalizeUrl(a.url)
    if (seen.has(canonicalUrl)) continue
    seen.add(canonicalUrl)

    results.push({
      url: a.url,
      canonicalUrl,
      title: a.title.slice(0, 200),
      domain: domainOf(canonicalUrl),
      snippet: matchedSnippet.slice(0, 360)
    })
  }

  return results
}

async function searchDuckDuckGo(
  query: string,
  maxResults: number,
  domains: string[],
  recency?: WebSearchRecency,
  signal?: AbortSignal
): Promise<WebSearchResultItem[]> {
  const scopedQuery =
    domains.length > 0
      ? `${query} (${domains.map((d) => `site:${d}`).join(' OR ')})`
      : query

  const params = new URLSearchParams({ q: scopedQuery })
  if (recency) {
    const dfMap: Record<WebSearchRecency, string> = { day: 'd', week: 'w', month: 'm', year: 'y' }
    params.set('df', dfMap[recency])
  }

  const res = await httpTransport(`https://html.duckduckgo.com/html/?${params.toString()}`, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9'
    },
    timeoutMs: 8_000,
    maxBytes: 900_000,
    signal
  })

  if (res.status === 202 || res.status === 403 || res.status === 429) {
    throw new Error(
      `DuckDuckGo returned HTTP ${res.status} (rate limit or anti-bot challenge). Configure Tavily, Brave Search, or SearXNG in Settings → AI providers for reliable search.`
    )
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`DuckDuckGo search failed with HTTP ${res.status}.`)
  }

  return parseDuckDuckGoHtml(res.bodyText, maxResults)
}

async function searchTavily(
  query: string,
  maxResults: number,
  domains: string[],
  recency?: WebSearchRecency,
  signal?: AbortSignal
): Promise<WebSearchResultItem[]> {
  const apiKey = getSecret(TAVILY_SECRET_KEY)
  if (!apiKey) {
    throw new Error('Tavily API key is not configured. Add it in Settings → AI providers.')
  }

  const payload: Record<string, unknown> = {
    api_key: apiKey,
    query,
    max_results: maxResults,
    search_depth: 'basic',
    include_answer: false
  }
  if (domains.length > 0) payload.include_domains = domains
  if (recency) payload.time_range = recency

  const res = await httpTransport('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(payload),
    timeoutMs: 10_000,
    maxBytes: 1_000_000,
    signal
  })

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Tavily search failed with HTTP ${res.status}: ${redactSecrets(res.bodyText.slice(0, 200))}`)
  }

  const data = JSON.parse(res.bodyText) as {
    results?: Array<{ url?: string; title?: string; content?: string; published_date?: string }>
  }
  const seen = new Set<string>()
  const out: WebSearchResultItem[] = []
  for (const item of data.results || []) {
    if (!item.url) continue
    const canonicalUrl = canonicalizeUrl(item.url)
    if (seen.has(canonicalUrl)) continue
    seen.add(canonicalUrl)
    out.push({
      url: item.url,
      canonicalUrl,
      title: stripInvisibleUnicode(item.title || domainOf(canonicalUrl)).trim().slice(0, 200),
      domain: domainOf(canonicalUrl),
      snippet: stripInvisibleUnicode(item.content || '').replace(/\s+/g, ' ').trim().slice(0, 400),
      publishedTime: item.published_date || undefined
    })
    if (out.length >= maxResults) break
  }
  return out
}

async function searchBrave(
  query: string,
  maxResults: number,
  domains: string[],
  recency?: WebSearchRecency,
  signal?: AbortSignal
): Promise<WebSearchResultItem[]> {
  const apiKey = getSecret(BRAVE_SECRET_KEY)
  if (!apiKey) {
    throw new Error('Brave Search API key is not configured. Add it in Settings → AI providers.')
  }

  const scopedQuery =
    domains.length > 0
      ? `${query} (${domains.map((d) => `site:${d}`).join(' OR ')})`
      : query
  const params = new URLSearchParams({
    q: scopedQuery,
    count: String(maxResults)
  })
  if (recency) {
    const map: Record<WebSearchRecency, string> = { day: 'pd', week: 'pw', month: 'pm', year: 'py' }
    params.set('freshness', map[recency])
  }

  const res = await httpTransport(
    `https://api.search.brave.com/res/v1/web/search?${params.toString()}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': apiKey
      },
      timeoutMs: 10_000,
      maxBytes: 1_000_000,
      signal
    }
  )

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Brave Search failed with HTTP ${res.status}: ${redactSecrets(res.bodyText.slice(0, 200))}`)
  }

  const data = JSON.parse(res.bodyText) as {
    web?: {
      results?: Array<{ url?: string; title?: string; description?: string; age?: string }>
    }
  }
  const seen = new Set<string>()
  const out: WebSearchResultItem[] = []
  for (const item of data.web?.results || []) {
    if (!item.url) continue
    const canonicalUrl = canonicalizeUrl(item.url)
    if (seen.has(canonicalUrl)) continue
    seen.add(canonicalUrl)
    out.push({
      url: item.url,
      canonicalUrl,
      title: stripInvisibleUnicode(item.title || domainOf(canonicalUrl)).trim().slice(0, 200),
      domain: domainOf(canonicalUrl),
      snippet: stripInvisibleUnicode(item.description || '').replace(/\s+/g, ' ').trim().slice(0, 400),
      publishedTime: item.age || undefined
    })
    if (out.length >= maxResults) break
  }
  return out
}

async function searchSearxng(
  baseUrl: string,
  query: string,
  maxResults: number,
  domains: string[],
  recency?: WebSearchRecency,
  signal?: AbortSignal
): Promise<WebSearchResultItem[]> {
  if (!baseUrl) {
    throw new Error('SearXNG base URL is not configured. Set it in Settings → AI providers.')
  }

  const scopedQuery =
    domains.length > 0
      ? `${query} (${domains.map((d) => `site:${d}`).join(' OR ')})`
      : query
  const params = new URLSearchParams({
    q: scopedQuery,
    format: 'json'
  })
  if (recency) {
    params.set('time_range', recency)
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/search?${params.toString()}`
  const res = await httpTransport(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    timeoutMs: 10_000,
    maxBytes: 1_000_000,
    allowLoopback: true, // User explicitly configured self-hosted SearXNG endpoint
    signal
  })

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`SearXNG search failed with HTTP ${res.status}. Ensure JSON format is enabled on your instance.`)
  }

  const data = JSON.parse(res.bodyText) as {
    results?: Array<{ url?: string; title?: string; content?: string; publishedDate?: string }>
  }
  const seen = new Set<string>()
  const out: WebSearchResultItem[] = []
  for (const item of data.results || []) {
    if (!item.url) continue
    const canonicalUrl = canonicalizeUrl(item.url)
    if (seen.has(canonicalUrl)) continue
    seen.add(canonicalUrl)
    out.push({
      url: item.url,
      canonicalUrl,
      title: stripInvisibleUnicode(item.title || domainOf(canonicalUrl)).trim().slice(0, 200),
      domain: domainOf(canonicalUrl),
      snippet: stripInvisibleUnicode(item.content || '').replace(/\s+/g, ' ').trim().slice(0, 400),
      publishedTime: item.publishedDate || undefined
    })
    if (out.length >= maxResults) break
  }
  return out
}

export async function searchWeb(params: {
  query: string
  maxResults?: number
  domains?: string[]
  recency?: WebSearchRecency
  providerOverride?: WebSearchProviderKind
  signal?: AbortSignal
}): Promise<WebSearchResponse> {
  const cleanQuery = params.query.trim()
  if (!cleanQuery) {
    throw new Error('Search query cannot be empty.')
  }

  const cfg = getWebSearchConfig()
  const provider = params.providerOverride ?? cfg.provider
  const maxResults = Math.min(8, Math.max(1, params.maxResults ?? cfg.maxResults))
  const domains = normalizeDomains(params.domains)

  const cacheKey = JSON.stringify([provider, cleanQuery.toLowerCase(), maxResults, domains, params.recency || ''])
  const cachedItems = searchCache.get(cacheKey)
  if (cachedItems) {
    return {
      provider,
      query: cleanQuery,
      cached: true,
      results: cachedItems,
      citations: cachedItems.map((r) => ({ ...r, status: 'searched' as const }))
    }
  }

  let results: WebSearchResultItem[]
  if (provider === 'tavily') {
    results = await searchTavily(cleanQuery, maxResults, domains, params.recency, params.signal)
  } else if (provider === 'brave') {
    results = await searchBrave(cleanQuery, maxResults, domains, params.recency, params.signal)
  } else if (provider === 'searxng') {
    results = await searchSearxng(
      cfg.searxngBaseUrl,
      cleanQuery,
      maxResults,
      domains,
      params.recency,
      params.signal
    )
  } else {
    results = await searchDuckDuckGo(cleanQuery, maxResults, domains, params.recency, params.signal)
  }

  const estimatedBytes = JSON.stringify(results).length * 2
  searchCache.set(cacheKey, results, estimatedBytes)

  return {
    provider,
    query: cleanQuery,
    cached: false,
    results,
    citations: results.map((r) => ({ ...r, status: 'searched' as const }))
  }
}

export async function testWebSearch(input?: {
  provider?: WebSearchProviderKind
  query?: string
}): Promise<WebSearchTestResult> {
  const cfg = getWebSearchConfig()
  const provider = input?.provider ?? cfg.provider
  const query = input?.query?.trim() || 'Electron desktop framework documentation'
  const startedAt = Date.now()
  try {
    const res = await searchWeb({
      query,
      maxResults: 3,
      providerOverride: provider
    })
    return {
      ok: true,
      provider,
      latencyMs: Date.now() - startedAt,
      resultCount: res.results.length,
      sampleTitle: res.results[0]?.title
    }
  } catch (err) {
    return {
      ok: false,
      provider,
      latencyMs: Date.now() - startedAt,
      resultCount: 0,
      error: redactSecrets(err instanceof Error ? err.message : String(err))
    }
  }
}

// --- Parallel Multi-URL Fetcher with Accept: text/markdown Fast-Path & Focused Extraction ---

const SUPPORTED_TEXT_MIME_RE =
  /^(?:text\/(?:markdown|x-markdown|html|plain|xml|csv)|application\/(?:xhtml\+xml|json|xml|rss\+xml|atom\+xml))/i

async function fetchSingleWebPage(
  rawUrl: string,
  options: { focusQuery?: string; maxChars: number; signal?: AbortSignal }
): Promise<FetchedWebPageItem> {
  const canonicalUrl = canonicalizeUrl(rawUrl)
  const domain = domainOf(canonicalUrl)
  const cacheKey = `${canonicalUrl}::${(options.focusQuery || '').toLowerCase()}::${options.maxChars}`

  const cached = pageCache.get(cacheKey)
  if (cached) {
    return { ...cached, cached: true }
  }

  const res = await httpTransport(rawUrl, {
    method: 'GET',
    headers: {
      Accept: 'text/markdown, text/html;q=0.9, text/plain;q=0.8, application/json;q=0.7'
    },
    timeoutMs: 8_000,
    maxBytes: 1_500_000,
    allowLoopback: false,
    signal: options.signal
  })

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status} while fetching ${domain || rawUrl}`)
  }

  const contentType = res.contentType || 'text/plain'
  const mimeOnly = contentType.split(';')[0].trim()
  if (mimeOnly && !SUPPORTED_TEXT_MIME_RE.test(mimeOnly)) {
    throw new Error(`Unsupported binary or media content type "${mimeOnly}"`)
  }

  const finalCanonical = canonicalizeUrl(res.url)
  const finalDomain = domainOf(finalCanonical)

  let title = finalDomain || finalCanonical
  let author: string | undefined
  let publishedTime: string | undefined
  let fullMarkdown = ''
  let usedNativeMarkdown = false

  if (mimeOnly === 'text/markdown' || mimeOnly === 'text/x-markdown') {
    usedNativeMarkdown = true
    fullMarkdown = stripInvisibleUnicode(res.bodyText)
    const firstH1 = /^#\s+(.+)$/m.exec(fullMarkdown)
    const fmTitle = /^title:\s*["']?(.+?)["']?\s*$/m.exec(fullMarkdown.slice(0, 1200))
    title = (fmTitle?.[1] || firstH1?.[1] || finalDomain || finalCanonical).trim().slice(0, 200)
  } else if (mimeOnly === 'text/html' || mimeOnly === 'application/xhtml+xml') {
    const extracted = extractMarkdownFromHtml(res.bodyText, res.url)
    title = extracted.metadata.title
    author = extracted.metadata.author
    publishedTime = extracted.metadata.publishedTime
    fullMarkdown = extracted.markdown
  } else {
    fullMarkdown = stripInvisibleUnicode(res.bodyText)
  }

  const focused = selectFocusedMarkdown(fullMarkdown, {
    maxChars: options.maxChars,
    focusQuery: options.focusQuery
  })

  const item: Omit<FetchedWebPageItem, 'cached'> = {
    url: res.url,
    canonicalUrl: finalCanonical,
    title,
    domain: finalDomain,
    contentType: mimeOnly || contentType,
    usedNativeMarkdown,
    publishedTime,
    author,
    excerpt: focused.text,
    truncated: focused.truncated || res.truncatedByByteCap
  }

  pageCache.set(cacheKey, item, (item.excerpt.length + item.title.length) * 2 + 256)
  return { ...item, cached: false }
}

export async function fetchWebPages(params: {
  urls: string[]
  focusQuery?: string
  maxCharsPerPage?: number
  signal?: AbortSignal
}): Promise<FetchWebPagesResponse> {
  const uniqueUrls: string[] = []
  const seen = new Set<string>()
  for (const u of params.urls) {
    const trimmed = String(u || '').trim()
    if (!trimmed) continue
    const canon = canonicalizeUrl(trimmed)
    if (seen.has(canon)) continue
    seen.add(canon)
    uniqueUrls.push(trimmed)
    if (uniqueUrls.length >= 3) break
  }

  if (uniqueUrls.length === 0) {
    return { pages: [], citations: [] }
  }

  const maxChars = Math.min(14_000, Math.max(1_500, params.maxCharsPerPage ?? (uniqueUrls.length > 1 ? 6_500 : 10_000)))

  const settled = await Promise.allSettled(
    uniqueUrls.map((url) =>
      fetchSingleWebPage(url, {
        focusQuery: params.focusQuery,
        maxChars,
        signal: params.signal
      })
    )
  )

  const pages: FetchedWebPageItem[] = []
  const citations: WebSourceCitation[] = []

  settled.forEach((outcome, idx) => {
    const rawUrl = uniqueUrls[idx]
    const canon = canonicalizeUrl(rawUrl)
    if (outcome.status === 'fulfilled') {
      const p = outcome.value
      pages.push(p)
      citations.push({
        url: p.url,
        canonicalUrl: p.canonicalUrl,
        title: p.title,
        domain: p.domain,
        snippet: p.excerpt.replace(/\s+/g, ' ').slice(0, 240),
        status: 'read',
        publishedTime: p.publishedTime
      })
    } else {
      const errMsg = redactSecrets(
        outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
      )
      pages.push({
        url: rawUrl,
        canonicalUrl: canon,
        title: domainOf(canon) || rawUrl,
        domain: domainOf(canon),
        contentType: '',
        usedNativeMarkdown: false,
        excerpt: '',
        truncated: false,
        cached: false,
        error: errMsg
      })
    }
  })

  return { pages, citations }
}
