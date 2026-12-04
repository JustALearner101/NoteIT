import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { spawn, type ChildProcess } from 'child_process'
import {
  getExecution,
  getProject,
  insertExecution,
  updateExecution
} from '../db/repository/workbench.repository'
import { saveArtifact } from './artifact.service'
import { redactSecrets } from './secret.service'
import type {
  ExecutionOperationType,
  ExecutionStatus,
  WorkbenchExecution
} from '@shared/types/workbench'

export const EXECUTION_PREVIEW_MAX_BYTES = 16 * 1024
const DEFAULT_TIMEOUT_MS = 60_000
const MAX_TIMEOUT_MS = 600_000
const SAFE_ENV_KEYS = [
  'PATH',
  'Path',
  'SystemRoot',
  'TEMP',
  'TMP',
  'HOME',
  'USERPROFILE',
  'LANG',
  'LC_ALL',
  'PATHEXT',
  'ComSpec'
]

export interface ExecuteProcessRequest {
  projectId?: string | null
  workbenchId: string
  operationType: ExecutionOperationType
  executable: string
  args: string[]
  cwd?: string
  envOverrides?: Record<string, string>
  stdinText?: string
  timeoutMs?: number
  requireTrustedProject?: boolean
  secretValuesToRedact?: string[]
  onChunk?: (stream: 'stdout' | 'stderr', redactedText: string) => void
}

interface ActiveProcessEntry {
  child: ChildProcess
  cancel: () => void
}

const activeExecutions = new Map<string, ActiveProcessEntry>()

function buildSanitizedEnv(overrides?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of SAFE_ENV_KEYS) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key]
    }
  }
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      env[k] = v
    }
  }
  return env
}

function scrubText(text: string, extraSecrets?: string[]): string {
  if (!text) return ''
  let out = redactSecrets(text)
  if (extraSecrets) {
    for (const secret of extraSecrets) {
      if (secret && secret.length >= 4 && out.includes(secret)) {
        out = out.split(secret).join('[REDACTED]')
      }
    }
  }
  return out
}

function killProcessTree(child: ChildProcess): void {
  try {
    child.kill()
  } catch {
    // Ignore if already exited
  }
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore'
      })
      killer.unref()
    } catch {
      // Best-effort cleanup
    }
  }
}

export function listActiveExecutionIds(): string[] {
  return Array.from(activeExecutions.keys())
}

export function cancelExecution(executionId: string): boolean {
  const entry = activeExecutions.get(executionId)
  if (!entry) return false
  entry.cancel()
  return true
}

export function startProcessExecution(req: ExecuteProcessRequest): {
  executionId: string
  completion: Promise<WorkbenchExecution>
} {
  if (req.projectId && req.requireTrustedProject !== false) {
    const project = getProject(req.projectId)
    if (project && !project.isTrusted) {
      throw new Error(
        `Project "${project.name}" is untrusted. Trust the project before running external processes.`
      )
    }
  }

  let resolvedCwd: string | null = null
  if (req.cwd) {
    resolvedCwd = path.resolve(req.cwd)
    if (!fs.existsSync(resolvedCwd) || !fs.statSync(resolvedCwd).isDirectory()) {
      throw new Error(`Execution working directory does not exist: ${resolvedCwd}`)
    }
  }

  const timeoutMs = Math.max(50, Math.min(req.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS))
  const executionId = crypto.randomUUID()
  const startedAt = Date.now()
  const commandSummary = scrubText(
    [req.executable, ...req.args].join(' ').slice(0, 512),
    req.secretValuesToRedact
  )

  insertExecution({
    id: executionId,
    projectId: req.projectId ?? null,
    workbenchId: req.workbenchId,
    operationType: req.operationType,
    commandSummary,
    cwd: resolvedCwd,
    status: 'running',
    startedAt,
    finishedAt: null,
    durationMs: null,
    exitCode: null,
    stdoutPreview: '',
    stderrPreview: '',
    outputArtifactId: null,
    inputMetadata: { argCount: req.args.length, timeoutMs },
    outputMetadata: {},
    errorSummary: null
  })

  const completion = new Promise<WorkbenchExecution>((resolve) => {
    const stdoutChunks: string[] = []
    const stderrChunks: string[] = []
    let forcedStatus: ExecutionStatus | null = null
    let settled = false
    let errorMessage: string | null = null

    const child = spawn(req.executable, req.args, {
      cwd: resolvedCwd ?? undefined,
      env: buildSanitizedEnv(req.envOverrides),
      shell: false,
      windowsHide: true
    })

    const timer = setTimeout(() => {
      if (settled) return
      forcedStatus = 'timed_out'
      errorMessage = `Process timed out after ${timeoutMs}ms`
      killProcessTree(child)
    }, timeoutMs)

    activeExecutions.set(executionId, {
      child,
      cancel: () => {
        if (settled) return
        forcedStatus = 'cancelled'
        errorMessage = 'Execution cancelled by user'
        killProcessTree(child)
      }
    })

    const finalize = (exitCode: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      activeExecutions.delete(executionId)

      const finishedAt = Date.now()
      const fullStdout = scrubText(stdoutChunks.join(''), req.secretValuesToRedact)
      const fullStderr = scrubText(stderrChunks.join(''), req.secretValuesToRedact)

      let outputArtifactId: string | null = null
      if (Buffer.byteLength(fullStdout, 'utf8') > EXECUTION_PREVIEW_MAX_BYTES) {
        try {
          const artifact = saveArtifact({
            projectId: req.projectId ?? null,
            workbenchId: req.workbenchId,
            type: 'code.source',
            name: `execution-${executionId.slice(0, 8)}-stdout.log`,
            description: `Full stdout for ${commandSummary}`,
            contentType: 'text/plain',
            extension: 'log',
            content: fullStdout
          })
          outputArtifactId = artifact.id
        } catch {
          // Spillover failure should not break execution record persistence
        }
      }

      const finalStatus: ExecutionStatus =
        forcedStatus ?? (exitCode === 0 && !errorMessage ? 'succeeded' : 'failed')

      updateExecution(executionId, {
        status: finalStatus,
        finishedAt,
        durationMs: Math.max(0, finishedAt - startedAt),
        exitCode,
        stdoutPreview: fullStdout.slice(0, EXECUTION_PREVIEW_MAX_BYTES),
        stderrPreview: fullStderr.slice(0, EXECUTION_PREVIEW_MAX_BYTES),
        outputArtifactId,
        errorSummary: errorMessage
      })

      resolve(getExecution(executionId)!)
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stdoutChunks.push(text)
      if (req.onChunk) {
        req.onChunk('stdout', scrubText(text, req.secretValuesToRedact))
      }
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stderrChunks.push(text)
      if (req.onChunk) {
        req.onChunk('stderr', scrubText(text, req.secretValuesToRedact))
      }
    })

    child.on('error', (err) => {
      errorMessage = scrubText(err.message, req.secretValuesToRedact)
      finalize(null)
    })

    child.on('close', (code) => {
      finalize(code)
    })

    if (req.stdinText !== undefined && child.stdin) {
      child.stdin.write(req.stdinText)
      child.stdin.end()
    }
  })

  return { executionId, completion }
}
