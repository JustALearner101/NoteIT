import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../db/client'
import {
  buildCompanionPromptSection,
  deleteCompanionProfile,
  forgetCompanionMemoryByQuery,
  listCompanionMemories,
  listCompanionProfiles,
  MAX_MEMORIES_PER_PROFILE,
  upsertCompanionMemory,
  upsertCompanionProfile
} from './companion.service'

describe('companion.service (Hermes-Lite Personas & Bounded Memory)', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-companion-test-'))
    initDatabase(tmpDir)
  })

  afterEach(() => {
    closeDb()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('seeds built-in default profiles and prevents deleting the last profile', () => {
    const seeded = listCompanionProfiles()
    expect(seeded.length).toBe(2)
    expect(seeded[0].id).toBe('cmp-partner')
    expect(seeded[0].isDefault).toBe(true)

    expect(deleteCompanionProfile('cmp-coach').ok).toBe(true)
    expect(listCompanionProfiles()).toHaveLength(1)
    expect(() => deleteCompanionProfile('cmp-partner')).toThrow(/At least one/)
  })

  it('creates custom personas and switches default cleanly', () => {
    const custom = upsertCompanionProfile({
      name: 'Rust Reviewer',
      roleLabel: 'Systems critic',
      systemPrompt: 'Focus on memory safety and ownership.',
      language: 'en',
      isDefault: true
    })
    const all = listCompanionProfiles()
    expect(all.find((p) => p.id === custom.id)?.isDefault).toBe(true)
    expect(all.find((p) => p.id === 'cmp-partner')?.isDefault).toBe(false)
  })

  it('deduplicates memories, enforces the 40-item cap, and forgets by query', () => {
    upsertCompanionMemory({
      profileId: 'cmp-partner',
      category: 'preference',
      content: 'Prefer TypeScript over plain JS'
    })
    upsertCompanionMemory({
      profileId: 'cmp-partner',
      category: 'preference',
      content: 'prefer typescript over plain js'
    })
    expect(listCompanionMemories('cmp-partner')).toHaveLength(1)

    for (let i = 0; i < MAX_MEMORIES_PER_PROFILE + 5; i++) {
      upsertCompanionMemory({
        profileId: 'cmp-partner',
        category: 'fact',
        content: `Fact item #${i}`
      })
    }
    expect(listCompanionMemories('cmp-partner')).toHaveLength(MAX_MEMORIES_PER_PROFILE)

    const removed = forgetCompanionMemoryByQuery('cmp-partner', 'Fact item #44')
    expect(removed.deletedCount).toBe(1)
  })

  it('builds voice-mode system prompt section with bounded memory XML', () => {
    upsertCompanionMemory({
      profileId: 'cmp-partner',
      category: 'user',
      content: 'Building NoteIT desktop workbench'
    })
    const section = buildCompanionPromptSection('cmp-partner', true)
    expect(section).toContain('Companion Persona: NoteIT Partner')
    expect(section).toContain('Voice Conversation Guidelines:')
    expect(section).toContain('<companion_memory>')
    expect(section).toContain('[user] Building NoteIT desktop workbench')
  })
})
