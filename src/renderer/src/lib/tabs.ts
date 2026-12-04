/**
 * Aturan murni untuk multi-tab workspace (polymorphic: page, workbench, quick-tool).
 *
 * Modul MURNI: tanpa React, DOM, atau window — bisa dites di node.
 */

/** Key localStorage untuk state tab. Naikkan versi kalau bentuknya berubah. */
export const TABS_STORAGE_KEY = 'noteit:tabs:v2'
export const TABS_STORAGE_VERSION = 2

/** Batas riwayat tab yang ditutup (Ctrl/Cmd+Shift+T). */
export const MAX_REOPEN_STACK = 10

export const SPLIT_RATIO_MIN = 0.2
export const SPLIT_RATIO_MAX = 0.8
export const SPLIT_RATIO_DEFAULT = 0.5

export type TabUri = `page:${string}` | `wb:${string}:${string}` | `tool:${string}:${string}`

export type ParsedTabTarget =
  | { kind: 'page'; uri: string; pageId: string }
  | { kind: 'workbench'; uri: string; workbenchId: string; sessionId: string }
  | { kind: 'quick-tool'; uri: string; toolId: string; instanceId: string }

export function toPageTabUri(pageId: string): TabUri {
  return pageId.startsWith('page:') ? (pageId as TabUri) : `page:${pageId}`
}

export function toWorkbenchTabUri(workbenchId: string, sessionId: string): TabUri {
  return `wb:${workbenchId}:${sessionId}`
}

export function toQuickToolTabUri(toolId: string, instanceId: string): TabUri {
  return `tool:${toolId}:${instanceId}`
}

export function parseTabUri(raw: string): ParsedTabTarget {
  if (raw.startsWith('wb:')) {
    const rest = raw.slice(3)
    const sep = rest.indexOf(':')
    if (sep > 0) {
      return {
        kind: 'workbench',
        uri: raw,
        workbenchId: rest.slice(0, sep),
        sessionId: rest.slice(sep + 1)
      }
    }
  }
  if (raw.startsWith('tool:')) {
    const rest = raw.slice(5)
    const sep = rest.indexOf(':')
    if (sep > 0) {
      return {
        kind: 'quick-tool',
        uri: raw,
        toolId: rest.slice(0, sep),
        instanceId: rest.slice(sep + 1)
      }
    }
  }
  const pageId = raw.startsWith('page:') ? raw.slice(5) : raw
  return {
    kind: 'page',
    uri: `page:${pageId}`,
    pageId
  }
}

export interface TabPersistState {
  openTabIds: string[]
  activePageId: string
  splitPageId: string | null
  splitRatio: number
}

/**
 * Pindahkan tab `fromId` ke posisi tab `toId` (posisi tujuan, bukan "sebelum").
 * Id yang sama atau tidak dikenal = no-op.
 */
export function reorderTabs(ids: string[], fromId: string, toId: string): string[] {
  const from = ids.indexOf(fromId)
  const to = ids.indexOf(toId)
  if (from < 0 || to < 0 || from === to) return ids
  const next = [...ids]
  next.splice(from, 1)
  next.splice(to, 0, fromId)
  return next
}

/**
 * Tutup satu tab.
 *
 * Kalau tab yang ditutup adalah tab aktif, aktif pindah ke tetangga kanan,
 * lalu tetangga kiri, lalu tab pertama. Tab terakhir tidak pernah ditutup.
 */
export function closeTabIds(
  ids: string[],
  activeId: string,
  closeId: string
): { ids: string[]; activeId: string } {
  const index = ids.indexOf(closeId)
  if (index < 0 || ids.length <= 1) return { ids, activeId }

  const remaining = ids.filter((_, i) => i !== index)
  if (activeId !== closeId) return { ids: remaining, activeId }

  const nextActive = remaining[index] ?? remaining[index - 1] ?? remaining[0] ?? ''
  return { ids: remaining, activeId: nextActive }
}

/** Tutup semua tab kecuali `keepId`. */
export function closeOthers(ids: string[], keepId: string): string[] {
  if (!ids.includes(keepId)) return ids
  return ids.filter((id) => id === keepId)
}

/** Tutup semua tab di sebelah kanan `id` (tab `id` tetap). */
export function closeToRight(ids: string[], id: string): string[] {
  const index = ids.indexOf(id)
  if (index < 0 || index === ids.length - 1) return ids
  return ids.slice(0, index + 1)
}

/**
 * Tab berikutnya/previous dengan wrap di kedua ujung.
 * delta positif = ke kanan, negatif = ke kiri, 0 = tetap.
 */
export function nextTabId(ids: string[], activeId: string, delta: number): string {
  if (ids.length === 0) return ''
  const current = ids.indexOf(activeId)
  if (current < 0) return delta < 0 ? ids[ids.length - 1] : ids[0]
  const len = ids.length
  const next = (((current + delta) % len) + len) % len
  return ids[next]
}

/** Buang id yang tidak ada lagi di workspace, dan buang duplikat. */
export function pruneTabs(ids: string[], validIds: Iterable<string>): string[] {
  const valid = validIds instanceof Set ? validIds : new Set(validIds)
  const seen = new Set<string>()
  const next: string[] = []
  for (const id of ids) {
    if (!valid.has(id) || seen.has(id)) continue
    seen.add(id)
    next.push(id)
  }
  if (next.length === ids.length && next.every((id, i) => id === ids[i])) return ids
  return next
}

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return SPLIT_RATIO_DEFAULT
  return Math.min(SPLIT_RATIO_MAX, Math.max(SPLIT_RATIO_MIN, ratio))
}

/** Bentuk yang disimpan ke localStorage. `v` dipakai parseTabs untuk menolak versi lama. */
export function serializeTabs(state: TabPersistState): string {
  return JSON.stringify({
    v: TABS_STORAGE_VERSION,
    openTabIds: state.openTabIds,
    activePageId: state.activePageId,
    splitPageId: state.splitPageId,
    splitRatio: clampSplitRatio(state.splitRatio)
  })
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

function normalizeToken(rawId: string, valid: Set<string>, isV1: boolean): string {
  if (!isV1) return rawId
  const canonical = toPageTabUri(rawId)
  if (valid.has(canonical)) return canonical
  return rawId
}

/**
 * Baca state tab yang dipersist (v1 bare IDs otomatis di-upgrade ke v2 canonical URIs).
 */
export function parseTabs(raw: string | null, validIds: Iterable<string>): TabPersistState | null {
  if (!raw) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>

  if (record.v !== 1 && record.v !== TABS_STORAGE_VERSION) return null
  if (!isStringArray(record.openTabIds)) return null
  if (typeof record.activePageId !== 'string') return null
  if (record.splitPageId !== null && typeof record.splitPageId !== 'string') return null
  if (typeof record.splitRatio !== 'number') return null

  const isV1 = record.v === 1
  const valid = validIds instanceof Set ? validIds : new Set(validIds)
  const normalizedOpen = record.openTabIds.map((id) => normalizeToken(id, valid, isV1))
  const openTabIds = pruneTabs(normalizedOpen, valid)
  if (openTabIds.length === 0) return null

  const normalizedActive = normalizeToken(record.activePageId, valid, isV1)
  const activePageId = openTabIds.includes(normalizedActive) ? normalizedActive : openTabIds[0]

  const normalizedSplit =
    typeof record.splitPageId === 'string' ? normalizeToken(record.splitPageId, valid, isV1) : null
  const splitPageId =
    normalizedSplit && valid.has(normalizedSplit) ? normalizedSplit : null

  return {
    openTabIds: [...openTabIds],
    activePageId,
    splitPageId,
    splitRatio: clampSplitRatio(record.splitRatio)
  }
}

/** Dorong tab yang ditutup ke riwayat reopen (paling baru di ujung), maks 10. */
export function pushReopen(id: string, stack: string[]): string[] {
  return [...stack, id].slice(-MAX_REOPEN_STACK)
}

/** Ambil tab terakhir yang ditutup; null kalau riwayat kosong. */
export function popReopen(stack: string[]): { id: string; rest: string[] } | null {
  if (stack.length === 0) return null
  return { id: stack[stack.length - 1], rest: stack.slice(0, -1) }
}
