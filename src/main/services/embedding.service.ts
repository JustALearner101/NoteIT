import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { embedMany } from 'ai'
import type {
  EmbeddingConfig,
  EmbeddingConfigInput,
  EmbeddingIndexStatus,
  EmbeddingProviderKind,
  MarkerColor,
  Page,
  SemanticSearchHit
} from '@shared/types/domain'
import { extractPlainTextFromPage, getDb } from '../db/client'
import {
  chunkPageForEmbedding,
  computeLocalVector256,
  cosineInt8,
  fuseRanksRrf,
  quantizeNormalizedToInt8
} from './search/chunker'
import { deleteSecret, getProviderSecretKeyName, getSecret, hasSecret, setSecret } from './secret.service'
import { getWorkspaceSnapshot, searchWorkspace } from './workspace.service'

const LOCAL_DIM = 128
const EMBEDDING_KV_KEY = 'ai.embedding_config'
const EMBEDDING_CUSTOM_SECRET_KEY = 'embedding.custom'
const BATCH_SIZE = 32
const QUERY_LRU_CAP = 64

interface StoredEmbeddingConfig {
  provider: EmbeddingProviderKind
  baseUrl: string
  model: string
}

const DEFAULT_STORED_CONFIG: StoredEmbeddingConfig = {
  provider: 'auto',
  baseUrl: 'http://localhost:11434',
  model: ''
}

let customFetch: typeof fetch | null = null

export function setEmbeddingFetchForTests(fn: typeof fetch | null): void {
  customFetch = fn
}

function getFetchFn(): typeof fetch {
  return customFetch ?? fetch
}

/**
 * Legacy 128-dim deterministic trigram vector retained for backwards-compatible callers/tests.
 */
export function computeLocalTrigramVector(text: string): number[] {
  const vec = new Array<number>(LOCAL_DIM).fill(0)
  const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!clean) return vec

  const words = clean.split(' ')
  for (const w of words) {
    if (w.length < 2) continue
    let h = 2166136261
    for (let i = 0; i < w.length; i++) {
      h ^= w.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    vec[Math.abs(h) % LOCAL_DIM] += 2.0

    for (let i = 0; i <= w.length - 3; i++) {
      const tri = w.slice(i, i + 3)
      let th = 2166136261
      for (let j = 0; j < 3; j++) {
        th ^= tri.charCodeAt(j)
        th = Math.imul(th, 16777619)
      }
      vec[Math.abs(th) % LOCAL_DIM] += 1.0
    }
  }

  let norm = 0
  for (let i = 0; i < LOCAL_DIM; i++) norm += vec[i] * vec[i]
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < LOCAL_DIM; i++) vec[i] = Number((vec[i] / norm).toFixed(5))
  return vec
}

// --- Configuration Persistence ---

function isValidProvider(v: unknown): v is EmbeddingProviderKind {
  return (
    v === 'auto' ||
    v === 'openai' ||
    v === 'gemini' ||
    v === 'ollama' ||
    v === 'openai-compat' ||
    v === 'local'
  )
}

function readStoredConfig(): StoredEmbeddingConfig {
  try {
    const row = getDb()
      .prepare('SELECT value_json FROM app_kv WHERE key = ?')
      .get(EMBEDDING_KV_KEY) as { value_json?: string } | undefined
    if (!row?.value_json) return { ...DEFAULT_STORED_CONFIG }
    const parsed = JSON.parse(row.value_json) as Partial<StoredEmbeddingConfig>
    return {
      provider: isValidProvider(parsed.provider) ? parsed.provider : 'auto',
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_STORED_CONFIG.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model.trim() : ''
    }
  } catch {
    return { ...DEFAULT_STORED_CONFIG }
  }
}

export function getEmbeddingConfig(): EmbeddingConfig {
  const stored = readStoredConfig()
  return {
    ...stored,
    hasOpenAiKey: hasSecret(getProviderSecretKeyName('openai')),
    hasGeminiKey: hasSecret(getProviderSecretKeyName('gemini')),
    hasCustomKey: hasSecret(EMBEDDING_CUSTOM_SECRET_KEY)
  }
}

export function resolveActiveEmbeddingModelId(cfg = readStoredConfig()): string {
  const p = cfg.provider
  if (p === 'local') return 'local:hash-256'
  if (p === 'ollama') return `ollama:${cfg.model || 'nomic-embed-text'}`
  if (p === 'openai-compat') return `compat:${cfg.model || 'text-embedding-3-small'}`
  if (p === 'openai') {
    return hasSecret(getProviderSecretKeyName('openai'))
      ? `openai:${cfg.model || 'text-embedding-3-small'}`
      : 'local:hash-256'
  }
  if (p === 'gemini') {
    return hasSecret(getProviderSecretKeyName('gemini'))
      ? `google:${cfg.model || 'text-embedding-004'}`
      : 'local:hash-256'
  }
  // auto
  if (hasSecret(getProviderSecretKeyName('openai'))) {
    return `openai:${cfg.model || 'text-embedding-3-small'}`
  }
  if (hasSecret(getProviderSecretKeyName('gemini'))) {
    return `google:${cfg.model || 'text-embedding-004'}`
  }
  return 'local:hash-256'
}

export function saveEmbeddingConfig(input: EmbeddingConfigInput): EmbeddingConfig {
  const current = readStoredConfig()
  const prevModelId = resolveActiveEmbeddingModelId(current)
  const next: StoredEmbeddingConfig = {
    provider: isValidProvider(input.provider) ? input.provider : current.provider,
    baseUrl:
      input.baseUrl !== undefined
        ? input.baseUrl.trim().replace(/\/+$/, '') || DEFAULT_STORED_CONFIG.baseUrl
        : current.baseUrl,
    model: input.model !== undefined ? input.model.trim() : current.model
  }

  getDb()
    .prepare(
      `INSERT INTO app_kv (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(EMBEDDING_KV_KEY, JSON.stringify(next), Date.now())

  if (input.clearCustomKey) {
    deleteSecret(EMBEDDING_CUSTOM_SECRET_KEY)
  } else if (input.customApiKey?.trim()) {
    setSecret(EMBEDDING_CUSTOM_SECRET_KEY, input.customApiKey.trim())
  }

  const nextModelId = resolveActiveEmbeddingModelId(next)
  if (nextModelId !== prevModelId) {
    clearEmbeddingMemoryCaches()
    // Clear mismatched vectors immediately so searches never silently miss, then re-sync
    try {
      getDb().prepare('DELETE FROM page_embedding_chunks WHERE model_id != ?').run(nextModelId)
    } catch {
      // ignore if db not ready
    }
    scheduleIdleEmbeddingSync(150)
  }

  return getEmbeddingConfig()
}

// --- Batch Embedding Providers ---

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase()
    return h === 'localhost' || h === '127.0.0.1' || h === '::1'
  } catch {
    return false
  }
}

async function embedViaOllama(
  texts: string[],
  baseUrl: string,
  modelName: string
): Promise<Array<number[] | Float32Array>> {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const fn = getFetchFn()

  const batchRes = await fn(`${cleanBase}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName, input: texts }),
    signal: AbortSignal.timeout(20_000)
  })

  if (batchRes.ok) {
    const json = (await batchRes.json()) as { embeddings?: number[][] }
    if (Array.isArray(json.embeddings) && json.embeddings.length === texts.length) {
      return json.embeddings
    }
  } else if (batchRes.status !== 404) {
    throw new Error(`Ollama /api/embed HTTP ${batchRes.status}`)
  }

  // Fallback to legacy /api/embeddings only on 404 (older Ollama builds)
  const out: number[][] = []
  for (const prompt of texts) {
    const legacyRes = await fn(`${cleanBase}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelName, prompt }),
      signal: AbortSignal.timeout(20_000)
    })
    if (!legacyRes.ok) throw new Error(`Ollama /api/embeddings HTTP ${legacyRes.status}`)
    const json = (await legacyRes.json()) as { embedding?: number[] }
    if (!Array.isArray(json.embedding)) throw new Error('Ollama returned invalid embedding')
    out.push(json.embedding)
  }
  return out
}

async function embedViaOpenAiCompat(
  texts: string[],
  baseUrl: string,
  modelName: string
): Promise<number[][]> {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const endpoint = cleanBase.endsWith('/embeddings') ? cleanBase : `${cleanBase}/embeddings`
  const key = getSecret(EMBEDDING_CUSTOM_SECRET_KEY)
  if (!key && !isLocalhostUrl(endpoint)) {
    throw new Error('Custom embedding API key missing')
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = `Bearer ${key}`

  const res = await getFetchFn()(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: modelName, input: texts }),
    signal: AbortSignal.timeout(20_000)
  })
  if (!res.ok) throw new Error(`Custom embeddings HTTP ${res.status}`)
  const json = (await res.json()) as { data?: Array<{ embedding?: number[]; index?: number }> }
  const rows = (json.data || []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  if (rows.length !== texts.length) throw new Error('Mismatched embedding count from endpoint')
  return rows.map((r) => r.embedding || [])
}

async function embedTextsBatch(
  texts: string[],
  cfg = readStoredConfig()
): Promise<{ vectors: Array<number[] | Float32Array>; modelId: string }> {
  if (texts.length === 0) {
    return { vectors: [], modelId: resolveActiveEmbeddingModelId(cfg) }
  }

  const targetModelId = resolveActiveEmbeddingModelId(cfg)
  const clipped = texts.map((t) => t.slice(0, 6000))

  if (targetModelId === 'local:hash-256') {
    return { vectors: clipped.map((t) => computeLocalVector256(t)), modelId: 'local:hash-256' }
  }

  try {
    if (targetModelId.startsWith('openai:')) {
      const apiKey = getSecret(getProviderSecretKeyName('openai'))!
      const modelName = targetModelId.slice('openai:'.length)
      const openai = createOpenAI({ apiKey })
      const vectors: number[][] = []
      for (let i = 0; i < clipped.length; i += BATCH_SIZE) {
        const res = await embedMany({
          model: openai.embedding(modelName),
          values: clipped.slice(i, i + BATCH_SIZE)
        })
        vectors.push(...res.embeddings)
      }
      return { vectors, modelId: targetModelId }
    }

    if (targetModelId.startsWith('google:')) {
      const apiKey = getSecret(getProviderSecretKeyName('gemini'))!
      const modelName = targetModelId.slice('google:'.length)
      const google = createGoogleGenerativeAI({ apiKey })
      const vectors: number[][] = []
      for (let i = 0; i < clipped.length; i += BATCH_SIZE) {
        const res = await embedMany({
          model: google.textEmbeddingModel(modelName),
          values: clipped.slice(i, i + BATCH_SIZE)
        })
        vectors.push(...res.embeddings)
      }
      return { vectors, modelId: targetModelId }
    }

    if (targetModelId.startsWith('ollama:')) {
      const modelName = targetModelId.slice('ollama:'.length)
      const vectors: Array<number[] | Float32Array> = []
      for (let i = 0; i < clipped.length; i += BATCH_SIZE) {
        const batchVecs = await embedViaOllama(
          clipped.slice(i, i + BATCH_SIZE),
          cfg.baseUrl,
          modelName
        )
        vectors.push(...batchVecs)
      }
      return { vectors, modelId: targetModelId }
    }

    if (targetModelId.startsWith('compat:')) {
      const modelName = targetModelId.slice('compat:'.length)
      const vectors: number[][] = []
      for (let i = 0; i < clipped.length; i += BATCH_SIZE) {
        const batchVecs = await embedViaOpenAiCompat(
          clipped.slice(i, i + BATCH_SIZE),
          cfg.baseUrl,
          modelName
        )
        vectors.push(...batchVecs)
      }
      return { vectors, modelId: targetModelId }
    }
  } catch {
    // Fall back gracefully to offline 256-dim hash vectors if remote/Ollama endpoint is offline
  }

  return { vectors: clipped.map((t) => computeLocalVector256(t)), modelId: 'local:hash-256' }
}

// --- In-Memory Int8 Index & Query LRU Cache ---

interface CachedInt8Chunk {
  pageId: string
  chunkIndex: number
  blockId: string
  heading: string
  snippet: string
  contentHash: string
  modelId: string
  scale: number
  int8: Int8Array
}

interface QueryVecCacheEntry {
  int8: Int8Array
  scale: number
  modelId: string
}

let indexHydrated = false
let isIndexingNow = false
const chunkIndexByPage = new Map<string, CachedInt8Chunk[]>()
const queryVectorCache = new Map<string, QueryVecCacheEntry>()
const pendingReindexTimers = new Map<string, ReturnType<typeof setTimeout>>()
let idleSyncTimer: ReturnType<typeof setTimeout> | null = null

export function clearEmbeddingMemoryCaches(): void {
  indexHydrated = false
  chunkIndexByPage.clear()
  queryVectorCache.clear()
}

function ensureInMemoryIndexHydrated(): void {
  if (indexHydrated) return
  indexHydrated = true
  chunkIndexByPage.clear()

  const rows = getDb()
    .prepare(
      'SELECT page_id, chunk_index, block_id, heading, snippet, content_hash, model_id, scale, vector_blob FROM page_embedding_chunks ORDER BY page_id, chunk_index ASC'
    )
    .all() as Array<{
    page_id: string
    chunk_index: number
    block_id: string
    heading: string
    snippet: string
    content_hash: string
    model_id: string
    scale: number
    vector_blob: Uint8Array
  }>

  for (const r of rows) {
    const blob = r.vector_blob
    if (!blob || blob.byteLength === 0) continue
    const int8 = new Int8Array(blob.buffer, blob.byteOffset, blob.byteLength)
    const entry: CachedInt8Chunk = {
      pageId: r.page_id,
      chunkIndex: r.chunk_index,
      blockId: r.block_id,
      heading: r.heading,
      snippet: r.snippet,
      contentHash: r.content_hash,
      modelId: r.model_id,
      scale: r.scale,
      int8: new Int8Array(int8) // Detached copy safe across GC/SQLite reuse
    }
    const list = chunkIndexByPage.get(r.page_id) ?? []
    list.push(entry)
    chunkIndexByPage.set(r.page_id, list)
  }
}

async function getQueryVectorInt8(query: string): Promise<QueryVecCacheEntry> {
  const cfg = readStoredConfig()
  const targetModel = resolveActiveEmbeddingModelId(cfg)
  const cacheKey = `${targetModel}::${query.toLowerCase()}`
  const hit = queryVectorCache.get(cacheKey)
  if (hit) {
    queryVectorCache.delete(cacheKey)
    queryVectorCache.set(cacheKey, hit)
    return hit
  }

  const { vectors, modelId } = await embedTextsBatch([query], cfg)
  const { int8, scale } = quantizeNormalizedToInt8(vectors[0] ?? computeLocalVector256(query))
  const entry: QueryVecCacheEntry = { int8, scale, modelId }

  if (queryVectorCache.size >= QUERY_LRU_CAP) {
    const oldest = queryVectorCache.keys().next().value
    if (oldest !== undefined) queryVectorCache.delete(oldest)
  }
  queryVectorCache.set(cacheKey, entry)
  return entry
}

async function indexSinglePageInternal(
  page: Page,
  ctx: { notebookName?: string; sectionName?: string },
  cfg: StoredEmbeddingConfig
): Promise<boolean> {
  ensureInMemoryIndexHydrated()
  const db = getDb()
  const targetModelId = resolveActiveEmbeddingModelId(cfg)
  const chunks = chunkPageForEmbedding(page, ctx)

  const existing = chunkIndexByPage.get(page.id) ?? []
  const unchanged =
    existing.length === chunks.length &&
    existing.every(
      (e, idx) =>
        e.contentHash === chunks[idx]?.contentHash && e.modelId === targetModelId
    )
  if (unchanged) return false

  const { vectors, modelId } = await embedTextsBatch(
    chunks.map((c) => c.embedText),
    cfg
  )

  const now = Date.now()
  const nextCached: CachedInt8Chunk[] = []

  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM page_embedding_chunks WHERE page_id = ?').run(page.id)
    const insert = db.prepare(
      `INSERT INTO page_embedding_chunks (
        id, page_id, chunk_index, block_id, heading, snippet, content_hash,
        model_id, dims, scale, vector_blob, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      const { int8, scale } = quantizeNormalizedToInt8(vectors[i] ?? computeLocalVector256(c.embedText))
      const blob = Buffer.from(int8.buffer, int8.byteOffset, int8.byteLength)
      insert.run(
        `${page.id}#${c.chunkIndex}`,
        page.id,
        c.chunkIndex,
        c.blockId,
        c.heading,
        c.snippet,
        c.contentHash,
        modelId,
        int8.length,
        scale,
        blob,
        now
      )
      nextCached.push({
        pageId: page.id,
        chunkIndex: c.chunkIndex,
        blockId: c.blockId,
        heading: c.heading,
        snippet: c.snippet,
        contentHash: c.contentHash,
        modelId,
        scale,
        int8
      })
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }

  chunkIndexByPage.set(page.id, nextCached)
  return true
}

function buildContextLookup(): {
  pageContext: Map<string, { notebookName?: string; sectionName?: string }>
  snap: ReturnType<typeof getWorkspaceSnapshot>
} {
  const snap = getWorkspaceSnapshot()
  const nbMap = new Map(snap.notebooks.map((n) => [n.id, n]))
  const secMap = new Map(snap.sections.map((s) => [s.id, s]))
  const pageContext = new Map<string, { notebookName?: string; sectionName?: string }>()
  for (const p of snap.pages) {
    const sec = secMap.get(p.sectionId)
    const nb = sec ? nbMap.get(sec.notebookId) : undefined
    pageContext.set(p.id, { notebookName: nb?.name, sectionName: sec?.name })
  }
  return { pageContext, snap }
}

/**
 * Incrementally indexes all NoteIT pages into `page_embedding_chunks` (Int8 BLOB).
 * Yields between pages so the Electron main thread stays responsive.
 */
export async function syncWorkspaceEmbeddings(): Promise<{
  indexed: number
  total: number
  chunks: number
}> {
  if (isIndexingNow) {
    const status = getEmbeddingStatus()
    return { indexed: 0, total: status.totalPages, chunks: status.indexedChunks }
  }

  isIndexingNow = true
  try {
    ensureInMemoryIndexHydrated()
    const cfg = readStoredConfig()
    const { pageContext, snap } = buildContextLookup()

    // Prune any orphaned pages from memory cache
    const validIds = new Set(snap.pages.map((p) => p.id))
    for (const cachedPid of Array.from(chunkIndexByPage.keys())) {
      if (!validIds.has(cachedPid)) chunkIndexByPage.delete(cachedPid)
    }

    let indexed = 0
    for (const page of snap.pages) {
      const changed = await indexSinglePageInternal(page, pageContext.get(page.id) ?? {}, cfg)
      if (changed) indexed++
      await new Promise<void>((resolve) => setImmediate(resolve))
    }

    let totalChunks = 0
    for (const list of chunkIndexByPage.values()) totalChunks += list.length
    return { indexed, total: snap.pages.length, chunks: totalChunks }
  } finally {
    isIndexingNow = false
  }
}

export async function rebuildEmbeddingIndex(): Promise<{
  indexedChunks: number
  indexedPages: number
  modelId: string
}> {
  clearEmbeddingMemoryCaches()
  getDb().prepare('DELETE FROM page_embedding_chunks').run()
  const res = await syncWorkspaceEmbeddings()
  return {
    indexedChunks: res.chunks,
    indexedPages: res.total,
    modelId: resolveActiveEmbeddingModelId()
  }
}

export function getEmbeddingStatus(): EmbeddingIndexStatus {
  ensureInMemoryIndexHydrated()
  const snap = getWorkspaceSnapshot()
  let indexedChunks = 0
  for (const list of chunkIndexByPage.values()) indexedChunks += list.length

  return {
    indexedChunks,
    indexedPages: chunkIndexByPage.size,
    totalPages: snap.pages.length,
    activeModelId: resolveActiveEmbeddingModelId(),
    isIndexing: isIndexingNow
  }
}

export function evictPageFromEmbeddingCache(pageId: string): void {
  const pending = pendingReindexTimers.get(pageId)
  if (pending) {
    clearTimeout(pending)
    pendingReindexTimers.delete(pageId)
  }
  chunkIndexByPage.delete(pageId)
}

export function schedulePageReindex(pageId: string, delayMs = 3_000): void {
  const existing = pendingReindexTimers.get(pageId)
  if (existing) clearTimeout(existing)

  const timer = setTimeout(() => {
    pendingReindexTimers.delete(pageId)
    try {
      const { pageContext, snap } = buildContextLookup()
      const page = snap.pages.find((p) => p.id === pageId)
      if (!page) {
        chunkIndexByPage.delete(pageId)
        return
      }
      void indexSinglePageInternal(page, pageContext.get(page.id) ?? {}, readStoredConfig()).catch(
        () => {}
      )
    } catch {
      // ignore if DB closed during shutdown
    }
  }, delayMs)
  timer.unref?.()
  pendingReindexTimers.set(pageId, timer)
}

export function scheduleIdleEmbeddingSync(delayMs = 10_000): void {
  cancelIdleEmbeddingSync()
  idleSyncTimer = setTimeout(() => {
    idleSyncTimer = null
    void syncWorkspaceEmbeddings().catch(() => {})
  }, delayMs)
  idleSyncTimer.unref?.()
}

export function cancelIdleEmbeddingSync(): void {
  if (idleSyncTimer) {
    clearTimeout(idleSyncTimer)
    idleSyncTimer = null
  }
  for (const t of pendingReindexTimers.values()) clearTimeout(t)
  pendingReindexTimers.clear()
}

/**
 * Hybrid Semantic + FTS5 Search using Int8 MaxSim chunk aggregation + RRF (k = 60).
 */
export async function hybridSemanticSearch(
  query: string,
  limit = 8
): Promise<SemanticSearchHit[]> {
  const q = query.trim()
  if (!q) return []

  ensureInMemoryIndexHydrated()
  const snap = getWorkspaceSnapshot()
  if (chunkIndexByPage.size === 0 && snap.pages.length > 0) {
    await syncWorkspaceEmbeddings()
  }

  const queryVec = await getQueryVectorInt8(q)
  const pageMap = new Map(snap.pages.map((p) => [p.id, p]))
  const secMap = new Map(snap.sections.map((s) => [s.id, s]))

  // 1. Lexical FTS5 ranks
  const ftsHits = searchWorkspace(q)
  const ftsMap = new Map(ftsHits.map((h) => [h.pageId, h]))
  const ftsIds = ftsHits.map((h) => h.pageId)

  // 2. Semantic Int8 MaxSim per page
  interface PageVecMatch {
    pageId: string
    maxSim: number
    matchingChunks: number
    heading: string
    blockId: string
    snippet: string
  }

  const vecMatches: PageVecMatch[] = []
  for (const [pageId, chunks] of chunkIndexByPage) {
    if (!pageMap.has(pageId)) continue
    let maxSim = 0
    let matchingChunks = 0
    let bestChunk: CachedInt8Chunk | null = null

    for (const c of chunks) {
      if (c.modelId !== queryVec.modelId || c.int8.length !== queryVec.int8.length) continue
      const sim = cosineInt8(queryVec.int8, queryVec.scale, c.int8, c.scale)
      if (sim >= 0.25) matchingChunks++
      if (sim > maxSim) {
        maxSim = sim
        bestChunk = c
      }
    }

    if (maxSim > 0.14 && bestChunk) {
      vecMatches.push({
        pageId,
        maxSim,
        matchingChunks,
        heading: bestChunk.heading,
        blockId: bestChunk.blockId,
        snippet: bestChunk.snippet
      })
    }
  }

  vecMatches.sort((a, b) => b.maxSim - a.maxSim)
  const vecMatchMap = new Map(vecMatches.map((m) => [m.pageId, m]))

  // 3. Fuse via Reciprocal Rank Fusion (k = 60)
  const fused = fuseRanksRrf(
    ftsIds,
    vecMatches.map((m) => ({
      id: m.pageId,
      multiChunkBoost: m.matchingChunks >= 2 ? 0.002 : 0
    })),
    60
  )

  const out: SemanticSearchHit[] = []
  for (const item of fused.slice(0, limit)) {
    const page = pageMap.get(item.id)
    if (!page) continue
    const sec = secMap.get(page.sectionId)
    const fts = ftsMap.get(page.id)
    const vec = vecMatchMap.get(page.id)

    out.push({
      pageId: page.id,
      pageCode: page.code,
      title: page.title,
      score: item.score,
      source: item.source,
      snippet:
        vec?.snippet ||
        fts?.snippet ||
        extractPlainTextFromPage(page).replace(/\s+/g, ' ').slice(0, 180),
      matchedHeading: vec?.heading || undefined,
      matchedBlockId: vec?.blockId || undefined,
      sectionName: sec?.name,
      sectionColor: (sec?.color || 'cobalt') as MarkerColor,
      icon: page.icon
    })
  }

  return out
}
