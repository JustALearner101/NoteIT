import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MigrationEngineId, MigrationEngineStatus } from '../../../shared/migration-studio/types'
import { startProcessExecution } from '../execution.service'

function probeCliVersion(
  executable: string,
  args: string[]
): Promise<{ available: boolean; version: string | null; diagnostic?: string }> {
  return new Promise((resolve) => {
    execFile(executable, args, { timeout: 1500 }, (err, stdout, stderr) => {
      if (err) {
        resolve({
          available: false,
          version: null,
          diagnostic: stderr?.trim() || err.message
        })
        return
      }
      const line = (stdout || stderr || '').trim().split(/\r?\n/)[0] || 'detected'
      resolve({ available: true, version: line })
    })
  })
}

export async function detectMigrationEngines(
  customPaths?: Partial<Record<MigrationEngineId, string>>
): Promise<MigrationEngineStatus[]> {
  const oraBin = customPaths?.ora2pg?.trim() || 'ora2pg'
  const trqBin = customPaths?.transqlate?.trim() || 'transqlate'
  const sqlglotBin = customPaths?.sqlglot?.trim() || 'sqlglot'

  const [oraProbe, trqProbe, sqlglotProbe] = await Promise.all([
    probeCliVersion(oraBin, ['--version']),
    probeCliVersion(trqBin, ['--version']),
    probeCliVersion(sqlglotBin, ['--version'])
  ])

  return [
    {
      id: 'builtin-ts',
      label: 'NoteIT Built-in TypeScript Transpiler (Offline)',
      available: true,
      executable: 'builtin',
      version: '3.0.0'
    },
    {
      id: 'ora2pg',
      label: 'Ora2Pg (Perl CLI)',
      available: oraProbe.available,
      executable: oraBin,
      version: oraProbe.version,
      diagnostic: oraProbe.diagnostic
    },
    {
      id: 'transqlate',
      label: 'TransQLate CLI',
      available: trqProbe.available,
      executable: trqBin,
      version: trqProbe.version,
      diagnostic: trqProbe.diagnostic
    },
    {
      id: 'sqlglot',
      label: 'SQLGlot CLI',
      available: sqlglotProbe.available,
      executable: sqlglotBin,
      version: sqlglotProbe.version,
      diagnostic: sqlglotProbe.diagnostic
    }
  ]
}

export async function runCliMigrationAdapter(input: {
  projectId?: string | null
  engineId: Exclude<MigrationEngineId, 'builtin-ts'>
  sourceSql: string
  executableOverride?: string
}): Promise<{ ok: true; targetSql: string } | { ok: false; diagnostic: string }> {
  const tempDir = mkdtempSync(join(tmpdir(), 'noteit-mig-cli-'))
  const srcFile = join(tempDir, 'source.sql')
  writeFileSync(srcFile, input.sourceSql, 'utf8')

  try {
    let executable = input.executableOverride?.trim() || input.engineId
    let args: string[] = []
    if (input.engineId === 'ora2pg') {
      executable = input.executableOverride?.trim() || 'ora2pg'
      args = ['-i', srcFile, '-t', 'SHOW_REPORT']
    } else if (input.engineId === 'transqlate') {
      executable = input.executableOverride?.trim() || 'transqlate'
      args = ['--from', 'oracle', '--to', 'postgres', srcFile]
    } else {
      executable = input.executableOverride?.trim() || 'sqlglot'
      args = ['--read', 'oracle', '--write', 'postgres', srcFile]
    }

    const started = await startProcessExecution({
      projectId: input.projectId ?? null,
      workbenchId: 'database.migration',
      operationType: 'migration-run',
      executable,
      args,
      cwd: tempDir,
      timeoutMs: 15_000,
      requireTrustedProject: false
    })

    const exec = await started.completion

    if (exec.status !== 'succeeded' || (exec.exitCode ?? 1) !== 0) {
      return {
        ok: false,
        diagnostic:
          exec.errorSummary ||
          exec.stderrPreview ||
          `${executable} exited with code ${exec.exitCode ?? 'unknown'}`
      }
    }

    return { ok: true, targetSql: exec.stdoutPreview }
  } catch (err) {
    return {
      ok: false,
      diagnostic: err instanceof Error ? err.message : String(err)
    }
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}
