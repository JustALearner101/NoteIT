import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  CornerDownRight,
  Maximize2,
  MessageSquarePlus,
  PanelLeft,
  X
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn
} from '@renderer/components/ui'
import { applyBlocksInsertion, parseMarkdownToBlocks } from '@shared/markdown-to-blocks'
import type { AIApprovalProposal, AIChatStreamEvent } from '@shared/ipc-channels'
import type {
  AIAttachment,
  AIProviderProfile,
  AIUiMode,
  Page,
  WebSourceCitation
} from '@shared/types/domain'
import {
  STARTER_PROMPTS,
  type ChatMessage,
  type ChatSession
} from './chat-types'
import { ChatThreadSidebar } from './ChatThreadSidebar'
import { ChatMessageList } from './ChatMessageList'
import { ChatComposer } from './ChatComposer'

interface AIChatViewProps {
  isSplitMode?: boolean
}

export const AIChatView: React.FC<AIChatViewProps> = ({ isSplitMode = false }) => {
  const {
    pages,
    sections,
    activeNotebookId,
    activePageId,
    updatePage,
    createPage,
    openPageInTab,
    openCodeInDiffInspector,
    loadWorkspace,
    preferences,
    updatePreferences,
    browserContextForAI,
    setBrowserContextForAI,
    blockContextForAI,
    setBlockContextForAI,
    setActiveMainView,
    setRightSplitMode,
    openUrlInBrowser,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      pages: s.pages,
      sections: s.sections,
      activeNotebookId: s.activeNotebookId,
      activePageId: s.activePageId,
      updatePage: s.updatePage,
      createPage: s.createPage,
      openPageInTab: s.openPageInTab,
      openCodeInDiffInspector: s.openCodeInDiffInspector,
      loadWorkspace: s.loadWorkspace,
      preferences: s.preferences,
      updatePreferences: s.updatePreferences,
      browserContextForAI: s.browserContextForAI,
      setBrowserContextForAI: s.setBrowserContextForAI,
      blockContextForAI: s.blockContextForAI,
      setBlockContextForAI: s.setBlockContextForAI,
      setActiveMainView: s.setActiveMainView,
      setRightSplitMode: s.setRightSplitMode,
      openUrlInBrowser: s.openUrlInBrowser,
      showToast: s.showToast
    }))
  )

  const [sessions, setSessions] = useState<ChatSession[]>([
    {
      id: 'session-default',
      title: 'New chat',
      mode: 'Free chat',
      messages: [],
      updatedAt: Date.now()
    }
  ])
  const [activeSessionId, setActiveSessionId] = useState('session-default')
  const [chatMode, setChatMode] = useState('Free chat')
  const [isThreadRailOpen, setIsThreadRailOpen] = useState(!isSplitMode)
  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState(false)
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false)
  const [isMentionMenuOpen, setIsMentionMenuOpen] = useState(false)

  const [promptText, setPromptText] = useState('')
  const [mentionedPageIds, setMentionedPageIds] = useState<string[]>([])
  const [isStreamingReply, setIsStreamingReply] = useState(false)
  const [customProfiles, setCustomProfiles] = useState<AIProviderProfile[]>([])
  const [uiMode, setUiMode] = useState<AIUiMode>('auto')
  const [attachments, setAttachments] = useState<AIAttachment[]>([])
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<Record<string, boolean>>({})
  const fileInputRef = useRef<HTMLInputElement>(null)

  const mapRecordsToMessages = (
    records: Awaited<ReturnType<typeof window.noteitAPI.getAiThread>>
  ): ChatMessage[] =>
    (records?.messages || []).map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      reasoningText: m.reasoningText || undefined,
      uiArtifact: m.uiArtifact,
      attachments: m.attachments,
      toolCalls: m.toolCalls,
      proposals: (m.proposals || []) as AIApprovalProposal[],
      sources: m.sources,
      telemetry: m.telemetry,
      isAborted: m.telemetry?.aborted,
      providerLabel: m.telemetry?.providerLabel,
      createdAt: m.createdAt
    }))

  useEffect(() => {
    void (async () => {
      try {
        const [profs, persistedThreads] = await Promise.all([
          window.noteitAPI?.listProviderProfiles?.() ?? Promise.resolve([]),
          window.noteitAPI?.listAiThreads?.() ?? Promise.resolve([])
        ])
        setCustomProfiles(profs)
        if (persistedThreads.length > 0) {
          // Lazy hydration: metadata for every thread, full messages only for the active one
          const metaSessions: ChatSession[] = persistedThreads.slice(0, 15).map((t) => ({
            id: t.id,
            title: t.title,
            mode: t.chatMode || 'Free chat',
            uiMode: t.uiMode,
            updatedAt: t.updatedAt,
            messages: [],
            messagesLoaded: false
          }))
          const first = await window.noteitAPI.getAiThread(metaSessions[0].id)
          metaSessions[0] = {
            ...metaSessions[0],
            messages: mapRecordsToMessages(first),
            messagesLoaded: true
          }
          setSessions(metaSessions)
          setActiveSessionId(metaSessions[0].id)
          if (metaSessions[0].uiMode) setUiMode(metaSessions[0].uiMode)
        }
      } catch {
        // ignore in test env
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSelectSession = useCallback(
    (sessionId: string): void => {
      setActiveSessionId(sessionId)
      const target = sessions.find((s) => s.id === sessionId)
      if (!target || target.messagesLoaded !== false || target.isLoadingMessages) return
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, isLoadingMessages: true } : s))
      )
      void (async () => {
        try {
          const full = await window.noteitAPI.getAiThread(sessionId)
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionId
                ? {
                    ...s,
                    messages: mapRecordsToMessages(full),
                    messagesLoaded: true,
                    isLoadingMessages: false
                  }
                : s
            )
          )
        } catch {
          setSessions((prev) =>
            prev.map((s) => (s.id === sessionId ? { ...s, isLoadingMessages: false } : s))
          )
        }
      })()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions]
  )

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const activeRequestMap = useRef<Record<string, { sessionId: string; assistantMsgId: string }>>({})
  const activeRequestIdRef = useRef<string | null>(null)
  const pendingDeltasRef = useRef<
    Record<string, { text: string; reasoning: string }>
  >({})
  const rafHandleRef = useRef<number | null>(null)

  /** Applies buffered stream deltas to React state at most once per paint frame. */
  const flushPendingDeltas = useCallback((): void => {
    if (rafHandleRef.current !== null) {
      cancelAnimationFrame(rafHandleRef.current)
      rafHandleRef.current = null
    }
    const buffered = pendingDeltasRef.current
    pendingDeltasRef.current = {}
    const entries = Object.entries(buffered).filter(([, v]) => v.text || v.reasoning)
    if (entries.length === 0) return
    setSessions((prev) =>
      prev.map((s) => {
        let touched = false
        let nextMessages = s.messages
        for (const [reqId, delta] of entries) {
          const target = activeRequestMap.current[reqId]
          if (!target || target.sessionId !== s.id) continue
          touched = true
          nextMessages = nextMessages.map((m) =>
            m.id === target.assistantMsgId
              ? {
                  ...m,
                  content: m.content + delta.text,
                  reasoningText: (m.reasoningText || '') + delta.reasoning
                }
              : m
          )
        }
        return touched ? { ...s, messages: nextMessages } : s
      })
    )
  }, [])

  const queueDelta = useCallback(
    (requestId: string, kind: 'text' | 'reasoning', delta: string): void => {
      const slot = pendingDeltasRef.current[requestId] ?? { text: '', reasoning: '' }
      slot[kind] += delta
      pendingDeltasRef.current[requestId] = slot
      if (rafHandleRef.current === null) {
        rafHandleRef.current = requestAnimationFrame(() => {
          rafHandleRef.current = null
          flushPendingDeltas()
        })
      }
    },
    [flushPendingDeltas]
  )

  useEffect(
    () => () => {
      if (rafHandleRef.current !== null) cancelAnimationFrame(rafHandleRef.current)
    },
    []
  )

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0],
    [sessions, activeSessionId]
  )

  const mentionedPages = useMemo(
    () => pages.filter((p) => mentionedPageIds.includes(p.id)),
    [pages, mentionedPageIds]
  )

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) || pages[0],
    [pages, activePageId]
  )

  useEffect(() => {
    if (!blockContextForAI?.nonce) return
    if (blockContextForAI.promptDraft) {
      setPromptText(blockContextForAI.promptDraft)
    }
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus()
    })
  }, [blockContextForAI?.nonce, blockContextForAI?.promptDraft])

  useEffect(() => {
    if (!window.noteitAPI?.onAIChatStreamEvent) return
    return window.noteitAPI.onAIChatStreamEvent((event: AIChatStreamEvent) => {
      const target = activeRequestMap.current[event.requestId]
      if (!target) return

      if (event.type === 'text-delta') {
        queueDelta(event.requestId, 'text', event.textDelta)
      } else if (event.type === 'reasoning-delta') {
        queueDelta(event.requestId, 'reasoning', event.reasoningDelta)
      } else if (event.type === 'web-sources') {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) => {
                    if (m.id !== target.assistantMsgId) return m
                    const merged = new Map<string, WebSourceCitation>()
                    for (const src of m.sources || []) merged.set(src.canonicalUrl || src.url, src)
                    for (const src of event.sources) {
                      const key = src.canonicalUrl || src.url
                      const prior = merged.get(key)
                      // Upgrade searched -> read, never downgrade
                      merged.set(key, prior?.status === 'read' ? { ...src, status: 'read' } : src)
                    }
                    return { ...m, sources: Array.from(merged.values()) }
                  })
                }
              : s
          )
        )
      } else if (event.type === 'security-notice') {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === target.assistantMsgId ? { ...m, securityNotice: event.message } : m
                  )
                }
              : s
          )
        )
      } else if (event.type === 'aborted') {
        flushPendingDeltas()
        setIsStreamingReply(false)
        activeRequestIdRef.current = null
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== target.sessionId) return s
            const nextMsgs = s.messages.map((m) => {
              if (m.id !== target.assistantMsgId) return m
              const finalized: ChatMessage = {
                ...m,
                isStreaming: false,
                isAborted: true,
                providerLabel: event.providerLabel
              }
              if (window.noteitAPI?.saveAiMessage && !s.id.startsWith('session-')) {
                void window.noteitAPI.saveAiMessage({
                  id: finalized.id,
                  threadId: s.id,
                  role: 'assistant',
                  content: finalized.content,
                  reasoningText: finalized.reasoningText,
                  uiArtifact: finalized.uiArtifact,
                  toolCalls: finalized.toolCalls,
                  proposals: finalized.proposals,
                  sources: finalized.sources,
                  telemetry: {
                    ...finalized.telemetry,
                    providerLabel: event.providerLabel,
                    aborted: true
                  }
                })
              }
              return finalized
            })
            return { ...s, messages: nextMsgs }
          })
        )
        delete activeRequestMap.current[event.requestId]
      } else if (event.type === 'ui-artifact') {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === target.assistantMsgId
                      ? { ...m, uiArtifact: event.artifact }
                      : m
                  )
                }
              : s
          )
        )
      } else if (event.type === 'telemetry') {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === target.assistantMsgId
                      ? { ...m, telemetry: event.telemetry }
                      : m
                  )
                }
              : s
          )
        )
      } else if (event.type === 'fallback-notice') {
        showToast(event.message, 'info')
      } else if (event.type === 'tool-call') {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === target.assistantMsgId
                      ? {
                          ...m,
                          toolCalls: [
                            ...(m.toolCalls || []),
                            { toolName: event.toolName, argsSummary: event.argsSummary }
                          ]
                        }
                      : m
                  )
                }
              : s
          )
        )
      } else if (event.type === 'approval-request' || event.type === 'auto-applied') {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === target.assistantMsgId
                      ? {
                          ...m,
                          proposals: [...(m.proposals || []), event.proposal]
                        }
                      : m
                  )
                }
              : s
          )
        )
        if (event.type === 'auto-applied') {
          void loadWorkspace()
          showToast(
            `Auto-insert: ${event.proposal.blocks.length} blocks added to ${event.proposal.targetPageCode}`
          )
        }
      } else if (event.type === 'done') {
        flushPendingDeltas()
        setIsStreamingReply(false)
        activeRequestIdRef.current = null
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== target.sessionId) return s
            const nextMsgs = s.messages.map((m) => {
              if (m.id !== target.assistantMsgId) return m
              const finalized: ChatMessage = {
                ...m,
                isStreaming: false,
                providerLabel: event.providerLabel
              }
              if (window.noteitAPI?.saveAiMessage && !s.id.startsWith('session-')) {
                void window.noteitAPI.saveAiMessage({
                  id: finalized.id,
                  threadId: s.id,
                  role: 'assistant',
                  content: finalized.content,
                  reasoningText: finalized.reasoningText,
                  uiArtifact: finalized.uiArtifact,
                  toolCalls: finalized.toolCalls,
                  proposals: finalized.proposals,
                  sources: finalized.sources,
                  telemetry: {
                    ...finalized.telemetry,
                    providerLabel: event.providerLabel
                  }
                })
              }
              return finalized
            })
            return { ...s, messages: nextMsgs }
          })
        )
        delete activeRequestMap.current[event.requestId]
      } else if (event.type === 'error') {
        flushPendingDeltas()
        setIsStreamingReply(false)
        activeRequestIdRef.current = null
        setSessions((prev) =>
          prev.map((s) =>
            s.id === target.sessionId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === target.assistantMsgId
                      ? {
                          ...m,
                          isStreaming: false,
                          content: m.content + `\n\n[Error: ${event.error}]`
                        }
                      : m
                  )
                }
              : s
          )
        )
      }
    })
  }, [loadWorkspace, showToast, queueDelta, flushPendingDeltas])

  const handleNewSession = useCallback(async (): Promise<void> => {
    let newId = `session-${Date.now()}`
    if (window.noteitAPI?.createAiThread) {
      const created = await window.noteitAPI.createAiThread({
        title: 'New chat',
        chatMode,
        uiMode,
        providerId: preferences.aiProfileId || preferences.aiProvider,
        modelId: preferences.aiModel
      })
      newId = created.id
    }
    const next: ChatSession = {
      id: newId,
      title: 'New chat',
      mode: chatMode,
      uiMode,
      messages: [],
      updatedAt: Date.now()
    }
    setSessions((prev) => [next, ...prev])
    setActiveSessionId(newId)
    setPromptText('')
    setMentionedPageIds([])
    setAttachments([])
  }, [chatMode, uiMode, preferences.aiProfileId, preferences.aiProvider, preferences.aiModel])

  const handleDeleteSession = useCallback(
    (sessionId: string): void => {
      if (!sessionId.startsWith('session-')) {
        void window.noteitAPI?.deleteAiThread?.(sessionId)
      }
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== sessionId)
        if (sessionId === activeSessionId && remaining[0]) {
          setActiveSessionId(remaining[0].id)
        }
        return remaining
      })
    },
    [activeSessionId]
  )

  const readFileAsAttachment = useCallback(
    (file: File): Promise<AIAttachment | null> =>
      new Promise((resolve) => {
        if (file.size > 10 * 1024 * 1024) {
          showToast(`"${file.name}" exceeds 10 MB attachment limit`, 'error')
          resolve(null)
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : undefined
          const kind: AIAttachment['kind'] = file.type.startsWith('image/')
            ? 'image'
            : file.type === 'application/pdf'
              ? 'pdf'
              : 'file'
          resolve({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind,
            name: file.name || 'pasted-image.png',
            mime: file.type || 'application/octet-stream',
            dataUrl
          })
        }
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(file)
      }),
    [showToast]
  )

  const handleAttachFileList = useCallback(
    async (files: FileList | File[]): Promise<void> => {
      const arr = Array.from(files).slice(0, 4)
      const parsed = (await Promise.all(arr.map(readFileAsAttachment))).filter(
        (a): a is AIAttachment => a !== null
      )
      if (parsed.length > 0) {
        setAttachments((prev) => [...prev, ...parsed].slice(0, 4))
      }
    },
    [readFileAsAttachment]
  )

  const handleSaveWidgetToPage = useCallback(
    async (title: string, markdown: string): Promise<void> => {
      const target = activePage
      if (!target) {
        showToast('No active page to save widget', 'error')
        return
      }
      const nextBlocks = [
        ...target.blocks,
        {
          id: `blk-widget-${Date.now()}`,
          type: 'callout' as const,
          calloutTitle: `AI Widget: ${title}`,
          calloutColor: 'violet' as const,
          content: markdown.slice(0, 6000)
        }
      ]
      await updatePage({ id: target.id, blocks: nextBlocks })
      showToast(`Saved "${title}" to ${target.code}`)
    },
    [activePage, showToast, updatePage]
  )

  const handleToggleMentionPage = useCallback((pageId: string): void => {
    setMentionedPageIds((prev) =>
      prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]
    )
    setIsMentionMenuOpen(false)
    textareaRef.current?.focus()
  }, [])

  const handleToggleReasoning = useCallback((messageId: string): void => {
    setExpandedReasoningIds((prev) => ({ ...prev, [messageId]: !prev[messageId] }))
  }, [])

  const handleSendMessage = useCallback(
    async (customPrompt?: string): Promise<void> => {
      const text = (customPrompt ?? promptText).trim()
      if (!text || isStreamingReply) return

      const requestId = `req-${Date.now()}`
      const userMsgId = `msg-u-${Date.now()}`
      const assistantMsgId = `msg-a-${Date.now() + 1}`
      const currentAttachments = [...attachments]

      let targetSessionId = activeSession.id
      if (targetSessionId.startsWith('session-') && window.noteitAPI?.createAiThread) {
        const created = await window.noteitAPI.createAiThread({
          title: text.slice(0, 48),
          chatMode,
          uiMode,
          providerId: preferences.aiProfileId || preferences.aiProvider,
          modelId: preferences.aiModel
        })
        const oldId = targetSessionId
        targetSessionId = created.id
        setSessions((prev) =>
          prev.map((s) => (s.id === oldId ? { ...s, id: targetSessionId } : s))
        )
        setActiveSessionId(targetSessionId)
      } else if (activeSession.messages.length === 0 && window.noteitAPI?.updateAiThread) {
        void window.noteitAPI.updateAiThread({
          threadId: targetSessionId,
          title: text.slice(0, 48),
          uiMode
        })
      }

      const userMsg: ChatMessage = {
        id: userMsgId,
        role: 'user',
        content: text,
        attachments: currentAttachments,
        mentionedPages: mentionedPages.map((p) => ({
          id: p.id,
          code: p.code,
          title: p.title
        })),
        browserContext: browserContextForAI
          ? { url: browserContextForAI.url, title: browserContextForAI.title }
          : null,
        blockContext: blockContextForAI
          ? {
              pageCode: blockContextForAI.pageCode,
              blockType: blockContextForAI.blockType,
              preview: (blockContextForAI.selectedText || blockContextForAI.content).slice(0, 40)
            }
          : null,
        createdAt: Date.now()
      }

      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        reasoningText: '',
        uiArtifact: null,
        isStreaming: true,
        toolCalls: [],
        proposals: [],
        createdAt: Date.now() + 1
      }

      const historyForSdk = [
        ...activeSession.messages.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user' as const, content: text }
      ]

      activeRequestMap.current[requestId] = {
        sessionId: targetSessionId,
        assistantMsgId
      }
      activeRequestIdRef.current = requestId

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                title: s.messages.length === 0 ? text.slice(0, 42) : s.title,
                messages: [...s.messages, userMsg, assistantPlaceholder],
                updatedAt: Date.now()
              }
            : s
        )
      )
      setPromptText('')
      setAttachments([])
      setIsStreamingReply(true)

      if (window.noteitAPI?.saveAiMessage && !targetSessionId.startsWith('session-')) {
        void window.noteitAPI.saveAiMessage({
          id: userMsgId,
          threadId: targetSessionId,
          role: 'user',
          content: text,
          attachments: currentAttachments
        })
      }

      await window.noteitAPI.startAIChatStream({
        requestId,
        threadId: targetSessionId,
        provider: preferences.aiProvider,
        profileId: preferences.aiProfileId,
        modelId: preferences.aiModel,
        approvalMode: preferences.aiApprovalMode,
        chatMode,
        uiMode,
        messages: historyForSdk,
        attachments: currentAttachments,
        mentionedPageIds,
        activePageId: activePage?.id,
        browserContext: browserContextForAI,
        blockContext: blockContextForAI
          ? {
              pageId: blockContextForAI.pageId,
              pageCode: blockContextForAI.pageCode,
              pageTitle: blockContextForAI.pageTitle,
              blockId: blockContextForAI.blockId,
              blockType: blockContextForAI.blockType,
              content: blockContextForAI.content,
              selectedText: blockContextForAI.selectedText
            }
          : null
      })
    },
    [
      promptText,
      isStreamingReply,
      attachments,
      activeSession,
      chatMode,
      uiMode,
      preferences,
      mentionedPages,
      mentionedPageIds,
      activePage?.id,
      browserContextForAI,
      blockContextForAI
    ]
  )

  const handleApproveProposal = useCallback(
    async (messageId: string, proposal: AIApprovalProposal): Promise<void> => {
      const kind = proposal.kind ?? 'spec-blocks'
      let executionResultText: string | undefined

      if (kind === 'spec-blocks') {
        const targetPage = pages.find((p) => p.id === proposal.targetPageId) || activePage
        if (!targetPage) {
          showToast('Target page not found', 'error')
          return
        }

        const appendedBlocks = [
          ...targetPage.blocks,
          ...proposal.blocks.map((b, idx) => ({
            id: `blk-approved-${Date.now()}-${idx}`,
            type: b.type,
            content: b.content
          }))
        ]
        await updatePage({ id: targetPage.id, blocks: appendedBlocks })
        executionResultText = `Inserted ${proposal.blocks.length} block(s) into ${targetPage.code}`
        showToast(`Approved: ${proposal.blocks.length} blocks added to ${targetPage.code}`)
      } else if (window.noteitAPI?.executeApprovedProposal) {
        const res = await window.noteitAPI.executeApprovedProposal(proposal)
        if (!res.ok) {
          showToast(res.error || 'Failed to execute approved proposal', 'error')
          return
        }
        executionResultText = res.output || 'Executed successfully'
        await loadWorkspace()
        showToast(`Approved: ${proposal.summary}`)
      }

      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        proposals: m.proposals?.map((p) =>
                          p.proposalId === proposal.proposalId
                            ? {
                                ...p,
                                status: 'approved',
                                executionResult: executionResultText
                              }
                            : p
                        )
                      }
                    : m
                )
              }
            : s
        )
      )
    },
    [pages, activePage, showToast, updatePage, loadWorkspace, activeSession.id]
  )

  const handleRejectProposal = useCallback(
    (messageId: string, proposalId: string): void => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        proposals: m.proposals?.map((p) =>
                          p.proposalId === proposalId ? { ...p, status: 'rejected' } : p
                        )
                      }
                    : m
                )
              }
            : s
        )
      )
      showToast('Block proposal rejected')
    },
    [activeSession.id, showToast]
  )

  const handleCreateSpecFromMessage = useCallback(
    async (msg: ChatMessage): Promise<void> => {
      const targetSec = sections.find((s) => s.notebookId === activeNotebookId) || sections[0]
      if (!targetSec) return
      const firstProposal = msg.proposals?.[0]
      const created = await createPage({
        sectionId: targetSec.id,
        title: `AI Spec · ${activeSession.title.slice(0, 28)}`,
        template: firstProposal?.blocks.some((b) => b.type === 'dbml') ? 'dbml' : 'blank'
      })
      const blocks: Page['blocks'] = [
        {
          id: `blk-${Date.now()}`,
          type: 'paragraph',
          content: msg.content
        },
        ...(firstProposal?.blocks.map((b, i) => ({
          id: `blk-prop-${Date.now()}-${i}`,
          type: b.type,
          content: b.content
        })) || [])
      ]
      await updatePage({ id: created.id, blocks })
      openPageInTab(created.id)
    },
    [sections, activeNotebookId, createPage, activeSession.title, updatePage, openPageInTab]
  )

  const handleApplyAssistantToPage = useCallback(
    async (msg: ChatMessage, mode: 'insert-after' | 'replace' | 'append'): Promise<void> => {
      if (!activePage) {
        showToast('No active page open to insert into', 'error')
        return
      }
      const parsedBlocks = parseMarkdownToBlocks(msg.content)
      if (parsedBlocks.length === 0) {
        showToast('Nothing to insert from this reply', 'error')
        return
      }

      const canTargetPinnedBlock =
        mode !== 'append' &&
        blockContextForAI &&
        blockContextForAI.pageId === activePage.id &&
        activePage.blocks.some((b) => b.id === blockContextForAI.blockId)

      const nextBlocks = canTargetPinnedBlock
        ? applyBlocksInsertion(activePage.blocks, parsedBlocks, {
            mode,
            blockId: blockContextForAI.blockId
          })
        : applyBlocksInsertion(activePage.blocks, parsedBlocks, { mode: 'append' })

      await updatePage({ id: activePage.id, blocks: nextBlocks })
      const countLabel = `${parsedBlocks.length} block${parsedBlocks.length === 1 ? '' : 's'}`
      if (canTargetPinnedBlock && mode === 'replace') {
        showToast(`Replaced block with ${countLabel} in ${activePage.code} (Ctrl+Z to undo)`)
      } else if (canTargetPinnedBlock && mode === 'insert-after') {
        showToast(`Inserted ${countLabel} after block in ${activePage.code} (Ctrl+Z to undo)`)
      } else {
        showToast(`Appended ${countLabel} to ${activePage.code} (Ctrl+Z to undo)`)
      }
    },
    [activePage, blockContextForAI, showToast, updatePage]
  )

  const handleStopStreaming = useCallback((): void => {
    const reqId = activeRequestIdRef.current
    if (!reqId) {
      setIsStreamingReply(false)
      return
    }
    void window.noteitAPI?.cancelAIChatStream?.(reqId)
  }, [])

  const handleCopyMessage = useCallback(
    (msg: ChatMessage): void => {
      void navigator.clipboard
        ?.writeText(msg.content)
        .then(() => showToast('Response copied'))
        .catch(() => showToast('Could not copy response', 'error'))
    },
    [showToast]
  )

  const handleInsertSourcesToPage = useCallback(
    async (msg: ChatMessage): Promise<void> => {
      if (!activePage || !msg.sources?.length) return
      const list = msg.sources.map((s, i) => `${i + 1}. [${s.title || s.domain}](${s.url})`).join('\n')
      await updatePage({
        id: activePage.id,
        blocks: [
          ...activePage.blocks,
          {
            id: `blk-sources-${Date.now()}`,
            type: 'callout' as const,
            calloutTitle: 'Web research sources',
            calloutColor: 'cobalt' as const,
            content: list.slice(0, 6000)
          }
        ]
      })
      showToast(`Added ${msg.sources.length} sources to ${activePage.code}`)
    },
    [activePage, updatePage, showToast]
  )

  const handleOpenSourceExternal = useCallback(
    (url: string): void => {
      void window.noteitAPI?.openExternalUrl?.(url).then((res) => {
        if (res && !res.ok) showToast(res.error || 'Could not open link', 'error')
      })
    },
    [showToast]
  )

  const handleRegenerateMessage = useCallback(
    async (assistantMessageId: string): Promise<void> => {
      if (isStreamingReply) return
      const idx = activeSession.messages.findIndex((m) => m.id === assistantMessageId)
      if (idx <= 0) return
      const priorUser = activeSession.messages[idx - 1]
      if (priorUser.role !== 'user') return

      const requestId = `req-${Date.now()}`
      const newAssistantId = `msg-a-${Date.now() + 1}`
      const sessionId = activeSession.id
      const history = activeSession.messages
        .slice(0, idx)
        .map((m) => ({ role: m.role, content: m.content }))

      activeRequestMap.current[requestId] = { sessionId, assistantMsgId: newAssistantId }
      activeRequestIdRef.current = requestId

      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                messages: [
                  ...s.messages.slice(0, idx),
                  {
                    id: newAssistantId,
                    role: 'assistant' as const,
                    content: '',
                    reasoningText: '',
                    uiArtifact: null,
                    isStreaming: true,
                    toolCalls: [],
                    proposals: [],
                    sources: [],
                    createdAt: Date.now()
                  }
                ],
                updatedAt: Date.now()
              }
            : s
        )
      )
      setIsStreamingReply(true)

      await window.noteitAPI.startAIChatStream({
        requestId,
        threadId: sessionId,
        provider: preferences.aiProvider,
        profileId: preferences.aiProfileId,
        modelId: preferences.aiModel,
        approvalMode: preferences.aiApprovalMode,
        chatMode,
        uiMode,
        messages: history,
        attachments: priorUser.attachments,
        mentionedPageIds,
        activePageId: activePage?.id,
        browserContext: browserContextForAI,
        blockContext: null
      })
    },
    [
      isStreamingReply,
      activeSession,
      preferences,
      chatMode,
      uiMode,
      mentionedPageIds,
      activePage?.id,
      browserContextForAI
    ]
  )

  const composerElement = (
    <ChatComposer
      isSplitMode={isSplitMode}
      activePage={activePage}
      pages={pages}
      mentionedPages={mentionedPages}
      mentionedPageIds={mentionedPageIds}
      browserContextForAI={browserContextForAI}
      blockContextForAI={blockContextForAI}
      attachments={attachments}
      promptText={promptText}
      chatMode={chatMode}
      uiMode={uiMode}
      isStreamingReply={isStreamingReply}
      isMentionMenuOpen={isMentionMenuOpen}
      isOptionsMenuOpen={isOptionsMenuOpen}
      isModelMenuOpen={isModelMenuOpen}
      preferences={preferences}
      customProfiles={customProfiles}
      textareaRef={textareaRef}
      fileInputRef={fileInputRef}
      onPromptChange={setPromptText}
      onSetChatMode={setChatMode}
      onSetUiMode={setUiMode}
      onSetMentionMenuOpen={setIsMentionMenuOpen}
      onSetOptionsMenuOpen={setIsOptionsMenuOpen}
      onSetModelMenuOpen={setIsModelMenuOpen}
      onAttachFileList={(files) => void handleAttachFileList(files)}
      onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
      onDismissBlockContext={() => setBlockContextForAI(null)}
      onDismissBrowserContext={() => setBrowserContextForAI(null)}
      onToggleMentionPage={handleToggleMentionPage}
      onUpdatePreferences={updatePreferences}
      onOpenProviderSettings={() => setActiveMainView('settings', 'ai-providers')}
      onSendMessage={() => void handleSendMessage()}
      onStopStreaming={handleStopStreaming}
    />
  )

  const isActivePageMentioned = Boolean(activePage && mentionedPageIds.includes(activePage.id))

  const contextualStarterPrompts = useMemo(() => {
    if (!activePage) return STARTER_PROMPTS
    return [
      {
        label: `Review ${activePage.code}`,
        prompt: `Review the active specification "${activePage.title}" (${activePage.code}) and highlight edge cases or missing contracts.`
      },
      ...STARTER_PROMPTS.slice(1)
    ]
  }, [activePage])

  return (
    <main
      aria-label="AI Chat"
      className="flex-1 flex min-w-0 h-full overflow-hidden bg-canvas-primary ambient-aurora-host animate-view-enter"
    >
      {!isSplitMode && isThreadRailOpen && (
        <ChatThreadSidebar
          sessions={sessions}
          activeSessionId={activeSession.id}
          onNewSession={() => void handleNewSession()}
          onSelectSession={handleSelectSession}
          onDeleteSession={handleDeleteSession}
        />
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Single clean header */}
        <header className="h-[38px] px-3 bg-surface-chrome/80 border-b border-border-hairline flex items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex items-center gap-2 min-w-0">
            {!isSplitMode ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsThreadRailOpen((v) => !v)}
                  aria-expanded={isThreadRailOpen}
                  aria-label="Toggle chat history"
                  title="Toggle chat history"
                  className={cn(
                    'w-7 h-7 rounded-[7px] flex items-center justify-center transition-colors shrink-0',
                    isThreadRailOpen
                      ? 'bg-surface-hover text-ink-primary'
                      : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
                  )}
                >
                  <PanelLeft size={14} aria-hidden="true" />
                </button>
                <span className="text-xs font-medium text-ink-primary truncate">
                  {activeSession.title}
                </span>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleNewSession()}
                  title="New chat"
                  aria-label="New chat"
                  className="w-7 h-7 rounded-[7px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover flex items-center justify-center transition-colors shrink-0"
                >
                  <MessageSquarePlus size={13.5} aria-hidden="true" />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="h-7 px-2 rounded-[7px] hover:bg-surface-hover text-xs font-medium text-ink-primary flex items-center gap-1.5 min-w-0 transition-colors"
                    >
                      <span className="truncate max-w-[160px]">{activeSession.title}</span>
                      <ChevronDown size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" sideOffset={6} className="w-60 max-h-64 overflow-y-auto">
                    {sessions.map((sess) => (
                      <DropdownMenuItem
                        key={sess.id}
                        onSelect={() => handleSelectSession(sess.id)}
                        className={
                          sess.id === activeSession.id
                            ? 'bg-surface-hover text-ink-primary font-medium'
                            : undefined
                        }
                      >
                        <span className="truncate flex-1">{sess.title}</span>
                        {sess.id === activeSession.id && (
                          <Check size={12} className="text-accent-cobalt shrink-0" aria-hidden="true" />
                        )}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activePage && (
              <button
                type="button"
                onClick={() => handleToggleMentionPage(activePage.id)}
                aria-pressed={isActivePageMentioned}
                title={
                  isActivePageMentioned
                    ? `Detach ${activePage.title} (${activePage.code})`
                    : `Attach active page ${activePage.title} (${activePage.code})`
                }
                className={cn(
                  'h-6 px-2 rounded-[6px] border font-mono text-[10.5px] flex items-center gap-1 transition-colors',
                  isActivePageMentioned
                    ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)] font-medium'
                    : 'bg-surface-elevated border-border-hairline text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
                )}
              >
                <span>@{activePage.code}</span>
              </button>
            )}

            {isSplitMode && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRightSplitMode('page')
                    setActiveMainView('ai-chat')
                  }}
                  title="Open AI Chat in full view"
                  aria-label="Open AI Chat in full view"
                  className="p-1.5 rounded-[6px] text-ink-muted hover:text-ink-primary hover:bg-surface-hover transition-colors"
                >
                  <Maximize2 size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setRightSplitMode('page')}
                  title="Close AI Chat split pane (Ctrl+Alt+C)"
                  aria-label="Close AI Chat split pane"
                  className="p-1.5 rounded-[6px] text-ink-muted hover:text-ink-primary hover:bg-surface-hover transition-colors"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </header>

        {activeSession.messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-5 pb-10 select-none">
            <div className="w-full max-w-[680px] flex flex-col items-center">
              <div className="text-center mb-5">
                <h1 className="font-display text-[22px] tracking-[-0.02em] font-semibold text-ink-primary">
                  What are we building?
                </h1>
                {activePage && (
                  <p className="mt-1 text-xs text-ink-muted flex items-center justify-center gap-1.5">
                    <span>Active note:</span>
                    <span className="font-mono text-[11px] text-ink-secondary">{activePage.code}</span>
                    <span className="truncate max-w-[260px] text-ink-secondary">
                      {activePage.title}
                    </span>
                  </p>
                )}
              </div>

              {composerElement}

              <div className="flex flex-wrap items-center justify-center gap-1.5 mt-3.5">
                {contextualStarterPrompts.map((sp) => (
                  <button
                    key={sp.label}
                    type="button"
                    onClick={() => void handleSendMessage(sp.prompt)}
                    className="px-2.5 py-1.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary transition-colors flex items-center gap-1.5"
                  >
                    <CornerDownRight size={11} className="text-ink-muted shrink-0" aria-hidden="true" />
                    <span>{sp.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            <ChatMessageList
              messages={activeSession.messages}
              chatMode={chatMode}
              isSplitMode={isSplitMode}
              activePage={activePage}
              blockContextForAI={blockContextForAI}
              expandedReasoningIds={expandedReasoningIds}
              isStreamingReply={isStreamingReply}
              onToggleReasoning={handleToggleReasoning}
              onSendMessage={(p) => void handleSendMessage(p)}
              onSaveWidgetToPage={(t, md) => void handleSaveWidgetToPage(t, md)}
              onApproveProposal={(msgId, prop) => void handleApproveProposal(msgId, prop)}
              onRejectProposal={handleRejectProposal}
              onOpenCodeInDiffInspector={openCodeInDiffInspector}
              onApplyAssistantToPage={(msg, mode) => void handleApplyAssistantToPage(msg, mode)}
              onCreateSpecFromMessage={(msg) => void handleCreateSpecFromMessage(msg)}
              onOpenSourceInBrowser={openUrlInBrowser}
              onOpenSourceExternal={handleOpenSourceExternal}
              onInsertSourcesToPage={(msg) => void handleInsertSourcesToPage(msg)}
              onCopyMessage={handleCopyMessage}
              onRegenerateMessage={(id) => void handleRegenerateMessage(id)}
            />

            <div className="p-3.5 border-t border-border-hairline bg-surface-chrome/60 flex justify-center">
              {composerElement}
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
