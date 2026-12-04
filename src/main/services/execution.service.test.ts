import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../db/client'
import { upsertProject } from '../db/repository/workbench.repository'
import { readArtifactContent } from './artifact.service'
import { setSecret } from './secret.service'
import {
  EXECUTION_PREVIEW_MAX_BYTES,
  cancelExecution,
  listActiveExecutionIds,
  startProcessExecution
} from './execution.service'

let tempDir: string

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-exec-'))
  initDatabase(tempDir)
})

afterAll(() => {
  closeDb()
  fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('ExecutionService', () => {
  it('captures stdout/stderr and redacts stored secrets and explicit secrets', async () => {
    setSecret('test.db.password', 'SuperSecretDbPass9876!')
    const { executionId, completion } = startProcessExecution({
      workbenchId: 'code.workbench',
      operationType: 'node-script',
      executable: process.execPath,
      args: [
        '-e',
        'console.log("OUT:" + "SuperSecretDbPass9876!"); console.error("ERR:" + "ManualSecret12345");'
      ],
      secretValuesToRedact: ['ManualSecret12345']
    })

    expect(executionId).toBeTruthy()
    const result = await completion
    expect(result.status).toBe('succeeded')
    expect(result.exitCode).toBe(0)
    expect(result.stdoutPreview).toContain('OUT:[REDACTED]')
    expect(result.stdoutPreview).not.toContain('SuperSecretDbPass9876!')
    expect(result.stderrPreview).toContain('ERR:[REDACTED]')
    expect(result.stderrPreview).not.toContain('ManualSecret12345')
  })

  it('enforces timeoutMs and marks execution as timed_out', async () => {
    const { completion } = startProcessExecution({
      workbenchId: 'code.workbench',
      operationType: 'node-script',
      executable: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 5000)'],
      timeoutMs: 150
    })

    const result = await completion
    expect(result.status).toBe('timed_out')
    expect(result.finishedAt).not.toBeNull()
  })

  it('supports mid-flight cancellation via cancelExecution', async () => {
    const { executionId, completion } = startProcessExecution({
      workbenchId: 'code.workbench',
      operationType: 'node-script',
      executable: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 5000)'],
      timeoutMs: 10_000
    })

    expect(listActiveExecutionIds()).toContain(executionId)
    const cancelled = cancelExecution(executionId)
    expect(cancelled).toBe(true)

    const result = await completion
    expect(result.status).toBe('cancelled')
    expect(listActiveExecutionIds()).not.toContain(executionId)
  })

  it('rejects execution when project is untrusted and requireTrustedProject is enabled', async () => {
    const now = Date.now()
    upsertProject({
      id: 'proj-untrusted',
      name: 'Untrusted Bundle',
      description: '',
      workbenchId: 'code.workbench',
      notebookId: null,
      linkedFolderPath: null,
      isTrusted: false,
      config: {},
      createdAt: now,
      updatedAt: now
    })

    expect(() =>
      startProcessExecution({
        projectId: 'proj-untrusted',
        workbenchId: 'code.workbench',
        operationType: 'node-script',
        executable: process.execPath,
        args: ['-e', 'console.log("should not run")']
      })
    ).toThrow(/trust/i)
  })

  it('spills stdout > 16 KB into a WorkbenchArtifact while capping preview', async () => {
    const { completion } = startProcessExecution({
      workbenchId: 'code.workbench',
      operationType: 'node-script',
      executable: process.execPath,
      args: ['-e', 'process.stdout.write("X".repeat(24000))']
    })

    const result = await completion
    expect(result.status).toBe('succeeded')
    expect(result.stdoutPreview.length).toBeLessThanOrEqual(EXECUTION_PREVIEW_MAX_BYTES)
    expect(result.outputArtifactId).not.toBeNull()

    const loaded = readArtifactContent(result.outputArtifactId!)
    expect(loaded.text?.length).toBe(24_000)
  })
})
