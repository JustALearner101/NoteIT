import fs from 'fs'
import os from 'os'
import path from 'path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { applyV3Migration, markInterruptedExecutions, V3_SCHEMA_USER_VERSION } from './v3.migration'
import {
  deleteArtifactRow,
  insertExecution,
  insertOrUpdateArtifactRow,
  searchWorkbenchArtifacts
} from '../repository/workbench.repository'

const tempDirs: string[] = []

function makeTempDb(): { dir: string; dbPath: string; db: DatabaseSync } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-v3-mig-'))
  tempDirs.push(dir)
  const dbPath = path.join(dir, 'noteit-v2.db')
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE notebooks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      color TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE pages (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      section_id TEXT NOT NULL,
      parent_page_id TEXT,
      title TEXT NOT NULL,
      icon TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'block',
      blocks_json TEXT NOT NULL,
      canvas_json TEXT NOT NULL,
      plain_text TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      version_count INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `)
  return { dir, dbPath, db }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('v3.migration', () => {
  it('creates pre-v3 backup, upgrades to user_version=300, preserves data, and is idempotent', () => {
    const { dir, dbPath, db } = makeTempDb()
    try {
      db.prepare(
        `INSERT INTO notebooks (id, name, icon, color, sort_order, created_at, updated_at)
         VALUES ('nb-1', 'Engineering', 'Book', 'cobalt', 0, 1000, 1000)`
      ).run()

      const first = applyV3Migration(db, dbPath)
      expect(first.migrated).toBe(true)
      expect(first.backupPath).not.toBeNull()
      expect(fs.existsSync(first.backupPath!)).toBe(true)
      expect(path.dirname(first.backupPath!)).toBe(path.join(dir, 'backups'))

      const versionRow = db.prepare('PRAGMA user_version').get() as { user_version: number }
      expect(versionRow.user_version).toBe(V3_SCHEMA_USER_VERSION)

      const nbCount = db.prepare('SELECT COUNT(*) AS cnt FROM notebooks').get() as { cnt: number }
      expect(nbCount.cnt).toBe(1)

      const second = applyV3Migration(db, dbPath)
      expect(second).toEqual({ migrated: false, backupPath: null })
    } finally {
      db.close()
    }
  })

  it('keeps workbench_artifacts_fts synchronized on insert, update, and delete', () => {
    const { dbPath, db } = makeTempDb()
    try {
      applyV3Migration(db, dbPath)

      insertOrUpdateArtifactRow(
        {
          id: 'art-1',
          projectId: null,
          workbenchId: 'database.migration',
          type: 'database.migration',
          name: 'Migration Assessment',
          description: 'Oracle to PG plan',
          contentType: 'application/json',
          assetId: null,
          inlineContent: '{"engine":"ora2pg"}',
          plainText: 'ora2pg schema conversion report',
          metadata: {},
          createdAt: 1000,
          updatedAt: 1000
        },
        db
      )

      expect(searchWorkbenchArtifacts('ora2pg', 10, db).map((a) => a.id)).toEqual(['art-1'])

      insertOrUpdateArtifactRow(
        {
          id: 'art-1',
          projectId: null,
          workbenchId: 'database.migration',
          type: 'database.migration',
          name: 'Migration Assessment v2',
          description: 'Updated plan',
          contentType: 'application/json',
          assetId: null,
          inlineContent: '{"engine":"pglite"}',
          plainText: 'pglite validated migration',
          metadata: {},
          createdAt: 1000,
          updatedAt: 2000
        },
        db
      )

      expect(searchWorkbenchArtifacts('ora2pg', 10, db)).toEqual([])
      expect(searchWorkbenchArtifacts('pglite', 10, db).map((a) => a.id)).toEqual(['art-1'])

      deleteArtifactRow('art-1', db)
      expect(searchWorkbenchArtifacts('pglite', 10, db)).toEqual([])
    } finally {
      db.close()
    }
  })

  it('transitions running executions to interrupted without touching completed rows', () => {
    const { dbPath, db } = makeTempDb()
    try {
      applyV3Migration(db, dbPath)

      const base = {
        projectId: null,
        workbenchId: 'code.workbench',
        operationType: 'node-script' as const,
        commandSummary: 'node script.js',
        cwd: null,
        startedAt: 1000,
        finishedAt: null,
        durationMs: null,
        exitCode: null,
        stdoutPreview: '',
        stderrPreview: '',
        outputArtifactId: null,
        inputMetadata: {},
        outputMetadata: {},
        errorSummary: null
      }

      insertExecution({ ...base, id: 'exec-running', status: 'running' }, db)
      insertExecution(
        { ...base, id: 'exec-ok', status: 'succeeded', finishedAt: 1200, exitCode: 0 },
        db
      )
      insertExecution(
        { ...base, id: 'exec-fail', status: 'failed', finishedAt: 1300, exitCode: 1 },
        db
      )

      const changed = markInterruptedExecutions(db, 1700000005000)
      expect(changed).toBe(1)

      const runningRow = db
        .prepare('SELECT status, finished_at FROM workbench_executions WHERE id = ?')
        .get('exec-running') as { status: string; finished_at: number | null }
      expect(runningRow.status).toBe('interrupted')
      expect(runningRow.finished_at).toBe(1700000005000)

      const okRow = db
        .prepare('SELECT status FROM workbench_executions WHERE id = ?')
        .get('exec-ok') as { status: string }
      expect(okRow.status).toBe('succeeded')
    } finally {
      db.close()
    }
  })
})
