import { execFile } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import type { ExecutionOperationType, WorkbenchExecution } from '@shared/types/workbench'
import { getProject } from '../db/repository/workbench.repository'
import { startProcessExecution } from './execution.service'

const execFileAsync = promisify(execFile)

export type ScriptRuntimeId = 'node' | 'python' | 'pwsh' | 'bash'

export interface DetectedScriptRuntime {
  id: ScriptRuntimeId
  label: string
  available: boolean
  executable: string
  version: string | null
}

export interface RunScratchScriptInput {
  projectId?: string | null
  runtime: ScriptRuntimeId
  code: string
  args?: string[]
  cwd?: string
  envOverrides?: Record<string, string>
  timeoutMs?: number
  executableOverride?: string
  onChunk?: (stream: 'stdout' | 'stderr', text: string) => void
}

export interface ScriptCommandPreview {
  runtime: ScriptRuntimeId
  executable: string
  argsPreview: string[]
  cwd: string
  envOverrides: Record<string, string>
}

const RUNTIME_EXT: Record<ScriptRuntimeId, string> = {
  node: 'mjs',
  python: 'py',
  pwsh: 'ps1',
  bash: 'sh'
}

const RUNTIME_OP_TYPE: Record<ScriptRuntimeId, ExecutionOperationType> = {
  node: 'node-script',
  python: 'python-script',
  pwsh: 'shell',
  bash: 'shell'
}

async function probeBinary(
  executable: string,
  versionArgs: string[],
  extraEnv?: Record<string, string>
): Promise<{ ok: boolean; version: string | null }> {
  try {
    const { stdout, stderr } = await execFileAsync(executable, versionArgs, {
      timeout: 1500,
      windowsHide: true,
      env: { ...process.env, ...(extraEnv ?? {}) }
    })
    const combined = (stdout || stderr || '').trim().split(/\r?\n/)[0] ?? ''
    return { ok: true, version: combined || 'available' }
  } catch {
    return { ok: false, version: null }
  }
}

export async function detectScriptRuntimes(): Promise<DetectedScriptRuntime[]> {
  const pythonCandidates = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']
  const pwshCandidates = process.platform === 'win32' ? ['pwsh', 'powershell.exe'] : ['pwsh']

  const [embeddedNode, pyResult, pwshResult, bashProbe] = await Promise.all([
    (async () => {
      const sysNode = await probeBinary('node', ['--version'])
      if (sysNode.ok) return { ok: true, version: sysNode.version, exe: 'node' }
      const elecNode = await probeBinary(process.execPath, ['--version'], {
        ELECTRON_RUN_AS_NODE: '1'
      })
      return { ...elecNode, exe: process.execPath }
    })(),
    (async () => {
      for (const candidate of pythonCandidates) {
        const probe = await probeBinary(candidate, ['--version'])
        if (probe.ok) return { ...probe, exe: candidate }
      }
      return { ok: false, version: null, exe: pythonCandidates[0] }
    })(),
    (async () => {
      for (const candidate of pwshCandidates) {
        const probe = await probeBinary(candidate, [
          '-NoProfile',
          '-Command',
          '$PSVersionTable.PSVersion.ToString()'
        ])
        if (probe.ok) return { ...probe, exe: candidate }
      }
      return { ok: false, version: null, exe: pwshCandidates[0] }
    })(),
    probeBinary('bash', ['--version'])
  ])

  return [
    {
      id: 'node',
      label: 'Node.js',
      available: embeddedNode.ok,
      executable: embeddedNode.exe,
      version: embeddedNode.version
    },
    {
      id: 'python',
      label: 'Python',
      available: pyResult.ok,
      executable: pyResult.exe,
      version: pyResult.version
    },
    {
      id: 'pwsh',
      label: 'PowerShell',
      available: pwshResult.ok,
      executable: pwshResult.exe,
      version: pwshResult.version
    },
    {
      id: 'bash',
      label: 'Bash',
      available: bashProbe.ok,
      executable: 'bash',
      version: bashProbe.version
    }
  ]
}

export function resolveScriptCommandPreview(input: {
  runtime: ScriptRuntimeId
  executableOverride?: string
  args?: string[]
  cwd?: string
  envOverrides?: Record<string, string>
}): ScriptCommandPreview {
  const defaultExe =
    input.runtime === 'node'
      ? process.execPath
      : input.runtime === 'python'
        ? process.platform === 'win32'
          ? 'python'
          : 'python3'
        : input.runtime === 'pwsh'
          ? process.platform === 'win32'
            ? 'powershell.exe'
            : 'pwsh'
          : 'bash'

  const executable = input.executableOverride?.trim() || defaultExe
  const scriptPlaceholder = `<temp-script.${RUNTIME_EXT[input.runtime]}>`
  const argsPreview =
    input.runtime === 'pwsh'
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPlaceholder, ...(input.args ?? [])]
      : [scriptPlaceholder, ...(input.args ?? [])]

  const envOverrides = {
    ...(input.envOverrides ?? {}),
    ...(input.runtime === 'node' && executable === process.execPath
      ? { ELECTRON_RUN_AS_NODE: '1' }
      : {})
  }

  return {
    runtime: input.runtime,
    executable,
    argsPreview,
    cwd: input.cwd?.trim() || os.tmpdir(),
    envOverrides
  }
}

export async function runLocalScratchScript(
  input: RunScratchScriptInput
): Promise<WorkbenchExecution> {
  if (input.projectId) {
    const project = getProject(input.projectId)
    if (!project || !project.isTrusted) {
      throw new Error('Project trust is required before running local scripts.')
    }
  }

  let executable = input.executableOverride?.trim()
  if (!executable) {
    const runtimes = await detectScriptRuntimes()
    const match = runtimes.find((r) => r.id === input.runtime)
    if (!match || !match.available) {
      throw new Error(`Runtime '${input.runtime}' was not found on PATH.`)
    }
    executable = match.executable
  } else {
    const probeArgs =
      input.runtime === 'pwsh'
        ? ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()']
        : ['--version']
    const probe = await probeBinary(
      executable,
      probeArgs,
      input.runtime === 'node' && executable === process.execPath
        ? { ELECTRON_RUN_AS_NODE: '1' }
        : undefined
    )
    if (!probe.ok) {
      throw new Error(`Runtime '${input.runtime}' (${executable}) was not found on PATH.`)
    }
  }

  const scriptDir = path.join(os.tmpdir(), 'noteit-scripts')
  fs.mkdirSync(scriptDir, { recursive: true })
  const tempFile = path.join(scriptDir, `${crypto.randomUUID()}.${RUNTIME_EXT[input.runtime]}`)
  fs.writeFileSync(tempFile, input.code, 'utf8')

  const args =
    input.runtime === 'pwsh'
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempFile, ...(input.args ?? [])]
      : [tempFile, ...(input.args ?? [])]

  const envOverrides: Record<string, string> = {
    ...(input.envOverrides ?? {}),
    ...(input.runtime === 'node' && executable === process.execPath
      ? { ELECTRON_RUN_AS_NODE: '1' }
      : {})
  }

  try {
    const { completion } = startProcessExecution({
      projectId: input.projectId ?? null,
      workbenchId: 'code.workbench',
      operationType: RUNTIME_OP_TYPE[input.runtime],
      executable,
      args,
      cwd: input.cwd,
      envOverrides,
      timeoutMs: input.timeoutMs ?? 30_000,
      requireTrustedProject: Boolean(input.projectId),
      onChunk: input.onChunk
    })
    return await completion
  } finally {
    try {
      fs.rmSync(tempFile, { force: true })
    } catch {
      // Ignore cleanup race on Windows
    }
  }
}
