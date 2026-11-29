import React from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Cpu,
  FileText,
  Globe,
  Hand,
  Image as ImageIcon,
  Layers,
  Paperclip,
  Plus,
  Square,
  X
} from 'lucide-react'
import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityIcon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn
} from '@renderer/components/ui'
import type {
  AIAttachment,
  AIProviderKind,
  AIProviderProfile,
  AIUiMode,
  Page
} from '@shared/types/domain'
import type { WorkbenchPreferences } from '@renderer/lib/themes'
import type { BlockContextPayload, BrowserContextPayload } from '@renderer/stores/useWorkspaceStore'
import { APPROVAL_MODES, MODEL_OPTIONS, UI_MODES } from './chat-types'

export interface ChatComposerProps {
  isSplitMode: boolean
  activePage?: Page
  pages: Page[]
  mentionedPages: Page[]
  mentionedPageIds: string[]
  browserContextForAI: BrowserContextPayload | null
  blockContextForAI: BlockContextPayload | null
  attachments: AIAttachment[]
  promptText: string
  uiMode: AIUiMode
  isStreamingReply: boolean
  isMentionMenuOpen: boolean
  isApprovalMenuOpen: boolean
  isModelMenuOpen: boolean
  preferences: WorkbenchPreferences
  customProfiles: AIProviderProfile[]
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  fileInputRef: React.RefObject<HTMLInputElement | null>
  onPromptChange: (value: string) => void
  onSetUiMode: (mode: AIUiMode) => void
  onSetMentionMenuOpen: (open: boolean) => void
  onSetApprovalMenuOpen: (open: boolean) => void
  onSetModelMenuOpen: (open: boolean) => void
  onAttachFileList: (files: FileList | File[]) => void
  onRemoveAttachment: (id: string) => void
  onDismissBlockContext: () => void
  onDismissBrowserContext: () => void
  onToggleMentionPage: (pageId: string) => void
  onUpdatePreferences: (patch: Partial<WorkbenchPreferences>) => void
  onOpenProviderSettings: () => void
  onSendMessage: () => void
  onStopStreaming: () => void
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  isSplitMode,
  activePage,
  pages,
  mentionedPages,
  mentionedPageIds,
  browserContextForAI,
  blockContextForAI,
  attachments,
  promptText,
  uiMode,
  isStreamingReply,
  isMentionMenuOpen,
  isApprovalMenuOpen,
  isModelMenuOpen,
  preferences,
  customProfiles,
  textareaRef,
  fileInputRef,
  onPromptChange,
  onSetUiMode,
  onSetMentionMenuOpen,
  onSetApprovalMenuOpen,
  onSetModelMenuOpen,
  onAttachFileList,
  onRemoveAttachment,
  onDismissBlockContext,
  onDismissBrowserContext,
  onToggleMentionPage,
  onUpdatePreferences,
  onOpenProviderSettings,
  onSendMessage,
  onStopStreaming
}) => {
  return (
    <div
      className={cn(
        'w-full max-w-2xl rounded-[14px] bg-surface-elevated border border-border-hairline shadow-popover transition-colors focus-within:border-accent-cobalt relative',
        isSplitMode ? 'p-3' : 'p-4'
      )}
    >
      {(mentionedPages.length > 0 ||
        browserContextForAI ||
        blockContextForAI ||
        attachments.length > 0 ||
        (isSplitMode && activePage)) && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2.5 pb-2.5 border-b border-border-subtle">
          {isSplitMode && activePage && (
            <span
              title={`AI automatically sees active page: ${activePage.title}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-surface-chrome border border-border-hairline text-[10.5px] text-ink-secondary"
            >
              <FileText size={10.5} className="text-accent-cobalt shrink-0" aria-hidden="true" />
              <span className="font-mono text-[10px] text-accent-cobalt">{activePage.code}</span>
              <span className="truncate max-w-[120px]">{activePage.title}</span>
            </span>
          )}
          {blockContextForAI && (
            <span
              title={blockContextForAI.selectedText || blockContextForAI.content}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-[var(--pill-cobalt-bg)] border border-[var(--pill-cobalt-border)] text-[11px] text-[var(--pill-cobalt-text)]"
            >
              <Layers size={10.5} className="shrink-0" aria-hidden="true" />
              <span className="font-mono text-[10px] uppercase">{blockContextForAI.blockType}</span>
              <span className="truncate max-w-[150px]">
                {(blockContextForAI.selectedText || blockContextForAI.content).trim() ||
                  blockContextForAI.pageCode}
              </span>
              <button
                type="button"
                aria-label="Dismiss pinned block context"
                onClick={onDismissBlockContext}
                className="hover:opacity-75"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          )}
          {attachments.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-surface-chrome border border-border-hairline text-[11px] text-ink-primary"
            >
              <ImageIcon size={11} className="text-[var(--marker-violet)]" aria-hidden="true" />
              <span className="truncate max-w-[140px]">{att.name}</span>
              <button
                type="button"
                aria-label={`Remove attachment ${att.name}`}
                onClick={() => onRemoveAttachment(att.id)}
                className="text-ink-muted hover:text-ink-primary"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          ))}
          {browserContextForAI && (
            <Badge tone="cobalt" size="sm" className="gap-1.5">
              <Globe size={11} aria-hidden="true" />
              <span className="truncate max-w-[180px]">{browserContextForAI.title}</span>
              <button
                type="button"
                aria-label="Remove browser context"
                onClick={onDismissBrowserContext}
                className="hover:opacity-75"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </Badge>
          )}
          {mentionedPages.map((mp) => (
            <span
              key={mp.id}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] bg-surface-chrome border border-border-hairline text-[11px] text-ink-primary"
            >
              <EntityIcon icon={mp.icon} kind="page" page={mp} size={11} className="text-ink-muted" />
              <span className="font-mono text-[10px] text-accent-cobalt">{mp.code}</span>
              <span className="truncate max-w-[140px]">{mp.title}</span>
              <button
                type="button"
                aria-label={`Remove mention ${mp.title}`}
                onClick={() => onToggleMentionPage(mp.id)}
                className="text-ink-muted hover:text-ink-primary"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onAttachFileList(e.target.files)
            e.target.value = ''
          }
        }}
      />

      <textarea
        ref={textareaRef}
        aria-label="Chat message prompt"
        value={promptText}
        onChange={(e) => {
          const val = e.target.value
          onPromptChange(val)
          if (val.endsWith('@')) {
            onSetMentionMenuOpen(true)
          }
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData?.files || [])
          if (files.length > 0) {
            e.preventDefault()
            onAttachFileList(files)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            onSendMessage()
          }
        }}
        rows={3}
        placeholder="Ask about your spec, paste a screenshot or PDF, or type @ to attach a page…"
        className="w-full bg-transparent resize-y text-[13.5px] text-ink-primary placeholder:text-ink-muted leading-relaxed rounded-[6px]"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 pb-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach image or PDF"
            className="h-6 px-2 rounded-[6px] bg-surface-chrome hover:bg-surface-hover border border-border-hairline text-[11px] text-ink-secondary hover:text-ink-primary flex items-center gap-1 transition-colors"
          >
            <Paperclip size={11} aria-hidden="true" />
            <span>Attach</span>
          </button>
          <div className="inline-flex items-center rounded-[6px] bg-surface-chrome border border-border-hairline p-0.5">
            {UI_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={uiMode === m.id}
                onClick={() => onSetUiMode(m.id)}
                className={cn(
                  'h-5 px-2 rounded-[4px] text-[10.5px] transition-colors flex items-center gap-1',
                  uiMode === m.id
                    ? 'bg-surface-elevated text-ink-primary font-medium'
                    : 'text-ink-muted hover:text-ink-primary'
                )}
              >
                {m.id !== 'markdown' && (
                  <Layers size={9.5} className="text-ink-muted" aria-hidden="true" />
                )}
                <span>{m.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-2.5 mt-1 border-t border-border-subtle">
        <div className="flex items-center gap-1.5">
          <Popover open={isMentionMenuOpen} onOpenChange={onSetMentionMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                title="Attach NoteIT page (@mention)"
                aria-label="Attach NoteIT page (@mention)"
                className="w-7 h-7 rounded-[7px] hover:bg-surface-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
              >
                <Plus size={15} aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              side="top"
              sideOffset={8}
              className="w-72 max-h-56 overflow-y-auto space-y-0.5"
            >
              <div className="px-2 py-1 text-[10.5px] font-medium text-ink-muted flex items-center justify-between border-b border-border-subtle mb-1">
                <span>Attach page (@mention)</span>
              </div>
              {pages.map((p) => {
                const selected = mentionedPageIds.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      if (promptText.endsWith('@')) {
                        onPromptChange(promptText.slice(0, -1))
                      }
                      onToggleMentionPage(p.id)
                    }}
                    className={cn(
                      'w-full px-2 py-1.5 rounded-[7px] text-left text-xs flex items-center justify-between gap-2 transition-colors',
                      selected
                        ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] font-medium'
                        : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <EntityIcon
                        icon={p.icon}
                        kind="page"
                        page={p}
                        size={12.5}
                        className="text-ink-muted"
                      />
                      <span className="truncate">{p.title}</span>
                    </span>
                    <span className="font-mono text-[10px] text-ink-muted shrink-0">{p.code}</span>
                  </button>
                )
              })}
            </PopoverContent>
          </Popover>

          <DropdownMenu open={isApprovalMenuOpen} onOpenChange={onSetApprovalMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="h-7 px-2.5 rounded-[7px] hover:bg-surface-hover text-xs text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
              >
                <Hand size={12.5} className="text-ink-muted" aria-hidden="true" />
                <span>
                  {APPROVAL_MODES.find((m) => m.id === preferences.aiApprovalMode)?.label ||
                    'Ask for approval'}
                </span>
                <ChevronDown size={12} className="text-ink-muted" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-52">
              {APPROVAL_MODES.map((m) => (
                <DropdownMenuItem
                  key={m.id}
                  onSelect={() => onUpdatePreferences({ aiApprovalMode: m.id })}
                  className={
                    preferences.aiApprovalMode === m.id
                      ? 'bg-surface-hover text-ink-primary font-medium'
                      : undefined
                  }
                >
                  <span>{m.label}</span>
                  {preferences.aiApprovalMode === m.id && (
                    <Check size={12} className="text-accent-cobalt" aria-hidden="true" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-2">
          <DropdownMenu open={isModelMenuOpen} onOpenChange={onSetModelMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="h-7 px-2.5 rounded-[7px] hover:bg-surface-hover text-xs text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors max-w-[200px]"
              >
                <Cpu size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                <span className="truncate">{preferences.aiModel}</span>
                <ChevronDown size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              sideOffset={8}
              className="w-72 max-h-80 overflow-y-auto"
            >
              <DropdownMenuLabel>CLI bridges</DropdownMenuLabel>
              {(
                [
                  {
                    label: 'Claude Code CLI · Sonnet',
                    provider: 'cli-claude' as AIProviderKind,
                    model: 'sonnet'
                  },
                  {
                    label: 'Gemini CLI · Local Auth',
                    provider: 'cli-gemini' as AIProviderKind,
                    model: 'default'
                  },
                  {
                    label: 'Codex CLI · Local Auth',
                    provider: 'cli-codex' as AIProviderKind,
                    model: 'default'
                  }
                ] as const
              ).map((item) => (
                <DropdownMenuItem
                  key={item.provider}
                  onSelect={() =>
                    onUpdatePreferences({
                      aiProvider: item.provider,
                      aiProfileId: undefined,
                      aiModel: item.model
                    })
                  }
                  className={
                    preferences.aiProvider === item.provider && !preferences.aiProfileId
                      ? 'bg-surface-hover text-ink-primary font-medium'
                      : undefined
                  }
                >
                  <span>{item.label}</span>
                </DropdownMenuItem>
              ))}

              {customProfiles.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Custom endpoints</DropdownMenuLabel>
                  {customProfiles.map((prof) => (
                    <DropdownMenuItem
                      key={prof.id}
                      onSelect={() =>
                        onUpdatePreferences({
                          aiProvider: prof.kind,
                          aiProfileId: prof.id,
                          aiModel: prof.defaultModel || 'default'
                        })
                      }
                      className={
                        preferences.aiProfileId === prof.id
                          ? 'bg-surface-hover text-ink-primary font-medium'
                          : undefined
                      }
                    >
                      <span className="truncate">
                        {prof.name} · {prof.defaultModel || prof.kind}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuLabel>Built-in API models</DropdownMenuLabel>
              {MODEL_OPTIONS.map((mdl) => (
                <DropdownMenuItem
                  key={mdl}
                  onSelect={() => onUpdatePreferences({ aiProfileId: undefined, aiModel: mdl })}
                  className={
                    !preferences.aiProfileId && preferences.aiModel === mdl
                      ? 'bg-surface-hover text-ink-primary font-medium'
                      : undefined
                  }
                >
                  <span>{mdl}</span>
                </DropdownMenuItem>
              ))}

              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={onOpenProviderSettings}
                className="text-accent-cobalt font-medium"
              >
                <span>Configure providers &amp; CLI bridges</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {isStreamingReply ? (
            <button
              type="button"
              onClick={onStopStreaming}
              title="Stop generating"
              aria-label="Stop generating"
              className="w-7 h-7 rounded-[8px] flex items-center justify-center bg-surface-hover hover:bg-surface-active text-ink-primary border border-border-strong transition-[background-color,color,border-color]"
            >
              <Square size={11} className="fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSendMessage}
              disabled={!promptText.trim()}
              title="Send message (Enter)"
              aria-label="Send message"
              className={cn(
                'w-7 h-7 rounded-[8px] flex items-center justify-center transition-[background-color,color,opacity,transform]',
                promptText.trim()
                  ? 'btn-primary-sheen'
                  : 'bg-surface-hover text-ink-muted cursor-not-allowed'
              )}
            >
              <ArrowUp size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
