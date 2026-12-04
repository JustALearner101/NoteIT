import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../db/client'
import { listExecutions, upsertProject } from '../db/repository/workbench.repository'
import {
  detectScriptRuntimes,
  resolveScriptCommandPreview,
  runLocalScratchScript
} from './script-runner.service'

let tempDir: string

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-script-runner-'))
  initDatabase(tempDir)
})

afterAll(() => {
  closeDb()
  fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('Local Script Runner Service', () => {
  it('detects runtimes with node always available and executes scratch script with temp cleanup', async () => {
    const runtimes = await detectScriptRuntimes()
    const nodeRuntime = runtimes.find((r) => r.id === 'node')
    expect(nodeRuntime?.available).toBe(true)

    const preview = resolveScriptCommandPreview({
      runtime: 'node',
      executableOverride: undefined
    })
    expect(preview.executable).toBeTruthy()

    const scriptDir = path.join(os.tmpdir(), 'noteit-scripts')
    const exec = await runLocalScratchScript({
      runtime: 'node',
      code: 'console.log(21 * 2); console.error("warn-msg");',
      timeoutMs: 10_000
    })

    expect(exec.status).toBe('succeeded')
    expect(exec.stdoutPreview).toContain('42')
    expect(exec.stderrPreview).toContain('warn-msg')

    const remaining = fs.existsSync(scriptDir)
      ? fs.readdirSync(scriptDir).filter((f) => f.includes(exec.id))
      : []
    expect(remaining).toHaveLength(0)

    const recorded = listExecutions({ workbenchId: 'code.workbench' })
    expect(recorded.some((e) => e.id === exec.id)).toBe(true)
  }, 15_000)

  it('blocks untrusted project before writing or spawning', async () => {
    const now = Date.now()
    const untrusted = upsertProject({
      id: 'proj-untrusted-script',
      workbenchId: 'code.workbench',
      name: 'Untrusted Repo',
      description: '',
      notebookId: null,
      linkedFolderPath: null,
      isTrusted: false,
      config: {},
      createdAt: now,
      updatedAt: now
    })

    await expect(
      runLocalScratchScript({
        projectId: untrusted.id,
        runtime: 'node',
        code: 'console.log("should-not-run")'
      })
    ).rejects.toThrow(/trust/i)
  })

  it('returns clean diagnostic error when runtime binary is missing on PATH', async () => {
    await expect(
      runLocalScratchScript({
        runtime: 'python',
        code: 'print(1)',
        executableOverride: 'noteit-nonexistent-python-binary-xyz'
      })
    ).rejects.toThrow(/was not found on PATH/i)
  })
})
