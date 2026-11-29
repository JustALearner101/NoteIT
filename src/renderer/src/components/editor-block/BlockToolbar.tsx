import React from 'react'
import {
  ArrowDown,
  ArrowUp,
  Bold,
  BookOpen,
  ChevronDown,
  Code,
  Copy,
  GitBranch,
  GraduationCap,
  GripVertical,
  Italic,
  Link2,
  MessageSquare,
  PenLine,
  Plus,
  Strikethrough,
  Trash2
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn
} from '@renderer/components/ui'
import { TURN_INTO_OPTIONS, type InlineMarkdownFormat } from '@renderer/lib/editor-v2'
import type { BlockAIContextPreset } from '@renderer/stores/useWorkspaceStore'
import type { BlockType, DocumentBlock } from '@shared/types/domain'

export interface BlockToolbarProps {
  block: DocumentBlock
  canDelete: boolean
  hasSelection: boolean
  isSelected?: boolean
  isAiMenuOpen: boolean
  isTurnIntoOpen: boolean
  isWikiPickerOpen: boolean
  isSlashMenuOpen: boolean
  onSetAiMenuOpen: (open: boolean) => void
  onSetTurnIntoOpen: (open: boolean) => void
  onApplyInlineFormat: (format: InlineMarkdownFormat) => void
  onTriggerBlockAI: (preset: BlockAIContextPreset, promptDraft?: string) => void
  onTriggerLearnBlock: () => void
  onConvertBlock: (blockId: string, targetType: BlockType) => void
  onSetDragging: (blockId: string | null) => void
  onSelectHandle?: (blockId: string, mods: { shiftKey: boolean; ctrlKey: boolean }) => void
  onOpenWikiPicker: (blockId: string | null) => void
  onOpenSlashMenu: (blockId: string | null, query?: string) => void
  onDuplicateBlock: (blockId: string) => void
  onMoveBlock: (blockId: string, dir: -1 | 1) => void
  onRemoveBlock: (blockId: string) => void
}

export const BlockToolbar: React.FC<BlockToolbarProps> = React.memo(
  ({
    block,
    canDelete,
    hasSelection,
    isSelected = false,
    isAiMenuOpen,
    isTurnIntoOpen,
    isWikiPickerOpen,
    isSlashMenuOpen,
    onSetAiMenuOpen,
    onSetTurnIntoOpen,
    onApplyInlineFormat,
    onTriggerBlockAI,
    onTriggerLearnBlock,
    onConvertBlock,
    onSetDragging,
    onSelectHandle,
    onOpenWikiPicker,
    onOpenSlashMenu,
    onDuplicateBlock,
    onMoveBlock,
    onRemoveBlock
  }) => {
    const supportsInlineFormat =
      block.type === 'paragraph' ||
      block.type === 'callout' ||
      block.type === 'checklist' ||
      block.type === 'toggle'

    return (
      <div
        className={cn(
          'transition-opacity flex flex-wrap items-center justify-end gap-1.5 mb-1 select-none',
          isSelected
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        )}
      >
        {hasSelection && supportsInlineFormat && (
          <div
            role="toolbar"
            aria-label="Inline Markdown formatting"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-[8px] bg-surface-elevated border border-border-strong shadow-sm"
          >
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                onApplyInlineFormat('bold')
              }}
              title="Bold (Ctrl+B)"
              aria-label="Format bold"
              className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary"
            >
              <Bold size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                onApplyInlineFormat('italic')
              }}
              title="Italic (Ctrl+I)"
              aria-label="Format italic"
              className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary"
            >
              <Italic size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                onApplyInlineFormat('code')
              }}
              title="Inline code (Ctrl+E)"
              aria-label="Format inline code"
              className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary"
            >
              <Code size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                onApplyInlineFormat('strike')
              }}
              title="Strikethrough (Ctrl+Shift+S)"
              aria-label="Format strikethrough"
              className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary"
            >
              <Strikethrough size={11} aria-hidden="true" />
            </button>
            <span className="h-3 w-[1px] bg-border-hairline mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                onTriggerBlockAI('ask')
              }}
              title="Ask AI about selected text"
              aria-label="Ask AI about selected text"
              className="px-1.5 py-0.5 rounded-[5px] hover:bg-[var(--pill-cobalt-bg)] text-accent-cobalt text-[10.5px] font-medium flex items-center gap-1 transition-colors"
            >
              <MessageSquare size={10.5} aria-hidden="true" />
              <span>Ask AI</span>
            </button>
          </div>
        )}

        <div className="relative inline-flex items-center gap-0.5 p-0.5 rounded-[8px] bg-surface-elevated border border-border-hairline shadow-sm">
          <DropdownMenu open={isTurnIntoOpen} onOpenChange={onSetTurnIntoOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="Turn into another block type"
                aria-label="Turn into another block type"
                className="font-mono text-[9.5px] uppercase px-1.5 py-0.5 rounded-[5px] text-ink-muted hover:text-ink-primary hover:bg-surface-hover flex items-center gap-0.5 transition-colors"
              >
                <span>{block.type}</span>
                <ChevronDown size={9} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="w-40 min-w-0">
              {TURN_INTO_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.type}
                  onSelect={() => onConvertBlock(block.id, opt.type)}
                  className={
                    block.type === opt.type
                      ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] font-medium'
                      : undefined
                  }
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <span className="h-3 w-[1px] bg-border-hairline mx-0.5" aria-hidden="true" />

          <DropdownMenu open={isAiMenuOpen} onOpenChange={onSetAiMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="AI actions for this block"
                title="AI actions for this block"
                className={cn(
                  'p-1 rounded-[5px] transition-colors',
                  isAiMenuOpen
                    ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)]'
                    : 'hover:bg-surface-hover text-ink-secondary hover:text-accent-cobalt'
                )}
              >
                <MessageSquare size={11} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-52">
              <DropdownMenuItem onSelect={() => onTriggerBlockAI('ask')}>
                <span className="flex items-center gap-2">
                  <MessageSquare size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                  <span>Ask AI about block</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onTriggerBlockAI('explain', 'Explain this clearly with concrete examples.')
                }
              >
                <span className="flex items-center gap-2">
                  <BookOpen size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                  <span>Explain simply</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onTriggerBlockAI(
                    'improve',
                    'Improve the clarity, structure, and technical precision of this block.'
                  )
                }
              >
                <span className="flex items-center gap-2">
                  <PenLine size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                  <span>Improve &amp; tighten</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onTriggerBlockAI(
                    'diagram',
                    'Convert this into a clean Mermaid diagram (or DBML schema if it describes data models).'
                  )
                }
              >
                <span className="flex items-center gap-2">
                  <GitBranch size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                  <span>Turn into diagram</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onTriggerLearnBlock}>
                <span className="flex items-center gap-2">
                  <GraduationCap
                    size={12}
                    className="text-accent-cobalt shrink-0"
                    aria-hidden="true"
                  />
                  <span>Study in Active Learn</span>
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onPointerDown={() => onSetDragging(block.id)}
            onPointerUp={() => onSetDragging(null)}
            onClick={(e) => {
              e.stopPropagation()
              onSelectHandle?.(block.id, {
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey || e.metaKey
              })
            }}
            aria-pressed={isSelected}
            title="Click to select (Shift/Ctrl+Click multi-select) or drag to move"
            aria-label="Select or drag block handle"
            className={cn(
              'p-1 rounded-[5px] cursor-grab active:cursor-grabbing transition-colors',
              isSelected
                ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)]'
                : 'hover:bg-surface-hover text-ink-secondary'
            )}
          >
            <GripVertical size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenWikiPicker(isWikiPickerOpen ? null : block.id)}
            title="Insert [[Wiki-Link]] to page or repository file"
            aria-label="Insert Wiki-Link to another page"
            className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-accent-cobalt transition-colors"
          >
            <Link2 size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenSlashMenu(isSlashMenuOpen ? null : block.id, '')}
            title="Insert block below (/)"
            aria-label="Insert block below"
            className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-accent-cobalt transition-colors"
          >
            <Plus size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicateBlock(block.id)}
            title="Duplicate block (Ctrl+D)"
            aria-label="Duplicate block"
            className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <Copy size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onMoveBlock(block.id, -1)}
            title="Move block up (Alt+Up)"
            aria-label="Move block up"
            className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <ArrowUp size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onMoveBlock(block.id, 1)}
            title="Move block down (Alt+Down)"
            aria-label="Move block down"
            className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <ArrowDown size={11} aria-hidden="true" />
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={() => onRemoveBlock(block.id)}
              title="Delete block"
              aria-label="Delete block"
              className="p-1 rounded-[5px] hover:bg-[var(--pill-red-bg)] text-ink-secondary hover:text-[var(--pill-red-text)] transition-colors"
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    )
  }
)
BlockToolbar.displayName = 'BlockToolbar'
