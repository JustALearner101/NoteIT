import React, { useState } from 'react'
import { CheckCircle2, FileText, FolderOutput, Play, XCircle } from 'lucide-react'
import type {
  MigrationAssessmentReport,
  MigrationValidationReport
} from '@shared/migration-studio/topological-order-and-report'

export interface ValidationAndExportConsoleProps {
  validation: MigrationValidationReport | null
  assessment: MigrationAssessmentReport | null
  validating: boolean
  onValidatePglite: () => Promise<void>
  onEmbedAssessmentToNote: () => Promise<void>
  onExportBundle: (targetDir: string) => Promise<{ filesWritten: string[] }>
}

export const ValidationAndExportConsole: React.FC<ValidationAndExportConsoleProps> = ({
  validation,
  assessment,
  validating,
  onValidatePglite,
  onEmbedAssessmentToNote,
  onExportBundle
}) => {
  const [exportDir, setExportDir] = useState('')
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleExport = async (): Promise<void> => {
    if (!exportDir.trim()) return
    setErrorMessage(null)
    try {
      const res = await onExportBundle(exportDir.trim())
      setStatusMessage(`Exported ${res.filesWritten.length} deliverable files to ${exportDir.trim()}.`)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed')
    }
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Validation and export console"
      className="h-full overflow-y-auto p-3 space-y-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={validating}
          onClick={() => void onValidatePglite()}
          className="inline-flex items-center gap-1.5 h-7 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          <Play className="w-3.5 h-3.5" />
          {validating ? 'Validating…' : 'Validate in Local PGlite'}
        </button>

        <button
          type="button"
          onClick={async () => {
            await onEmbedAssessmentToNote()
            setStatusMessage('Embedded Migration Assessment Report into active Note.')
          }}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          <FileText className="w-3.5 h-3.5 text-ink-secondary" />
          Embed Assessment in Active Note
        </button>

        <div className="flex items-center gap-1.5 ml-auto">
          <input
            type="text"
            aria-label="Export bundle folder path"
            value={exportDir}
            onChange={(e) => setExportDir(e.target.value)}
            placeholder="Export folder path (e.g. C:\exports\hr-mig)"
            className="h-7 w-64 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[11.5px] text-ink-primary"
          />
          <button
            type="button"
            disabled={!exportDir.trim()}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40"
          >
            <FolderOutput className="w-3.5 h-3.5 text-ink-secondary" />
            Export Migration Bundle
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary">
          <CheckCircle2 className="w-3.5 h-3.5 text-accent-emerald shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}
      {errorMessage && <div className="text-[12px] text-red-500">{errorMessage}</div>}

      {assessment && (
        <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-[6px] border border-border-subtle bg-surface-elevated text-[12px]">
          <span>
            Readiness Verdict:{' '}
            <strong className="font-medium text-ink-primary">
              {assessment.readinessVerdict
                .split('_')
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ')}
            </strong>{' '}
            <span className="font-mono text-[11px] text-ink-muted">
              ({assessment.readinessVerdict})
            </span>
          </span>
          <span className="text-ink-secondary tabular-nums">
            Objects: {assessment.totalSourceObjects}
          </span>
          <span className="text-ink-secondary tabular-nums">
            Unacknowledged Semantic Warnings: {assessment.unacknowledgedSemanticWarnings}
          </span>
        </div>
      )}

      {validation && (
        <div className="space-y-2">
          <div className="text-[12px] font-mono tabular-nums text-ink-secondary">
            PGlite Validation: {validation.passedObjects} passed, {validation.failedObjects} failed
            (Target catalog: {validation.targetCatalogSummary.tables} tables,{' '}
            {validation.targetCatalogSummary.views} views,{' '}
            {validation.targetCatalogSummary.routines} routines)
          </div>
          <div className="space-y-1">
            {validation.objectResults.map((r) => (
              <div
                key={r.objectId}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-[5px] border border-border-subtle bg-surface-elevated text-[12px]"
              >
                <span className="inline-flex items-center gap-1.5 font-mono text-ink-primary">
                  {r.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-500" />
                  )}
                  {r.objectName} ({r.kind})
                </span>
                <span className="text-[11px] text-ink-secondary font-mono">
                  {r.ok ? 'Compiled OK' : r.errorMessage}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
