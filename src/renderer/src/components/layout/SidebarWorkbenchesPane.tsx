import React, { useEffect } from 'react'
import {
  ArrowLeftRight,
  Code2,
  Columns2,
  Database,
  FolderKanban,
  GitBranch,
  Globe,
  Layers
} from 'lucide-react'

function renderWorkbenchIcon(workbenchId: string): React.ReactNode {
  const props = { size: 13.5, className: 'text-ink-secondary shrink-0', 'aria-hidden': true as const }
  switch (workbenchId) {
    case 'diagrams.modeling':
      return <GitBranch {...props} />
    case 'code.workbench':
      return <Code2 {...props} />
    case 'database.studio':
      return <Database {...props} />
    case 'database.migration':
      return <ArrowLeftRight {...props} />
    case 'api.studio':
      return <Globe {...props} />
    default:
      return <Layers {...props} />
  }
}
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@renderer/components/ui'

export const SidebarWorkbenchesPane: React.FC = () => {
  const { workbenches, projects, recentArtifacts, refreshWorkbenchData } = useWorkbenchStore(
    useShallow((s) => ({
      workbenches: s.workbenches,
      projects: s.projects,
      recentArtifacts: s.recentArtifacts,
      refreshWorkbenchData: s.refreshWorkbenchData
    }))
  )

  const openWorkbenchTab = useWorkspaceStore((s) => s.openWorkbenchTab)

  useEffect(() => {
    void refreshWorkbenchData()
  }, [refreshWorkbenchData])

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">
          Workbenches
        </div>
        {workbenches.length === 0 ? (
          <div className="px-2 py-3 rounded-[7px] border border-border-hairline bg-surface-elevated/40 text-[11.5px] text-ink-muted">
            No workbenches registered yet.
          </div>
        ) : (
          <div className="space-y-0.5">
            {workbenches.map((wb) => (
              <div
                key={wb.id}
                className="group flex items-center gap-1 rounded-[7px] hover:bg-surface-hover/70 pr-1 transition-colors"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    void openWorkbenchTab(wb.id, { inSplitPane: e.shiftKey })
                  }}
                  title={`${wb.name} (Shift+Click to open in split pane)`}
                  className="flex-1 min-w-0 px-2 py-[6px] text-left flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] rounded-[7px]"
                >
                  {renderWorkbenchIcon(wb.id)}
                  <span className="font-mono text-[10px] px-1 py-0.5 rounded bg-surface-elevated border border-border-hairline text-ink-muted shrink-0">
                    {wb.code}
                  </span>
                  <span className="truncate text-[12px] text-ink-primary font-medium">
                    {wb.shortName}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void openWorkbenchTab(wb.id, { inSplitPane: true })
                  }}
                  aria-label={`Open ${wb.name} in split pane`}
                  title="Open in split pane"
                  className={cn(
                    'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                    'w-6 h-6 rounded-[5px] flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-surface-elevated transition-opacity'
                  )}
                >
                  <Columns2 size={12} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">
          Projects
        </div>
        {projects.length === 0 ? (
          <div className="px-2 py-2 text-[11.5px] text-ink-muted">
            Create a project inside any workbench to save sessions and artifacts.
          </div>
        ) : (
          <div className="space-y-0.5">
            {projects.slice(0, 8).map((proj) => (
              <button
                key={proj.id}
                type="button"
                onClick={() => {
                  void openWorkbenchTab(proj.workbenchId, { projectId: proj.id })
                }}
                className="w-full px-2 py-[5px] rounded-[7px] text-left flex items-center gap-2 text-[12px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/60 transition-colors"
              >
                <FolderKanban size={13} className="text-ink-muted shrink-0" aria-hidden="true" />
                <span className="truncate flex-1">{proj.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">
          Recent Artifacts
        </div>
        {recentArtifacts.length === 0 ? (
          <div className="px-2 py-2 text-[11.5px] text-ink-muted">
            Saved schemas, queries, diffs, and reports appear here.
          </div>
        ) : (
          <div className="space-y-0.5">
            {recentArtifacts.slice(0, 8).map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => {
                  void openWorkbenchTab(art.workbenchId, {
                    projectId: art.projectId ?? undefined,
                    artifactId: art.id
                  })
                }}
                className="w-full px-2 py-[5px] rounded-[7px] text-left flex items-center justify-between gap-2 text-[11.5px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/60 transition-colors"
              >
                <span className="truncate">{art.name}</span>
                <span className="font-mono text-[9.5px] text-ink-muted shrink-0">
                  {art.type.split('.')[1] ?? art.type}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
