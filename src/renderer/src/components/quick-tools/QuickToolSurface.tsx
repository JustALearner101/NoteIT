import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  Play,
  RotateCcw,
  Save,
  Trash2
} from 'lucide-react'
import {
  AUTO_RUN_MAX_BYTES,
  getCompatiblePipeTargets,
  getDefaultToolOptions,
  getQuickToolDefinition,
  type QuickToolRunResult
} from '@shared/quick-tools'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'

export interface QuickToolSurfaceProps {
  toolId: string
  instanceId?: string
  tabUri?: string
  initialInput?: string
  compact?: boolean
  onOpenInTab?: () => void
}

function getExtensionForContentType(contentType: string): string {
  if (contentType.includes('json')) return 'json'
  if (contentType.includes('yaml')) return 'yaml'
  if (contentType.includes('xml') && !contentType.includes('svg')) return 'xml'
  if (contentType.includes('svg')) return 'svg'
  if (contentType.includes('csv')) return 'csv'
  if (contentType.includes('sql')) return 'sql'
  return 'txt'
}

export const QuickToolSurface: React.FC<QuickToolSurfaceProps> = ({
  toolId,
  initialInput,
  compact = false,
  onOpenInTab
}) => {
  const baseId = useId()
  const tool = useMemo(() => getQuickToolDefinition(toolId), [toolId])
  const quickTools = useWorkbenchStore((s) => s.quickTools)
  const pinnedToolIds = useWorkbenchStore((s) => s.pinnedToolIds)
  const togglePinTool = useWorkbenchStore((s) => s.togglePinTool)
  const recordRecentTool = useWorkbenchStore((s) => s.recordRecentTool)
  const openToolDrawer = useWorkbenchStore((s) => s.openToolDrawer)

  const [inputText, setInputText] = useState<string>(() =>
    initialInput !== undefined && initialInput !== '' ? initialInput : (tool?.sampleInput ?? '')
  )
  const [options, setOptions] = useState<Record<string, unknown>>(() =>
    tool ? getDefaultToolOptions(tool.options) : {}
  )
  const [result, setResult] = useState<QuickToolRunResult | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [copied, setCopied] = useState(false)
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null)
  const [pipeOpen, setPipeOpen] = useState(false)
  const pipeMenuRef = useRef<HTMLDivElement>(null)
  const runCounterRef = useRef(0)

  // Reset state when toolId or incoming piped input changes
  useEffect(() => {
    if (!tool) return
    recordRecentTool(tool.manifest.id)
    setOptions(getDefaultToolOptions(tool.options))
    if (initialInput !== undefined && initialInput !== '') {
      setInputText(initialInput)
    } else {
      setInputText(tool.sampleInput)
    }
    setResult(null)
    setPipeOpen(false)
  }, [tool, initialInput, recordRecentTool])

  const inputBytes = useMemo(() => new TextEncoder().encode(inputText).length, [inputText])
  const isLargeInput = inputBytes > AUTO_RUN_MAX_BYTES

  const executeTool = useCallback(async () => {
    if (!tool) return
    const runId = ++runCounterRef.current
    setIsRunning(true)
    try {
      const res = await tool.run(inputText, options)
      if (runId === runCounterRef.current) {
        setResult(res)
      }
    } catch (err) {
      if (runId === runCounterRef.current) {
        setResult({
          ok: false,
          outputText: '',
          outputContentType: tool.manifest.outputContentTypes[0] ?? 'text/plain',
          error: { message: err instanceof Error ? err.message : 'Execution failed' }
        })
      }
    } finally {
      if (runId === runCounterRef.current) {
        setIsRunning(false)
      }
    }
  }, [tool, inputText, options])

  // Auto-run when payload is <= 256 KB
  useEffect(() => {
    if (!tool || isLargeInput) return
    const timer = window.setTimeout(() => {
      void executeTool()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [tool, isLargeInput, executeTool])

  // Close pipe dropdown on Escape or outside click
  useEffect(() => {
    if (!pipeOpen) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPipeOpen(false)
    }
    const handleClick = (e: MouseEvent) => {
      if (pipeMenuRef.current && !pipeMenuRef.current.contains(e.target as Node)) {
        setPipeOpen(false)
      }
    }
    document.addEventListener('keydown', handleKey)
    document.addEventListener('mousedown', handleClick)
    return () => {
      document.removeEventListener('keydown', handleKey)
      document.removeEventListener('mousedown', handleClick)
    }
  }, [pipeOpen])

  const compatibleTargets = useMemo(() => {
    if (!tool) return []
    return getCompatiblePipeTargets(tool.manifest, quickTools, result?.outputContentType)
  }, [tool, quickTools, result?.outputContentType])

  if (!tool) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-[13px] text-ink-secondary">
        Quick Tool <span className="font-mono mx-1 text-ink-primary">{toolId}</span> was not found.
      </div>
    )
  }

  const isPinned = pinnedToolIds.includes(tool.manifest.id)
  const verificationStatus = result?.structuredMeta?.verificationStatus as string | undefined
  const contrastRatio = result?.structuredMeta?.contrastRatio as number | undefined

  const handleCopyOutput = async () => {
    if (!result?.outputText) return
    await navigator.clipboard.writeText(result.outputText)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const handleDownloadOutput = () => {
    if (!result?.outputText) return
    const ext = getExtensionForContentType(result.outputContentType)
    const blob = new Blob([result.outputText], { type: result.outputContentType || 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${tool.manifest.code.toLowerCase()}-output.${ext}`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleSaveArtifact = async () => {
    if (!result?.outputText || !window.noteitAPI?.workbench?.saveArtifact) return
    try {
      await window.noteitAPI.workbench.saveArtifact({
        workbenchId: 'quick-tools',
        type: tool.manifest.producesArtifactType ?? 'code.source',
        name: `${tool.manifest.name} Output`,
        content: result.outputText,
        contentType: result.outputContentType,
        metadata: result.structuredMeta ?? {}
      })
      setSavedFeedback('Saved to Artifacts')
      window.setTimeout(() => setSavedFeedback(null), 2000)
    } catch {
      setSavedFeedback('Save failed')
      window.setTimeout(() => setSavedFeedback(null), 2000)
    }
  }

  return (
    <div
      className="h-full flex flex-col bg-canvas-primary text-ink-primary overflow-hidden"
      data-testid={`quick-tool-surface-${tool.manifest.id}`}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded-[4px] text-[10px] font-mono font-medium tracking-wider bg-canvas-primary border border-border-subtle text-ink-secondary shrink-0">
            {tool.manifest.code}
          </span>
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-medium text-ink-primary truncate">
              {tool.manifest.name}
            </h2>
            {!compact && (
              <p className="text-[11.5px] text-ink-secondary truncate">
                {tool.manifest.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => togglePinTool(tool.manifest.id)}
            aria-pressed={isPinned}
            aria-label={isPinned ? 'Unpin quick tool' : 'Pin quick tool'}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--cta-bg)]"
          >
            <Bookmark size={12} aria-hidden="true" className={isPinned ? 'fill-current' : ''} />
            <span>{isPinned ? 'Pinned' : 'Pin'}</span>
          </button>

          <button
            type="button"
            onClick={() => setInputText(tool.sampleInput)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--cta-bg)]"
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Sample</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setInputText('')
              setResult(null)
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--cta-bg)]"
          >
            <Trash2 size={12} aria-hidden="true" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={() => void executeTool()}
            disabled={isRunning}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--cta-bg)]"
            style={{
              backgroundColor: 'var(--cta-bg)',
              color: 'var(--cta-fg)'
            }}
          >
            <Play size={12} aria-hidden="true" />
            <span>{isRunning ? 'Running…' : 'Run'}</span>
          </button>

          {compact && onOpenInTab && (
            <button
              type="button"
              onClick={onOpenInTab}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--cta-bg)]"
            >
              <ExternalLink size={12} aria-hidden="true" />
              <span>Open in Tab</span>
            </button>
          )}
        </div>
      </div>

      {/* Options Strip */}
      {tool.options.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-border-subtle bg-canvas-primary">
          {tool.options.map((field) => {
            const fieldId = `${baseId}-${field.key}`
            const value = options[field.key] ?? field.defaultValue
            if (field.type === 'boolean') {
              return (
                <label
                  key={field.key}
                  htmlFor={fieldId}
                  className="inline-flex items-center gap-1.5 text-[12px] text-ink-secondary select-none"
                >
                  <input
                    id={fieldId}
                    type="checkbox"
                    checked={Boolean(value)}
                    onChange={(e) => setOptions((prev) => ({ ...prev, [field.key]: e.target.checked }))}
                    className="rounded border-border-subtle focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                  />
                  <span>{field.label}</span>
                </label>
              )
            }
            if (field.type === 'select') {
              return (
                <div key={field.key} className="inline-flex items-center gap-1.5">
                  <label htmlFor={fieldId} className="text-[11.5px] text-ink-secondary">
                    {field.label}
                  </label>
                  <select
                    id={fieldId}
                    value={String(value)}
                    onChange={(e) => setOptions((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="px-2 py-1 rounded-[5px] text-[12px] bg-surface-elevated border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                  >
                    {field.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )
            }
            if (field.type === 'number') {
              return (
                <div key={field.key} className="inline-flex items-center gap-1.5">
                  <label htmlFor={fieldId} className="text-[11.5px] text-ink-secondary">
                    {field.label}
                  </label>
                  <input
                    id={fieldId}
                    type="number"
                    min={field.min}
                    max={field.max}
                    value={Number(value)}
                    onChange={(e) =>
                      setOptions((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                    }
                    className="w-20 px-2 py-1 rounded-[5px] text-[12px] font-mono bg-surface-elevated border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                  />
                </div>
              )
            }
            return (
              <div key={field.key} className="inline-flex items-center gap-1.5 flex-1 min-w-[180px]">
                <label htmlFor={fieldId} className="text-[11.5px] text-ink-secondary shrink-0">
                  {field.label}
                </label>
                <input
                  id={fieldId}
                  type={field.type === 'text' && field.secret ? 'password' : 'text'}
                  value={String(value ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) => setOptions((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  className="w-full px-2 py-1 rounded-[5px] text-[12px] font-mono bg-surface-elevated border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                />
              </div>
            )
          })}
        </div>
      )}

      {/* Large-input guard banner (>256 KB) */}
      {isLargeInput && (
        <div
          role="status"
          className="px-4 py-1.5 text-[11.5px] border-b border-border-subtle bg-surface-elevated text-ink-secondary"
        >
          Input exceeds 256 KB ({Math.round(inputBytes / 1024)} KB). Auto-run is paused; click Run to transform.
        </div>
      )}

      {/* Split Input / Output Workspace */}
      <div
        className={`flex-1 min-h-0 grid ${compact ? 'grid-cols-1 grid-rows-2' : 'grid-cols-1 lg:grid-cols-2'} divide-y ${compact ? '' : 'lg:divide-y-0 lg:divide-x'} divide-border-subtle`}
      >
        {/* Input Pane */}
        <div className="flex flex-col min-h-0">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle bg-surface-elevated/50">
            <label
              htmlFor={`${baseId}-input`}
              className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary"
            >
              Input
            </label>
            <span className="text-[11px] font-mono text-ink-muted">
              {inputBytes} B
            </span>
          </div>
          <textarea
            id={`${baseId}-input`}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            spellCheck={false}
            placeholder="Paste or type input here…"
            className="flex-1 w-full p-3 resize-none bg-canvas-primary text-ink-primary font-mono text-[12.5px] leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--cta-bg)]"
          />
        </div>

        {/* Output Pane */}
        <div className="flex flex-col min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated/50">
            <div className="flex items-center gap-2">
              <label
                htmlFor={`${baseId}-output`}
                className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary"
              >
                Output
              </label>
              {verificationStatus && (
                <span
                  data-testid="jwt-verification-status"
                  className="px-1.5 py-0.5 rounded text-[10.5px] font-mono border border-border-subtle bg-canvas-primary text-ink-primary"
                >
                  {verificationStatus}
                </span>
              )}
              {typeof contrastRatio === 'number' && (
                <span className="px-1.5 py-0.5 rounded text-[10.5px] font-mono border border-border-subtle bg-canvas-primary text-ink-primary">
                  {contrastRatio}:1
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!result?.outputText}
                onClick={() => void handleCopyOutput()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                disabled={!result?.outputText}
                onClick={handleDownloadOutput}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                <Download size={11} aria-hidden="true" />
                <span>Download</span>
              </button>

              <button
                type="button"
                disabled={!result?.outputText}
                onClick={() => void handleSaveArtifact()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                <Save size={11} aria-hidden="true" />
                <span>{savedFeedback ?? 'Save as Artifact'}</span>
              </button>

              <div className="relative" ref={pipeMenuRef}>
                <button
                  type="button"
                  disabled={!result?.outputText || compatibleTargets.length === 0}
                  aria-haspopup="menu"
                  aria-expanded={pipeOpen}
                  onClick={() => setPipeOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[11px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                >
                  <span>Pipe Output to Tool…</span>
                  <ArrowRight size={11} aria-hidden="true" />
                </button>
                {pipeOpen && (
                  <div
                    role="menu"
                    aria-label="Pipe output to compatible tool"
                    className="absolute right-0 mt-1 w-60 max-h-64 overflow-y-auto rounded-[6px] border border-border-subtle bg-surface-elevated shadow-lg z-30 py-1"
                  >
                    {compatibleTargets.map((target) => (
                      <button
                        key={target.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setPipeOpen(false)
                          openToolDrawer(target.id, result?.outputText ?? '')
                        }}
                        className="w-full text-left px-3 py-1.5 text-[12px] text-ink-primary hover:bg-canvas-primary flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--cta-bg)]"
                      >
                        <span className="truncate">{target.name}</span>
                        <span className="text-[10px] font-mono text-ink-muted shrink-0">
                          {target.code}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {result?.error && (
            <div
              role="alert"
              className="px-3 py-2 text-[12px] border-b border-border-subtle text-red-400 bg-red-500/10"
            >
              {result.error.message}
              {result.error.line !== undefined && (
                <span className="ml-2 font-mono text-[11px]">
                  (line {result.error.line}
                  {result.error.column !== undefined ? `, col ${result.error.column}` : ''})
                </span>
              )}
            </div>
          )}

          {result?.warnings && result.warnings.length > 0 && (
            <div className="px-3 py-1.5 text-[11.5px] border-b border-border-subtle text-amber-400 bg-amber-500/10">
              {result.warnings.join(' ')}
            </div>
          )}

          {result?.ok && result.outputContentType === 'image/svg+xml' ? (
            <div className="flex-1 overflow-auto p-4 flex flex-col items-center gap-3">
              <div
                className="p-3 bg-white rounded-[6px] border border-border-subtle max-w-[240px] w-full"
                dangerouslySetInnerHTML={{ __html: result.outputText }}
              />
              <textarea
                id={`${baseId}-output`}
                readOnly
                value={result.outputText}
                spellCheck={false}
                className="w-full flex-1 min-h-[100px] p-2 rounded border border-border-subtle bg-surface-elevated text-ink-secondary font-mono text-[11px] resize-none focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--cta-bg)]"
              />
            </div>
          ) : (
            <textarea
              id={`${baseId}-output`}
              readOnly
              value={result?.outputText ?? ''}
              spellCheck={false}
              placeholder="Output will appear here…"
              className="flex-1 w-full p-3 resize-none bg-canvas-primary text-ink-primary font-mono text-[12.5px] leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--cta-bg)]"
            />
          )}
        </div>
      </div>
    </div>
  )
}
