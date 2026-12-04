import React from 'react'
import { Key, Link2, Play } from 'lucide-react'
import type { SelectedCatalogObject } from './CatalogExplorerTree'

export interface ObjectInspectorPaneProps {
  selected: SelectedCatalogObject | null
  onRunSampleQuery: (sql: string) => void
}

export const ObjectInspectorPane: React.FC<ObjectInspectorPaneProps> = ({
  selected,
  onRunSampleQuery
}) => {
  if (!selected) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-[12.5px] text-ink-secondary">
        Select a table, view, routine, or trigger from the Catalog Explorer to inspect columns, keys, indexes, and DDL.
      </div>
    )
  }

  if (selected.kind === 'routine') {
    const r = selected.item
    return (
      <div
        tabIndex={0}
        role="region"
        aria-label="Routine inspector"
        className="h-full overflow-y-auto p-4 space-y-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-ink-secondary">{r.kind}</div>
            <h3 className="text-[14px] font-semibold font-mono text-ink-primary">
              {r.schema}.{r.name}
            </h3>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <div className="p-2 rounded-[5px] border border-border-subtle bg-surface-elevated">
            <span className="text-ink-secondary">Language: </span>
            <span className="font-mono text-ink-primary">{r.language ?? 'SQL'}</span>
          </div>
          <div className="p-2 rounded-[5px] border border-border-subtle bg-surface-elevated">
            <span className="text-ink-secondary">Returns: </span>
            <span className="font-mono text-ink-primary">{r.returnType ?? 'void'}</span>
          </div>
        </div>
        {r.definition && (
          <pre className="p-3 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] text-ink-primary overflow-x-auto whitespace-pre-wrap">
            {r.definition}
          </pre>
        )}
      </div>
    )
  }

  if (selected.kind === 'trigger') {
    const tr = selected.item
    return (
      <div
        tabIndex={0}
        role="region"
        aria-label="Trigger inspector"
        className="h-full overflow-y-auto p-4 space-y-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        <div>
          <div className="text-[11px] uppercase tracking-wider text-ink-secondary">Trigger</div>
          <h3 className="text-[14px] font-semibold font-mono text-ink-primary">
            {tr.schema}.{tr.name}
          </h3>
          <div className="text-[12px] text-ink-secondary mt-0.5">
            Table: <span className="font-mono text-ink-primary">{tr.tableName}</span> ({tr.timing}{' '}
            {tr.event})
          </div>
        </div>
        {tr.definition && (
          <pre className="p-3 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] text-ink-primary overflow-x-auto whitespace-pre-wrap">
            {tr.definition}
          </pre>
        )}
      </div>
    )
  }

  const tbl = selected.item
  const qualified =
    tbl.schema === 'main' || tbl.schema === 'public' ? tbl.name : `${tbl.schema}.${tbl.name}`

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Table and view inspector"
      className="h-full overflow-y-auto p-4 space-y-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-ink-secondary">
            {selected.kind}
          </div>
          <h3 className="text-[14px] font-semibold font-mono text-ink-primary">
            {tbl.schema}.{tbl.name}
          </h3>
        </div>
        <button
          type="button"
          onClick={() => onRunSampleQuery(`SELECT * FROM ${qualified} LIMIT 50`)}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          <Play className="w-3 h-3" />
          Query Top 50
        </button>
      </div>

      {/* Columns */}
      <div>
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1.5">
          Columns ({tbl.columns.length})
        </div>
        <div className="border border-border-subtle rounded-[6px] overflow-hidden">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="bg-surface-elevated border-b border-border-subtle text-[11px] text-ink-secondary">
                <th className="py-1.5 px-2.5 font-medium">Name</th>
                <th className="py-1.5 px-2.5 font-medium">Type</th>
                <th className="py-1.5 px-2.5 font-medium">Null</th>
                <th className="py-1.5 px-2.5 font-medium">Keys</th>
              </tr>
            </thead>
            <tbody>
              {tbl.columns.map((col) => (
                <tr key={col.name} className="border-b border-border-subtle last:border-b-0">
                  <td className="py-1.5 px-2.5 font-mono text-ink-primary">{col.name}</td>
                  <td className="py-1.5 px-2.5 font-mono text-ink-secondary">{col.dataType}</td>
                  <td className="py-1.5 px-2.5 text-ink-secondary">{col.nullable ? 'YES' : 'NO'}</td>
                  <td className="py-1.5 px-2.5">
                    {col.isPrimaryKey && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-hover text-[10.5px] font-mono text-ink-primary mr-1">
                        <Key className="w-2.5 h-2.5" />
                        PK
                      </span>
                    )}
                    {col.isUnique && (
                      <span className="inline-flex px-1.5 py-0.5 rounded bg-surface-hover text-[10.5px] font-mono text-ink-secondary">
                        UQ
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Foreign Keys */}
      {tbl.foreignKeys.length > 0 && (
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1.5">
            Foreign Keys ({tbl.foreignKeys.length})
          </div>
          <div className="space-y-1">
            {tbl.foreignKeys.map((fk) => (
              <div
                key={`${fk.name}-${fk.column}`}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] border border-border-subtle bg-surface-elevated text-[12px] font-mono"
              >
                <Link2 className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                <span className="text-ink-primary">{fk.column}</span>
                <span className="text-ink-secondary">-&gt;</span>
                <span className="text-ink-primary">
                  {fk.referencedSchema}.{fk.referencedTable}({fk.referencedColumn})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Indexes */}
      {tbl.indexes.length > 0 && (
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1.5">
            Indexes ({tbl.indexes.length})
          </div>
          <div className="space-y-1">
            {tbl.indexes.map((idx) => (
              <div
                key={idx.name}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-[5px] border border-border-subtle bg-surface-elevated text-[12px] font-mono"
              >
                <span className="text-ink-primary">{idx.name}</span>
                <span className="text-ink-secondary text-[11px]">
                  ({idx.columns.join(', ')}) {idx.isPrimary ? 'PK' : idx.isUnique ? 'UNIQUE' : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tbl.ddl && (
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1.5">
            DDL
          </div>
          <pre className="p-3 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] text-ink-primary overflow-x-auto whitespace-pre-wrap">
            {tbl.ddl}
          </pre>
        </div>
      )}
    </div>
  )
}
