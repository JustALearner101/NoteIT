import React from 'react'
import { AlertTriangle, RotateCcw, X } from 'lucide-react'
import { Button } from '@renderer/components/ui'

interface WorkbenchErrorBoundaryProps {
  workbenchName: string
  tabUri: string
  onCloseTab?: (tabUri: string) => void
  children: React.ReactNode
}

interface WorkbenchErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

export class WorkbenchErrorBoundary extends React.Component<
  WorkbenchErrorBoundaryProps,
  WorkbenchErrorBoundaryState
> {
  constructor(props: WorkbenchErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error: unknown): WorkbenchErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error)
    }
  }

  override componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error(`[WorkbenchErrorBoundary:${this.props.workbenchName}]`, error, info)
  }

  override render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div
        role="alert"
        className="h-full w-full flex items-center justify-center p-6 bg-surface-canvas"
      >
        <div className="max-w-md w-full rounded-[10px] border border-border-hairline bg-surface-elevated p-5 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle
              size={18}
              className="text-accent-amber shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-ink-primary">
                {this.props.workbenchName} encountered an error
              </h2>
              <p className="mt-1 text-[12px] text-ink-secondary">
                Other tabs and notes remain unaffected. Reset this session to recover.
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <pre className="max-h-28 overflow-auto rounded-[6px] border border-border-hairline bg-surface-chrome p-2.5 font-mono text-[11px] text-ink-muted whitespace-pre-wrap">
              {this.state.errorMessage}
            </pre>
          )}

          <div className="flex items-center justify-end gap-2">
            {this.props.onCloseTab && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => this.props.onCloseTab?.(this.props.tabUri)}
              >
                <X size={13} aria-hidden="true" />
                <span>Close Tab</span>
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Reset Session</span>
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
