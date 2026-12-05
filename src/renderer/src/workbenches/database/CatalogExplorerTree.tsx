import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Code, Eye, Folder, RefreshCw, Search, Table, Zap } from 'lucide-react'
import type {
  DatabaseCatalogSnapshot,
  DatabaseRoutineInfo,
  DatabaseTableInfo,
  DatabaseTriggerInfo
} from '@shared/db-workbench/types'

export type SelectedCatalogObject =
  | { kind: 'table'; item: DatabaseTableInfo }
  | { kind: 'view'; item: DatabaseTableInfo }
  | { kind: 'routine'; item: DatabaseRoutineInfo }
  | { kind: 'trigger'; item: DatabaseTriggerInfo }

export interface CatalogExplorerTreeProps {
  catalog: DatabaseCatalogSnapshot | null
  loading: boolean
  error: string | null
  selectedKey: string | null
  onSelect: (obj: SelectedCatalogObject, key: string) => void
  onRefresh: () => void
}

export const CatalogExplorerTree: React.FC<CatalogExplorerTreeProps> = ({
  catalog,
  loading,
  error,
  selectedKey,
  onSelect,
  onRefresh
}) => {
  const [filter, setFilter] = useState('')
  const [collapsedSchemas, setCollapsedSchemas] = useState<Record<string, boolean>>({})

  const normalizedFilter = filter.trim().toLowerCase()

  const filteredSchemas = useMemo(() => {
    if (!catalog) return []
    if (!normalizedFilter) return catalog.schemas
    return catalog.schemas
      .map((schema) => ({
        ...schema,
        tables: schema.tables.filter((t) => t.name.toLowerCase().includes(normalizedFilter)),
        views: schema.views.filter((v) => v.name.toLowerCase().includes(normalizedFilter)),
        routines: schema.routines.filter((r) => r.name.toLowerCase().includes(normalizedFilter)),
        triggers: schema.triggers.filter((tr) => tr.name.toLowerCase().includes(normalizedFilter))
      }))
      .filter(
        (s) =>
          s.tables.length > 0 ||
          s.views.length > 0 ||
          s.routines.length > 0 ||
          s.triggers.length > 0
      )
  }, [catalog, normalizedFilter])

  const toggleSchema = (name: string): void => {
    setCollapsedSchemas((prev) => ({ ...prev, [name]: !prev[name] }))
  }

  return (
    <div className="flex flex-col h-full min-h-0 border-r border-border-subtle bg-surface-recessed">
      <div className="flex items-center gap-1.5 px-2.5 py-2 border-b border-border-subtle">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Filter catalog objects"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter tables, views, routines…"
            className="w-full h-7 pl-7 pr-2 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          />
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh schema catalog"
          className="h-7 w-7 flex items-center justify-center rounded-[5px] border border-border-hairline text-ink-secondary hover:text-ink-primary hover:bg-surface-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Database catalog explorer"
        className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {loading && !catalog && (
          <div className="p-3 text-[12px] text-ink-secondary">Loading database catalog…</div>
        )}

        {error && (
          <div className="p-2.5 m-1 rounded-[5px] border border-red-500/40 bg-red-500/10 text-[11.5px] text-red-500 break-words">
            {error}
          </div>
        )}

        {!loading && !error && filteredSchemas.length === 0 && (
          <div className="p-3 text-[12px] text-ink-secondary">
            {catalog ? 'No matching database objects.' : 'Select a connection to inspect schemas.'}
          </div>
        )}

        {filteredSchemas.map((schema) => {
          const isCollapsed = Boolean(collapsedSchemas[schema.name])
          return (
            <div key={schema.name} className="space-y-0.5">
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => toggleSchema(schema.name)}
                className="w-full flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-left text-[12px] font-medium text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                )}
                <Folder className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                <span className="truncate">{schema.name}</span>
                <span className="ml-auto text-[10.5px] text-ink-secondary tabular-nums">
                  {schema.tables.length + schema.views.length + schema.routines.length}
                </span>
              </button>

              {!isCollapsed && (
                <div className="pl-4 space-y-0.5">
                  {schema.tables.map((t) => {
                    const key = `table:${schema.name}.${t.name}`
                    const active = selectedKey === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onSelect({ kind: 'table', item: t }, key)}
                        className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-left text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                          active
                            ? 'bg-surface-hover text-ink-primary font-medium'
                            : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/60'
                        }`}
                      >
                        <Table className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                        <span className="truncate">{t.name}</span>
                        <span className="ml-auto text-[10.5px] opacity-75 tabular-nums">
                          {t.columns.length}
                        </span>
                      </button>
                    )
                  })}

                  {schema.views.map((v) => {
                    const key = `view:${schema.name}.${v.name}`
                    const active = selectedKey === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onSelect({ kind: 'view', item: v }, key)}
                        className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-left text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                          active
                            ? 'bg-surface-hover text-ink-primary font-medium'
                            : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/60'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                        <span className="truncate">{v.name}</span>
                      </button>
                    )
                  })}

                  {schema.routines.map((r) => {
                    const key = `routine:${schema.name}.${r.kind}.${r.name}`
                    const active = selectedKey === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onSelect({ kind: 'routine', item: r }, key)}
                        className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-left text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                          active
                            ? 'bg-surface-hover text-ink-primary font-medium'
                            : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/60'
                        }`}
                      >
                        <Code className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                        <span className="truncate">{r.name}</span>
                        <span className="ml-auto text-[10px] uppercase opacity-70">{r.kind}</span>
                      </button>
                    )
                  })}

                  {schema.triggers.map((tr) => {
                    const key = `trigger:${schema.name}.${tr.name}`
                    const active = selectedKey === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onSelect({ kind: 'trigger', item: tr }, key)}
                        className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-left text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                          active
                            ? 'bg-surface-hover text-ink-primary font-medium'
                            : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/60'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
                        <span className="truncate">{tr.name}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
