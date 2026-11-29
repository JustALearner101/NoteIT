import crypto from 'node:crypto'
import type {
  CompanionMemory,
  CompanionMemoryCategory,
  CompanionProfile,
  CompanionProfileInput
} from '@shared/types/domain'
import { getDb } from '../db/client'

export const MAX_MEMORIES_PER_PROFILE = 40
const MAX_MEMORY_CHARS = 280

interface ProfileRow {
  id: string
  name: string
  role_label: string
  system_prompt: string
  language: string
  voice_name: string
  is_default: number
  created_at: number
  updated_at: number
}

interface MemoryRow {
  id: string
  profile_id: string
  category: string
  content: string
  created_at: number
  updated_at: number
}

function rowToProfile(r: ProfileRow): CompanionProfile {
  const lang = r.language === 'en' || r.language === 'id' ? r.language : 'auto'
  return {
    id: r.id,
    name: r.name,
    roleLabel: r.role_label || '',
    systemPrompt: r.system_prompt,
    language: lang,
    voiceName: r.voice_name || '',
    isDefault: Boolean(r.is_default),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function normalizeCategory(raw: string): CompanionMemoryCategory {
  if (raw === 'user' || raw === 'preference' || raw === 'project' || raw === 'fact') return raw
  return 'fact'
}

function rowToMemory(r: MemoryRow): CompanionMemory {
  return {
    id: r.id,
    profileId: r.profile_id,
    category: normalizeCategory(r.category),
    content: r.content,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export function ensureDefaultCompanionProfiles(): void {
  const db = getDb()
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM companion_profiles')
    .get() as { cnt: number }
  if ((countRow?.cnt ?? 0) > 0) return

  const now = Date.now()
  const insert = db.prepare(
    `INSERT INTO companion_profiles (
      id, name, role_label, system_prompt, language, voice_name, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )

  insert.run(
    'cmp-partner',
    'NoteIT Partner',
    'Engineering partner',
    'You are a pragmatic, sharp engineering partner. Think aloud clearly, spot edge cases early, and keep spoken answers concise and natural.',
    'auto',
    '',
    1,
    now,
    now
  )

  insert.run(
    'cmp-coach',
    'Study Coach',
    'Active learning guide',
    'You are a Socratic study coach. Explain concepts with clear analogies, ask one focused check-for-understanding question when helpful, and keep explanations digestible.',
    'auto',
    '',
    0,
    now + 1,
    now + 1
  )
}

export function listCompanionProfiles(): CompanionProfile[] {
  ensureDefaultCompanionProfiles()
  const rows = getDb()
    .prepare('SELECT * FROM companion_profiles ORDER BY is_default DESC, created_at ASC')
    .all() as unknown as ProfileRow[]
  return rows.map(rowToProfile)
}

export function getCompanionProfile(id: string): CompanionProfile | null {
  ensureDefaultCompanionProfiles()
  const row = getDb()
    .prepare('SELECT * FROM companion_profiles WHERE id = ?')
    .get(id) as unknown as ProfileRow | undefined
  return row ? rowToProfile(row) : null
}

export function upsertCompanionProfile(input: CompanionProfileInput): CompanionProfile {
  ensureDefaultCompanionProfiles()
  const db = getDb()
  const now = Date.now()
  const name = input.name.trim()
  const systemPrompt = input.systemPrompt.trim()
  if (!name) throw new Error('Companion name is required.')
  if (!systemPrompt) throw new Error('Companion system prompt is required.')

  const language: CompanionProfile['language'] =
    input.language === 'en' || input.language === 'id' ? input.language : 'auto'
  const roleLabel = (input.roleLabel || '').trim().slice(0, 80)
  const voiceName = (input.voiceName || '').trim().slice(0, 120)

  const existing = input.id ? getCompanionProfile(input.id) : null
  const id = existing?.id || input.id?.trim() || `cmp-${crypto.randomBytes(5).toString('hex')}`
  const isDefault = input.isDefault ?? existing?.isDefault ?? false

  if (isDefault) {
    db.prepare('UPDATE companion_profiles SET is_default = 0').run()
  }

  db.prepare(
    `INSERT INTO companion_profiles (
      id, name, role_label, system_prompt, language, voice_name, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      role_label = excluded.role_label,
      system_prompt = excluded.system_prompt,
      language = excluded.language,
      voice_name = excluded.voice_name,
      is_default = excluded.is_default,
      updated_at = excluded.updated_at`
  ).run(
    id,
    name.slice(0, 64),
    roleLabel,
    systemPrompt.slice(0, 2000),
    language,
    voiceName,
    isDefault ? 1 : 0,
    existing?.createdAt ?? now,
    now
  )

  return getCompanionProfile(id)!
}

export function deleteCompanionProfile(id: string): { ok: boolean } {
  ensureDefaultCompanionProfiles()
  const db = getDb()
  const all = listCompanionProfiles()
  if (all.length <= 1) {
    throw new Error('At least one companion profile must remain.')
  }
  const target = all.find((p) => p.id === id)
  if (!target) return { ok: false }

  db.prepare('DELETE FROM companion_profiles WHERE id = ?').run(id)
  if (target.isDefault) {
    const remaining = listCompanionProfiles()
    if (remaining[0]) {
      db.prepare('UPDATE companion_profiles SET is_default = 1 WHERE id = ?').run(remaining[0].id)
    }
  }
  return { ok: true }
}

export function listCompanionMemories(profileId?: string): CompanionMemory[] {
  ensureDefaultCompanionProfiles()
  const db = getDb()
  const rows = profileId
    ? (db
        .prepare('SELECT * FROM companion_memories WHERE profile_id = ? ORDER BY updated_at DESC')
        .all(profileId) as unknown as MemoryRow[])
    : (db
        .prepare('SELECT * FROM companion_memories ORDER BY updated_at DESC')
        .all() as unknown as MemoryRow[])
  return rows.map(rowToMemory)
}

export function upsertCompanionMemory(input: {
  id?: string
  profileId: string
  category?: CompanionMemoryCategory
  content: string
}): CompanionMemory {
  ensureDefaultCompanionProfiles()
  const db = getDb()
  const cleanContent = input.content.replace(/\s+/g, ' ').trim().slice(0, MAX_MEMORY_CHARS)
  if (!cleanContent) throw new Error('Memory content cannot be empty.')

  const profile = getCompanionProfile(input.profileId) || listCompanionProfiles()[0]
  const category = normalizeCategory(input.category || 'fact')
  const now = Date.now()

  // Deduplicate near-exact match (case-insensitive) for this profile
  const existingRows = listCompanionMemories(profile.id)
  const dup = existingRows.find(
    (m) => m.id !== input.id && m.content.toLowerCase() === cleanContent.toLowerCase()
  )
  const targetId =
    dup?.id || input.id?.trim() || `cmem-${crypto.randomBytes(5).toString('hex')}`

  db.prepare(
    `INSERT INTO companion_memories (
      id, profile_id, category, content, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      category = excluded.category,
      content = excluded.content,
      updated_at = excluded.updated_at`
  ).run(targetId, profile.id, category, cleanContent, dup?.createdAt ?? now, now)

  // Enforce bounded memory cap by pruning oldest entries
  const after = listCompanionMemories(profile.id)
  if (after.length > MAX_MEMORIES_PER_PROFILE) {
    const toDelete = after.slice(MAX_MEMORIES_PER_PROFILE)
    const delStmt = db.prepare('DELETE FROM companion_memories WHERE id = ?')
    for (const item of toDelete) {
      delStmt.run(item.id)
    }
  }

  const saved = db
    .prepare('SELECT * FROM companion_memories WHERE id = ?')
    .get(targetId) as unknown as MemoryRow
  return rowToMemory(saved)
}

export function deleteCompanionMemory(id: string): { ok: boolean } {
  const res = getDb().prepare('DELETE FROM companion_memories WHERE id = ?').run(id)
  return { ok: Number(res.changes ?? 0) > 0 }
}

export function forgetCompanionMemoryByQuery(
  profileId: string,
  query: string
): { deletedCount: number } {
  const needle = query.trim().toLowerCase()
  if (!needle) return { deletedCount: 0 }

  const memories = listCompanionMemories(profileId)
  const matches = memories.filter((m) => m.content.toLowerCase().includes(needle))
  if (matches.length === 0) return { deletedCount: 0 }

  const delStmt = getDb().prepare('DELETE FROM companion_memories WHERE id = ?')
  for (const m of matches) {
    delStmt.run(m.id)
  }
  return { deletedCount: matches.length }
}

export function buildCompanionPromptSection(profileId: string, voiceMode = false): string {
  const profile = getCompanionProfile(profileId) || listCompanionProfiles()[0]
  if (!profile) return ''

  const memories = listCompanionMemories(profile.id).slice(0, MAX_MEMORIES_PER_PROFILE)
  const lines: string[] = [
    `Companion Persona: ${profile.name}${profile.roleLabel ? ` (${profile.roleLabel})` : ''}`,
    profile.systemPrompt
  ]

  if (profile.language === 'en') {
    lines.push('Preferred reply language: English.')
  } else if (profile.language === 'id') {
    lines.push('Preferred reply language: Indonesian (natural conversational Bahasa Indonesia).')
  }

  if (voiceMode) {
    lines.push(
      'Voice Conversation Guidelines:\n' +
        '- Your reply will be spoken aloud via TTS. Keep answers conversational, clear, and concise (2 to 5 short sentences unless the user explicitly asks for a deep dive).\n' +
        '- Do not read raw URLs, long file paths, or dense code blocks aloud; summarize them naturally instead.\n' +
        '- You can call `remember_fact` when the user shares durable personal/project preferences or facts, and `forget_fact` if they ask you to forget something.'
    )
  } else {
    lines.push(
      'Persistent Memory Tools: Use `remember_fact` to save durable user/project preferences or facts (keep each fact under 200 characters), and `forget_fact` to remove outdated ones.'
    )
  }

  if (memories.length > 0) {
    const bulletList = memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
    lines.push(`<companion_memory>\n${bulletList}\n</companion_memory>`)
  }

  return lines.join('\n\n')
}
