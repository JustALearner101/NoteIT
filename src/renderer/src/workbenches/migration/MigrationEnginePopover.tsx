import React, { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { MigrationEngineId, MigrationEngineStatus } from '@shared/migration-studio/types'

export interface MigrationEnginePopoverProps {
  engines: MigrationEngineStatus[]
  selectedEngine: MigrationEngineId
  onSelectEngine: (engineId: MigrationEngineId) => void
}

interface EnginePresentation {
  id: MigrationEngineId
  label: string
  description: string
}

const ENGINE_CATALOG: EnginePresentation[] = [
  {
    id: 'builtin-ts',
    label: 'Local Transpiler',
    description: 'Offline converter with custom rule support.'
  },
  {
    id: 'ora2pg',
    label: 'Ora2Pg CLI',
    description: 'External CLI for large Oracle schemas and packages.'
  },
  {
    id: 'transqlate',
    label: 'TransQLate CLI',
    description: 'External SQL dialect translator.'
  },
  {
    id: 'sqlglot',
    label: 'SQLGlot CLI',
    description: 'External AST-based SQL transpiler.'
  }
]

export const MigrationEnginePopover: React.FC<MigrationEnginePopoverProps> = ({
  engines,
  selectedEngine,
  onSelectEngine
}) => {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listboxId = useId()

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const statusById = new Map(engines.map((e) => [e.id, e]))
  const currentMeta =
    ENGINE_CATALOG.find((e) => e.id === selectedEngine) ?? ENGINE_CATALOG[0]
  const currentStatus = statusById.get(selectedEngine)
  const isCurrentReady = selectedEngine === 'builtin-ts' || Boolean(currentStatus?.available)

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={`Conversion engine: ${currentMeta.label}`}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary hover:bg-surface-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{
            backgroundColor: isCurrentReady ? 'var(--accent-emerald)' : 'var(--text-muted)'
          }}
        />
        <span className="font-medium truncate max-w-[140px]">{currentMeta.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 text-ink-secondary shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Select conversion engine"
          className="absolute right-0 top-full mt-1.5 z-50 w-72 rounded-[6px] border border-border-hairline bg-surface-elevated shadow-lg p-1 space-y-0.5"
        >
          <div className="px-2 py-1 text-[10.5px] font-medium uppercase tracking-wider text-ink-muted">
            Conversion Engine
          </div>
          {ENGINE_CATALOG.map((item) => {
            const status = statusById.get(item.id)
            const available = item.id === 'builtin-ts' || Boolean(status?.available)
            const selected = item.id === selectedEngine
            const statusText =
              item.id === 'builtin-ts' ? 'Ready' : available ? 'Detected' : 'Optional'

            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onSelectEngine(item.id)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
                className={`w-full flex items-start justify-between gap-2 px-2 py-1.5 rounded-[4px] text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                  selected
                    ? 'bg-surface-hover text-ink-primary'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-medium text-ink-primary">{item.label}</span>
                    <span
                      className="px-1.5 py-px rounded-[3px] text-[10px] font-mono border"
                      style={
                        available
                          ? {
                              backgroundColor: 'var(--pill-teal-bg)',
                              color: 'var(--pill-teal-text)',
                              borderColor: 'var(--pill-teal-border)'
                            }
                          : {
                              backgroundColor: 'var(--pill-slate-bg)',
                              color: 'var(--pill-slate-text)',
                              borderColor: 'var(--pill-slate-border)'
                            }
                      }
                    >
                      {statusText}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-snug">{item.description}</p>
                </div>
                {selected && (
                  <Check aria-hidden="true" className="w-3.5 h-3.5 text-ink-primary shrink-0 mt-0.5" />
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
