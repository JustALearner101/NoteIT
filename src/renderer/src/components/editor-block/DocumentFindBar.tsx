import React, { useEffect, useRef } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, Replace, X } from 'lucide-react'
import { Button, cn } from '@renderer/components/ui'

interface DocumentFindBarProps {
  query: string
  replacement: string
  caseSensitive: boolean
  showReplace: boolean
  matchCount: number
  activeMatchIndex: number
  focusNonce: number
  onQueryChange: (q: string) => void
  onReplacementChange: (r: string) => void
  onToggleCaseSensitive: () => void
  onToggleReplace: () => void
  onNext: () => void
  onPrev: () => void
  onReplaceCurrent: () => void
  onReplaceAll: () => void
  onClose: () => void
}

export const DocumentFindBar: React.FC<DocumentFindBarProps> = ({
  query,
  replacement,
  caseSensitive,
  showReplace,
  matchCount,
  activeMatchIndex,
  focusNonce,
  onQueryChange,
  onReplacementChange,
  onToggleCaseSensitive,
  onToggleReplace,
  onNext,
  onPrev,
  onReplaceCurrent,
  onReplaceAll,
  onClose
}) => {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusNonce])

  const counterLabel =
    query.length === 0
      ? ''
      : matchCount === 0
        ? 'No matches'
        : `${activeMatchIndex + 1} of ${matchCount}`

  return (
    <div
      role="search"
      aria-label="Find and replace in document"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }
      }}
      className="sticky top-2 z-30 ml-auto mb-3 w-full max-w-[380px] rounded-[10px] bg-surface-elevated border border-border-hairline shadow-dropdown p-2 space-y-1.5"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleReplace}
          aria-expanded={showReplace}
          aria-label={showReplace ? 'Hide replace controls' : 'Show replace controls'}
          title="Toggle replace (Ctrl+H)"
          className="h-7 w-6 rounded-[6px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary flex items-center justify-center shrink-0 transition-colors"
        >
          {showReplace ? (
            <ChevronDown size={13} aria-hidden="true" />
          ) : (
            <ChevronRight size={13} aria-hidden="true" />
          )}
        </button>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (e.shiftKey) onPrev()
              else onNext()
            }
          }}
          placeholder="Find in document…"
          aria-label="Find in document"
          className="h-7 flex-1 min-w-0 px-2 rounded-[6px] bg-surface-chrome border border-border-hairline text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent-cobalt"
        />

        <button
          type="button"
          onClick={onToggleCaseSensitive}
          aria-pressed={caseSensitive}
          aria-label="Match case"
          title="Match case"
          className={cn(
            'h-7 px-1.5 rounded-[6px] border font-mono text-[11px] font-medium transition-colors shrink-0',
            caseSensitive
              ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)]'
              : 'border-transparent text-ink-muted hover:text-ink-primary hover:bg-surface-hover'
          )}
        >
          Aa
        </button>

        <span
          aria-live="polite"
          className="font-mono text-[10.5px] text-ink-muted tabular-nums min-w-[54px] text-right px-1 shrink-0"
        >
          {counterLabel}
        </span>

        <button
          type="button"
          onClick={onPrev}
          disabled={matchCount === 0}
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          className="h-7 w-7 rounded-[6px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary disabled:opacity-40 flex items-center justify-center shrink-0 transition-colors"
        >
          <ChevronUp size={13} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={matchCount === 0}
          aria-label="Next match"
          title="Next match (Enter)"
          className="h-7 w-7 rounded-[6px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary disabled:opacity-40 flex items-center justify-center shrink-0 transition-colors"
        >
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close find bar"
          title="Close (Esc)"
          className="h-7 w-7 rounded-[6px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary flex items-center justify-center shrink-0 transition-colors"
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      {showReplace && (
        <div className="flex items-center gap-1 pl-7">
          <input
            type="text"
            value={replacement}
            onChange={(e) => onReplacementChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                onReplaceCurrent()
              }
            }}
            placeholder="Replace with…"
            aria-label="Replace with"
            className="h-7 flex-1 min-w-0 px-2 rounded-[6px] bg-surface-chrome border border-border-hairline text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent-cobalt"
          />
          <Button
            variant="secondary"
            size="xs"
            disabled={matchCount === 0}
            onClick={onReplaceCurrent}
            title="Replace current match"
          >
            <Replace size={11} aria-hidden="true" />
            <span>Replace</span>
          </Button>
          <Button
            variant="secondary"
            size="xs"
            disabled={matchCount === 0}
            onClick={onReplaceAll}
            title="Replace all matches"
          >
            All
          </Button>
        </div>
      )}
    </div>
  )
}
