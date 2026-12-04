import React, { useState } from 'react'
import { PanelBottom, PanelLeft, PanelRight, Plus, Sparkles } from 'lucide-react'
import { Button, cn } from '@renderer/components/ui'
import { prepareWorkbenchAiContext } from '@shared/workbench-ai-context'
import type { WorkbenchManifest, WorkbenchProject } from '@shared/types/workbench'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { AIContextPreviewModal } from './AIContextPreviewModal'
import { DEFAULT_WORKBENCH_LAYOUT, stepSplitterDimension } from './workbench-layout'

export interface StandardWorkbenchShellProps {
  manifest: WorkbenchManifest
  project: WorkbenchProject | null
  projects: WorkbenchProject[]
  onSelectProject: (projectId: string | null) => void
  onCreateProject: (name: string) => Promise<void>
  aiContextGetter?: () => { selectedCode?: string; errorOutput?: string }
  toolbarActions?: React.ReactNode
  explorer?: React.ReactNode
  inspector?: React.ReactNode
  consolePane?: React.ReactNode
  statusText?: string
  children: React.ReactNode
}

export const StandardWorkbenchShell: React.FC<StandardWorkbenchShellProps> = ({
  manifest,
  project,
  projects,
  onSelectProject,
  onCreateProject,
  aiContextGetter,
  toolbarActions,
  explorer,
  inspector,
  consolePane,
  statusText,
  children
}) => {
  const [showExplorer, setShowExplorer] = useState(manifest.defaultPanels?.explorer ?? Boolean(explorer))
  const [showInspector, setShowInspector] = useState(
    manifest.defaultPanels?.inspector ?? Boolean(inspector)
  )
  const [showConsole, setShowConsole] = useState(manifest.defaultPanels?.console ?? false)
  const [explorerWidth, setExplorerWidth] = useState(DEFAULT_WORKBENCH_LAYOUT.explorerWidth)
  const [inspectorWidth, setInspectorWidth] = useState(DEFAULT_WORKBENCH_LAYOUT.inspectorWidth)
  const [consoleHeight, setConsoleHeight] = useState(DEFAULT_WORKBENCH_LAYOUT.consoleHeight)

  const [isCreatingProject, setIsCreatingProject] = useState(false)
  const [newProjectName, setNewProjectName] = useState('')
  const [aiPreviewOpen, setAiPreviewOpen] = useState(false)
  const [aiPreviewData, setAiPreviewData] = useState<{
    redactedPayload: string
    locality: 'local-endpoint' | 'remote-provider' | 'cli-bridge'
    hadRedactions: boolean
  } | null>(null)

  const preferences = useWorkspaceStore((s) => s.preferences)
  const toggleAiStudioSplitPane = useWorkspaceStore((s) => s.toggleAiStudioSplitPane)
  const setBlockContextForAI = useWorkspaceStore((s) => s.setBlockContextForAI)

  const handleOpenAiPreview = (): void => {
    const ctx = aiContextGetter ? aiContextGetter() : {}
    const prepared = prepareWorkbenchAiContext({
      workbenchId: manifest.id,
      projectName: project?.name,
      selectedCode: ctx.selectedCode,
      errorOutput: ctx.errorOutput,
      providerKind: preferences.aiProvider,
      providerBaseUrl: undefined
    })
    setAiPreviewData(prepared)
    setAiPreviewOpen(true)
  }

  const handleCreateProjectSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = newProjectName.trim()
    if (!trimmed) return
    await onCreateProject(trimmed)
    setNewProjectName('')
    setIsCreatingProject(false)
  }

  return (
    <div className="h-full flex flex-col bg-surface-canvas overflow-hidden">
      {/* Compact Workbench Toolbar */}
      <header className="min-h-[38px] shrink-0 px-3 py-1 border-b border-border-hairline bg-surface-chrome/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded-[5px] bg-surface-elevated border border-border-hairline text-ink-secondary shrink-0">
            {manifest.code}
          </span>
          <h1 className="text-[12.5px] font-semibold text-ink-primary whitespace-nowrap shrink-0">{manifest.name}</h1>

          <div className="h-3.5 w-px bg-border-hairline mx-1 shrink-0" aria-hidden="true" />

          {isCreatingProject ? (
            <form onSubmit={(e) => void handleCreateProjectSubmit(e)} className="flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsCreatingProject(false)
                    setNewProjectName('')
                  }
                }}
                placeholder="Project name…"
                aria-label="New project name"
                className="h-6 w-36 px-2 rounded-[5px] bg-surface-elevated border border-border-strong text-[11.5px] text-ink-primary focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
              />
              <Button type="submit" size="xs" variant="primary">
                Create
              </Button>
            </form>
          ) : (
            <div className="flex items-center gap-1">
              <select
                aria-label="Active workbench project"
                value={project?.id ?? ''}
                onChange={(e) => onSelectProject(e.target.value || null)}
                className="h-6 max-w-[170px] px-2 rounded-[5px] bg-surface-elevated border border-border-hairline text-[11.5px] text-ink-primary focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
              >
                <option value="">Scratch Session</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setIsCreatingProject(true)}
                aria-label="New workbench project"
                title="New project"
                className="h-6 w-6 rounded-[5px] border border-border-hairline bg-surface-elevated hover:bg-surface-hover text-ink-secondary hover:text-ink-primary flex items-center justify-center transition-colors"
              >
                <Plus size={12} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {toolbarActions}

          {aiContextGetter && (
            <Button
              size="xs"
              variant="ghost"
              onClick={handleOpenAiPreview}
              title="Inspect and send context to AI assistant"
            >
              <Sparkles size={12} aria-hidden="true" />
              <span>Ask AI</span>
            </Button>
          )}

          <div className="flex items-center gap-0.5 pl-1 border-l border-border-hairline">
            {explorer && (
              <button
                type="button"
                aria-label="Toggle explorer panel"
                aria-pressed={showExplorer}
                onClick={() => setShowExplorer((v) => !v)}
                className={cn(
                  'h-6 w-6 rounded-[5px] flex items-center justify-center transition-colors',
                  showExplorer
                    ? 'bg-surface-hover text-ink-primary'
                    : 'text-ink-muted hover:text-ink-primary hover:bg-surface-hover/60'
                )}
              >
                <PanelLeft size={13} aria-hidden="true" />
              </button>
            )}
            {consolePane && (
              <button
                type="button"
                aria-label="Toggle console panel"
                aria-pressed={showConsole}
                onClick={() => setShowConsole((v) => !v)}
                className={cn(
                  'h-6 w-6 rounded-[5px] flex items-center justify-center transition-colors',
                  showConsole
                    ? 'bg-surface-hover text-ink-primary'
                    : 'text-ink-muted hover:text-ink-primary hover:bg-surface-hover/60'
                )}
              >
                <PanelBottom size={13} aria-hidden="true" />
              </button>
            )}
            {inspector && (
              <button
                type="button"
                aria-label="Toggle inspector panel"
                aria-pressed={showInspector}
                onClick={() => setShowInspector((v) => !v)}
                className={cn(
                  'h-6 w-6 rounded-[5px] flex items-center justify-center transition-colors',
                  showInspector
                    ? 'bg-surface-hover text-ink-primary'
                    : 'text-ink-muted hover:text-ink-primary hover:bg-surface-hover/60'
                )}
              >
                <PanelRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main 3-column + Bottom Console Body */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 flex">
          {explorer && showExplorer && (
            <>
              <aside
                aria-label="Workbench explorer"
                style={{ width: explorerWidth }}
                className="shrink-0 border-r border-border-hairline bg-surface-chrome/40 overflow-y-auto overscroll-contain"
              >
                {explorer}
              </aside>
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label="Resize workbench explorer"
                aria-valuemin={160}
                aria-valuemax={420}
                aria-valuenow={explorerWidth}
                onKeyDown={(e) => {
                  const next = stepSplitterDimension(explorerWidth, e.key, 'horizontal', 160, 420)
                  if (next !== explorerWidth) {
                    e.preventDefault()
                    setExplorerWidth(next)
                  }
                }}
                className="w-1 shrink-0 cursor-col-resize hover:bg-accent-cobalt/50 focus-visible:outline-none focus-visible:bg-accent-cobalt transition-colors"
              />
            </>
          )}

          <main className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col">
            {children}
          </main>

          {inspector && showInspector && (
            <>
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label="Resize workbench inspector"
                aria-valuemin={180}
                aria-valuemax={440}
                aria-valuenow={inspectorWidth}
                onKeyDown={(e) => {
                  const next = stepSplitterDimension(
                    inspectorWidth,
                    e.key === 'ArrowLeft' ? 'ArrowRight' : e.key === 'ArrowRight' ? 'ArrowLeft' : e.key,
                    'horizontal',
                    180,
                    440
                  )
                  if (next !== inspectorWidth) {
                    e.preventDefault()
                    setInspectorWidth(next)
                  }
                }}
                className="w-1 shrink-0 cursor-col-resize hover:bg-accent-cobalt/50 focus-visible:outline-none focus-visible:bg-accent-cobalt transition-colors"
              />
              <aside
                aria-label="Workbench inspector"
                style={{ width: inspectorWidth }}
                className="shrink-0 border-l border-border-hairline bg-surface-chrome/40 overflow-y-auto overscroll-contain"
              >
                {inspector}
              </aside>
            </>
          )}
        </div>

        {consolePane && showConsole && (
          <>
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="horizontal"
              aria-label="Resize workbench console"
              aria-valuemin={100}
              aria-valuemax={400}
              aria-valuenow={consoleHeight}
              onKeyDown={(e) => {
                const next = stepSplitterDimension(consoleHeight, e.key, 'vertical', 100, 400)
                if (next !== consoleHeight) {
                  e.preventDefault()
                  setConsoleHeight(next)
                }
              }}
              className="h-1 shrink-0 cursor-row-resize border-t border-border-hairline hover:bg-accent-cobalt/50 focus-visible:outline-none focus-visible:bg-accent-cobalt transition-colors"
            />
            <section
              aria-label="Workbench console"
              style={{ height: consoleHeight }}
              className="shrink-0 bg-surface-chrome/50 overflow-y-auto overscroll-contain"
            >
              {consolePane}
            </section>
          </>
        )}
      </div>

      {statusText && (
        <footer className="h-[22px] shrink-0 px-3 border-t border-border-hairline bg-surface-chrome/60 flex items-center justify-between text-[11px] font-mono text-ink-muted">
          <span className="truncate">{statusText}</span>
          <span>{manifest.version}</span>
        </footer>
      )}

      {aiPreviewData && (
        <AIContextPreviewModal
          open={aiPreviewOpen}
          onOpenChange={setAiPreviewOpen}
          redactedPayload={aiPreviewData.redactedPayload}
          locality={aiPreviewData.locality}
          hadRedactions={aiPreviewData.hadRedactions}
          onConfirmSend={(payload) => {
            setBlockContextForAI({
              pageId: manifest.id,
              pageCode: manifest.code,
              pageTitle: project?.name ?? manifest.name,
              blockId: `wb-${manifest.id}`,
              blockType: 'code',
              content: payload,
              promptDraft: 'Analyze this workbench context and explain or suggest next steps.'
            })
            toggleAiStudioSplitPane('chat')
          }}
        />
      )}
    </div>
  )
}
