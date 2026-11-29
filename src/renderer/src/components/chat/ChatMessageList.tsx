import React, { useCallback, useEffect, useRef } from 'react'
import {
  Activity,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode,
  FilePlus2,
  FileText,
  GitCompare,
  Globe,
  Hand,
  Image as ImageIcon,
  Plug,
  Plus,
  RotateCw,
  ShieldAlert,
  Terminal
} from 'lucide-react'
import { Badge, Button } from '@renderer/components/ui'
import { LearnMarkdown } from '@renderer/components/learn/LearnMarkdown'
import { IntelligentUiCard } from '@renderer/components/ai-ui/IntelligentUiCard'
import type { AIApprovalProposal } from '@shared/ipc-channels'
import type { Page } from '@shared/types/domain'
import type { BlockContextPayload, DiffInspectorTarget } from '@renderer/stores/useWorkspaceStore'
import type { ChatMessage } from './chat-types'
import { WebSourcesStrip } from './WebSourcesStrip'

export interface ChatMessageListProps {
  messages: ChatMessage[]
  chatMode: string
  isSplitMode: boolean
  activePage?: Page
  blockContextForAI: BlockContextPayload | null
  expandedReasoningIds: Record<string, boolean>
  isStreamingReply: boolean
  onToggleReasoning: (messageId: string) => void
  onSendMessage: (overridePrompt?: string) => void
  onSaveWidgetToPage: (title: string, markdown: string) => void
  onApproveProposal: (messageId: string, proposal: AIApprovalProposal) => void
  onRejectProposal: (messageId: string, proposalId: string) => void
  onOpenCodeInDiffInspector: (target: DiffInspectorTarget) => void
  onApplyAssistantToPage: (msg: ChatMessage, mode: 'append' | 'insert-after' | 'replace') => void
  onCreateSpecFromMessage: (msg: ChatMessage) => void
  onOpenSourceInBrowser: (url: string) => void
  onOpenSourceExternal: (url: string) => void
  onInsertSourcesToPage: (msg: ChatMessage) => void
  onCopyMessage: (msg: ChatMessage) => void
  onRegenerateMessage: (messageId: string) => void
}

export const ChatMessageList: React.FC<ChatMessageListProps> = React.memo(
  ({
    messages,
    chatMode,
    isSplitMode,
    activePage,
    blockContextForAI,
    expandedReasoningIds,
    isStreamingReply,
    onToggleReasoning,
    onSendMessage,
    onSaveWidgetToPage,
    onApproveProposal,
    onRejectProposal,
    onOpenCodeInDiffInspector,
    onApplyAssistantToPage,
    onCreateSpecFromMessage,
    onOpenSourceInBrowser,
    onOpenSourceExternal,
    onInsertSourcesToPage,
    onCopyMessage,
    onRegenerateMessage
  }) => {
    const scrollRef = useRef<HTMLDivElement>(null)
    const isNearBottomRef = useRef(true)

    const handleScroll = useCallback((): void => {
      const el = scrollRef.current
      if (!el) return
      isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
    }, [])

    const lastMsg = messages[messages.length - 1]
    const streamSignature = `${messages.length}:${lastMsg?.content.length ?? 0}:${lastMsg?.sources?.length ?? 0}`

    // Smart scroll lock: follow the stream only while the reader is already at the bottom
    useEffect(() => {
      const el = scrollRef.current
      if (!el || !isNearBottomRef.current) return
      el.scrollTop = el.scrollHeight
    }, [streamSignature])

    return (
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-6 py-6 space-y-5"
      >
        <div className="max-w-2xl mx-auto space-y-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`p-4 rounded-xl border animate-view-enter ${
                msg.role === 'user'
                  ? 'bg-surface-chrome border-border-subtle ml-8'
                  : 'bg-surface-elevated border-border-hairline mr-4'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                  <span>
                    {msg.role === 'user' ? 'YOU' : `NOTEIT AI · ${chatMode.toUpperCase()}`}
                  </span>
                  {msg.isStreaming && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-1.5 rounded-full bg-accent-cobalt animate-pulse motion-reduce:animate-none"
                    />
                  )}
                </span>

                <div className="flex items-center gap-1 flex-wrap">
                  {msg.browserContext && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-chrome border border-border-hairline text-ink-secondary inline-flex items-center gap-1">
                      <Globe size={10} className="text-ink-muted" aria-hidden="true" />
                      <span>{msg.browserContext.title.slice(0, 22)}</span>
                    </span>
                  )}
                  {msg.blockContext && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)]">
                      {msg.blockContext.pageCode} · {msg.blockContext.blockType}
                    </span>
                  )}
                  {msg.mentionedPages?.map((mp) => (
                    <span
                      key={mp.id}
                      className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-surface-elevated border border-border-hairline text-accent-cobalt"
                    >
                      @{mp.code}
                    </span>
                  ))}
                </div>
              </div>

              {msg.reasoningText && msg.reasoningText.trim().length > 0 && (
                <div className="mb-2.5 rounded-lg bg-surface-chrome/80 border border-border-subtle overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onToggleReasoning(msg.id)}
                    className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] text-ink-secondary hover:text-ink-primary"
                  >
                    <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase">
                      <Brain size={11} className="text-[var(--marker-violet)]" aria-hidden="true" />
                      <span>Reasoning trace</span>
                    </span>
                    {expandedReasoningIds[msg.id] ? (
                      <ChevronDown size={11} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={11} aria-hidden="true" />
                    )}
                  </button>
                  {expandedReasoningIds[msg.id] && (
                    <div className="px-3 pb-2.5 text-[11px] font-mono text-ink-muted whitespace-pre-wrap border-t border-border-subtle pt-2">
                      {msg.reasoningText}
                    </div>
                  )}
                </div>
              )}

              {msg.attachments && msg.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {msg.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-surface-elevated border border-border-hairline text-[11px] text-ink-secondary"
                    >
                      {att.kind === 'image' && att.dataUrl ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="w-8 h-8 rounded object-cover"
                        />
                      ) : (
                        <ImageIcon size={12} className="text-accent-cobalt" aria-hidden="true" />
                      )}
                      <span className="truncate max-w-[140px]">{att.name}</span>
                    </div>
                  ))}
                </div>
              )}

              {msg.toolCalls && msg.toolCalls.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {msg.toolCalls.map((tc, idx) => (
                    <span
                      key={`${tc.toolName}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-chrome border border-border-hairline font-mono text-[10px] text-ink-secondary"
                    >
                      <Terminal size={10} className="text-accent-amber" aria-hidden="true" />
                      <span className="text-ink-primary font-semibold">{tc.toolName}</span>
                      <span className="text-ink-muted">({tc.argsSummary})</span>
                    </span>
                  ))}
                </div>
              )}

              {msg.securityNotice && (
                <div
                  role="status"
                  className="mb-2.5 flex items-start gap-2 rounded-lg bg-surface-chrome border border-border-hairline px-2.5 py-2 text-[11px] text-ink-secondary"
                >
                  <ShieldAlert size={12} className="text-accent-amber shrink-0 mt-px" aria-hidden="true" />
                  <span>{msg.securityNotice}</span>
                </div>
              )}

              {msg.role === 'assistant' ? (
                <LearnMarkdown
                  content={msg.content || (msg.isStreaming ? 'Drafting response…' : '')}
                />
              ) : (
                <div className="text-xs text-ink-primary whitespace-pre-line leading-relaxed selectable-text">
                  {msg.content}
                </div>
              )}

              {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                <WebSourcesStrip
                  sources={msg.sources}
                  activePageCode={!msg.isStreaming ? activePage?.code : undefined}
                  onOpenInAppBrowser={onOpenSourceInBrowser}
                  onOpenExternal={onOpenSourceExternal}
                  onInsertSourcesToPage={
                    !msg.isStreaming && activePage ? () => onInsertSourcesToPage(msg) : undefined
                  }
                />
              )}

              {msg.uiArtifact && (
                <IntelligentUiCard
                  artifact={msg.uiArtifact}
                  isStreaming={Boolean(msg.isStreaming)}
                  onFollowUp={(followUpPrompt) => onSendMessage(followUpPrompt)}
                  onSaveToPage={(title, md) => onSaveWidgetToPage(title, md)}
                />
              )}

              {msg.role === 'assistant' && !msg.isStreaming && msg.telemetry && (
                <div className="mt-2.5 pt-2 border-t border-border-subtle flex flex-wrap items-center gap-2 font-mono text-[10px] text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <Activity size={10} className="text-[var(--marker-teal)]" aria-hidden="true" />
                    <span>{msg.telemetry.providerLabel || msg.providerLabel || 'AI Studio'}</span>
                  </span>
                  {typeof msg.telemetry.totalTokens === 'number' && msg.telemetry.totalTokens > 0 && (
                    <span>· {msg.telemetry.totalTokens} tok</span>
                  )}
                  {typeof msg.telemetry.latencyMs === 'number' && (
                    <span>· {(msg.telemetry.latencyMs / 1000).toFixed(1)}s</span>
                  )}
                  {typeof msg.telemetry.steps === 'number' && (
                    <span>
                      · {msg.telemetry.steps} step{msg.telemetry.steps > 1 ? 's' : ''}
                    </span>
                  )}
                  {msg.telemetry.routedUiMode && msg.telemetry.routedUiMode !== 'markdown' && (
                    <Badge tone="violet" size="sm">
                      {msg.telemetry.routedUiMode}
                    </Badge>
                  )}
                </div>
              )}

              {msg.proposals &&
                msg.proposals.map((prop) => {
                  const kind = prop.kind ?? 'spec-blocks'
                  return (
                    <div
                      key={prop.proposalId}
                      className="mt-3 p-3 rounded-lg bg-surface-chrome border border-border-hairline space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-medium text-ink-primary">
                          <Hand size={13} className="text-accent-amber shrink-0" aria-hidden="true" />
                          <span>{prop.summary}</span>
                        </div>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-surface-elevated border border-border-hairline text-accent-cobalt shrink-0">
                          {kind === 'repo-file-edit' && prop.repoFileEdit
                            ? `File: ${prop.repoFileEdit.relPath}`
                            : kind === 'repo-command' && prop.repoCommand
                              ? `CWD: ${prop.repoCommand.cwd.split(/[/\\]/).pop()}`
                              : kind === 'mcp-tool' && prop.mcpToolCall
                                ? `MCP: ${prop.mcpToolCall.serverName}`
                                : `Target: ${prop.targetPageCode}`}
                        </span>
                      </div>

                      {prop.blocks.map((blk, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="font-mono text-[10px] text-ink-muted uppercase">
                            BLOCK [{blk.type.toUpperCase()}]
                          </div>
                          <pre className="p-3 rounded-[8px] bg-canvas-primary border border-border-hairline font-mono text-[11px] text-ink-primary overflow-x-auto selectable-text">
                            <code>{blk.content}</code>
                          </pre>
                        </div>
                      ))}

                      {kind === 'repo-file-edit' && prop.repoFileEdit && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between font-mono text-[10px] text-ink-muted">
                            <span className="flex items-center gap-1">
                              <FileCode size={11} className="text-accent-cobalt" aria-hidden="true" />
                              <span>{prop.repoFileEdit.relPath}</span>
                            </span>
                            <span>{prop.repoFileEdit.language}</span>
                          </div>
                          <pre className="p-3 max-h-48 rounded-[8px] bg-canvas-primary border border-border-hairline font-mono text-[11px] text-ink-primary overflow-auto selectable-text">
                            <code>{prop.repoFileEdit.newContent}</code>
                          </pre>
                        </div>
                      )}

                      {kind === 'repo-command' && prop.repoCommand && (
                        <div className="p-2.5 rounded-[8px] bg-canvas-primary border border-border-hairline font-mono text-[11px] text-ink-primary space-y-1">
                          <div className="text-[10px] text-ink-muted">
                            Directory: {prop.repoCommand.cwd}
                          </div>
                          <div className="text-accent-amber font-semibold">
                            $ {prop.repoCommand.command} {prop.repoCommand.args.join(' ')}
                          </div>
                        </div>
                      )}

                      {kind === 'spec-task-status' && prop.specTaskUpdate && (
                        <div className="p-2.5 rounded-[8px] bg-canvas-primary border border-border-hairline font-mono text-[11px] text-ink-secondary">
                          Task:{' '}
                          <strong className="text-ink-primary">
                            {prop.specTaskUpdate.taskCodeOrText}
                          </strong>
                          {prop.specTaskUpdate.status && ` → ${prop.specTaskUpdate.status}`}
                          {prop.specTaskUpdate.progress !== undefined &&
                            ` (${prop.specTaskUpdate.progress}%)`}
                        </div>
                      )}

                      {kind === 'mcp-tool' && prop.mcpToolCall && (
                        <div className="space-y-1">
                          <div className="font-mono text-[10px] text-ink-muted flex items-center gap-1">
                            <Plug size={11} className="text-accent-cobalt" aria-hidden="true" />
                            <span>
                              {prop.mcpToolCall.serverName} · {prop.mcpToolCall.toolName}
                            </span>
                          </div>
                          <pre className="p-2.5 rounded-[8px] bg-canvas-primary border border-border-hairline font-mono text-[11px] text-ink-primary overflow-x-auto">
                            <code>{JSON.stringify(prop.mcpToolCall.args, null, 2)}</code>
                          </pre>
                        </div>
                      )}

                      {prop.executionResult && (
                        <pre className="p-2.5 rounded-[8px] bg-surface-elevated border border-border-hairline font-mono text-[10.5px] text-ink-secondary overflow-x-auto">
                          <code>{prop.executionResult}</code>
                        </pre>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {prop.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => onApproveProposal(msg.id, prop)}
                            >
                              <Check size={12} aria-hidden="true" />
                              <span>
                                {kind === 'spec-blocks'
                                  ? `Approve & Insert to ${prop.targetPageCode}`
                                  : 'Approve & Apply'}
                              </span>
                            </Button>

                            {kind === 'repo-file-edit' && prop.repoFileEdit && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  onOpenCodeInDiffInspector({
                                    repoPath: prop.repoFileEdit!.repoPath,
                                    relPath: prop.repoFileEdit!.relPath
                                  })
                                }
                              >
                                <GitCompare size={12} aria-hidden="true" />
                                <span>Review in Diff Inspector</span>
                              </Button>
                            )}

                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => onRejectProposal(msg.id, prop.proposalId)}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <Badge
                              tone={prop.status === 'approved' ? 'teal' : 'neutral'}
                              size="sm"
                            >
                              {prop.status === 'approved'
                                ? kind === 'spec-blocks'
                                  ? `Approved & inserted into ${prop.targetPageCode}`
                                  : 'Approved & executed'
                                : 'Rejected'}
                            </Badge>
                            {kind === 'repo-file-edit' && prop.repoFileEdit && (
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  onOpenCodeInDiffInspector({
                                    repoPath: prop.repoFileEdit!.repoPath,
                                    relPath: prop.repoFileEdit!.relPath
                                  })
                                }
                              >
                                <GitCompare size={11} aria-hidden="true" />
                                <span>Inspect Diff</span>
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}

              {msg.role === 'assistant' && !msg.isStreaming && (
                <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-border-subtle">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activePage &&
                      blockContextForAI &&
                      blockContextForAI.pageId === activePage.id &&
                      activePage.blocks.some((b) => b.id === blockContextForAI.blockId) && (
                        <>
                          <button
                            type="button"
                            onClick={() => onApplyAssistantToPage(msg, 'insert-after')}
                            className="px-2 py-1 rounded bg-[var(--pill-cobalt-bg)] hover:brightness-110 border border-[var(--pill-cobalt-border)] text-[11px] font-medium text-[var(--pill-cobalt-text)] flex items-center gap-1"
                          >
                            <Plus size={11} aria-hidden="true" />
                            <span>Insert after block</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onApplyAssistantToPage(msg, 'replace')}
                            className="px-2 py-1 rounded bg-surface-chrome hover:bg-surface-hover border border-border-hairline text-[11px] text-ink-primary flex items-center gap-1"
                          >
                            <FileCode size={11} className="text-ink-muted" aria-hidden="true" />
                            <span>Replace block</span>
                          </button>
                        </>
                      )}
                    {activePage && (
                      <button
                        type="button"
                        onClick={() => onApplyAssistantToPage(msg, 'append')}
                        className="px-2 py-1 rounded bg-surface-chrome hover:bg-surface-hover border border-border-hairline text-[11px] text-ink-primary flex items-center gap-1"
                      >
                        <FileText size={11} className="text-accent-cobalt" aria-hidden="true" />
                        <span>Append to {activePage.code}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onCreateSpecFromMessage(msg)}
                      className="px-2 py-1 rounded bg-surface-chrome hover:bg-surface-hover border border-border-hairline text-[11px] text-ink-secondary hover:text-ink-primary flex items-center gap-1"
                    >
                      <FilePlus2 size={11} className="text-accent-amber" aria-hidden="true" />
                      <span>{isSplitMode ? 'New Page' : 'Save as New Specification Page'}</span>
                    </button>
                  </div>
                  {msg.providerLabel && (
                    <span className="font-mono text-[10px] text-ink-muted">
                      {msg.isAborted ? 'Stopped · ' : ''}
                      {msg.providerLabel}
                    </span>
                  )}
                  <div className="flex items-center gap-1 ml-auto">
                    <button
                      type="button"
                      onClick={() => onCopyMessage(msg)}
                      aria-label="Copy response as Markdown"
                      title="Copy response"
                      className="min-h-6 min-w-6 rounded bg-surface-chrome hover:bg-surface-hover border border-border-hairline text-ink-muted hover:text-ink-primary flex items-center justify-center transition-colors"
                    >
                      <Copy size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isStreamingReply}
                      onClick={() => onRegenerateMessage(msg.id)}
                      aria-label="Regenerate response"
                      title="Regenerate response"
                      className="min-h-6 min-w-6 rounded bg-surface-chrome hover:bg-surface-hover border border-border-hairline text-ink-muted hover:text-ink-primary flex items-center justify-center transition-colors"
                    >
                      <RotateCw size={11} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    )
  }
)
ChatMessageList.displayName = 'ChatMessageList'
