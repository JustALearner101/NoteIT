import React, { useCallback, useEffect, useState } from 'react'
import { Database, Pencil, Play, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { StandardWorkbenchShell } from '@renderer/components/workbench/StandardWorkbenchShell'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import type {
  DatabaseCatalogSnapshot,
  DatabaseCellValue,
  DatabaseQueryResult,
  WorkbenchDatabaseConnection
} from '@shared/db-workbench/types'
import { DATABASE_WORKBENCH_MANIFEST } from './database-workbench.manifest'
import { CatalogExplorerTree, type SelectedCatalogObject } from './CatalogExplorerTree'
import { ConnectionModal } from './ConnectionModal'
import { ObjectInspectorPane } from './ObjectInspectorPane'

export interface DatabaseWorkbenchViewProps {
  sessionId: string
}

function formatCellPreview(cell: DatabaseCellValue): string {
  switch (cell.kind) {
    case 'null':
      return 'NULL'
    case 'empty-string':
      return '(empty)'
    case 'number':
      return String(cell.value)
    case 'bigint':
      return cell.text
    case 'boolean':
      return cell.value ? 'true' : 'false'
    case 'string':
      return cell.text
    case 'bytes':
      return `0x${cell.hexPreview} (${cell.byteLength} B)`
    case 'json':
      return cell.text
    case 'date':
      return cell.iso
  }
}

export const DatabaseWorkbenchView: React.FC<DatabaseWorkbenchViewProps> = ({
  sessionId: _sessionId
}) => {
  const projects = useWorkbenchStore((s) => s.projects)
  const activeProjectId = useWorkbenchStore(
    (s) => s.activeProjectByWorkbench[DATABASE_WORKBENCH_MANIFEST.id] ?? null
  )
  const setActiveProjectForWorkbench = useWorkbenchStore((s) => s.setActiveProjectForWorkbench)
  const createProject = useWorkbenchStore((s) => s.createProject)
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null

  const [connections, setConnections] = useState<WorkbenchDatabaseConnection[]>([])
  const [activeConnectionId, setActiveConnectionId] = useState<string>('')
  const [catalog, setCatalog] = useState<DatabaseCatalogSnapshot | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [selectedObject, setSelectedObject] = useState<SelectedCatalogObject | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingConn, setEditingConn] = useState<WorkbenchDatabaseConnection | null>(null)

  const [sqlInput, setSqlInput] = useState('SELECT current_database() AS db, version() AS ver;')
  const [runningQuery, setRunningQuery] = useState(false)
  const [queryResult, setQueryResult] = useState<DatabaseQueryResult | null>(null)
  const [queryError, setQueryError] = useState<string | null>(null)

  const loadConnections = useCallback(async (preferredId?: string) => {
    const list = await window.noteitAPI.database.listConnections()
    setConnections(list)
    setActiveConnectionId((prev) => {
      if (preferredId && list.some((c) => c.id === preferredId)) return preferredId
      if (prev && list.some((c) => c.id === prev)) return prev
      return list[0]?.id ?? ''
    })
  }, [])

  const loadCatalog = useCallback(async (connectionId: string) => {
    if (!connectionId) return
    setCatalogLoading(true)
    setCatalogError(null)
    try {
      const snap = await window.noteitAPI.database.introspectCatalog(connectionId)
      setCatalog(snap)
    } catch (err) {
      setCatalog(null)
      setCatalogError(err instanceof Error ? err.message : 'Failed to introspect catalog')
    } finally {
      setCatalogLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadConnections()
  }, [loadConnections])

  useEffect(() => {
    if (activeConnectionId) {
      setSelectedKey(null)
      setSelectedObject(null)
      void loadCatalog(activeConnectionId)
    }
  }, [activeConnectionId, loadCatalog])

  const activeConnection = connections.find((c) => c.id === activeConnectionId) ?? null

  const runSql = async (sqlToRun: string): Promise<void> => {
    if (!activeConnectionId || !sqlToRun.trim()) return
    setRunningQuery(true)
    setQueryError(null)
    try {
      const res = await window.noteitAPI.database.executeQuery(activeConnectionId, sqlToRun)
      setQueryResult(res)
      // Refresh catalog if DDL may have altered schema
      if (/^\s*(CREATE|ALTER|DROP)\b/i.test(sqlToRun)) {
        void loadCatalog(activeConnectionId)
      }
    } catch (err) {
      setQueryResult(null)
      setQueryError(err instanceof Error ? err.message : 'Query failed')
    } finally {
      setRunningQuery(false)
    }
  }

  const handleDeleteActive = async (): Promise<void> => {
    if (!activeConnection || activeConnection.builtIn) return
    await window.noteitAPI.database.deleteConnection(activeConnection.id)
    await loadConnections()
  }

  return (
    <StandardWorkbenchShell
      manifest={DATABASE_WORKBENCH_MANIFEST}
      project={activeProject}
      projects={projects}
      onSelectProject={(id) => setActiveProjectForWorkbench(DATABASE_WORKBENCH_MANIFEST.id, id)}
      onCreateProject={async (name) => {
        await createProject({ name, workbenchId: DATABASE_WORKBENCH_MANIFEST.id })
      }}
      aiContextGetter={() => ({ selectedCode: sqlInput, errorOutput: queryError ?? undefined })}
      toolbarActions={
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-ink-secondary" />
            <select
              aria-label="Active database connection"
              value={activeConnectionId}
              onChange={(e) => setActiveConnectionId(e.target.value)}
              className="h-7 px-2 rounded-[5px] border border-border-default bg-surface-base text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              {connections.map((conn) => (
                <option key={conn.id} value={conn.id}>
                  {conn.name} ({conn.engine})
                </option>
              ))}
            </select>
          </div>

          {activeConnection?.readOnly && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-border-default text-[11px] text-ink-secondary">
              <ShieldCheck className="w-3 h-3" />
              Read-Only
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setEditingConn(null)
              setModalOpen(true)
            }}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[5px] border border-border-default text-[12px] text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <Plus className="w-3.5 h-3.5 text-ink-secondary" />
            New Connection
          </button>

          {activeConnection && !activeConnection.builtIn && (
            <>
              <button
                type="button"
                aria-label="Edit active connection"
                onClick={() => {
                  setEditingConn(activeConnection)
                  setModalOpen(true)
                }}
                className="h-7 w-7 flex items-center justify-center rounded-[5px] border border-border-default text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Delete active connection"
                onClick={() => void handleDeleteActive()}
                className="h-7 w-7 flex items-center justify-center rounded-[5px] border border-border-default text-ink-secondary hover:text-red-500 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      }
    >
      <div className="h-full min-h-0 grid grid-cols-[260px_1fr] overflow-hidden">
        <CatalogExplorerTree
          catalog={catalog}
          loading={catalogLoading}
          error={catalogError}
          selectedKey={selectedKey}
          onSelect={(obj, key) => {
            setSelectedObject(obj)
            setSelectedKey(key)
          }}
          onRefresh={() => {
            if (activeConnectionId) void loadCatalog(activeConnectionId)
          }}
        />

        <div className="flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-hidden border-b border-border-subtle">
            <ObjectInspectorPane
              selected={selectedObject}
              onRunSampleQuery={(sql) => {
                setSqlInput(sql)
                void runSql(sql)
              }}
            />
          </div>

          {/* Quick SQL Runner Strip */}
          <div className="h-[230px] shrink-0 flex flex-col bg-surface-base">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
              <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                Quick SQL Runner
              </span>
              <button
                type="button"
                onClick={() => void runSql(sqlInput)}
                disabled={runningQuery || !activeConnectionId}
                className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[11.5px] font-medium hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                <Play className="w-3 h-3" />
                {runningQuery ? 'Running…' : 'Run SQL'}
              </button>
            </div>

            <textarea
              aria-label="Quick SQL query input"
              rows={3}
              value={sqlInput}
              onChange={(e) => setSqlInput(e.target.value)}
              className="w-full px-3 py-2 bg-surface-base border-b border-border-subtle font-mono text-[12px] text-ink-primary resize-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
            />

            <div
              tabIndex={0}
              role="region"
              aria-label="Query output preview"
              className="flex-1 min-h-0 overflow-auto px-3 py-2 text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
            >
              {queryError && <div className="text-red-500 font-mono">{queryError}</div>}
              {queryResult && (
                <div className="space-y-1">
                  <div className="text-[11px] text-ink-secondary">
                    {queryResult.rowCount} rows in {queryResult.durationMs} ms
                  </div>
                  {queryResult.columns.length > 0 && (
                    <table className="w-full text-left border-collapse font-mono text-[11.5px]">
                      <thead>
                        <tr className="border-b border-border-subtle text-ink-secondary">
                          {queryResult.columns.map((c) => (
                            <th key={c.name} className="py-1 pr-3 font-medium">
                              {c.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {queryResult.rows.slice(0, 20).map((row, rIdx) => (
                          <tr key={rIdx} className="border-b border-border-subtle/50">
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`py-1 pr-3 ${
                                  cell.kind === 'null' || cell.kind === 'empty-string'
                                    ? 'italic text-ink-secondary'
                                    : 'text-ink-primary'
                                }`}
                              >
                                {formatCellPreview(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConnectionModal
        open={modalOpen}
        initialConnection={editingConn}
        onClose={() => setModalOpen(false)}
        onSaved={(saved) => {
          void loadConnections(saved.id)
        }}
      />
    </StandardWorkbenchShell>
  )
}
