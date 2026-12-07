import React, { useMemo, useState } from 'react'
import { AlertTriangle, Ban, CheckCircle2, HelpCircle, Plus, Search } from 'lucide-react'
import type {
  ConversionStatus,
  ConvertedUnitResult,
  SourceInventoryObject
} from '@shared/migration-studio/types'

export interface InventoryExplorerPaneProps {
  inventory: SourceInventoryObject[]
  targetUnits: Record<string, { unit: ConvertedUnitResult; hasManualEdits: boolean }>
  selectedObjectId: string | null
  onSelectObject: (objectId: string) => void
  onOpenImport: () => void
}

type StatusFilter = 'all' | 'converted' | 'needs_semantic_review' | 'issues'

const STATUS_META: Record<
  ConversionStatus,
  {
    label: string
    icon: React.ReactNode
    pillStyle: React.CSSProperties
  }
> = {
  converted: {
    label: 'Converted',
    icon: <CheckCircle2 aria-hidden="true" className="w-3 h-3 shrink-0" />,
    pillStyle: {
      backgroundColor: 'var(--pill-teal-bg)',
      color: 'var(--pill-teal-text)',
      borderColor: 'var(--pill-teal-border)'
    }
  },
  needs_semantic_review: {
    label: 'Needs Review',
    icon: <AlertTriangle aria-hidden="true" className="w-3 h-3 shrink-0" />,
    pillStyle: {
      backgroundColor: 'var(--pill-amber-bg)',
      color: 'var(--pill-amber-text)',
      borderColor: 'var(--pill-amber-border)'
    }
  },
  unsupported: {
    label: 'Unsupported',
    icon: <Ban aria-hidden="true" className="w-3 h-3 shrink-0" />,
    pillStyle: {
      backgroundColor: 'var(--pill-red-bg)',
      color: 'var(--pill-red-text)',
      borderColor: 'var(--pill-red-border)'
    }
  },
  unanalyzable: {
    label: 'Unanalyzable',
    icon: <HelpCircle aria-hidden="true" className="w-3 h-3 shrink-0" />,
    pillStyle: {
      backgroundColor: 'var(--pill-slate-bg)',
      color: 'var(--pill-slate-text)',
      borderColor: 'var(--pill-slate-border)'
    }
  }
}

export const InventoryExplorerPane: React.FC<InventoryExplorerPaneProps> = ({
  inventory,
  targetUnits,
  selectedObjectId,
  onSelectObject,
  onOpenImport
}) => {
  const [filter, setFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  const counts = useMemo(() => {
    let converted = 0
    let review = 0
    let issues = 0
    for (const obj of inventory) {
      const status = targetUnits[obj.id]?.unit.overallStatus
      if (status === 'converted') converted += 1
      else if (status === 'needs_semantic_review') review += 1
      else if (status === 'unsupported' || status === 'unanalyzable') issues += 1
    }
    return { total: inventory.length, converted, review, issues, anyRun: converted + review + issues > 0 }
  }, [inventory, targetUnits])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return inventory.filter((o) => {
      if (statusFilter !== 'all') {
        const status = targetUnits[o.id]?.unit.overallStatus
        if (statusFilter === 'converted' && status !== 'converted') return false
        if (statusFilter === 'needs_semantic_review' && status !== 'needs_semantic_review') return false
        if (statusFilter === 'issues' && status !== 'unsupported' && status !== 'unanalyzable') {
          return false
        }
      }
      if (!q) return true
      return (
        o.name.toLowerCase().includes(q) ||
        o.kind.toLowerCase().includes(q) ||
        o.fileName.toLowerCase().includes(q)
      )
    })
  }, [inventory, targetUnits, filter, statusFilter])

  return (
    <div className="flex flex-col h-full min-h-0 border-r border-border-subtle bg-surface-recessed">
      {/* Pane Header */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-2 border-b border-border-subtle">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
            Inventory
          </span>
          <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
            {counts.total}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline bg-surface-elevated text-[11px] font-medium text-ink-primary hover:bg-surface-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Plus aria-hidden="true" className="w-3 h-3 text-ink-secondary" />
          Import
        </button>
      </div>

      {/* Search + Status Filters */}
      <div className="p-2 space-y-2 border-b border-border-subtle">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="w-3.5 h-3.5 text-ink-secondary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="text"
            aria-label="Filter source inventory"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter objects or kinds…"
            className="w-full h-7 pl-7 pr-2 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          />
        </div>

        {counts.anyRun && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-ink-muted">
              <span>{counts.converted}/{counts.total} converted</span>
              {counts.review > 0 && <span>{counts.review} review</span>}
            </div>
            <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Filter by conversion status">
              {(
                [
                  { id: 'all', label: 'All', count: counts.total },
                  { id: 'converted', label: 'OK', count: counts.converted },
                  { id: 'needs_semantic_review', label: 'Review', count: counts.review },
                  { id: 'issues', label: 'Issues', count: counts.issues }
                ] as const
              )
                .filter((chip) => chip.id === 'all' || chip.count > 0)
                .map((chip) => {
                  const active = statusFilter === chip.id
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusFilter(chip.id)}
                      className={`h-5 px-1.5 rounded-[4px] text-[10.5px] tabular-nums border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                        active
                          ? 'border-border-strong bg-surface-hover text-ink-primary font-medium'
                          : 'border-transparent text-ink-muted hover:text-ink-primary hover:bg-surface-hover/50'
                      }`}
                    >
                      {chip.label} {chip.count}
                    </button>
                  )
                })}
            </div>
          </div>
        )}
      </div>

      {/* Object List */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Migration source object inventory"
        className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {filtered.length === 0 ? (
          <div className="p-3 text-center space-y-2">
            <p className="text-[12px] text-ink-secondary">No objects match the current filter.</p>
            {(filter || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setFilter('')
                  setStatusFilter('all')
                }}
                className="text-[11.5px] text-ink-primary underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] rounded-[3px]"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          filtered.map((obj) => {
            const target = targetUnits[obj.id]
            const status = target?.unit.overallStatus
            const meta = status ? STATUS_META[status] : null
            const active = selectedObjectId === obj.id

            return (
              <button
                key={obj.id}
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => onSelectObject(obj.id)}
                className={`w-full flex flex-col gap-1 px-2.5 py-1.5 rounded-[5px] text-left border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                  active
                    ? 'border-border-strong bg-surface-hover text-ink-primary'
                    : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[12px] font-medium truncate text-ink-primary">
                    {obj.name}
                  </span>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted shrink-0">
                    {obj.kind}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10.5px] text-ink-muted truncate">{obj.fileName}</span>
                  {meta && (
                    <span
                      style={meta.pillStyle}
                      className="inline-flex items-center gap-1 px-1.5 py-px rounded-[3px] border text-[10px] font-medium shrink-0"
                    >
                      {meta.icon}
                      {meta.label}
                    </span>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
