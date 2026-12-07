import React, { useEffect, useId, useState } from 'react'
import {
  AlertCircle,
  Database,
  FileCode2,
  FolderOpen,
  Upload,
  X
} from 'lucide-react'
import type { WorkbenchDatabaseConnection } from '@shared/db-workbench/types'

export interface SourceIntakePanelProps {
  variant: 'canvas' | 'modal'
  busy: boolean
  error: string | null
  onImportPaths: (paths: string[]) => Promise<void>
  onExtractFromConnection: (connectionId: string, schema?: string) => Promise<void>
  onClose?: () => void
}

type IntakeMode = 'files' | 'connection'

export const SourceIntakePanel: React.FC<SourceIntakePanelProps> = ({
  variant,
  busy,
  error,
  onImportPaths,
  onExtractFromConnection,
  onClose
}) => {
  const [mode, setMode] = useState<IntakeMode>('files')
  const [manualPaths, setManualPaths] = useState('')
  const [showManualInput, setShowManualInput] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const [connections, setConnections] = useState<WorkbenchDatabaseConnection[]>([])
  const [loadingConnections, setLoadingConnections] = useState(false)
  const [selectedConnectionId, setSelectedConnectionId] = useState('')
  const [schemaFilter, setSchemaFilter] = useState('')

  const manualInputId = useId()
  const connectionSelectId = useId()
  const schemaInputId = useId()

  useEffect(() => {
    if (variant !== 'modal' || !onClose) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [variant, onClose])

  useEffect(() => {
    if (mode !== 'connection') return
    let active = true
    setLoadingConnections(true)
    void window.noteitAPI.database
      .listConnections()
      .then((list) => {
        if (!active) return
        const sorted = [...list].sort((a, b) => {
          const aOracle = a.engine === 'oracle' ? 0 : 1
          const bOracle = b.engine === 'oracle' ? 0 : 1
          return aOracle - bOracle || a.name.localeCompare(b.name)
        })
        setConnections(sorted)
        if (sorted.length > 0 && !selectedConnectionId) {
          setSelectedConnectionId(sorted[0].id)
        }
      })
      .catch(() => {
        if (active) setConnections([])
      })
      .finally(() => {
        if (active) setLoadingConnections(false)
      })
    return () => {
      active = false
    }
  }, [mode, selectedConnectionId])

  const handleBrowse = async (pickMode: 'files' | 'folder'): Promise<void> => {
    setLocalError(null)
    try {
      const picked = await window.noteitAPI.migration.pickSources(pickMode)
      if (!picked.canceled && picked.paths.length > 0) {
        await onImportPaths(picked.paths)
        if (variant === 'modal') onClose?.()
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to open file picker.')
    }
  }

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault()
    setIsDragging(false)
    setLocalError(null)
    const droppedPaths = Array.from(event.dataTransfer.files)
      .map((file) => (file as File & { path?: string }).path ?? '')
      .filter(Boolean)

    if (droppedPaths.length === 0) {
      setLocalError('Could not read file paths from the drop event. Use Browse Files or enter a path.')
      return
    }
    await onImportPaths(droppedPaths)
    if (variant === 'modal') onClose?.()
  }

  const handleManualSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    setLocalError(null)
    const paths = manualPaths
      .split(/[;\n]+/)
      .map((p) => p.trim())
      .filter(Boolean)
    if (paths.length === 0) return
    await onImportPaths(paths)
    setManualPaths('')
    if (variant === 'modal') onClose?.()
  }

  const handleConnectionSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    setLocalError(null)
    if (!selectedConnectionId) return
    await onExtractFromConnection(selectedConnectionId, schemaFilter.trim() || undefined)
    if (variant === 'modal') onClose?.()
  }

  const activeError = localError ?? error

  const content = (
    <div
      className={`w-full ${
        variant === 'canvas'
          ? 'max-w-[640px] rounded-[8px] border border-border-hairline bg-surface-elevated'
          : 'max-w-[560px] rounded-[8px] border border-border-hairline bg-surface-elevated shadow-xl'
      } overflow-hidden`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border-subtle">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] border border-border-hairline bg-surface-recessed text-ink-muted">
              MIG-01
            </span>
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Source Intake
            </span>
          </div>
          <h2 className="text-[15px] font-semibold text-ink-primary tracking-tight">
            Import Oracle SQL &amp; PL/SQL sources
          </h2>
          <p className="text-[12.5px] text-ink-secondary leading-relaxed">
            Load <code className="font-mono text-[11.5px] text-ink-primary">.sql</code>,{' '}
            <code className="font-mono text-[11.5px] text-ink-primary">.pks</code>, or{' '}
            <code className="font-mono text-[11.5px] text-ink-primary">.pkb</code> files to inspect
            objects, review diffs, and validate PostgreSQL output locally.
          </p>
        </div>

        {variant === 'modal' && onClose && (
          <button
            type="button"
            aria-label="Close import dialog"
            onClick={onClose}
            className="p-1 rounded-[4px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Source intake method"
        className="flex items-center gap-1 px-5 pt-3 border-b border-border-subtle bg-surface-recessed/50"
      >
        {(
          [
            { id: 'files', label: 'Files & Folder', icon: FileCode2 },
            { id: 'connection', label: 'Database Connection', icon: Database }
          ] as const
        ).map((tab) => {
          const Icon = tab.icon
          const selected = mode === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setMode(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium border-b-2 -mb-px transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                selected
                  ? 'border-[var(--accent-cobalt)] text-ink-primary'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Icon aria-hidden="true" className="w-3.5 h-3.5 text-ink-secondary" />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Body */}
      <div className="p-5 space-y-4">
        {activeError && (
          <div
            role="alert"
            className="flex items-start gap-2 px-3 py-2 rounded-[5px] border text-[12px]"
            style={{
              backgroundColor: 'var(--pill-red-bg)',
              borderColor: 'var(--pill-red-border)',
              color: 'var(--pill-red-text)'
            }}
          >
            <AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{activeError}</span>
          </div>
        )}

        {mode === 'files' ? (
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              className={`flex flex-col items-center justify-center gap-3 px-5 py-7 rounded-[6px] border border-dashed text-center transition-colors duration-150 ${
                isDragging
                  ? 'border-[var(--accent-cobalt)] bg-[var(--pill-cobalt-bg)]'
                  : 'border-border-strong bg-surface-recessed/60'
              }`}
            >
              <div className="w-9 h-9 rounded-[6px] border border-border-hairline bg-surface-elevated flex items-center justify-center">
                <Upload aria-hidden="true" className="w-4 h-4 text-ink-secondary" />
              </div>

              <div className="space-y-1">
                <p className="text-[13px] font-medium text-ink-primary">
                  {busy ? 'Importing Oracle sources…' : 'Drop SQL files or folders here'}
                </p>
                <p className="text-[11.5px] text-ink-muted">
                  Supports tables, views, sequences, triggers, and PL/SQL package specs/bodies.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBrowse('files')}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <FileCode2 aria-hidden="true" className="w-3.5 h-3.5" />
                  Browse Files…
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBrowse('folder')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <FolderOpen aria-hidden="true" className="w-3.5 h-3.5 text-ink-secondary" />
                  Browse Folder…
                </button>
              </div>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowManualInput((prev) => !prev)}
                className="text-[11.5px] text-ink-secondary hover:text-ink-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] rounded-[3px]"
              >
                {showManualInput ? 'Hide manual path input' : 'Or enter file or folder path manually'}
              </button>

              {showManualInput && (
                <form onSubmit={(e) => void handleManualSubmit(e)} className="mt-2.5 flex items-center gap-2">
                  <label htmlFor={manualInputId} className="sr-only">
                    Oracle source file or folder path
                  </label>
                  <input
                    id={manualInputId}
                    type="text"
                    value={manualPaths}
                    onChange={(e) => setManualPaths(e.target.value)}
                    placeholder="C:\schemas\hr\packages.pkb (separate multiple with ;)"
                    className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !manualPaths.trim()}
                    className="h-8 px-3 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] font-medium text-ink-primary hover:bg-surface-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    Import
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleConnectionSubmit(e)} className="space-y-3">
            {loadingConnections ? (
              <div className="py-6 text-center text-[12px] text-ink-secondary">
                Loading saved database connections…
              </div>
            ) : connections.length === 0 ? (
              <div className="p-4 rounded-[6px] border border-border-subtle bg-surface-recessed/60 space-y-1.5">
                <p className="text-[12.5px] font-medium text-ink-primary">
                  No saved database connections found
                </p>
                <p className="text-[12px] text-ink-secondary leading-relaxed">
                  Add an Oracle connection in the Database workbench first, then return here to
                  extract schema objects directly.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <label htmlFor={connectionSelectId} className="block text-[11.5px] font-medium text-ink-secondary">
                    Source Connection
                  </label>
                  <select
                    id={connectionSelectId}
                    value={selectedConnectionId}
                    onChange={(e) => setSelectedConnectionId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    {connections.map((conn) => (
                      <option key={conn.id} value={conn.id}>
                        {conn.name} ({conn.engine.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor={schemaInputId} className="block text-[11.5px] font-medium text-ink-secondary">
                    Schema Filter <span className="text-ink-muted font-normal">(optional)</span>
                  </label>
                  <input
                    id={schemaInputId}
                    type="text"
                    value={schemaFilter}
                    onChange={(e) => setSchemaFilter(e.target.value)}
                    placeholder="e.g. HR"
                    className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  />
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || !selectedConnectionId}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <Database aria-hidden="true" className="w-3.5 h-3.5" />
                    {busy ? 'Extracting…' : 'Extract Schema Objects'}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  )

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose?.()
        }}
      >
        <div role="dialog" aria-modal="true" aria-label="Import Oracle SQL sources" className="w-full max-w-[560px]">
          {content}
        </div>
      </div>
    )
  }

  return (
    <div className="h-full w-full overflow-y-auto flex items-center justify-center p-6 bg-canvas-primary">
      {content}
    </div>
  )
}
