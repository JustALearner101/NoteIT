import React, { useMemo, useState } from 'react'
import { AlertTriangle, FileCode2, GitCompare } from 'lucide-react'
import {
  catalogToDbml,
  compareDatabaseCatalogs,
  generateSchemaDiffSql
} from '@shared/db-workbench/schema-diff-dbml'
import type {
  DatabaseCatalogSnapshot,
  WorkbenchDatabaseConnection
} from '@shared/db-workbench/types'

export interface SchemaComparePaneProps {
  sourceCatalog: DatabaseCatalogSnapshot | null
  connections: WorkbenchDatabaseConnection[]
  onExportDbmlToNote: (dbml: string) => Promise<void>
}

export const SchemaComparePane: React.FC<SchemaComparePaneProps> = ({
  sourceCatalog,
  connections,
  onExportDbmlToNote
}) => {
  const [targetConnectionId, setTargetConnectionId] = useState('')
  const [targetCatalog, setTargetCatalog] = useState<DatabaseCatalogSnapshot | null>(null)
  const [comparing, setComparing] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState<string | null>(null)

  const dbmlText = useMemo(
    () => (sourceCatalog ? catalogToDbml(sourceCatalog) : ''),
    [sourceCatalog]
  )

  const diffReport = useMemo(() => {
    if (!sourceCatalog || !targetCatalog) return null
    return compareDatabaseCatalogs(sourceCatalog, targetCatalog)
  }, [sourceCatalog, targetCatalog])

  const migrationDdl = useMemo(() => {
    if (!diffReport || !targetCatalog) return ''
    return generateSchemaDiffSql(diffReport, targetCatalog.engine)
  }, [diffReport, targetCatalog])

  const handleCompare = async (): Promise<void> => {
    if (!targetConnectionId) return
    setComparing(true)
    setCompareError(null)
    try {
      const snap = await window.noteitAPI.database.introspectCatalog(targetConnectionId)
      setTargetCatalog(snap)
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Failed to introspect target connection')
    } finally {
      setComparing(false)
    }
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Schema designer and diff"
      className="h-full overflow-y-auto p-3 space-y-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <select
            aria-label="Target connection for schema diff"
            value={targetConnectionId}
            onChange={(e) => setTargetConnectionId(e.target.value)}
            className="h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
          >
            <option value="">Compare against connection…</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.engine})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!targetConnectionId || comparing}
            onClick={() => void handleCompare()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40"
          >
            <GitCompare className="w-3.5 h-3.5 text-ink-secondary" />
            {comparing ? 'Comparing…' : 'Compare Schemas'}
          </button>
        </div>

        <button
          type="button"
          disabled={!dbmlText}
          onClick={async () => {
            await onExportDbmlToNote(dbmlText)
            setExportStatus('Saved & embedded DBML schema into active Note.')
          }}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
        >
          <FileCode2 className="w-3.5 h-3.5" />
          Export DBML to Note
        </button>
      </div>

      {exportStatus && (
        <div role="status" className="text-[12px] text-emerald-600 dark:text-emerald-400">
          {exportStatus}
        </div>
      )}

      {compareError && <div className="text-[12px] text-red-500">{compareError}</div>}

      {diffReport && (
        <div className="space-y-2">
          {diffReport.warnings.map((w, i) => (
            <div
              key={i}
              className="flex items-center gap-2 p-2 rounded-[5px] border border-amber-500/40 bg-amber-500/10 text-[12px] text-amber-700 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{w.message}</span>
            </div>
          ))}
          <pre className="p-3 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] text-ink-primary overflow-x-auto whitespace-pre-wrap">
            {migrationDdl || '-- Schemas match (no DDL changes required).'}
          </pre>
        </div>
      )}

      <div>
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1">
          Live DBML Schema Snapshot
        </div>
        <pre className="p-3 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] text-ink-primary overflow-x-auto whitespace-pre-wrap">
          {dbmlText || '-- No tables introspected yet.'}
        </pre>
      </div>
    </div>
  )
}
