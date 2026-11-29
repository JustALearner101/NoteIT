import React from 'react'
import { ArrowDown, ArrowUp, ClipboardCopy, Copy, Trash2, X } from 'lucide-react'
import { Button } from '@renderer/components/ui'

export interface BulkSelectionBarProps {
  selectedCount: number
  onMoveUp: () => void
  onMoveDown: () => void
  onDuplicate: () => void
  onCopyMarkdown: () => void
  onDelete: () => void
  onClear: () => void
}

export const BulkSelectionBar: React.FC<BulkSelectionBarProps> = ({
  selectedCount,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onCopyMarkdown,
  onDelete,
  onClear
}) => {
  if (selectedCount === 0) return null

  return (
    <div
      role="toolbar"
      aria-label="Selected blocks actions"
      className="sticky bottom-4 z-30 mx-auto w-fit max-w-full rounded-[11px] bg-surface-elevated border border-border-strong shadow-dropdown px-2.5 py-1.5 flex flex-wrap items-center gap-1 animate-toast-enter"
    >
      <span className="px-2 py-0.5 rounded-[6px] bg-[var(--pill-cobalt-bg)] border border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)] font-mono text-[11px] font-medium tabular-nums mr-1">
        {selectedCount} {selectedCount === 1 ? 'block' : 'blocks'}
      </span>

      <Button variant="ghost" size="xs" onClick={onMoveUp} title="Move selected blocks up">
        <ArrowUp size={12} aria-hidden="true" />
        <span>Up</span>
      </Button>
      <Button variant="ghost" size="xs" onClick={onMoveDown} title="Move selected blocks down">
        <ArrowDown size={12} aria-hidden="true" />
        <span>Down</span>
      </Button>
      <Button variant="ghost" size="xs" onClick={onDuplicate} title="Duplicate selected blocks">
        <Copy size={12} aria-hidden="true" />
        <span>Duplicate</span>
      </Button>
      <Button
        variant="ghost"
        size="xs"
        onClick={onCopyMarkdown}
        title="Copy selected blocks as Markdown (Ctrl+C)"
      >
        <ClipboardCopy size={12} aria-hidden="true" />
        <span>Copy MD</span>
      </Button>
      <Button
        variant="danger"
        size="xs"
        onClick={onDelete}
        title="Delete selected blocks (Delete / Backspace)"
      >
        <Trash2 size={12} aria-hidden="true" />
        <span>Delete</span>
      </Button>

      <span className="h-4 w-[1px] bg-border-hairline mx-0.5" aria-hidden="true" />

      <button
        type="button"
        onClick={onClear}
        aria-label="Clear block selection"
        title="Clear selection (Esc)"
        className="h-6 w-6 rounded-[6px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary flex items-center justify-center transition-colors"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  )
}
