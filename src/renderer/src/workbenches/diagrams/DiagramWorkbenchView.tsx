import React from 'react'

export interface DiagramWorkbenchViewProps {
  sessionId: string
}

export const DiagramWorkbenchView: React.FC<DiagramWorkbenchViewProps> = ({ sessionId }) => {
  return (
    <div className="h-full flex items-center justify-center text-xs text-ink-muted">
      Diagram Workbench ({sessionId})
    </div>
  )
}
