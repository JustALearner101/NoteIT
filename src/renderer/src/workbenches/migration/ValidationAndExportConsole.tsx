import React, { useId, useState } from 'react'
import { CheckCircle2, FileText, FolderOpen, FolderOutput, Play, XCircle } from 'lucide-react'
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

function formatReadinessLabel(verdict: string): string {
  return verdict
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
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
  const [exporting, setExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const exportInputId = useId()

  const handleBrowseExportDir = async (): Promise<void> => {
    setErrorMessage(null)
    try {
      const picked = await window.noteitAPI.migration.pickSources('folder')
      if (!picked.canceled && picked.paths.length > 0) {
        setExportDir(picked.paths[0])
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to open folder picker.')
    }
  }

  const handleExport = async (): Promise<void> => {
    if (!exportDir.trim() || exporting) return
    setErrorMessage(null)
    setStatusMessage(null)
    setExporting(true)
    try {
      const res = await onExportBundle(exportDir.trim())
      setStatusMessage(`Exported ${res.filesWritten.length} deliverable files to ${exportDir.trim()}.`)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Validation and export console"
      className="h-full overflow-y-auto p-4 space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      {/* Primary Validation & Export Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={validating}
          onClick={() => void onValidatePglite()}
          className="inline-flex items-center gap-1.5 h-7 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Play aria-hidden="true" className="w-3.5 h-3.5" />
          {validating ? 'Validating…' : 'Run Local Validation'}
        </button>

        <button
          type="button"
          onClick={async () => {
            setErrorMessage(null)
            try {
              await onEmbedAssessmentToNote()
              setStatusMessage('Embedded Migration Assessment Report into active Note.')
            } catch (err) {
              setErrorMessage(
                err instanceof Error ? err.message : 'Unable to embed assessment report.'
              )
            }
          }}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary hover:bg-surface-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <FileText aria-hidden="true" className="w-3.5 h-3.5 text-ink-secondary" />
          Embed Assessment in Note
        </button>

        <div className="flex items-center gap-1.5 ml-auto">
          <label htmlFor={exportInputId} className="sr-only">
            Export bundle folder path
          </label>
          <input
            id={exportInputId}
            type="text"
            value={exportDir}
            onChange={(e) => setExportDir(e.target.value)}
            placeholder="Select export folder…"
            className="h-7 w-56 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[11.5px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          />
          <button
            type="button"
            aria-label="Browse export folder"
            onClick={() => void handleBrowseExportDir()}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary hover:bg-surface-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <FolderOpen aria-hidden="true" className="w-3.5 h-3.5 text-ink-secondary" />
            Browse…
          </button>
          <button
            type="button"
            disabled={!exportDir.trim() || exporting}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <FolderOutput aria-hidden="true" className="w-3.5 h-3.5 text-ink-secondary" />
            {exporting ? 'Exporting…' : 'Export Bundle'}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[5px] border text-[12px]"
          style={{
            backgroundColor: 'var(--pill-teal-bg)',
            borderColor: 'var(--pill-teal-border)',
            color: 'var(--pill-teal-text)'
          }}
        >
          <CheckCircle2 aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div
          role="alert"
          className="px-2.5 py-1.5 rounded-[5px] border text-[12px]"
          style={{
            backgroundColor: 'var(--pill-red-bg)',
            borderColor: 'var(--pill-red-border)',
            color: 'var(--pill-red-text)'
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* Readiness Summary */}
      {assessment && (
        <div className="flex flex-wrap items-center gap-4 p-3 rounded-[6px] border border-border-subtle bg-surface-elevated text-[12px]">
          <div className="flex items-center gap-2">
            <span className="text-ink-muted">Readiness:</span>
            <strong className="font-medium text-ink-primary">
              {formatReadinessLabel(assessment.readinessVerdict)}
            </strong>
          </div>
          <span className="text-ink-secondary tabular-nums">
            Objects: <strong className="font-medium text-ink-primary">{assessment.totalSourceObjects}</strong>
          </span>
          <span className="text-ink-secondary tabular-nums">
            Pending Reviews:{' '}
            <strong className="font-medium text-ink-primary">
              {assessment.unacknowledgedSemanticWarnings}
            </strong>
          </span>
        </div>
      )}

      {/* Validation Results or Empty State */}
      {!validation ? (
        <div className="p-5 rounded-[6px] border border-border-subtle bg-surface-elevated/60 text-center space-y-1">
          <p className="text-[12.5px] font-medium text-ink-primary">No validation run yet</p>
          <p className="text-[12px] text-ink-secondary">
            Click <strong className="font-medium text-ink-primary">Run Local Validation</strong> to
            compile converted PostgreSQL objects in an isolated local instance and check execution
            order.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-[12px] font-mono tabular-nums text-ink-secondary">
            Validation Result: {validation.passedObjects} passed, {validation.failedObjects} failed
            ({validation.targetCatalogSummary.tables} tables,{' '}
            {validation.targetCatalogSummary.views} views,{' '}
            {validation.targetCatalogSummary.routines} routines)
          </div>
          <div className="space-y-1">
            {validation.objectResults.map((r) => (
              <div
                key={r.objectId}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-[5px] border border-border-subtle bg-surface-elevated text-[12px]"
              >
                <span className="inline-flex items-center gap-1.5 font-mono text-ink-primary min-w-0 truncate">
                  {r.ok ? (
                    <CheckCircle2
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--accent-emerald)' }}
                    />
                  ) : (
                    <XCircle
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--marker-red)' }}
                    />
                  )}
                  <span className="truncate">{r.objectName}</span>
                  <span className="text-[10.5px] uppercase text-ink-muted shrink-0">({r.kind})</span>
                </span>
                <span
                  className="text-[11px] font-mono shrink-0"
                  style={{ color: r.ok ? 'var(--pill-teal-text)' : 'var(--pill-red-text)' }}
                >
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
