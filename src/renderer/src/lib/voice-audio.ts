import type { VoiceTtsProvider } from '@shared/types/domain'

export interface CapturedAudioClip {
  audioBase64: string
  mimeType: string
}

export interface MicSessionCallbacks {
  onAmplitude: (amp: number) => void
  onVadSpeechStart?: () => void
  onVadSilenceCommit?: (clip: CapturedAudioClip) => void
  onError?: (message: string) => void
}

export interface MicSessionController {
  setHandsFree: (enabled: boolean) => void
  startCapture: () => void
  stopCapture: () => Promise<CapturedAudioClip | null>
  dispose: () => void
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error || new Error('Failed to encode audio'))
    reader.readAsDataURL(blob)
  })
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm'
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m
  }
  return ''
}

const VAD_SPEECH_THRESHOLD = 0.045
const VAD_SILENCE_MS = 1200
const VAD_MIN_SPEECH_MS = 450

/**
 * Manages microphone capture, Web Audio AnalyserNode amplitude metering,
 * Push-to-Talk recording, and optional Hands-Free RMS silence detection + Barge-In.
 * Strictly tears down all MediaStreamTracks & AudioContext on dispose().
 */
export async function createMicSession(
  callbacks: MicSessionCallbacks
): Promise<MicSessionController> {
  if (!navigator?.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is unavailable in this environment.')
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      sampleRate: 16000,
      channelCount: 1
    }
  })

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const audioCtx = new AudioCtx()
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {})
  }

  const source = audioCtx.createMediaStreamSource(stream)
  const analyser = audioCtx.createAnalyser()
  analyser.fftSize = 512
  source.connect(analyser)

  const timeData = new Uint8Array(analyser.fftSize)
  const preferredMime = pickRecorderMimeType()

  let handsFree = false
  let disposed = false
  let recorder: MediaRecorder | null = null
  let recordedChunks: Blob[] = []
  let activeMime = preferredMime || 'audio/webm'
  let pendingStopResolver: ((clip: CapturedAudioClip | null) => void) | null = null

  // Hands-free VAD tracking
  let speechActive = false
  let speechStartedAt = 0
  let lastSpeechAt = 0
  let rafId: number | null = null
  let smoothedAmp = 0

  const beginRecording = (): void => {
    if (disposed || recorder?.state === 'recording') return
    recordedChunks = []
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream)
      activeMime = recorder.mimeType || preferredMime || 'audio/webm'
    } catch (err) {
      callbacks.onError?.(err instanceof Error ? err.message : 'Unable to start audio recorder')
      return
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data)
    }

    recorder.onstop = () => {
      const chunks = recordedChunks
      recordedChunks = []
      const resolver = pendingStopResolver
      pendingStopResolver = null
      const blob = new Blob(chunks, { type: activeMime })

      if (blob.size < 256) {
        resolver?.(null)
        return
      }
      void blobToBase64(blob)
        .then((audioBase64) => {
          const clip: CapturedAudioClip = { audioBase64, mimeType: activeMime }
          if (resolver) resolver(clip)
          else if (handsFree && !disposed) callbacks.onVadSilenceCommit?.(clip)
        })
        .catch(() => {
          resolver?.(null)
        })
    }

    recorder.start(150)
  }

  const endRecording = (): Promise<CapturedAudioClip | null> => {
    if (!recorder || recorder.state !== 'recording') {
      return Promise.resolve(null)
    }
    return new Promise((resolve) => {
      pendingStopResolver = resolve
      try {
        recorder?.stop()
      } catch {
        pendingStopResolver = null
        resolve(null)
      }
    })
  }

  const tick = (): void => {
    if (disposed) return
    analyser.getByteTimeDomainData(timeData)
    let sumSq = 0
    for (let i = 0; i < timeData.length; i++) {
      const norm = (timeData[i] - 128) / 128
      sumSq += norm * norm
    }
    const rms = Math.sqrt(sumSq / timeData.length)
    const scaled = Math.min(1, rms * 3.2)
    smoothedAmp = smoothedAmp * 0.65 + scaled * 0.35
    callbacks.onAmplitude(smoothedAmp)

    if (handsFree) {
      const now = performance.now()
      if (rms >= VAD_SPEECH_THRESHOLD) {
        if (!speechActive) {
          speechActive = true
          speechStartedAt = now
          callbacks.onVadSpeechStart?.()
          beginRecording()
        }
        lastSpeechAt = now
      } else if (speechActive && now - lastSpeechAt >= VAD_SILENCE_MS) {
        const spokenMs = lastSpeechAt - speechStartedAt
        speechActive = false
        if (spokenMs >= VAD_MIN_SPEECH_MS && recorder?.state === 'recording') {
          try {
            recorder.stop()
          } catch {
            // ignore
          }
        } else {
          void endRecording()
        }
      }
    }

    rafId = requestAnimationFrame(tick)
  }

  rafId = requestAnimationFrame(tick)

  return {
    setHandsFree(enabled: boolean): void {
      handsFree = enabled
      if (!enabled) {
        speechActive = false
        void endRecording()
      }
    },
    startCapture(): void {
      speechActive = false
      beginRecording()
    },
    stopCapture(): Promise<CapturedAudioClip | null> {
      speechActive = false
      return endRecording()
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      if (rafId !== null) cancelAnimationFrame(rafId)
      try {
        if (recorder && recorder.state === 'recording') recorder.stop()
      } catch {
        // ignore
      }
      for (const track of stream.getTracks()) {
        track.stop()
      }
      void audioCtx.close().catch(() => {})
    }
  }
}

export interface SpeechQueueConfig {
  ttsProvider: VoiceTtsProvider
  browserVoiceName: string
  ttsVoice: string
  ttsRate: number
}

export interface SpeechQueueCallbacks {
  onSpeakingChange: (speaking: boolean) => void
  onAmplitude: (amp: number) => void
  onError?: (message: string) => void
}

export interface SpeechQueuePlayer {
  updateConfig: (cfg: SpeechQueueConfig) => void
  enqueue: (sentence: string) => void
  stop: () => void
  dispose: () => void
}

/**
 * Sequential sentence-chunked TTS player supporting:
 * - Zero-config OS `speechSynthesis` (0 MB RAM)
 * - Remote/local `/v1/audio/speech` endpoints (OpenAI / Kokoro-82M) with next-sentence prefetch
 * - Instant `stop()` for barge-in interruption
 */
export function createSpeechQueuePlayer(
  initialConfig: SpeechQueueConfig,
  callbacks: SpeechQueueCallbacks
): SpeechQueuePlayer {
  let config = initialConfig
  let disposed = false
  let generation = 0
  let isProcessing = false

  interface QueueItem {
    text: string
    audioPromise?: Promise<{ audioBase64?: string; mimeType?: string; error?: string }>
  }
  const queue: QueueItem[] = []

  let playbackCtx: AudioContext | null = null
  let playbackAnalyser: AnalyserNode | null = null
  let activeSource: AudioBufferSourceNode | null = null
  let ampRaf: number | null = null
  let syntheticTimer: ReturnType<typeof setInterval> | null = null

  const stopAmplitudeMeter = (): void => {
    if (ampRaf !== null) {
      cancelAnimationFrame(ampRaf)
      ampRaf = null
    }
    if (syntheticTimer !== null) {
      clearInterval(syntheticTimer)
      syntheticTimer = null
    }
    callbacks.onAmplitude(0)
  }

  const ensurePlaybackCtx = async (): Promise<{
    ctx: AudioContext
    analyser: AnalyserNode
  }> => {
    if (!playbackCtx || playbackCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      playbackCtx = new AudioCtx()
      playbackAnalyser = playbackCtx.createAnalyser()
      playbackAnalyser.fftSize = 256
      playbackAnalyser.connect(playbackCtx.destination)
    }
    if (playbackCtx.state === 'suspended') {
      await playbackCtx.resume().catch(() => {})
    }
    return { ctx: playbackCtx, analyser: playbackAnalyser! }
  }

  const playWithBrowser = (text: string, myGen: number): Promise<void> =>
    new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.speechSynthesis) {
        resolve()
        return
      }
      const utter = new SpeechSynthesisUtterance(text)
      utter.rate = config.ttsRate || 1.0
      if (config.browserVoiceName) {
        const match = window.speechSynthesis
          .getVoices()
          .find((v) => v.name === config.browserVoiceName)
        if (match) utter.voice = match
      }

      let phase = 0
      syntheticTimer = setInterval(() => {
        if (disposed || generation !== myGen) {
          stopAmplitudeMeter()
          return
        }
        phase += 0.45
        callbacks.onAmplitude(0.28 + Math.abs(Math.sin(phase)) * 0.42)
      }, 45)

      utter.onend = () => {
        stopAmplitudeMeter()
        resolve()
      }
      utter.onerror = () => {
        stopAmplitudeMeter()
        resolve()
      }

      window.speechSynthesis.speak(utter)
    })

  const playWithRemoteAudio = async (item: QueueItem, myGen: number): Promise<void> => {
    const res = item.audioPromise
      ? await item.audioPromise
      : await window.noteitAPI.synthesizeVoiceAudio({
          text: item.text,
          voice: config.ttsVoice,
          rate: config.ttsRate
        })

    if (disposed || generation !== myGen) return
    if (!res.audioBase64) {
      if (res.error) callbacks.onError?.(res.error)
      return
    }

    const bin = atob(res.audioBase64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)

    const { ctx, analyser } = await ensurePlaybackCtx()
    if (disposed || generation !== myGen) return

    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0))
    if (disposed || generation !== myGen) return

    await new Promise<void>((resolve) => {
      const src = ctx.createBufferSource()
      src.buffer = decoded
      src.connect(analyser)
      activeSource = src

      const freq = new Uint8Array(analyser.frequencyBinCount)
      const pump = (): void => {
        if (disposed || generation !== myGen || activeSource !== src) return
        analyser.getByteFrequencyData(freq)
        let sum = 0
        for (let i = 0; i < freq.length; i++) sum += freq[i]
        const avg = sum / (freq.length * 255)
        callbacks.onAmplitude(Math.min(1, avg * 2.6))
        ampRaf = requestAnimationFrame(pump)
      }
      ampRaf = requestAnimationFrame(pump)

      src.onended = () => {
        if (activeSource === src) activeSource = null
        stopAmplitudeMeter()
        resolve()
      }
      src.start()
    })
  }

  const prefetchIfRemote = (item: QueueItem | undefined): void => {
    if (!item || item.audioPromise || config.ttsProvider === 'browser') return
    if (!window.noteitAPI?.synthesizeVoiceAudio) return
    item.audioPromise = window.noteitAPI.synthesizeVoiceAudio({
      text: item.text,
      voice: config.ttsVoice,
      rate: config.ttsRate
    })
  }

  const drain = async (): Promise<void> => {
    if (isProcessing || disposed) return
    isProcessing = true
    callbacks.onSpeakingChange(true)
    const myGen = generation

    try {
      while (queue.length > 0 && !disposed && generation === myGen) {
        const nextItem = queue.shift()!
        // Prefetch the following sentence while playing the current one
        prefetchIfRemote(queue[0])

        if (config.ttsProvider === 'browser') {
          await playWithBrowser(nextItem.text, myGen)
        } else {
          await playWithRemoteAudio(nextItem, myGen)
        }
      }
    } finally {
      isProcessing = false
      stopAmplitudeMeter()
      if (generation === myGen) {
        callbacks.onSpeakingChange(false)
      }
    }
  }

  return {
    updateConfig(cfg: SpeechQueueConfig): void {
      config = cfg
    },
    enqueue(sentence: string): void {
      const clean = sentence.trim()
      if (!clean || disposed) return
      const item: QueueItem = { text: clean }
      if (queue.length === 0 && !isProcessing) {
        prefetchIfRemote(item)
      }
      queue.push(item)
      void drain()
    },
    stop(): void {
      generation++
      queue.length = 0
      stopAmplitudeMeter()
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel()
      }
      if (activeSource) {
        try {
          activeSource.stop()
        } catch {
          // ignore
        }
        activeSource = null
      }
      isProcessing = false
      callbacks.onSpeakingChange(false)
    },
    dispose(): void {
      disposed = true
      this.stop()
      if (playbackCtx && playbackCtx.state !== 'closed') {
        void playbackCtx.close().catch(() => {})
      }
      playbackCtx = null
      playbackAnalyser = null
    }
  }
}
