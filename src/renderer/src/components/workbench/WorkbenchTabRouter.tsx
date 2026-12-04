import React, { Suspense } from 'react'
import { Wrench } from 'lucide-react'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { WorkbenchErrorBoundary } from './WorkbenchErrorBoundary'

const LazyDiagramWorkbench = React.lazy(async () => {
  const mod = await import('@renderer/workbenches/diagrams/DiagramWorkbenchView')
  return { default: mod.DiagramWorkbenchView }
})

export interface WorkbenchTabRouterProps {
  kind: 'workbench' | 'quick-tool'
  targetId: string
  instanceId: string
  tabUri: string
}

export const WorkbenchTabRouter: React.FC<WorkbenchTabRouterProps> = ({
  kind,
  targetId,
  instanceId,
  tabUri
}) => {
  const closeTab = useWorkspaceStore((s) => s.closeTab)
  const workbench = useWorkbenchStore((s) => s.workbenches.find((w) => w.id === targetId))
  const quickTool = useWorkbenchStore((s) => s.quickTools.find((t) => t.id === targetId))

  const label =
    kind === 'workbench'
      ? (workbench?.name ?? targetId)
      : (quickTool?.name ?? targetId)

  const renderContent = (): React.ReactNode => {
    if (kind === 'workbench') {
      if (targetId === 'diagrams.modeling') {
        return <LazyDiagramWorkbench sessionId={instanceId} />
      }
      return (
        <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-ink-secondary">
          Workbench <span className="font-mono mx-1 text-ink-primary">{targetId}</span> is not mounted in this build.
        </div>
      )
    }

    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-2">
        <Wrench size={20} className="text-ink-muted" aria-hidden="true" />
        <div className="text-[13.5px] font-medium text-ink-primary">{label}</div>
        <div className="text-[12px] text-ink-secondary">
          Quick Tool tab <span className="font-mono">{targetId}</span> ready.
        </div>
      </div>
    )
  }

  return (
    <WorkbenchErrorBoundary
      workbenchName={label}
      tabUri={tabUri}
      onCloseTab={(uri) => closeTab(uri)}
    >
      <Suspense
        fallback={
          <div className="h-full flex items-center justify-center text-[12.5px] text-ink-muted">
            Loading {label}…
          </div>
        }
      >
        {renderContent()}
      </Suspense>
    </WorkbenchErrorBoundary>
  )
}
