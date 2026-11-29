import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { generateText } from 'ai'
import type {
  VoiceConfig,
  VoiceConfigInput,
  VoiceSttProvider,
  VoiceSynthesizeInput,
  VoiceSynthesizeResult,
  VoiceTranscribeInput,
  VoiceTranscribeResult,
  VoiceTtsProvider
} from '@shared/types/domain'
import { getDb } from '../db/client'
import {
  deleteSecret,
  getProviderSecretKeyName,
  getSecret,
  hasSecret,
  redactSecrets,
  setSecret
} from './secret.service'

const VOICE_CONFIG_KV_KEY = 'ai.voice_config'
const GROQ_SECRET_KEY = 'voice.groq'
const STT_CUSTOM_SECRET_KEY = 'voice.stt_custom'
const TTS_CUSTOM_SECRET_KEY = 'voice.tts_custom'

const MAX_AUDIO_BYTES = 15 * 1024 * 1024 // 15 MB

interface StoredVoiceConfig {
  sttProvider: VoiceSttProvider
  sttBaseUrl: string
  sttModel: string
  sttLanguage: string
  ttsProvider: VoiceTtsProvider
  ttsBaseUrl: string
  ttsModel: string
  ttsVoice: string
  ttsRate: number
  browserVoiceName: string
}

const DEFAULT_VOICE_CONFIG: StoredVoiceConfig = {
  sttProvider: 'gemini',
  sttBaseUrl: 'http://localhost:8000/v1',
  sttModel: '',
  sttLanguage: '',
  ttsProvider: 'browser',
  ttsBaseUrl: 'http://localhost:8880/v1',
  ttsModel: 'tts-1',
  ttsVoice: 'alloy',
  ttsRate: 1.0,
  browserVoiceName: ''
}

let customFetch: typeof fetch | null = null

export function setVoiceFetchForTests(fn: typeof fetch | null): void {
  customFetch = fn
}

function getFetchFn(): typeof fetch {
  return customFetch ?? fetch
}

function isValidSttProvider(v: unknown): v is VoiceSttProvider {
  return v === 'gemini' || v === 'openai' || v === 'groq' || v === 'openai-compat'
}

function isValidTtsProvider(v: unknown): v is VoiceTtsProvider {
  return v === 'browser' || v === 'openai' || v === 'openai-compat'
}

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1'
  } catch {
    return false
  }
}

function readStoredVoiceConfig(): StoredVoiceConfig {
  try {
    const row = getDb()
      .prepare('SELECT value_json FROM app_kv WHERE key = ?')
      .get(VOICE_CONFIG_KV_KEY) as { value_json?: string } | undefined
    if (!row?.value_json) {
      // Auto-select sensible default STT based on already-configured built-in keys
      const hasGemini = hasSecret(getProviderSecretKeyName('gemini'))
      const hasOpenAi = hasSecret(getProviderSecretKeyName('openai'))
      const defaultStt: VoiceSttProvider = hasGemini ? 'gemini' : hasOpenAi ? 'openai' : 'gemini'
      return { ...DEFAULT_VOICE_CONFIG, sttProvider: defaultStt }
    }
    const parsed = JSON.parse(row.value_json) as Partial<StoredVoiceConfig>
    return {
      sttProvider: isValidSttProvider(parsed.sttProvider)
        ? parsed.sttProvider
        : DEFAULT_VOICE_CONFIG.sttProvider,
      sttBaseUrl:
        typeof parsed.sttBaseUrl === 'string' && parsed.sttBaseUrl.trim()
          ? parsed.sttBaseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_VOICE_CONFIG.sttBaseUrl,
      sttModel: typeof parsed.sttModel === 'string' ? parsed.sttModel.trim() : '',
      sttLanguage: typeof parsed.sttLanguage === 'string' ? parsed.sttLanguage.trim() : '',
      ttsProvider: isValidTtsProvider(parsed.ttsProvider)
        ? parsed.ttsProvider
        : DEFAULT_VOICE_CONFIG.ttsProvider,
      ttsBaseUrl:
        typeof parsed.ttsBaseUrl === 'string' && parsed.ttsBaseUrl.trim()
          ? parsed.ttsBaseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_VOICE_CONFIG.ttsBaseUrl,
      ttsModel:
        typeof parsed.ttsModel === 'string' && parsed.ttsModel.trim()
          ? parsed.ttsModel.trim()
          : DEFAULT_VOICE_CONFIG.ttsModel,
      ttsVoice:
        typeof parsed.ttsVoice === 'string' && parsed.ttsVoice.trim()
          ? parsed.ttsVoice.trim()
          : DEFAULT_VOICE_CONFIG.ttsVoice,
      ttsRate:
        typeof parsed.ttsRate === 'number' && Number.isFinite(parsed.ttsRate)
          ? Math.min(1.8, Math.max(0.6, Number(parsed.ttsRate.toFixed(2))))
          : DEFAULT_VOICE_CONFIG.ttsRate,
      browserVoiceName:
        typeof parsed.browserVoiceName === 'string' ? parsed.browserVoiceName.trim() : ''
    }
  } catch {
    return { ...DEFAULT_VOICE_CONFIG }
  }
}

export function getVoiceConfig(): VoiceConfig {
  const stored = readStoredVoiceConfig()
  return {
    ...stored,
    hasGeminiKey: hasSecret(getProviderSecretKeyName('gemini')),
    hasOpenAiKey: hasSecret(getProviderSecretKeyName('openai')),
    hasGroqKey: hasSecret(GROQ_SECRET_KEY),
    hasSttCustomKey: hasSecret(STT_CUSTOM_SECRET_KEY),
    hasTtsCustomKey: hasSecret(TTS_CUSTOM_SECRET_KEY)
  }
}

export function saveVoiceConfig(input: VoiceConfigInput): VoiceConfig {
  const current = readStoredVoiceConfig()
  const next: StoredVoiceConfig = {
    sttProvider: isValidSttProvider(input.sttProvider) ? input.sttProvider : current.sttProvider,
    sttBaseUrl:
      input.sttBaseUrl !== undefined
        ? input.sttBaseUrl.trim().replace(/\/+$/, '')
        : current.sttBaseUrl,
    sttModel: input.sttModel !== undefined ? input.sttModel.trim() : current.sttModel,
    sttLanguage: input.sttLanguage !== undefined ? input.sttLanguage.trim() : current.sttLanguage,
    ttsProvider: isValidTtsProvider(input.ttsProvider) ? input.ttsProvider : current.ttsProvider,
    ttsBaseUrl:
      input.ttsBaseUrl !== undefined
        ? input.ttsBaseUrl.trim().replace(/\/+$/, '')
        : current.ttsBaseUrl,
    ttsModel:
      input.ttsModel !== undefined ? input.ttsModel.trim() || 'tts-1' : current.ttsModel,
    ttsVoice:
      input.ttsVoice !== undefined ? input.ttsVoice.trim() || 'alloy' : current.ttsVoice,
    ttsRate:
      typeof input.ttsRate === 'number' && Number.isFinite(input.ttsRate)
        ? Math.min(1.8, Math.max(0.6, Number(input.ttsRate.toFixed(2))))
        : current.ttsRate,
    browserVoiceName:
      input.browserVoiceName !== undefined
        ? input.browserVoiceName.trim()
        : current.browserVoiceName
  }

  getDb()
    .prepare(
      `INSERT INTO app_kv (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(VOICE_CONFIG_KV_KEY, JSON.stringify(next), Date.now())

  if (input.clearGroqKey) deleteSecret(GROQ_SECRET_KEY)
  else if (input.groqApiKey?.trim()) setSecret(GROQ_SECRET_KEY, input.groqApiKey.trim())

  if (input.clearSttCustomKey) deleteSecret(STT_CUSTOM_SECRET_KEY)
  else if (input.sttCustomApiKey?.trim())
    setSecret(STT_CUSTOM_SECRET_KEY, input.sttCustomApiKey.trim())

  if (input.clearTtsCustomKey) deleteSecret(TTS_CUSTOM_SECRET_KEY)
  else if (input.ttsCustomApiKey?.trim())
    setSecret(TTS_CUSTOM_SECRET_KEY, input.ttsCustomApiKey.trim())

  return getVoiceConfig()
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase()
  if (lower.includes('wav')) return 'wav'
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a'
  if (lower.includes('ogg')) return 'ogg'
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3'
  return 'webm'
}

export async function transcribeVoiceAudio(
  input: VoiceTranscribeInput
): Promise<VoiceTranscribeResult> {
  const startedAt = Date.now()
  const cfg = readStoredVoiceConfig()
  const b64 = (input.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim()
  if (!b64) {
    return {
      ok: false,
      text: '',
      providerLabel: cfg.sttProvider,
      latencyMs: 0,
      error: 'Audio recording was empty.'
    }
  }

  const audioBuf = Buffer.from(b64, 'base64')
  if (audioBuf.byteLength === 0 || audioBuf.byteLength > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      text: '',
      providerLabel: cfg.sttProvider,
      latencyMs: 0,
      error: 'Audio recording exceeds the 15 MB limit or is invalid.'
    }
  }

  const mimeType = input.mimeType || 'audio/webm'
  const language = (input.language || cfg.sttLanguage || '').trim()

  try {
    if (cfg.sttProvider === 'gemini') {
      const apiKey = getSecret(getProviderSecretKeyName('gemini'))
      if (!apiKey) {
        return {
          ok: false,
          text: '',
          providerLabel: 'Gemini Audio',
          latencyMs: Date.now() - startedAt,
          error:
            'Gemini API key is missing. Add it in Settings -> AI providers, or switch Voice STT provider.'
        }
      }

      const google = createGoogleGenerativeAI({ apiKey })
      const modelId = cfg.sttModel || 'gemini-2.5-flash'
      const res = await generateText({
        model: google(modelId),
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Transcribe the spoken audio verbatim as plain text${language ? ` (language hint: ${language})` : ''}. Return only the transcription with no commentary or quotes.`
              },
              {
                type: 'file',
                data: audioBuf,
                mediaType: mimeType
              }
            ]
          }
        ]
      })

      return {
        ok: true,
        text: res.text.trim(),
        providerLabel: `Gemini (${modelId})`,
        latencyMs: Date.now() - startedAt
      }
    }

    // OpenAI / Groq / OpenAI-compatible /v1/audio/transcriptions
    let endpoint = 'https://api.openai.com/v1/audio/transcriptions'
    let apiKey: string | null = null
    let defaultModel = 'gpt-4o-mini-transcribe'
    let label = 'OpenAI Whisper'

    if (cfg.sttProvider === 'groq') {
      endpoint = 'https://api.groq.com/openai/v1/audio/transcriptions'
      apiKey = getSecret(GROQ_SECRET_KEY)
      defaultModel = 'whisper-large-v3-turbo'
      label = 'Groq Whisper'
    } else if (cfg.sttProvider === 'openai') {
      apiKey = getSecret(getProviderSecretKeyName('openai'))
    } else {
      const base = (cfg.sttBaseUrl || '').replace(/\/+$/, '')
      if (!base) {
        return {
          ok: false,
          text: '',
          providerLabel: 'Custom STT',
          latencyMs: Date.now() - startedAt,
          error: 'Custom STT base URL is required.'
        }
      }
      endpoint = `${base}/audio/transcriptions`
      apiKey = getSecret(STT_CUSTOM_SECRET_KEY)
      defaultModel = 'whisper-1'
      label = 'Local / Custom Whisper'
    }

    const requiresKey = cfg.sttProvider !== 'openai-compat' || !isLocalhostUrl(endpoint)
    if (requiresKey && !apiKey) {
      return {
        ok: false,
        text: '',
        providerLabel: label,
        latencyMs: Date.now() - startedAt,
        error: `API key missing for ${label}. Configure it in Companion -> Voice settings.`
      }
    }

    const form = new FormData()
    const ext = extensionForMime(mimeType)
    form.append('file', new Blob([audioBuf], { type: mimeType }), `speech.${ext}`)
    form.append('model', cfg.sttModel || defaultModel)
    if (language && language !== 'auto') {
      form.append('language', language)
    }

    const headers: Record<string, string> = {}
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    const response = await getFetchFn()(endpoint, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.timeout(20_000)
    })

    if (!response.ok) {
      const errBody = await response.text().catch(() => '')
      throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 200)}`)
    }

    const json = (await response.json()) as { text?: string }
    return {
      ok: true,
      text: String(json.text || '').trim(),
      providerLabel: label,
      latencyMs: Date.now() - startedAt
    }
  } catch (err) {
    return {
      ok: false,
      text: '',
      providerLabel: cfg.sttProvider,
      latencyMs: Date.now() - startedAt,
      error: redactSecrets(err instanceof Error ? err.message : String(err))
    }
  }
}

export async function synthesizeVoiceAudio(
  input: VoiceSynthesizeInput
): Promise<VoiceSynthesizeResult> {
  const cfg = readStoredVoiceConfig()
  const text = (input.text || '').trim().slice(0, 1500)
  if (!text) return { ok: false, error: 'Nothing to synthesize.' }

  if (cfg.ttsProvider === 'browser') {
    return { ok: false, error: 'Browser TTS runs directly in the renderer.' }
  }

  let endpoint = 'https://api.openai.com/v1/audio/speech'
  let apiKey: string | null = null
  if (cfg.ttsProvider === 'openai') {
    apiKey = getSecret(getProviderSecretKeyName('openai'))
  } else {
    const base = (cfg.ttsBaseUrl || '').replace(/\/+$/, '')
    if (!base) return { ok: false, error: 'Custom TTS base URL is required.' }
    endpoint = `${base}/audio/speech`
    apiKey = getSecret(TTS_CUSTOM_SECRET_KEY)
  }

  const requiresKey = cfg.ttsProvider !== 'openai-compat' || !isLocalhostUrl(endpoint)
  if (requiresKey && !apiKey) {
    return { ok: false, error: 'API key missing for TTS provider.' }
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    const response = await getFetchFn()(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.ttsModel || 'tts-1',
        input: text,
        voice: input.voice || cfg.ttsVoice || 'alloy',
        speed: input.rate ?? cfg.ttsRate ?? 1.0,
        response_format: 'mp3'
      }),
      signal: AbortSignal.timeout(20_000)
    })

    if (!response.ok) {
      const errBody = await response.text().catch(() => '')
      throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 200)}`)
    }

    const arrBuf = await response.arrayBuffer()
    const mimeType = response.headers.get('content-type') || 'audio/mpeg'
    return {
      ok: true,
      audioBase64: Buffer.from(arrBuf).toString('base64'),
      mimeType
    }
  } catch (err) {
    return {
      ok: false,
      error: redactSecrets(err instanceof Error ? err.message : String(err))
    }
  }
}
