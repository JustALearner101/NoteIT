import React, { useEffect, useId, useState } from 'react'
import { Play, ShieldAlert, ShieldCheck, Square } from 'lucide-react'
import type { WorkbenchExecution, WorkbenchProject } from '@shared/types/workbench'

export type ScriptRuntimeId = 'node' | 'python' | 'pwsh' | 'bash'

interface DetectedRuntime {
  id: ScriptRuntimeId
  label: string
  available: boolean
  executable: string
  version: string | null
}

export interface ScriptRunnerConsoleProps {
  project: WorkbenchProject | null
  code: string
  onTrustProject?: (projectId: string) => Promise<void>
}

export const ScriptRunnerConsole: React.FC<ScriptRunnerConsoleProps> = ({
  project,
  code,
  onTrustProject
}) => {
  const baseId = useId()
  const [runtime, setRuntime] = useState<ScriptRuntimeId>('node')
  const [timeoutSeconds, setTimeoutSeconds] = useState(30)
  const [runtimes, setRuntimes] = useState<DetectedRuntime[]>([])
  const [preview, setPreview] = useState<{
    executable: string
    argsPreview: string[]
    cwd: string
  } | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [activeExecId, setActiveExecId] = useState<string | null>(null)
  const [history, setHistory] = useState<WorkbenchExecution[]>([])
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    void window.noteitAPI?.codeWorkbench?.detectRuntimes?.().then(setRuntimes)
    void window.noteitAPI?.workbench
      ?.listExecutions?.({ workbenchId: 'code.workbench', limit: 10 })
      .then(setHistory)
  }, [])

  useEffect(() => {
    void window.noteitAPI?.codeWorkbench
      ?.previewCommand?.({ runtime, cwd: project?.linkedFolderPath ?? undefined })
      .then((res) => setPreview(res))
  }, [runtime, project?.linkedFolderPath])

  const selectedRuntime = runtimes.find((r) => r.id === runtime)
  const isUntrusted = Boolean(project && !project.isTrusted)

  const handleRun = async (): Promise<void> => {
    if (!window.noteitAPI?.codeWorkbench?.runScratchScript) return
    setErrorMsg(null)
    setIsRunning(true)
    try {
      const exec = await window.noteitAPI.codeWorkbench.runScratchScript({
        projectId: project?.id ?? null,
        runtime,
        code,
        cwd: project?.linkedFolderPath ?? undefined,
        timeoutMs: Math.min(300_000, Math.max(1000, timeoutSeconds * 1000))
      })
      setActiveExecId(exec.id)
      setHistory((prev) => [exec, ...prev.filter((item) => item.id !== exec.id)].slice(0, 10))
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Script execution failed')
    } finally {
      setIsRunning(false)
      setActiveExecId(null)
    }
  }

  const handleCancel = async (): Promise<void> => {
    if (activeExecId && window.noteitAPI?.workbench?.cancelExecution) {
      await window.noteitAPI.workbench.cancelExecution(activeExecId)
    }
  }

  const latest = history[0]

  return (
    <div className="h-full flex flex-col bg-canvas-primary overflow-hidden" data-testid="wb-code-script-console">
      {/* Controls & Trust Bar */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
        <label htmlFor={`${baseId}-rt`} className="text-[11.5px] text-ink-secondary">
          Runtime
        </label>
        <select
          id={`${baseId}-rt`}
          value={runtime}
          onChange={(e) => setRuntime(e.target.value as ScriptRuntimeId)}
          className="px-2 py-1 rounded-[5px] text-[12px] bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
        >
          {(runtimes.length > 0
            ? runtimes
            : [
                { id: 'node', label: 'Node.js', available: true, executable: 'node', version: null },
                { id: 'python', label: 'Python', available: false, executable: 'python', version: null },
                { id: 'pwsh', label: 'PowerShell', available: false, executable: 'pwsh', version: null },
                { id: 'bash', label: 'Bash', available: false, executable: 'bash', version: null }
              ]
          ).map((rt) => (
            <option key={rt.id} value={rt.id}>
              {rt.label} {rt.available ? (rt.version ? `(${rt.version})` : '') : '(not found)'}
            </option>
          ))}
        </select>

        <label htmlFor={`${baseId}-timeout`} className="text-[11.5px] text-ink-secondary ml-1">
          Timeout (s)
        </label>
        <input
          id={`${baseId}-timeout`}
          type="number"
          min={1}
          max={300}
          value={timeoutSeconds}
          onChange={(e) => setTimeoutSeconds(Number(e.target.value) || 30)}
          className="w-16 px-2 py-1 rounded-[5px] text-[12px] font-mono bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
        />

        {isUntrusted ? (
          <div className="inline-flex items-center gap-1.5 text-[11.5px] text-amber-400">
            <ShieldAlert size={13} aria-hidden="true" />
            <span>Untrusted Project</span>
            {project && onTrustProject && (
              <button
                type="button"
                onClick={() => void onTrustProject(project.id)}
                className="px-2 py-0.5 rounded border border-border-subtle bg-canvas-primary text-ink-primary hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                Grant Project Trust
              </button>
            )}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
            <ShieldCheck size={12} aria-hidden="true" />
            <span>{project ? 'Trusted Project' : 'Isolated Scratchpad'}</span>
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          {isRunning && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            >
              <Square size={11} aria-hidden="true" />
              <span>Cancel</span>
            </button>
          )}
          <button
            type="button"
            disabled={isRunning || isUntrusted || (selectedRuntime && !selectedRuntime.available)}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
          >
            <Play size={11} aria-hidden="true" />
            <span>{isRunning ? 'Running…' : 'Run Script'}</span>
          </button>
        </div>
      </div>

      {/* Pre-Execution Command Preview */}
      {preview && (
        <div className="px-3 py-1 border-b border-border-subtle bg-canvas-primary text-[11px] font-mono text-ink-secondary truncate">
          cmd: {preview.executable} {preview.argsPreview.join(' ')} | cwd: {preview.cwd}
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="px-3 py-1.5 text-[12px] border-b border-border-subtle text-red-400 bg-red-500/10">
          {errorMsg}
        </div>
      )}

      {/* Output Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 font-mono text-[12px]" data-testid="wb-code-script-output">
        {!latest ? (
          <div className="text-ink-muted">Click Run Script to execute the active scratchpad locally.</div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[11px] text-ink-secondary">
              <span className="px-1.5 py-0.5 rounded border border-border-subtle bg-surface-elevated text-ink-primary">
                {latest.status}
              </span>
              {latest.exitCode !== null && <span>exit {latest.exitCode}</span>}
              {latest.durationMs !== null && <span>{latest.durationMs} ms</span>}
            </div>
            {latest.stdoutPreview && (
              <pre className="whitespace-pre-wrap text-ink-primary">{latest.stdoutPreview}</pre>
            )}
            {latest.stderrPreview && (
              <pre className="whitespace-pre-wrap text-red-400">{latest.stderrPreview}</pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
