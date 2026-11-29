import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../db/client'
import { setSecret } from './secret.service'
import {
  getVoiceConfig,
  saveVoiceConfig,
  setVoiceFetchForTests,
  synthesizeVoiceAudio,
  transcribeVoiceAudio
} from './voice.service'

describe('voice.service (Hybrid Modular STT + TTS)', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-voice-test-'))
    initDatabase(tmpDir)
  })

  afterEach(() => {
    setVoiceFetchForTests(null)
    closeDb()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('persists config in app_kv and encrypts keys without leaking them', () => {
    const initial = getVoiceConfig()
    expect(initial.ttsProvider).toBe('browser')
    expect(initial.hasGroqKey).toBe(false)

    const saved = saveVoiceConfig({
      sttProvider: 'groq',
      groqApiKey: 'gsk_super_secret_123',
      ttsProvider: 'openai-compat',
      ttsBaseUrl: 'http://localhost:8880/v1/',
      ttsVoice: 'af_heart',
      ttsRate: 1.25
    })

    expect(saved.sttProvider).toBe('groq')
    expect(saved.hasGroqKey).toBe(true)
    expect(saved.ttsBaseUrl).toBe('http://localhost:8880/v1')
    expect(saved.ttsRate).toBe(1.25)
    expect(JSON.stringify(saved)).not.toContain('gsk_super_secret_123')

    expect(saveVoiceConfig({ clearGroqKey: true }).hasGroqKey).toBe(false)
  })

  it('posts multipart audio to Groq Whisper and redacts secrets on error', async () => {
    saveVoiceConfig({ sttProvider: 'groq', groqApiKey: 'gsk_secret_token_xyz' })

    let capturedUrl = ''
    let capturedAuth = ''
    setVoiceFetchForTests(async (input, init) => {
      capturedUrl = String(input)
      capturedAuth = (init?.headers as Record<string, string>)?.Authorization || ''
      return new Response(JSON.stringify({ text: 'Halo NoteIT' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    })

    const res = await transcribeVoiceAudio({
      audioBase64: Buffer.from('fake-audio').toString('base64'),
      mimeType: 'audio/webm',
      language: 'id'
    })

    expect(res.ok).toBe(true)
    expect(res.text).toBe('Halo NoteIT')
    expect(capturedUrl).toBe('https://api.groq.com/openai/v1/audio/transcriptions')
    expect(capturedAuth).toBe('Bearer gsk_secret_token_xyz')

    // Secret redaction on failure
    setSecret('voice.groq', 'gsk_secret_token_xyz')
    setVoiceFetchForTests(async () => new Response('Bad token gsk_secret_token_xyz', { status: 401 }))
    const errRes = await transcribeVoiceAudio({
      audioBase64: Buffer.from('fake-audio').toString('base64'),
      mimeType: 'audio/webm'
    })
    expect(errRes.ok).toBe(false)
    expect(errRes.error).not.toContain('gsk_secret_token_xyz')
  })

  it('allows key-free localhost /v1/audio/speech for Kokoro-82M', async () => {
    saveVoiceConfig({
      ttsProvider: 'openai-compat',
      ttsBaseUrl: 'http://localhost:8880/v1',
      ttsVoice: 'af_heart'
    })

    setVoiceFetchForTests(async () => {
      return new Response(Buffer.from('mp3-bytes'), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' }
      })
    })

    const res = await synthesizeVoiceAudio({ text: 'Hello from Kokoro' })
    expect(res.ok).toBe(true)
    expect(res.mimeType).toBe('audio/mpeg')
    expect(Buffer.from(res.audioBase64!, 'base64').toString('utf-8')).toBe('mp3-bytes')
  })
})
