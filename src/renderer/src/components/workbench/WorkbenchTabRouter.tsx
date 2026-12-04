import React from 'react'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { DiagramWorkbenchView } from '@renderer/workbenches/diagrams/DiagramWorkbenchView'
import { CodeWorkbenchView } from '@renderer/workbenches/code/CodeWorkbenchView'
import { DatabaseWorkbenchView } from '@renderer/workbenches/database/DatabaseWorkbenchView'
import { MigrationStudioView } from '@renderer/workbenches/migration/MigrationStudioView'
import { ApiWorkbenchView } from '@renderer/workbenches/api/ApiWorkbenchView'
import { QuickToolSurface } from '@renderer/components/quick-tools/QuickToolSurface'
import { WorkbenchErrorBoundary } from './WorkbenchErrorBoundary'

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
