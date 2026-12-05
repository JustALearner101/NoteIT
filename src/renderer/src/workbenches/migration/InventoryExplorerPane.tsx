import React, { useMemo, useState } from 'react'
import { AlertTriangle, Ban, CheckCircle2, HelpCircle, Search } from 'lucide-react'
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
}

const STATUS_META: Record<
  ConversionStatus,
  { label: string; icon: React.ReactNode; badgeClass: string }
> = {
  converted: {
    label: 'Converted',
    icon: <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-500" />,
    badgeClass: 'border border-border-hairline bg-surface-elevated text-ink-primary'
  },
  needs_semantic_review: {
    label: 'Needs Review',
    icon: <AlertTriangle className="w-3 h-3 shrink-0 text-amber-500" />,
    badgeClass: 'border border-border-hairline bg-surface-elevated text-ink-primary'
  },
  unsupported: {
    label: 'Unsupported',
    icon: <Ban className="w-3 h-3 shrink-0 text-red-500" />,
    badgeClass: 'border border-border-hairline bg-surface-elevated text-ink-primary'
  },
  unanalyzable: {
    label: 'Unanalyzable',
    icon: <HelpCircle className="w-3 h-3 shrink-0 text-ink-secondary" />,
    badgeClass: 'border border-border-hairline bg-surface-hover text-ink-secondary'
  }
}

export const InventoryExplorerPane: React.FC<InventoryExplorerPaneProps> = ({
  inventory,
  targetUnits,
  selectedObjectId,
  onSelectObject
}) => {
  const [filter, setFilter] = useState('')

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return inventory
    return inventory.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        o.kind.toLowerCase().includes(q) ||
        o.fileName.toLowerCase().includes(q)
    )
  }, [inventory, filter])

  return (
    <div className="flex flex-col h-full min-h-0 border-r border-border-subtle bg-surface-recessed">
      <div className="p-2 border-b border-border-subtle">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Filter source inventory"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter objects or kinds…"
            className="w-full h-7 pl-7 pr-2 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          />
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Migration source object inventory"
        className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {filtered.length === 0 ? (
          <div className="p-3 text-[12px] text-ink-secondary leading-relaxed">
            Import Oracle{' '}
            <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-surface-elevated border border-border-hairline text-ink-primary">
              .sql
            </code>
            ,{' '}
            <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-surface-elevated border border-border-hairline text-ink-primary">
              .pks
            </code>
            , or{' '}
            <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-surface-elevated border border-border-hairline text-ink-primary">
              .pkb
            </code>{' '}
            files to inspect inventory.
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
                onClick={() => onSelectObject(obj.id)}
                className={`w-full flex flex-col gap-1 px-2.5 py-1.5 rounded-[5px] text-left border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                  active
                    ? 'border-border-hairline bg-surface-hover text-ink-primary'
                    : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[12px] font-medium truncate text-ink-primary">
                    {obj.name}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-ink-secondary shrink-0">
                    {obj.kind}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10.5px] text-ink-secondary truncate">{obj.fileName}</span>
                  {meta && (
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${meta.badgeClass}`}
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
