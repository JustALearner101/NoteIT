import React, { useMemo } from 'react'
import { parseExplainPlan, type AnalyzedExplainNode } from '@shared/db-workbench/explain-parser'
import type { DatabaseExplainResult } from '@shared/db-workbench/types'

export interface ExplainPlanPaneProps {
  explain: DatabaseExplainResult | null
  error: string | null
}

const BADGE_LABELS: Record<string, string> = {
  'full-scan': 'Seq Scan / Full Scan',
  'expensive-join': 'Expensive Join',
  'row-estimate-skew': 'Row Skew (>=10x)',
  'index-hit': 'Index Hit'
}

const ExplainNodeRow: React.FC<{ node: AnalyzedExplainNode; depth: number }> = ({ node, depth }) => (
  <div className="space-y-1">
    <div
      style={{ paddingLeft: `${depth * 16 + 8}px` }}
      className="flex flex-wrap items-center gap-2 py-1.5 pr-3 rounded-[5px] border border-border-subtle bg-surface-elevated text-[12px]"
    >
      <span className="font-mono font-medium text-ink-primary">{node.operation}</span>
      {node.relation && (
        <span className="font-mono text-ink-secondary">on {node.relation}</span>
      )}
      {typeof node.costEstimate === 'number' && (
        <span className="text-[11px] font-mono tabular-nums text-ink-secondary">
          cost={node.costEstimate}
        </span>
      )}
      {typeof node.estimatedRows === 'number' && (
        <span className="text-[11px] font-mono tabular-nums text-ink-secondary">
          est={node.estimatedRows}
        </span>
      )}
      {typeof node.actualRows === 'number' && (
        <span className="text-[11px] font-mono tabular-nums text-ink-secondary">
          actual={node.actualRows}
        </span>
      )}
      {node.badges.map((b) => (
        <span
          key={b}
          className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium ${
            b === 'full-scan' || b === 'row-estimate-skew' || b === 'expensive-join'
              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {BADGE_LABELS[b] ?? b}
        </span>
      ))}
    </div>
    {node.children.map((child) => (
      <ExplainNodeRow key={child.id} node={child} depth={depth + 1} />
    ))}
  </div>
)

export const ExplainPlanPane: React.FC<ExplainPlanPaneProps> = ({ explain, error }) => {
  const parsed = useMemo(() => {
    if (!explain) return null
    return parseExplainPlan(explain.engine, explain.rawPlan)
  }, [explain])

  if (error) {
    return <div className="p-3 text-[12px] font-mono text-red-500">{error}</div>
  }

  if (!parsed) {
    return (
      <div className="h-full flex items-center justify-center p-4 text-[12px] text-ink-secondary">
        Click &quot;Explain Plan&quot; in the SQL Editor to inspect query execution cost and index usage.
      </div>
    )
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Explain plan tree"
      className="h-full overflow-y-auto p-3 space-y-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      <div className="text-[11px] text-ink-secondary font-mono tabular-nums">
        Engine: {parsed.engine} ({explain?.durationMs ?? 0} ms)
      </div>
      <div className="space-y-1.5">
        {parsed.rootNodes.map((node) => (
          <ExplainNodeRow key={node.id} node={node} depth={0} />
        ))}
      </div>
    </div>
  )
}
