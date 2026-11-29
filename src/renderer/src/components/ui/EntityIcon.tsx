import React, { useState } from 'react'
import {
  BookOpen,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  FlaskConical,
  FolderKanban,
  GanttChart,
  GitBranch,
  Globe,
  Layers,
  LayoutGrid,
  Notebook,
  Terminal
} from 'lucide-react'
import type { Page } from '@shared/types/domain'
import { Popover, PopoverContent, PopoverTrigger } from './Popover'
import { cn } from './cn'

export const VECTOR_ICON_OPTIONS = [
  { id: 'svg:doc', label: 'Document', icon: FileText },
  { id: 'svg:database', label: 'Schema', icon: Database },
  { id: 'svg:roadmap', label: 'Roadmap', icon: GanttChart },
  { id: 'svg:canvas', label: 'Canvas', icon: LayoutGrid },
  { id: 'svg:diagram', label: 'Diagram', icon: GitBranch },
  { id: 'svg:code', label: 'Code', icon: Code2 },
  { id: 'svg:terminal', label: 'Terminal', icon: Terminal },
  { id: 'svg:layers', label: 'Architecture', icon: Layers },
  { id: 'svg:compass', label: 'Blueprint', icon: Compass },
  { id: 'svg:flask', label: 'Lab', icon: FlaskConical },
  { id: 'svg:book', label: 'Guide', icon: BookOpen },
  { id: 'svg:kanban', label: 'Project', icon: FolderKanban },
  { id: 'svg:cpu', label: 'System', icon: Cpu },
  { id: 'svg:globe', label: 'Web', icon: Globe },
  { id: 'svg:notebook', label: 'Notebook', icon: Notebook }
] as const

const VECTOR_ICON_MAP: Record<string, React.ComponentType<{ size?: number; className?: string }>> =
  Object.fromEntries(VECTOR_ICON_OPTIONS.map((opt) => [opt.id, opt.icon]))

/** Legacy default emojis automatically upgrade to crisp vector equivalents. */
const LEGACY_EMOJI_TO_SVG: Record<string, string> = {
  '📄': 'svg:doc',
  '📝': 'svg:doc',
  '📐': 'svg:compass',
  '🗄️': 'svg:database',
  '🗄': 'svg:database',
  '🧪': 'svg:flask',
  '🗺️': 'svg:canvas',
  '🗺': 'svg:canvas',
  '📅': 'svg:roadmap',
  '📊': 'svg:roadmap',
  '⚡': 'svg:cpu',
  '📚': 'svg:book',
  '🌐': 'svg:globe',
  '📥': 'svg:notebook'
}

function inferPageSvgId(page?: Pick<Page, 'mode' | 'blocks'>): string {
  if (!page) return 'svg:doc'
  if (page.mode === 'canvas') return 'svg:canvas'
  const blockTypes = new Set((page.blocks || []).map((b) => b.type))
  if (blockTypes.has('dbml')) return 'svg:database'
  if (blockTypes.has('database')) return 'svg:roadmap'
  if (blockTypes.has('mermaid') || blockTypes.has('graphviz')) return 'svg:diagram'
  if (blockTypes.has('code')) return 'svg:code'
  return 'svg:doc'
}

export interface EntityIconProps {
  icon?: string | null
  kind?: 'page' | 'notebook'
  page?: Pick<Page, 'mode' | 'blocks'>
  size?: number
  className?: string
}

/**
 * Renders crisp SVG icons by default (including automatic upgrade of legacy default emojis),
 * while still honoring explicit custom user icons (e.g. a user-typed emoji or glyph).
 */
export const EntityIcon: React.FC<EntityIconProps> = ({
  icon,
  kind = 'page',
  page,
  size = 13.5,
  className
}) => {
  const trimmed = (icon || '').trim()

  // Explicit vector icon id
  if (trimmed.startsWith('svg:') && VECTOR_ICON_MAP[trimmed]) {
    const Comp = VECTOR_ICON_MAP[trimmed]
    return <Comp size={size} className={cn('shrink-0', className)} aria-hidden="true" />
  }

  // Empty or legacy default emoji -> resolve crisp vector icon
  if (!trimmed || LEGACY_EMOJI_TO_SVG[trimmed]) {
    const resolvedId =
      kind === 'page' && (!trimmed || trimmed === '📄' || trimmed === '📝')
        ? inferPageSvgId(page)
        : LEGACY_EMOJI_TO_SVG[trimmed] || (kind === 'notebook' ? 'svg:compass' : inferPageSvgId(page))
    const Comp = VECTOR_ICON_MAP[resolvedId] || FileText
    return <Comp size={size} className={cn('shrink-0', className)} aria-hidden="true" />
  }

  // Explicit custom user glyph / emoji
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-center justify-center leading-none shrink-0', className)}
      style={{ fontSize: `${Math.max(12, Math.round(size * 0.95))}px` }}
    >
      {trimmed}
    </span>
  )
}

interface IconPickerPopoverProps {
  value?: string | null
  kind?: 'page' | 'notebook'
  page?: Pick<Page, 'mode' | 'blocks'>
  onChange: (nextIcon: string) => void
  triggerClassName?: string
  iconSize?: number
  ariaLabel?: string
}

export const IconPickerPopover: React.FC<IconPickerPopoverProps> = ({
  value,
  kind = 'page',
  page,
  onChange,
  triggerClassName,
  iconSize = 16,
  ariaLabel = 'Change icon'
}) => {
  const [open, setOpen] = useState(false)
  const [customDraft, setCustomDraft] = useState('')

  const handleApplyCustom = (e: React.FormEvent): void => {
    e.preventDefault()
    const clean = customDraft.trim()
    if (!clean) return
    onChange(clean)
    setCustomDraft('')
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={ariaLabel}
          aria-label={ariaLabel}
          className={cn(
            'inline-flex items-center justify-center rounded-[7px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover transition-colors shrink-0',
            triggerClassName
          )}
        >
          <EntityIcon icon={value} kind={kind} page={page} size={iconSize} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-[244px] p-2.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-ink-muted">Icon</span>
          <button
            type="button"
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
            className="text-[11px] text-ink-muted hover:text-ink-primary transition-colors"
          >
            Auto
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1">
          {VECTOR_ICON_OPTIONS.map((opt) => {
            const IconComp = opt.icon
            const isSelected = value === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.label}
                aria-label={`Select ${opt.label} icon`}
                aria-pressed={isSelected}
                onClick={() => {
                  onChange(opt.id)
                  setOpen(false)
                }}
                className={cn(
                  'h-8 rounded-[6px] flex items-center justify-center border transition-colors',
                  isSelected
                    ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)]'
                    : 'bg-transparent border-transparent text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                )}
              >
                <IconComp size={15} aria-hidden="true" />
              </button>
            )
          })}
        </div>

        <form onSubmit={handleApplyCustom} className="pt-2 border-t border-border-subtle flex items-center gap-1.5">
          <input
            type="text"
            aria-label="Custom icon character or emoji"
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            placeholder="Custom symbol…"
            maxLength={4}
            className="flex-1 min-w-0 h-7 px-2 rounded-[6px] bg-surface-chrome border border-border-hairline text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent-cobalt"
          />
          <button
            type="submit"
            disabled={!customDraft.trim()}
            className="h-7 px-2.5 rounded-[6px] bg-surface-hover hover:bg-surface-active text-xs font-medium text-ink-primary disabled:opacity-40 transition-colors"
          >
            Set
          </button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
