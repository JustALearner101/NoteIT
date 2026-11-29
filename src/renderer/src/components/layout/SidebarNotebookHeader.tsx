import React from 'react'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { MARKER_COLORS, MARKER_META } from '@renderer/lib/marker-colors'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityIcon,
  cn
} from '@renderer/components/ui'
import type { MarkerColor, Notebook } from '@shared/types/domain'

export interface SidebarNotebookHeaderProps {
  notebooks: Notebook[]
  activeNotebook?: Notebook
  sectionCount: number
  notebookPageCount: number
  isCreatingNotebook: boolean
  newNotebookName: string
  newNotebookColor: MarkerColor
  onSelectNotebook: (id: string) => void
  onToggleCreatingNotebook: () => void
  onNewNotebookNameChange: (name: string) => void
  onNewNotebookColorChange: (color: MarkerColor) => void
  onCreateNotebookSubmit: (e: React.FormEvent) => void
}

export const SidebarNotebookHeader: React.FC<SidebarNotebookHeaderProps> = React.memo(
  ({
    notebooks,
    activeNotebook,
    sectionCount,
    notebookPageCount,
    isCreatingNotebook,
    newNotebookName,
    newNotebookColor,
    onSelectNotebook,
    onToggleCreatingNotebook,
    onNewNotebookNameChange,
    onNewNotebookColorChange,
    onCreateNotebookSubmit
  }) => {
    return (
      <div className="p-2.5 pb-2 space-y-2 relative border-b border-border-subtle">
        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Switch notebook (current: ${activeNotebook?.name || 'Workspace'})`}
                className="flex-1 min-w-0 px-2 py-1.5 rounded-[8px] hover:bg-surface-hover/80 flex items-center justify-between gap-2 transition-colors text-left data-[state=open]:bg-surface-hover/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-[7px] bg-surface-elevated border border-border-hairline text-ink-primary flex items-center justify-center shrink-0 relative">
                    <EntityIcon icon={activeNotebook?.icon} kind="notebook" size={14} />
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-surface-chrome',
                        MARKER_META[activeNotebook?.color || 'cobalt'].dotBg
                      )}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-semibold text-[13px] leading-tight text-ink-primary truncate">
                      {activeNotebook?.name || 'Workspace'}
                    </div>
                    <div className="text-[11px] text-ink-muted truncate tabular-nums">
                      {sectionCount} sections · {notebookPageCount} pages
                    </div>
                  </div>
                </div>
                <ChevronsUpDown size={13} className="text-ink-muted shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="start" sideOffset={6} className="w-[220px]">
              <DropdownMenuLabel>Workspaces &amp; notebooks</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {notebooks.map((nb) => {
                const isSelected = nb.id === activeNotebook?.id
                return (
                  <DropdownMenuItem
                    key={nb.id}
                    onSelect={() => onSelectNotebook(nb.id)}
                    className={
                      isSelected ? 'bg-surface-hover text-ink-primary font-medium' : undefined
                    }
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={cn('w-2 h-2 rounded-[3px] shrink-0', MARKER_META[nb.color].dotBg)}
                      />
                      <EntityIcon
                        icon={nb.icon}
                        kind="notebook"
                        size={13}
                        className="text-ink-muted"
                      />
                      <span className="truncate">{nb.name}</span>
                    </span>
                    {isSelected && (
                      <Check size={12} className="text-accent-cobalt shrink-0" aria-hidden="true" />
                    )}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onClick={onToggleCreatingNotebook}
            title="Create new notebook"
            aria-label="Create new notebook"
            aria-expanded={isCreatingNotebook}
            className="w-7 h-7 rounded-[7px] text-ink-muted hover:text-ink-primary hover:bg-surface-hover flex items-center justify-center transition-colors shrink-0"
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>

        {isCreatingNotebook && (
          <form
            onSubmit={onCreateNotebookSubmit}
            className="p-2.5 rounded-[9px] bg-surface-elevated border border-border-hairline space-y-2 animate-popover-enter"
          >
            <input
              type="text"
              aria-label="New notebook name"
              value={newNotebookName}
              onChange={(e) => onNewNotebookNameChange(e.target.value)}
              placeholder="Notebook name…"
              autoFocus
              className="w-full h-7 px-2 text-xs rounded-[6px] bg-surface-chrome border border-border-hairline text-ink-primary placeholder:text-ink-muted focus:border-accent-cobalt"
            />
            <div className="flex items-center justify-between">
              <div
                role="group"
                aria-label="Notebook marker color"
                className="flex items-center gap-1.5"
              >
                {MARKER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select ${MARKER_META[c].label} color`}
                    aria-pressed={newNotebookColor === c}
                    onClick={() => onNewNotebookColorChange(c)}
                    className={cn(
                      'w-3.5 h-3.5 rounded-full transition-transform',
                      MARKER_META[c].dotBg,
                      newNotebookColor === c
                        ? 'ring-2 ring-ink-primary scale-110'
                        : 'opacity-55 hover:opacity-100'
                    )}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="h-6 px-2.5 rounded-[6px] btn-primary-sheen text-[11px] font-medium"
              >
                Create
              </button>
            </div>
          </form>
        )}
      </div>
    )
  }
)
SidebarNotebookHeader.displayName = 'SidebarNotebookHeader'
