import React, { Suspense, useEffect, useMemo, useState } from 'react'
import { Code2, FilePlus2, Save } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { generateSQLFromDBML, parseDBML } from '@shared/dbml-parser'
import type { DBMLTableLayout, DocumentBlock } from '@shared/types/domain'
import type { ArtifactType, WorkbenchArtifact } from '@shared/types/workbench'
import { Button, SegmentedControl } from '@renderer/components/ui'
import { StandardWorkbenchShell } from '@renderer/components/workbench/StandardWorkbenchShell'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { DIAGRAM_WORKBENCH_MANIFEST } from './diagram-workbench.manifest'

const DBMLStudio = React.lazy(() =>
  import('@renderer/components/diagrams/dbml/DBMLStudio').then((m) => ({
    default: m.DBMLStudio
  }))
)
const MermaidStudio = React.lazy(() =>
  import('@renderer/components/diagrams/mermaid/MermaidStudio').then((m) => ({
    default: m.MermaidStudio
  }))
)
const GraphvizStudio = React.lazy(() =>
  import('@renderer/components/diagrams/graphviz/GraphvizStudio').then((m) => ({
    default: m.GraphvizStudio
  }))
)

type DiagramMode = 'dbml' | 'mermaid' | 'graphviz'

const DEFAULT_DBML = `Table invoices {
  id uuid [pk]
  vendor_id uuid [not null]
  total_cents integer [not null]
  status varchar [default: 'pending']
}

Table vendors {
  id uuid [pk]
  name varchar [not null]
}

Ref: invoices.vendor_id > vendors.id`

const DEFAULT_MERMAID = `flowchart LR
  Client --> Gateway[API Gateway]
  Gateway --> Billing[Billing Service]
  Billing --> DB[(PostgreSQL)]`

const DEFAULT_DOT = `digraph Architecture {
  rankdir=LR;
  Gateway -> Billing -> Postgres;
}`

export interface DiagramWorkbenchViewProps {
  sessionId: string
}

export const DiagramWorkbenchView: React.FC<DiagramWorkbenchViewProps> = ({ sessionId }) => {
  const {
    projects,
    recentArtifacts,
    activeProjectByWorkbench,
    setActiveProjectForWorkbench,
    createProject,
    refreshWorkbenchData
  } = useWorkbenchStore(
    useShallow((s) => ({
      projects: s.projects,
      recentArtifacts: s.recentArtifacts,
      activeProjectByWorkbench: s.activeProjectByWorkbench,
      setActiveProjectForWorkbench: s.setActiveProjectForWorkbench,
      createProject: s.createProject,
      refreshWorkbenchData: s.refreshWorkbenchData
    }))
  )

  const { pages, activePageId, updatePage, showToast } = useWorkspaceStore(
    useShallow((s) => ({
      pages: s.pages,
      activePageId: s.activePageId,
      updatePage: s.updatePage,
      showToast: s.showToast
    }))
  )

  const workbenchProjects = useMemo(
    () => projects.filter((p) => p.workbenchId === DIAGRAM_WORKBENCH_MANIFEST.id),
    [projects]
  )
  const selectedProjectId = activeProjectByWorkbench[DIAGRAM_WORKBENCH_MANIFEST.id] ?? null
  const activeProject = useMemo(
    () => workbenchProjects.find((p) => p.id === selectedProjectId) ?? null,
    [workbenchProjects, selectedProjectId]
  )

  const diagramArtifacts = useMemo(
    () =>
      recentArtifacts.filter(
        (a) =>
          a.workbenchId === DIAGRAM_WORKBENCH_MANIFEST.id &&
          (!selectedProjectId || a.projectId === selectedProjectId)
      ),
    [recentArtifacts, selectedProjectId]
  )

  const [mode, setMode] = useState<DiagramMode>('dbml')
  const [artifactName, setArtifactName] = useState('billing-schema.dbml')
  const [activeArtifactId, setActiveArtifactId] = useState<string | undefined>(undefined)
  const [dbmlCode, setDbmlCode] = useState(DEFAULT_DBML)
  const [dbmlLayout, setDbmlLayout] = useState<DBMLTableLayout>({})
  const [mermaidCode, setMermaidCode] = useState(DEFAULT_MERMAID)
  const [dotCode, setDotCode] = useState(DEFAULT_DOT)
  const [generatedSql, setGeneratedSql] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    void refreshWorkbenchData(DIAGRAM_WORKBENCH_MANIFEST.id)
  }, [refreshWorkbenchData, sessionId])

  const activeCode = mode === 'dbml' ? dbmlCode : mode === 'mermaid' ? mermaidCode : dotCode

  const artifactType: ArtifactType =
    mode === 'dbml'
      ? 'diagram.dbml'
      : mode === 'mermaid'
        ? 'diagram.mermaid'
        : 'diagram.graphviz'

  const handleSaveArtifact = async (): Promise<WorkbenchArtifact | null> => {
    if (!window.noteitAPI?.workbench) return null
    setIsSaving(true)
    try {
      const saved = await window.noteitAPI.workbench.saveArtifact({
        id: activeArtifactId,
        projectId: selectedProjectId,
        workbenchId: DIAGRAM_WORKBENCH_MANIFEST.id,
        type: artifactType,
        name: artifactName.trim() || `diagram.${mode}`,
        description: `${mode.toUpperCase()} diagram from Diagram & Schema Studio`,
        contentType: 'text/plain',
        extension: mode === 'graphviz' ? 'dot' : mode === 'mermaid' ? 'mmd' : 'dbml',
        content: activeCode,
        metadata: mode === 'dbml' ? { dbmlLayout } : {}
      })
      setActiveArtifactId(saved.id)
      await refreshWorkbenchData(DIAGRAM_WORKBENCH_MANIFEST.id)
      showToast(`Saved artifact "${saved.name}"`)
      return saved
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save artifact', 'error')
      return null
    } finally {
      setIsSaving(false)
    }
  }

  const handleEmbedInActiveNote = async (): Promise<void> => {
    const activePage = pages.find((p) => p.id === activePageId)
    if (!activePage) {
      showToast('Open a Note page first to embed this diagram.', 'error')
      return
    }
    const saved = await handleSaveArtifact()
    if (!saved) return

    const newBlock: DocumentBlock = {
      id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'artifact',
      content: activeCode,
      artifactId: saved.id,
      artifactType: saved.type
    }
    await updatePage({ id: activePage.id, blocks: [...activePage.blocks, newBlock] })
    showToast(`Embedded "${saved.name}" into ${activePage.title}`)
  }

  const handleLoadArtifact = async (art: WorkbenchArtifact): Promise<void> => {
    if (!window.noteitAPI?.workbench) return
    try {
      const loaded = await window.noteitAPI.workbench.readArtifact(art.id)
      const text = loaded.text ?? ''
      setActiveArtifactId(art.id)
      setArtifactName(art.name)
      if (art.type === 'diagram.mermaid') {
        setMode('mermaid')
        setMermaidCode(text)
      } else if (art.type === 'diagram.graphviz') {
        setMode('graphviz')
        setDotCode(text)
      } else {
        setMode('dbml')
        setDbmlCode(text)
        const layout = art.metadata?.dbmlLayout
        if (layout && typeof layout === 'object') {
          setDbmlLayout(layout as DBMLTableLayout)
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open artifact', 'error')
    }
  }

  const explorerPane = (
    <div className="p-2.5 space-y-3">
      <div className="space-y-1">
        <label htmlFor="diagram-artifact-name" className="text-[10.5px] font-medium text-ink-muted block">
          Artifact Name
        </label>
        <input
          id="diagram-artifact-name"
          type="text"
          value={artifactName}
          onChange={(e) => setArtifactName(e.target.value)}
          className="w-full h-7 px-2 rounded-[6px] bg-surface-elevated border border-border-hairline text-[12px] text-ink-primary focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
        />
      </div>

      <div className="space-y-1">
        <div className="text-[10.5px] font-medium text-ink-muted">Saved Diagrams</div>
        {diagramArtifacts.length === 0 ? (
          <div className="text-[11.5px] text-ink-muted py-2">
            No saved diagrams in this scope yet.
          </div>
        ) : (
          <div className="space-y-0.5">
            {diagramArtifacts.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => void handleLoadArtifact(art)}
                className={`w-full px-2 py-1.5 rounded-[6px] text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                  activeArtifactId === art.id
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                }`}
              >
                <span className="truncate">{art.name}</span>
                <span className="font-mono text-[9.5px] text-ink-muted shrink-0">
                  {art.type.replace('diagram.', '')}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <StandardWorkbenchShell
      manifest={DIAGRAM_WORKBENCH_MANIFEST}
      project={activeProject}
      projects={workbenchProjects}
      onSelectProject={(projectId) =>
        setActiveProjectForWorkbench(DIAGRAM_WORKBENCH_MANIFEST.id, projectId)
      }
      onCreateProject={async (name) => {
        await createProject({
          name,
          workbenchId: DIAGRAM_WORKBENCH_MANIFEST.id
        })
      }}
      aiContextGetter={() => ({ selectedCode: activeCode })}
      explorer={explorerPane}
      consolePane={
        <div className="p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-ink-muted">Generated PostgreSQL DDL</span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setGeneratedSql(generateSQLFromDBML(parseDBML(dbmlCode)))}
            >
              Refresh SQL
            </Button>
          </div>
          <pre className="font-mono text-[11.5px] text-ink-primary whitespace-pre-wrap">
            {generatedSql || 'Click "Generate SQL" in DBML mode to inspect DDL output.'}
          </pre>
        </div>
      }
      toolbarActions={
        <div className="flex items-center gap-1.5">
          <SegmentedControl<DiagramMode>
            size="xs"
            value={mode}
            onChange={(m) => {
              setMode(m)
              setActiveArtifactId(undefined)
              setArtifactName(
                m === 'dbml' ? 'schema.dbml' : m === 'mermaid' ? 'flow.mmd' : 'graph.dot'
              )
            }}
            ariaLabel="Diagram notation"
            options={[
              { value: 'dbml', label: 'DBML' },
              { value: 'mermaid', label: 'Mermaid' },
              { value: 'graphviz', label: 'Graphviz' }
            ]}
          />
          {mode === 'dbml' && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setGeneratedSql(generateSQLFromDBML(parseDBML(dbmlCode)))}
            >
              <Code2 size={12} aria-hidden="true" />
              <span>Export SQL</span>
            </Button>
          )}
          <Button
            size="xs"
            variant="secondary"
            disabled={isSaving}
            onClick={() => void handleSaveArtifact()}
          >
            <Save size={12} aria-hidden="true" />
            <span>Save Artifact</span>
          </Button>
          <Button
            size="xs"
            variant="primary"
            disabled={isSaving}
            onClick={() => void handleEmbedInActiveNote()}
          >
            <FilePlus2 size={12} aria-hidden="true" />
            <span>Embed in Active Note</span>
          </Button>
        </div>
      }
      statusText={`Session ${sessionId.slice(0, 8)} · ${mode.toUpperCase()}`}
    >
      <div className="flex-1 min-h-0 overflow-auto p-3">
        <Suspense
          fallback={
            <div className="p-4 font-mono text-xs text-ink-muted">Loading diagram studio…</div>
          }
        >
          {mode === 'dbml' ? (
            <DBMLStudio
              code={dbmlCode}
              layout={dbmlLayout}
              viewMode="split"
              onChange={(updates) => {
                if (updates.content !== undefined) setDbmlCode(updates.content)
                if (updates.dbmlLayout !== undefined) setDbmlLayout(updates.dbmlLayout)
              }}
            />
          ) : mode === 'mermaid' ? (
            <MermaidStudio
              code={mermaidCode}
              viewMode="split"
              onChange={(updates) => {
                if (updates.content !== undefined) setMermaidCode(updates.content)
              }}
            />
          ) : (
            <GraphvizStudio
              code={dotCode}
              viewMode="split"
              onChange={(updates) => {
                if (updates.content !== undefined) setDotCode(updates.content)
              }}
            />
          )}
        </Suspense>
      </div>
    </StandardWorkbenchShell>
  )
}
