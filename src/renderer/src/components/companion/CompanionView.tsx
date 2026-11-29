import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  Mic,
  MicOff,
  Plus,
  Radio,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SegmentedControl,
  cn
} from '@renderer/components/ui'
import { LearnMarkdown } from '@renderer/components/learn/LearnMarkdown'
import { WebSourcesStrip } from '@renderer/components/chat/WebSourcesStrip'
import type { AIApprovalProposal, AIChatStreamEvent } from '@shared/ipc-channels'
import type {
  CompanionMemory,
  CompanionMemoryCategory,
  CompanionProfile,
  VoiceConfig,
  VoiceSttProvider,
  VoiceTtsProvider,
  WebSourceCitation
} from '@shared/types/domain'
import { createSentenceChunker } from '@renderer/lib/voice-chunker'
import {
  createMicSession,
  createSpeechQueuePlayer,
  type CapturedAudioClip,
  type MicSessionController,
  type SpeechQueuePlayer
} from '@renderer/lib/voice-audio'
import { VoiceOrbCanvas, type CompanionOrbState } from './VoiceOrbCanvas'

interface CompanionTurn {
  id: string
  role: 'user' | 'assistant'
  content: string
  isStreaming?: boolean
  sources?: WebSourceCitation[]
  proposals?: AIApprovalProposal[]
  securityNotice?: string
}

const STT_OPTIONS: Array<{ value: VoiceSttProvider; label: string }> = [
  { value: 'gemini', label: 'Gemini' },
  { value: 'groq', label: 'Groq' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'openai-compat', label: 'Local / Custom' }
]

const TTS_OPTIONS: Array<{ value: VoiceTtsProvider; label: string }> = [
  { value: 'browser', label: 'OS Voice' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'openai-compat', label: 'Local / Kokoro' }
]

export const CompanionView: React.FC<{ isSplitMode?: boolean }> = ({ isSplitMode = false }) => {
  const {
    pages,
    activePageId,
    preferences,
    updatePage,
    loadWorkspace,
    openUrlInBrowser,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      pages: s.pages,
      activePageId: s.activePageId,
      preferences: s.preferences,
      updatePage: s.updatePage,
      loadWorkspace: s.loadWorkspace,
      openUrlInBrowser: s.openUrlInBrowser,
      showToast: s.showToast
    }))
  )

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) || pages[0],
    [pages, activePageId]
  )

  // Profiles & Bounded Memory
  const [profiles, setProfiles] = useState<CompanionProfile[]>([])
  const [activeProfileId, setActiveProfileId] = useState<string>('cmp-partner')
  const [memories, setMemories] = useState<CompanionMemory[]>([])
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'memory' | 'voice' | 'persona'>('none')

  // Voice Config
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig | null>(null)
  const [groqKeyInput, setGroqKeyInput] = useState('')
  const [sttCustomKeyInput, setSttCustomKeyInput] = useState('')
  const [ttsCustomKeyInput, setTtsCustomKeyInput] = useState('')
  const [osVoices, setOsVoices] = useState<string[]>([])

  // New/Edit Persona form
  const [personaName, setPersonaName] = useState('')
  const [personaRole, setPersonaRole] = useState('')
  const [personaPrompt, setPersonaPrompt] = useState('')
  const [personaLang, setPersonaLang] = useState<'auto' | 'en' | 'id'>('auto')

  // New memory manual add
  const [newMemoryText, setNewMemoryText] = useState('')
  const [newMemoryCategory, setNewMemoryCategory] = useState<CompanionMemoryCategory>('fact')

  // Conversation & Voice Runtime State
  const [turns, setTurns] = useState<CompanionTurn[]>([])
  const [textInput, setTextInput] = useState('')
  const [isRecording, setIsRecording] = useState(false)
  const [isHandsFree, setIsHandsFree] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [isThinking, setIsThinking] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [isMutedTts, setIsMutedTts] = useState(false)

  const orbAmpRef = useRef<number>(0)
  const micRef = useRef<MicSessionController | null>(null)
  const playerRef = useRef<SpeechQueuePlayer | null>(null)
  const activeReqIdRef = useRef<string | null>(null)
  const activeAssistantIdRef = useRef<string | null>(null)
  const chunkerRef = useRef(createSentenceChunker(24))
  const scrollRef = useRef<HTMLDivElement>(null)
  const turnsRef = useRef<CompanionTurn[]>([])
  turnsRef.current = turns

  const isStreamingOrThinking = isThinking
  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0],
    [profiles, activeProfileId]
  )

  const orbState: CompanionOrbState = isRecording
    ? 'listening'
    : isTranscribing
      ? 'transcribing'
      : isThinking
        ? 'thinking'
        : isSpeaking
          ? 'speaking'
          : 'idle'

  const statusText =
    orbState === 'listening'
      ? isHandsFree
        ? 'Listening (hands-free)…'
        : 'Listening… release Space or click Stop'
      : orbState === 'transcribing'
        ? 'Transcribing audio…'
        : orbState === 'thinking'
          ? 'Thinking…'
          : orbState === 'speaking'
            ? 'Speaking…'
            : isHandsFree
              ? 'Hands-free ready — speak anytime'
              : 'Ready — hold Space or click Mic to talk'

  // Hydrate profiles, memories, voice config, and OS speech voices
  useEffect(() => {
    let mounted = true
    void (async () => {
      try {
        const [profs, cfg] = await Promise.all([
          window.noteitAPI?.listCompanionProfiles?.() ?? Promise.resolve([]),
          window.noteitAPI?.getVoiceConfig?.() ?? Promise.resolve(null)
        ])
        if (!mounted) return
        setProfiles(profs)
        const def = profs.find((p) => p.isDefault) || profs[0]
        if (def) setActiveProfileId(def.id)
        if (cfg) setVoiceConfig(cfg)
      } catch {
        // ignore in test env
      }
    })()

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      const refreshVoices = (): void => {
        const list = window.speechSynthesis.getVoices().map((v) => v.name)
        if (list.length > 0 && mounted) setOsVoices(list)
      }
      refreshVoices()
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices)
      return () => {
        mounted = false
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices)
      }
    }
    return () => {
      mounted = false
    }
  }, [])

  const refreshMemories = useCallback(async (profileId: string): Promise<void> => {
    try {
      const list = (await window.noteitAPI?.listCompanionMemories?.(profileId)) ?? []
      setMemories(list)
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    if (activeProfileId) void refreshMemories(activeProfileId)
  }, [activeProfileId, refreshMemories])

  // Initialize SpeechQueuePlayer once voiceConfig is available
  useEffect(() => {
    if (!voiceConfig) return
    const cfg = {
      ttsProvider: voiceConfig.ttsProvider,
      browserVoiceName: activeProfile?.voiceName || voiceConfig.browserVoiceName,
      ttsVoice: voiceConfig.ttsVoice,
      ttsRate: voiceConfig.ttsRate
    }
    if (!playerRef.current) {
      playerRef.current = createSpeechQueuePlayer(cfg, {
        onSpeakingChange: setIsSpeaking,
        onAmplitude: (amp) => {
          if (!isRecording) orbAmpRef.current = amp
        },
        onError: (msg) => showToast(msg, 'error')
      })
    } else {
      playerRef.current.updateConfig(cfg)
    }
  }, [voiceConfig, activeProfile?.voiceName, isRecording, showToast])

  // Strict unmount teardown: 0% idle CPU/RAM and mic released immediately when leaving tab
  useEffect(() => {
    return () => {
      if (activeReqIdRef.current) {
        void window.noteitAPI?.cancelAIChatStream?.(activeReqIdRef.current)
        activeReqIdRef.current = null
      }
      micRef.current?.dispose()
      micRef.current = null
      playerRef.current?.dispose()
      playerRef.current = null
    }
  }, [])

  // Auto-scroll transcript cleanly
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns])

  const stopAllActiveOutput = useCallback((): void => {
    playerRef.current?.stop()
    chunkerRef.current.reset()
    if (activeReqIdRef.current) {
      void window.noteitAPI?.cancelAIChatStream?.(activeReqIdRef.current)
      activeReqIdRef.current = null
    }
    setIsThinking(false)
    setIsSpeaking(false)
  }, [])

  const sendCompanionTurn = useCallback(
    async (rawText: string, voiceMode: boolean): Promise<void> => {
      const text = rawText.trim()
      if (!text) return
      stopAllActiveOutput()

      const requestId = `cmp-req-${Date.now()}`
      const userTurnId = `cmp-u-${Date.now()}`
      const assistantTurnId = `cmp-a-${Date.now() + 1}`

      const history = [
        ...turnsRef.current.map((t) => ({ role: t.role, content: t.content })),
        { role: 'user' as const, content: text }
      ]

      activeReqIdRef.current = requestId
      activeAssistantIdRef.current = assistantTurnId
      chunkerRef.current.reset()

      setTurns((prev) => [
        ...prev,
        { id: userTurnId, role: 'user', content: text },
        {
          id: assistantTurnId,
          role: 'assistant',
          content: '',
          isStreaming: true,
          sources: [],
          proposals: []
        }
      ])
      setIsThinking(true)

      await window.noteitAPI.startAIChatStream({
        requestId,
        provider: preferences.aiProvider,
        profileId: preferences.aiProfileId,
        modelId: preferences.aiModel,
        approvalMode: preferences.aiApprovalMode,
        chatMode: 'Companion',
        uiMode: 'markdown',
        messages: history,
        mentionedPageIds: [],
        activePageId: activePage?.id,
        companionProfileId: activeProfile?.id || activeProfileId,
        voiceMode
      })
    },
    [
      stopAllActiveOutput,
      preferences.aiProvider,
      preferences.aiProfileId,
      preferences.aiModel,
      preferences.aiApprovalMode,
      activePage?.id,
      activeProfile?.id,
      activeProfileId
    ]
  )

  const processRecordedClip = useCallback(
    async (clip: CapturedAudioClip | null): Promise<void> => {
      if (!clip) return
      setIsTranscribing(true)
      try {
        const langHint =
          activeProfile?.language && activeProfile.language !== 'auto'
            ? activeProfile.language
            : voiceConfig?.sttLanguage
        const res = await window.noteitAPI.transcribeVoiceAudio({
          audioBase64: clip.audioBase64,
          mimeType: clip.mimeType,
          language: langHint
        })
        if (!res.ok) {
          showToast(res.error || 'Voice transcription failed', 'error')
          return
        }
        if (!res.text.trim()) {
          showToast('No speech detected')
          return
        }
        await sendCompanionTurn(res.text, true)
      } finally {
        setIsTranscribing(false)
      }
    },
    [activeProfile?.language, voiceConfig?.sttLanguage, sendCompanionTurn, showToast]
  )

  // Stream event listener for active companion request
  useEffect(() => {
    if (!window.noteitAPI?.onAIChatStreamEvent) return
    return window.noteitAPI.onAIChatStreamEvent((event: AIChatStreamEvent) => {
      if (event.requestId !== activeReqIdRef.current) return
      const targetId = activeAssistantIdRef.current
      if (!targetId) return

      if (event.type === 'text-delta') {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === targetId ? { ...t, content: t.content + event.textDelta } : t
          )
        )
        if (!isMutedTts) {
          const sentences = chunkerRef.current.push(event.textDelta)
          for (const s of sentences) playerRef.current?.enqueue(s)
        }
      } else if (event.type === 'web-sources') {
        setTurns((prev) =>
          prev.map((t) => {
            if (t.id !== targetId) return t
            const merged = new Map<string, WebSourceCitation>()
            for (const s of t.sources || []) merged.set(s.canonicalUrl || s.url, s)
            for (const s of event.sources) {
              const key = s.canonicalUrl || s.url
              const prior = merged.get(key)
              merged.set(key, prior?.status === 'read' ? { ...s, status: 'read' } : s)
            }
            return { ...t, sources: Array.from(merged.values()) }
          })
        )
      } else if (event.type === 'security-notice') {
        setTurns((prev) =>
          prev.map((t) => (t.id === targetId ? { ...t, securityNotice: event.message } : t))
        )
      } else if (event.type === 'approval-request' || event.type === 'auto-applied') {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, proposals: [...(t.proposals || []), event.proposal] }
              : t
          )
        )
        if (event.type === 'auto-applied') void loadWorkspace()
      } else if (event.type === 'tool-call') {
        if (event.toolName === 'remember_fact' || event.toolName === 'forget_fact') {
          void refreshMemories(activeProfileId)
        }
      } else if (event.type === 'done' || event.type === 'aborted') {
        if (event.type === 'done' && !isMutedTts) {
          const tail = chunkerRef.current.flush()
          if (tail) playerRef.current?.enqueue(tail)
        } else {
          chunkerRef.current.reset()
        }
        setIsThinking(false)
        activeReqIdRef.current = null
        setTurns((prev) =>
          prev.map((t) => (t.id === targetId ? { ...t, isStreaming: false } : t))
        )
        void refreshMemories(activeProfileId)
      } else if (event.type === 'error') {
        chunkerRef.current.reset()
        setIsThinking(false)
        activeReqIdRef.current = null
        setTurns((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, isStreaming: false, content: t.content + `\n\n[Error: ${event.error}]` }
              : t
          )
        )
      }
    })
  }, [isMutedTts, loadWorkspace, refreshMemories, activeProfileId])

  const ensureMic = useCallback(async (): Promise<MicSessionController | null> => {
    if (micRef.current) return micRef.current
    try {
      const session = await createMicSession({
        onAmplitude: (amp) => {
          orbAmpRef.current = amp
        },
        onVadSpeechStart: () => {
          // Barge-in: cut assistant speech & active stream immediately when user starts speaking
          stopAllActiveOutput()
          setIsRecording(true)
        },
        onVadSilenceCommit: (clip) => {
          setIsRecording(false)
          void processRecordedClip(clip)
        },
        onError: (msg) => showToast(msg, 'error')
      })
      micRef.current = session
      return session
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Microphone access denied', 'error')
      return null
    }
  }, [processRecordedClip, showToast, stopAllActiveOutput])

  const handleTogglePushToTalk = useCallback(async (): Promise<void> => {
    if (isRecording) {
      setIsRecording(false)
      const clip = await micRef.current?.stopCapture()
      await processRecordedClip(clip ?? null)
      return
    }
    stopAllActiveOutput()
    const mic = await ensureMic()
    if (!mic) return
    mic.startCapture()
    setIsRecording(true)
  }, [isRecording, ensureMic, processRecordedClip, stopAllActiveOutput])

  const handleToggleHandsFree = useCallback(async (): Promise<void> => {
    const next = !isHandsFree
    if (next) {
      const mic = await ensureMic()
      if (!mic) return
      mic.setHandsFree(true)
      setIsHandsFree(true)
    } else {
      micRef.current?.setHandsFree(false)
      setIsHandsFree(false)
      setIsRecording(false)
    }
  }, [isHandsFree, ensureMic])

  // Spacebar Push-to-Talk when focus is outside text inputs
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false
      const tag = el.tagName.toLowerCase()
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
    }
    let holdingSpace = false
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || e.repeat || isHandsFree || isTypingTarget(e.target)) return
      e.preventDefault()
      holdingSpace = true
      if (!isRecording) void handleTogglePushToTalk()
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || !holdingSpace) return
      e.preventDefault()
      holdingSpace = false
      if (isRecording) void handleTogglePushToTalk()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [isHandsFree, isRecording, handleTogglePushToTalk])

  const handleSendText = (): void => {
    if (!textInput.trim() || isStreamingOrThinking) return
    const val = textInput
    setTextInput('')
    void sendCompanionTurn(val, !isMutedTts)
  }

  const handleSaveVoicePatch = async (
    patch: Parameters<typeof window.noteitAPI.saveVoiceConfig>[0]
  ): Promise<void> => {
    const next = await window.noteitAPI.saveVoiceConfig(patch)
    setVoiceConfig(next)
  }

  const handleCreatePersona = async (): Promise<void> => {
    if (!personaName.trim() || !personaPrompt.trim()) return
    const created = await window.noteitAPI.upsertCompanionProfile({
      name: personaName.trim(),
      roleLabel: personaRole.trim(),
      systemPrompt: personaPrompt.trim(),
      language: personaLang
    })
    const list = await window.noteitAPI.listCompanionProfiles()
    setProfiles(list)
    setActiveProfileId(created.id)
    setPersonaName('')
    setPersonaRole('')
    setPersonaPrompt('')
    setActiveDrawer('none')
    showToast(`Created persona "${created.name}"`)
  }

  const handleDeletePersona = async (id: string): Promise<void> => {
    try {
      await window.noteitAPI.deleteCompanionProfile(id)
      const list = await window.noteitAPI.listCompanionProfiles()
      setProfiles(list)
      if (list[0]) setActiveProfileId(list[0].id)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot delete profile', 'error')
    }
  }

  const handleAddMemory = async (): Promise<void> => {
    if (!newMemoryText.trim() || !activeProfileId) return
    await window.noteitAPI.upsertCompanionMemory({
      profileId: activeProfileId,
      category: newMemoryCategory,
      content: newMemoryText.trim()
    })
    setNewMemoryText('')
    await refreshMemories(activeProfileId)
  }

  const handleApproveProposal = async (
    turnId: string,
    proposal: AIApprovalProposal
  ): Promise<void> => {
    const kind = proposal.kind ?? 'spec-blocks'
    let outputText = ''
    if (kind === 'spec-blocks') {
      const targetPage = pages.find((p) => p.id === proposal.targetPageId) || activePage
      if (!targetPage) return
      await updatePage({
        id: targetPage.id,
        blocks: [
          ...targetPage.blocks,
          ...proposal.blocks.map((b, i) => ({
            id: `blk-cmp-${Date.now()}-${i}`,
            type: b.type,
            content: b.content
          }))
        ]
      })
      outputText = `Inserted ${proposal.blocks.length} block(s) into ${targetPage.code}`
    } else {
      const res = await window.noteitAPI.executeApprovedProposal(proposal)
      if (!res.ok) {
        showToast(res.error || 'Proposal execution failed', 'error')
        return
      }
      outputText = res.output || 'Executed'
      await loadWorkspace()
    }
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              proposals: t.proposals?.map((p) =>
                p.proposalId === proposal.proposalId
                  ? { ...p, status: 'approved', executionResult: outputText }
                  : p
              )
            }
          : t
      )
    )
    showToast(outputText)
  }

  return (
    <main
      aria-label="Voice Companion"
      className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-canvas-primary animate-view-enter"
    >
      {/* Compact Header Controls */}
      <div className="px-3.5 py-2 border-b border-border-hairline bg-surface-chrome/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs text-ink-primary flex items-center gap-1.5 transition-colors"
              >
                <span className="font-medium truncate max-w-[140px]">
                  {activeProfile?.name || 'NoteIT Partner'}
                </span>
                <ChevronDown size={12} className="text-ink-muted" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="w-60">
              {profiles.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  onSelect={() => setActiveProfileId(p.id)}
                  className={cn(
                    'flex items-center justify-between gap-2',
                    p.id === activeProfileId && 'bg-surface-hover font-medium'
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs text-ink-primary">{p.name}</div>
                    {p.roleLabel && (
                      <div className="truncate text-[10.5px] text-ink-muted">{p.roleLabel}</div>
                    )}
                  </div>
                  {p.id === activeProfileId && (
                    <Check size={12} className="text-accent-cobalt shrink-0" aria-hidden="true" />
                  )}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => setActiveDrawer((d) => (d === 'persona' ? 'none' : 'persona'))}
              >
                <Plus size={12} className="text-ink-muted" aria-hidden="true" />
                <span>New persona…</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            aria-pressed={isHandsFree}
            onClick={() => void handleToggleHandsFree()}
            className={cn(
              'h-7 px-2.5 rounded-[7px] border text-[11.5px] flex items-center gap-1.5 transition-colors',
              isHandsFree
                ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)] font-medium'
                : 'bg-surface-elevated border-border-hairline text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
            )}
          >
            <Radio size={12} aria-hidden="true" />
            <span>Hands-free</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-pressed={isMutedTts}
            aria-label={isMutedTts ? 'Unmute spoken replies' : 'Mute spoken replies'}
            title={isMutedTts ? 'Unmute voice output' : 'Mute voice output'}
            onClick={() => {
              const next = !isMutedTts
              setIsMutedTts(next)
              if (next) playerRef.current?.stop()
            }}
            className="h-7 w-7 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-ink-secondary hover:text-ink-primary flex items-center justify-center transition-colors"
          >
            {isMutedTts ? (
              <VolumeX size={13} aria-hidden="true" />
            ) : (
              <Volume2 size={13} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            aria-expanded={activeDrawer === 'memory'}
            onClick={() => setActiveDrawer((d) => (d === 'memory' ? 'none' : 'memory'))}
            className={cn(
              'h-7 px-2.5 rounded-[7px] border text-[11.5px] flex items-center gap-1.5 transition-colors',
              activeDrawer === 'memory'
                ? 'bg-surface-hover border-border-strong text-ink-primary'
                : 'bg-surface-elevated border-border-hairline text-ink-secondary hover:text-ink-primary'
            )}
          >
            <Brain size={12} className="text-ink-muted" aria-hidden="true" />
            <span>Memory</span>
            <span className="font-mono text-[10px] text-ink-muted tabular-nums">
              {memories.length}
            </span>
          </button>

          <button
            type="button"
            aria-expanded={activeDrawer === 'voice'}
            onClick={() => setActiveDrawer((d) => (d === 'voice' ? 'none' : 'voice'))}
            className={cn(
              'h-7 px-2.5 rounded-[7px] border text-[11.5px] flex items-center gap-1.5 transition-colors',
              activeDrawer === 'voice'
                ? 'bg-surface-hover border-border-strong text-ink-primary'
                : 'bg-surface-elevated border-border-hairline text-ink-secondary hover:text-ink-primary'
            )}
          >
            <SlidersHorizontal size={12} className="text-ink-muted" aria-hidden="true" />
            <span>Voice</span>
          </button>
        </div>
      </div>

      {/* Inline Collapsible Drawers: Memory / Voice Config / Persona Builder */}
      {activeDrawer === 'memory' && (
        <section
          aria-label="Companion memory"
          className="border-b border-border-hairline bg-surface-chrome/70 px-4 py-3 space-y-2.5 max-h-60 overflow-y-auto shrink-0"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10.5px] uppercase text-ink-muted">
              Saved memory ({memories.length}/40)
            </span>
            <button
              type="button"
              aria-label="Close memory panel"
              onClick={() => setActiveDrawer('none')}
              className="text-ink-muted hover:text-ink-primary"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <select
              aria-label="Memory category"
              value={newMemoryCategory}
              onChange={(e) => setNewMemoryCategory(e.target.value as CompanionMemoryCategory)}
              className="px-2 py-1 rounded bg-surface-elevated border border-border-hairline text-[11px] text-ink-primary"
            >
              <option value="fact">fact</option>
              <option value="preference">preference</option>
              <option value="project">project</option>
              <option value="user">user</option>
            </select>
            <input
              type="text"
              value={newMemoryText}
              onChange={(e) => setNewMemoryText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault()
                  void handleAddMemory()
                }
              }}
              placeholder="Add a durable preference or fact…"
              className="flex-1 min-w-[180px] px-2.5 py-1 rounded bg-surface-elevated border border-border-hairline text-xs text-ink-primary"
            />
            <Button variant="secondary" size="xs" onClick={() => void handleAddMemory()}>
              Add
            </Button>
          </div>
          {memories.length === 0 ? (
            <p className="text-[11.5px] text-ink-muted">
              No saved facts yet. Say “remember that…” or add one above.
            </p>
          ) : (
            <ul className="space-y-1 list-none p-0 m-0">
              {memories.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] bg-surface-elevated border border-border-subtle text-[11.5px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge tone="neutral" size="sm">
                      {m.category}
                    </Badge>
                    <span className="text-ink-primary truncate">{m.content}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete memory ${m.content}`}
                    onClick={() =>
                      void window.noteitAPI
                        .deleteCompanionMemory(m.id)
                        .then(() => refreshMemories(activeProfileId))
                    }
                    className="text-ink-muted hover:text-accent-rose shrink-0"
                  >
                    <Trash2 size={11.5} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {activeDrawer === 'voice' && voiceConfig && (
        <section
          aria-label="Voice configuration"
          className="border-b border-border-hairline bg-surface-chrome/70 px-4 py-3 space-y-3 max-h-72 overflow-y-auto shrink-0"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10.5px] uppercase text-ink-muted">
              Speech-to-text &amp; voice output
            </span>
            <button
              type="button"
              aria-label="Close voice settings"
              onClick={() => setActiveDrawer('none')}
              className="text-ink-muted hover:text-ink-primary"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block font-mono text-[10px] uppercase text-ink-muted">
                Speech input (STT)
              </span>
              <SegmentedControl
                size="xs"
                options={STT_OPTIONS}
                value={voiceConfig.sttProvider}
                onChange={(v) => void handleSaveVoicePatch({ sttProvider: v })}
                ariaLabel="Speech to text provider"
              />
              {voiceConfig.sttProvider === 'groq' && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="password"
                    aria-label="Groq API key"
                    value={groqKeyInput}
                    onChange={(e) => setGroqKeyInput(e.target.value)}
                    placeholder={voiceConfig.hasGroqKey ? 'Encrypted Groq key stored' : 'gsk_…'}
                    className="flex-1 px-2 py-1 rounded bg-surface-elevated border border-border-hairline font-mono text-[11px] text-ink-primary"
                  />
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => {
                      if (!groqKeyInput.trim()) return
                      void handleSaveVoicePatch({ groqApiKey: groqKeyInput.trim() })
                      setGroqKeyInput('')
                    }}
                  >
                    Save
                  </Button>
                </div>
              )}
              {voiceConfig.sttProvider === 'openai-compat' && (
                <div className="space-y-1.5 pt-1">
                  <input
                    type="url"
                    aria-label="Custom STT base URL"
                    defaultValue={voiceConfig.sttBaseUrl}
                    onBlur={(e) => void handleSaveVoicePatch({ sttBaseUrl: e.target.value })}
                    placeholder="http://localhost:8000/v1"
                    className="w-full px-2 py-1 rounded bg-surface-elevated border border-border-hairline font-mono text-[11px] text-ink-primary"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="password"
                      aria-label="Custom STT API key"
                      value={sttCustomKeyInput}
                      onChange={(e) => setSttCustomKeyInput(e.target.value)}
                      placeholder={
                        voiceConfig.hasSttCustomKey
                          ? 'Encrypted key stored'
                          : 'Optional for localhost'
                      }
                      className="flex-1 px-2 py-1 rounded bg-surface-elevated border border-border-hairline font-mono text-[11px] text-ink-primary"
                    />
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        if (!sttCustomKeyInput.trim()) return
                        void handleSaveVoicePatch({ sttCustomApiKey: sttCustomKeyInput.trim() })
                        setSttCustomKeyInput('')
                      }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block font-mono text-[10px] uppercase text-ink-muted">
                Voice output (TTS)
              </span>
              <SegmentedControl
                size="xs"
                options={TTS_OPTIONS}
                value={voiceConfig.ttsProvider}
                onChange={(v) => void handleSaveVoicePatch({ ttsProvider: v })}
                ariaLabel="Text to speech provider"
              />
              {voiceConfig.ttsProvider === 'browser' && osVoices.length > 0 && (
                <select
                  aria-label="System voice"
                  value={voiceConfig.browserVoiceName}
                  onChange={(e) => void handleSaveVoicePatch({ browserVoiceName: e.target.value })}
                  className="w-full mt-1 px-2 py-1 rounded bg-surface-elevated border border-border-hairline text-[11px] text-ink-primary"
                >
                  <option value="">System default voice</option>
                  {osVoices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              )}
              {voiceConfig.ttsProvider === 'openai-compat' && (
                <div className="space-y-1.5 pt-1">
                  <input
                    type="url"
                    aria-label="Custom TTS base URL"
                    defaultValue={voiceConfig.ttsBaseUrl}
                    onBlur={(e) => void handleSaveVoicePatch({ ttsBaseUrl: e.target.value })}
                    placeholder="http://localhost:8880/v1 (Kokoro)"
                    className="w-full px-2 py-1 rounded bg-surface-elevated border border-border-hairline font-mono text-[11px] text-ink-primary"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      aria-label="TTS voice name"
                      defaultValue={voiceConfig.ttsVoice}
                      onBlur={(e) => void handleSaveVoicePatch({ ttsVoice: e.target.value })}
                      placeholder="af_heart / alloy"
                      className="flex-1 px-2 py-1 rounded bg-surface-elevated border border-border-hairline font-mono text-[11px] text-ink-primary"
                    />
                    <input
                      type="password"
                      aria-label="Custom TTS API key"
                      value={ttsCustomKeyInput}
                      onChange={(e) => setTtsCustomKeyInput(e.target.value)}
                      placeholder="Key (optional local)"
                      className="flex-1 px-2 py-1 rounded bg-surface-elevated border border-border-hairline font-mono text-[11px] text-ink-primary"
                    />
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        if (!ttsCustomKeyInput.trim()) return
                        void handleSaveVoicePatch({ ttsCustomApiKey: ttsCustomKeyInput.trim() })
                        setTtsCustomKeyInput('')
                      }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {activeDrawer === 'persona' && (
        <section
          aria-label="Create companion persona"
          className="border-b border-border-hairline bg-surface-chrome/70 px-4 py-3 space-y-2.5 shrink-0"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10.5px] uppercase text-ink-muted">
              Personas ({profiles.length})
            </span>
            <button
              type="button"
              aria-label="Close persona editor"
              onClick={() => setActiveDrawer('none')}
              className="text-ink-muted hover:text-ink-primary"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              value={personaName}
              onChange={(e) => setPersonaName(e.target.value)}
              placeholder="Name (e.g. Reviewer Bot)"
              className="flex-1 min-w-[140px] px-2.5 py-1 rounded bg-surface-elevated border border-border-hairline text-xs text-ink-primary"
            />
            <input
              type="text"
              value={personaRole}
              onChange={(e) => setPersonaRole(e.target.value)}
              placeholder="Role label"
              className="flex-1 min-w-[120px] px-2.5 py-1 rounded bg-surface-elevated border border-border-hairline text-xs text-ink-primary"
            />
            <select
              aria-label="Persona language"
              value={personaLang}
              onChange={(e) => setPersonaLang(e.target.value as 'auto' | 'en' | 'id')}
              className="px-2 py-1 rounded bg-surface-elevated border border-border-hairline text-xs text-ink-primary"
            >
              <option value="auto">Auto</option>
              <option value="id">Indonesian</option>
              <option value="en">English</option>
            </select>
          </div>
          <textarea
            rows={2}
            value={personaPrompt}
            onChange={(e) => setPersonaPrompt(e.target.value)}
            placeholder="System instructions for how this companion thinks and speaks…"
            className="w-full px-2.5 py-1.5 rounded bg-surface-elevated border border-border-hairline text-xs text-ink-primary"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {profiles.length > 1 &&
                activeProfile && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => void handleDeletePersona(activeProfile.id)}
                  >
                    <Trash2 size={11} aria-hidden="true" />
                    <span>Delete {activeProfile.name}</span>
                  </Button>
                )}
            </div>
            <Button
              size="xs"
              variant="primary"
              disabled={!personaName.trim() || !personaPrompt.trim()}
              onClick={() => void handleCreatePersona()}
            >
              Create persona
            </Button>
          </div>
        </section>
      )}

      {/* Main Stage: Audio-Reactive Orb + Live Transcript */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
        <div className="flex flex-col items-center justify-center py-2 select-none">
          <VoiceOrbCanvas
            state={orbState}
            amplitudeRef={orbAmpRef}
            compact={isSplitMode || turns.length > 0}
          />
          <div
            role="status"
            aria-live="polite"
            className="mt-2 font-mono text-[11px] text-ink-secondary"
          >
            {statusText}
          </div>
        </div>

        <div className="max-w-2xl mx-auto space-y-3">
          {turns.map((turn) => (
            <div
              key={turn.id}
              className={cn(
                'p-3.5 rounded-xl border',
                turn.role === 'user'
                  ? 'bg-surface-chrome border-border-subtle ml-8'
                  : 'bg-surface-elevated border-border-hairline mr-4'
              )}
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                {turn.role === 'user' ? 'YOU' : activeProfile?.name || 'COMPANION'}
              </div>
              {turn.securityNotice && (
                <div className="mb-2 text-[11px] text-ink-secondary bg-surface-chrome border border-border-hairline rounded px-2 py-1">
                  {turn.securityNotice}
                </div>
              )}
              {turn.role === 'assistant' ? (
                <LearnMarkdown
                  content={turn.content || (turn.isStreaming ? 'Thinking…' : '')}
                />
              ) : (
                <div className="text-xs text-ink-primary whitespace-pre-line selectable-text">
                  {turn.content}
                </div>
              )}
              {turn.sources && turn.sources.length > 0 && (
                <WebSourcesStrip
                  sources={turn.sources}
                  onOpenInAppBrowser={openUrlInBrowser}
                  onOpenExternal={(u) => void window.noteitAPI?.openExternalUrl?.(u)}
                />
              )}
              {turn.proposals?.map((prop) => (
                <div
                  key={prop.proposalId}
                  className="mt-2.5 p-2.5 rounded-lg bg-surface-chrome border border-border-hairline flex items-center justify-between gap-2"
                >
                  <span className="text-xs text-ink-primary truncate">{prop.summary}</span>
                  {prop.status === 'pending' ? (
                    <Button
                      size="xs"
                      variant="primary"
                      onClick={() => void handleApproveProposal(turn.id, prop)}
                    >
                      Approve
                    </Button>
                  ) : (
                    <Badge tone="teal" size="sm">
                      {prop.status}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Voice + Hybrid Text Controls */}
      <div className="px-4 py-3 border-t border-border-hairline bg-surface-chrome/60 shrink-0">
        <div className="max-w-2xl mx-auto flex items-end gap-2">
          <button
            type="button"
            onClick={() => void handleTogglePushToTalk()}
            aria-label={isRecording ? 'Stop recording' : 'Start voice input'}
            title={isRecording ? 'Stop recording (Space)' : 'Hold Space or click to speak'}
            className={cn(
              'h-9 px-3 rounded-[9px] border flex items-center gap-1.5 text-xs font-medium shrink-0 transition-colors',
              isRecording
                ? 'btn-primary-sheen border-transparent'
                : 'bg-surface-elevated hover:bg-surface-hover border-border-hairline text-ink-primary'
            )}
          >
            {isRecording ? (
              <MicOff size={14} aria-hidden="true" />
            ) : (
              <Mic size={14} className="text-ink-secondary" aria-hidden="true" />
            )}
            <span>{isRecording ? 'Stop mic' : 'Speak'}</span>
          </button>

          {(isThinking || isSpeaking) && (
            <button
              type="button"
              onClick={stopAllActiveOutput}
              aria-label="Interrupt response"
              title="Stop speaking and generation"
              className="h-9 px-2.5 rounded-[9px] bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs text-ink-primary flex items-center gap-1 shrink-0 transition-colors"
            >
              <Square size={11} className="fill-current" aria-hidden="true" />
              <span>Stop</span>
            </button>
          )}

          <textarea
            aria-label="Message companion"
            rows={1}
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                e.preventDefault()
                handleSendText()
              }
            }}
            placeholder="Speak with Mic/Space or type a message…"
            className="flex-1 min-h-9 max-h-28 px-3 py-2 rounded-[9px] bg-surface-elevated border border-border-hairline text-xs text-ink-primary placeholder:text-ink-muted resize-none focus:outline-none focus:border-accent-cobalt"
          />

          <button
            type="button"
            disabled={!textInput.trim() || isStreamingOrThinking}
            onClick={handleSendText}
            aria-label="Send message"
            className={cn(
              'h-9 w-9 rounded-[9px] flex items-center justify-center shrink-0 transition-[background-color,color,opacity]',
              textInput.trim() && !isStreamingOrThinking
                ? 'btn-primary-sheen'
                : 'bg-surface-hover text-ink-muted cursor-not-allowed'
            )}
          >
            <ArrowUp size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </main>
  )
}
