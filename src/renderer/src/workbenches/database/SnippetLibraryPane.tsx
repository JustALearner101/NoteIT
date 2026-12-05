import React, { useEffect, useState } from 'react'
import { Code2, Search, Trash2 } from 'lucide-react'
import type { SqlSnippetRecord } from '@shared/db-workbench/types'

export interface SnippetLibraryPaneProps {
  refreshSignal: number
  onInsertSql: (sql: string) => void
}

const BUILTIN_SNIPPETS: Array<{ id: string; name: string; dialect: string; sql: string }> = [
  {
    id: 'builtin-pg-tables',
    name: 'PostgreSQL Table Sizes',
    dialect: 'postgres',
    sql: "SELECT relname AS table_name, pg_size_pretty(pg_total_relation_size(relid)) AS total_size\nFROM pg_catalog.pg_statio_user_tables\nORDER BY pg_total_relation_size(relid) DESC;"
  },
  {
    id: 'builtin-ora-locks',
    name: 'Oracle Active Sessions',
    dialect: 'oracle',
    sql: 'SELECT sid, serial#, username, status, sql_id FROM v$session WHERE username IS NOT NULL;'
  }
]

export const SnippetLibraryPane: React.FC<SnippetLibraryPaneProps> = ({
  refreshSignal,
  onInsertSql
}) => {
  const [snippets, setSnippets] = useState<SqlSnippetRecord[]>([])
  const [search, setSearch] = useState('')

  const load = async (): Promise<void> => {
    try {
      const list = await window.noteitAPI.database.listSnippets()
      setSnippets(list)
    } catch {
      setSnippets([])
    }
  }

  useEffect(() => {
    void load()
  }, [refreshSignal])

  const q = search.trim().toLowerCase()
  const filteredUser = snippets.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.sql.toLowerCase().includes(q)
  )
  const filteredBuiltin = BUILTIN_SNIPPETS.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.sql.toLowerCase().includes(q)
  )

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="SQL snippet library"
      className="h-full overflow-y-auto p-3 space-y-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          aria-label="Search SQL snippets"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search saved and built-in SQL snippets…"
          className="w-full h-7 pl-8 pr-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
        />
      </div>

      <div className="space-y-1.5">
        {filteredUser.map((s) => (
          <div
            key={s.id}
            className="p-2.5 rounded-[5px] border border-border-subtle bg-surface-elevated space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-ink-primary">{s.name}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onInsertSql(s.sql)}
                  className="h-6 px-2 rounded-[4px] border border-border-hairline text-[11px] text-ink-primary hover:bg-surface-hover"
                >
                  Insert
                </button>
                <button
                  type="button"
                  aria-label={`Delete snippet ${s.name}`}
                  onClick={async () => {
                    await window.noteitAPI.database.deleteSnippet(s.id)
                    void load()
                  }}
                  className="p-1 text-ink-secondary hover:text-red-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <pre className="font-mono text-[11px] text-ink-secondary truncate">{s.sql}</pre>
          </div>
        ))}

        {filteredBuiltin.map((s) => (
          <div
            key={s.id}
            className="p-2.5 rounded-[5px] border border-border-subtle bg-surface-elevated space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-primary">
                <Code2 className="w-3.5 h-3.5 text-ink-secondary" />
                {s.name}
                <span className="text-[10.5px] uppercase text-ink-secondary">({s.dialect})</span>
              </span>
              <button
                type="button"
                onClick={() => onInsertSql(s.sql)}
                className="h-6 px-2 rounded-[4px] border border-border-hairline text-[11px] text-ink-primary hover:bg-surface-hover"
              >
                Insert
              </button>
            </div>
            <pre className="font-mono text-[11px] text-ink-secondary truncate">{s.sql}</pre>
          </div>
        ))}
      </div>
    </div>
  )
}
