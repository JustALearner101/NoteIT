import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Database, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { StandardWorkbenchShell } from '@renderer/components/workbench/StandardWorkbenchShell'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import type { GridRowMutation } from '@shared/db-workbench/grid-mutations-export'
import type {
  DatabaseCatalogSnapshot,
  DatabaseExplainResult,
  DatabaseQueryResult,
  WorkbenchDatabaseConnection
} from '@shared/db-workbench/types'
import { DATABASE_WORKBENCH_MANIFEST } from './database-workbench.manifest'
import { CatalogExplorerTree, type SelectedCatalogObject } from './CatalogExplorerTree'
import { ConnectionModal } from './ConnectionModal'
import { ExplainPlanPane } from './ExplainPlanPane'
import { ObjectInspectorPane } from './ObjectInspectorPane'
import { SchemaComparePane } from './SchemaComparePane'
import { SnippetLibraryPane } from './SnippetLibraryPane'
import { SqlEditorPane, type SqlWorksheetTab } from './SqlEditorPane'
import { VirtualizedDataGrid } from './VirtualizedDataGrid'

export interface DatabaseWorkbenchViewProps {
  sessionId: string
}

type BottomTabId = 'grid' | 'explain' | 'inspector' | 'schema' | 'snippets'

function inferTargetTableFromSql(
  sql: string,
  catalog: DatabaseCatalogSnapshot | null
): { schema?: string; table: string; primaryKeyColumns: string[] } | null {
  if (!catalog) return null
  const match = /\bFROM\s+(?:"?([A-Za-z_][A-Za-z0-9_$]*)"?\.)?"?([A-Za-z_][A-Za-z0-9_$]*)"?/i.exec(sql)
  if (!match) return null
  const schemaGuess = match[1]
  const tableGuess = match[2]
  if (!tableGuess) return null

  for (const sch of catalog.schemas) {
    if (schemaGuess && sch.name.toLowerCase() !== schemaGuess.toLowerCase()) continue
    const found = sch.tables.find((t) => t.name.toLowerCase() === tableGuess.toLowerCase())
    if (found) {
      return {
        schema: found.schema,
        table: found.name,
        primaryKeyColumns: found.primaryKeys
      }
    }
  }
  return null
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

  const [tabs, setTabs] = useState<SqlWorksheetTab[]>([
    {
      id: 'ws-1',
      title: 'Query 1',
      sql: 'SELECT current_database() AS db, version() AS ver;'
    }
  ])
  const [activeTabId, setActiveTabId] = useState('ws-1')
  const [bottomTab, setBottomTab] = useState<BottomTabId>('grid')

  const [runningQuery, setRunningQuery] = useState(false)
  const [activeQueryRunId, setActiveQueryRunId] = useState<string | null>(null)
  const [lastExecutedSql, setLastExecutedSql] = useState('')
  const [queryResult, setQueryResult] = useState<DatabaseQueryResult | null>(null)
  const [queryError, setQueryError] = useState<string | null>(null)

  const [explainResult, setExplainResult] = useState<DatabaseExplainResult | null>(null)
  const [explainError, setExplainError] = useState<string | null>(null)
  const [snippetRefresh, setSnippetRefresh] = useState(0)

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
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0]

  const runSql = async (sqlToRun: string): Promise<void> => {
    if (!activeConnectionId || !sqlToRun.trim()) return
    const runId = `qrun-${Date.now()}`
    setActiveQueryRunId(runId)
    setRunningQuery(true)
    setQueryError(null)
    setLastExecutedSql(sqlToRun)
    setBottomTab('grid')

    try {
      const res = await window.noteitAPI.database.executeQuery(activeConnectionId, sqlToRun, {
        queryRunId: runId
      })
      setQueryResult(res)
      if (/\b(CREATE|ALTER|DROP)\b/i.test(sqlToRun)) {
        void loadCatalog(activeConnectionId)
      }
    } catch (err) {
      setQueryResult(null)
      setQueryError(err instanceof Error ? err.message : 'Query failed')
    } finally {
      setRunningQuery(false)
      setActiveQueryRunId(null)
    }
  }

  const runExplain = async (sqlToExplain: string): Promise<void> => {
    if (!activeConnectionId || !sqlToExplain.trim()) return
    setExplainError(null)
    setBottomTab('explain')
    try {
      const res = await window.noteitAPI.database.explainQuery(activeConnectionId, sqlToExplain)
      setExplainResult(res)
    } catch (err) {
      setExplainResult(null)
      setExplainError(err instanceof Error ? err.message : 'Explain plan failed')
    }
  }

  const handleCancelQuery = async (): Promise<void> => {
    if (activeQueryRunId) {
      await window.noteitAPI.database.cancelQuery(activeQueryRunId)
    }
  }

  const handleDeleteActive = async (): Promise<void> => {
    if (!activeConnection || activeConnection.builtIn) return
    await window.noteitAPI.database.deleteConnection(activeConnection.id)
    await loadConnections()
  }

  const editableTarget = useMemo(
    () => inferTargetTableFromSql(lastExecutedSql, catalog),
    [lastExecutedSql, catalog]
  )

  const handleApplyMutations = async (input: {
    schema?: string
    table: string
    primaryKeyColumns: string[]
    edits: GridRowMutation[]
  }): Promise<void> => {
    if (!activeConnectionId) return
    await window.noteitAPI.database.applyMutationBatch(activeConnectionId, input)
    if (lastExecutedSql.trim()) {
      await runSql(lastExecutedSql)
    }
  }

  const handleSaveResultArtifact = async (
    name: string,
    content: string,
    contentType: string
  ): Promise<void> => {
    await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: DATABASE_WORKBENCH_MANIFEST.id,
      type: 'database.result',
      name,
      content,
      contentType
    })
  }

  const handleExportDbmlToNote = async (dbml: string): Promise<void> => {
    const artifact = await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: DATABASE_WORKBENCH_MANIFEST.id,
      type: 'diagram.dbml',
      name: `${activeConnection?.name ?? 'database'}-schema.dbml`,
      content: dbml,
      contentType: 'text/plain'
    })

    const workspaceState = useWorkspaceStore.getState()
    const currentPage = workspaceState.pages.find((p) => p.id === workspaceState.activePageId)
    if (currentPage) {
      const nextBlock = {
        id: `blk-${Date.now().toString(36)}`,
        type: 'artifact' as const,
        content: artifact.name,
        props: {
          artifactId: artifact.id,
          artifactType: artifact.type,
          workbenchId: DATABASE_WORKBENCH_MANIFEST.id
        }
      }
      await workspaceState.updatePage({
        id: currentPage.id,
        blocks: [...currentPage.blocks, nextBlock]
      })
    }
  }

  const handleSaveSnippet = async (sql: string): Promise<void> => {
    if (!sql.trim()) return
    await window.noteitAPI.database.saveSnippet({
      name: `Snippet (${activeConnection?.engine ?? 'sql'})`,
      dialect: activeConnection?.engine ?? 'any',
      sql
    })
    setSnippetRefresh((n) => n + 1)
    setBottomTab('snippets')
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
      aiContextGetter={() => ({
        selectedCode: activeTab?.sql ?? '',
        errorOutput: queryError ?? undefined
      })}
      toolbarActions={
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-ink-secondary" />
            <select
              aria-label="Active database connection"
              value={activeConnectionId}
              onChange={(e) => setActiveConnectionId(e.target.value)}
              className="h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              {connections.map((conn) => (
                <option key={conn.id} value={conn.id}>
                  {conn.name} ({conn.engine})
                </option>
              ))}
            </select>
          </div>

          {activeConnection?.readOnly && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-border-hairline text-[11px] text-ink-secondary">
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
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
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
                className="h-7 w-7 flex items-center justify-center rounded-[5px] border border-border-hairline text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Delete active connection"
                onClick={() => void handleDeleteActive()}
                className="h-7 w-7 flex items-center justify-center rounded-[5px] border border-border-hairline text-ink-secondary hover:text-red-500 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      }
    >
      <div className="h-full min-h-0 grid grid-cols-[250px_1fr] overflow-hidden">
        <CatalogExplorerTree
          catalog={catalog}
          loading={catalogLoading}
          error={catalogError}
          selectedKey={selectedKey}
          onSelect={(obj, key) => {
            setSelectedObject(obj)
            setSelectedKey(key)
            setBottomTab('inspector')
          }}
          onRefresh={() => {
            if (activeConnectionId) void loadCatalog(activeConnectionId)
          }}
        />

        <div className="flex flex-col min-h-0 overflow-hidden">
          {/* Top: SQL Editor */}
          <div className="h-[44%] min-h-[170px] border-b border-border-subtle overflow-hidden">
            <SqlEditorPane
              engine={activeConnection?.engine ?? 'pglite'}
              catalog={catalog}
              running={runningQuery}
              tabs={tabs}
              activeTabId={activeTabId}
              onSelectTab={setActiveTabId}
              onAddTab={() => {
                const nextId = `ws-${Date.now()}`
                setTabs((prev) => [
                  ...prev,
                  { id: nextId, title: `Query ${prev.length + 1}`, sql: '' }
                ])
                setActiveTabId(nextId)
              }}
              onCloseTab={(id) => {
                setTabs((prev) => {
                  const next = prev.filter((t) => t.id !== id)
                  if (id === activeTabId && next[0]) setActiveTabId(next[0].id)
                  return next.length > 0 ? next : prev
                })
              }}
              onChangeSql={(id, sql) =>
                setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, sql } : t)))
              }
              onExecute={(sql) => void runSql(sql)}
              onExplain={(sql) => void runExplain(sql)}
              onCancel={() => void handleCancelQuery()}
              onSaveSnippet={(sql) => void handleSaveSnippet(sql)}
            />
          </div>

          {/* Bottom: Results / Explain / Inspector / Schema Diff / Snippets */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex items-center gap-1 px-2 py-1 border-b border-border-subtle bg-surface-elevated">
              {(
                [
                  { id: 'grid', label: 'Data Grid' },
                  { id: 'explain', label: 'Explain Plan' },
                  { id: 'inspector', label: 'Object Inspector' },
                  { id: 'schema', label: 'Schema & Diff' },
                  { id: 'snippets', label: 'Snippets' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBottomTab(tab.id)}
                  className={`h-6 px-2.5 rounded-[4px] text-[11.5px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                    bottomTab === tab.id
                      ? 'bg-surface-recessed text-ink-primary font-medium border border-border-hairline'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {bottomTab === 'grid' && (
                <VirtualizedDataGrid
                  result={queryResult}
                  error={queryError}
                  engine={activeConnection?.engine ?? 'pglite'}
                  readOnly={Boolean(activeConnection?.readOnly)}
                  editableTarget={editableTarget}
                  onApplyMutations={handleApplyMutations}
                  onSaveArtifact={handleSaveResultArtifact}
                />
              )}
              {bottomTab === 'explain' && (
                <ExplainPlanPane explain={explainResult} error={explainError} />
              )}
              {bottomTab === 'inspector' && (
                <ObjectInspectorPane
                  selected={selectedObject}
                  onRunSampleQuery={(sql) => {
                    if (activeTab) {
                      setTabs((prev) =>
                        prev.map((t) => (t.id === activeTab.id ? { ...t, sql } : t))
                      )
                    }
                    void runSql(sql)
                  }}
                />
              )}
              {bottomTab === 'schema' && (
                <SchemaComparePane
                  sourceCatalog={catalog}
                  connections={connections}
                  onExportDbmlToNote={handleExportDbmlToNote}
                />
              )}
              {bottomTab === 'snippets' && (
                <SnippetLibraryPane
                  refreshSignal={snippetRefresh}
                  onInsertSql={(sql) => {
                    if (activeTab) {
                      setTabs((prev) =>
                        prev.map((t) => (t.id === activeTab.id ? { ...t, sql } : t))
                      )
                    }
                  }}
                />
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
