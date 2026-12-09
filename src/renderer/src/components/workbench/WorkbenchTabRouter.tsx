import React, { useEffect, useState } from 'react'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { WorkbenchErrorBoundary } from './WorkbenchErrorBoundary'

function createLazyWorkbench<C extends React.ComponentType<any>>(
  loader: () => Promise<{ default: C }>,
  loadingLabel: string
): React.FC<React.ComponentProps<C>> {
  let cached: C | null = null
  return function LazyWorkbenchWrapper(props: React.ComponentProps<C>) {
    const [Comp, setComp] = useState<C | null>(() => cached)
    useEffect(() => {
      if (Comp) return
      let active = true
      void loader().then((mod) => {
        cached = mod.default
        if (active) setComp(() => mod.default)
      })
      return () => {
        active = false
      }
    }, [Comp])
    return Comp ? (
      <Comp {...props} />
    ) : (
      <div
        role="status"
        aria-live="polite"
        className="h-full flex items-center justify-center bg-canvas-primary text-ink-muted font-mono text-xs"
      >
        {loadingLabel}
      </div>
    )
  }
}

const DiagramWorkbenchView = createLazyWorkbench(
  () =>
    import('@renderer/workbenches/diagrams/DiagramWorkbenchView').then((m) => ({
      default: m.DiagramWorkbenchView
    })),
  'Loading Diagram Workbench…'
)
const CodeWorkbenchView = createLazyWorkbench(
  () =>
    import('@renderer/workbenches/code/CodeWorkbenchView').then((m) => ({
      default: m.CodeWorkbenchView
    })),
  'Loading Code Workbench…'
)
const DatabaseWorkbenchView = createLazyWorkbench(
  () =>
    import('@renderer/workbenches/database/DatabaseWorkbenchView').then((m) => ({
      default: m.DatabaseWorkbenchView
    })),
  'Loading Database Workbench…'
)
const MigrationStudioView = createLazyWorkbench(
  () =>
    import('@renderer/workbenches/migration/MigrationStudioView').then((m) => ({
      default: m.MigrationStudioView
    })),
  'Loading Migration Studio…'
)
const ApiWorkbenchView = createLazyWorkbench(
  () =>
    import('@renderer/workbenches/api/ApiWorkbenchView').then((m) => ({
      default: m.ApiWorkbenchView
    })),
  'Loading API Workbench…'
)
const QuickToolSurface = createLazyWorkbench(
  () =>
    import('@renderer/components/quick-tools/QuickToolSurface').then((m) => ({
      default: m.QuickToolSurface
    })),
  'Loading Quick Tool…'
)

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
        return <DiagramWorkbenchView sessionId={instanceId} />
      }
      if (targetId === 'code.workbench') {
        return <CodeWorkbenchView sessionId={instanceId} />
      }
      if (targetId === 'database.studio') {
        return <DatabaseWorkbenchView sessionId={instanceId} />
      }
      if (targetId === 'database.migration') {
        return <MigrationStudioView sessionId={instanceId} />
      }
      if (targetId === 'api.studio') {
        return <ApiWorkbenchView sessionId={instanceId} />
      }
      return (
        <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-ink-secondary">
          Workbench <span className="font-mono mx-1 text-ink-primary">{targetId}</span> is not mounted in this build.
        </div>
      )
    }

    return <QuickToolSurface toolId={targetId} instanceId={instanceId} tabUri={tabUri} />
  }

  return (
    <WorkbenchErrorBoundary
      workbenchName={label}
      tabUri={tabUri}
      onCloseTab={(uri) => closeTab(uri)}
    >
      {renderContent()}
    </WorkbenchErrorBoundary>
  )
}
