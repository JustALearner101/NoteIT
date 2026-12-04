import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../../db/client'
import { upsertProject } from '../../db/repository/workbench.repository'
import { saveDatabaseConnection } from '../db-workbench/connection-manager.service'
import { validateMigrationUnits } from './migration-validator.service'
import type { ConvertedUnitResult } from '../../../shared/migration-studio/types'

describe('Migration Validation Service (PGlite / Live PG Guard)', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'noteit-mig-val-'))
    initDatabase(tempDir)
    upsertProject({
      id: 'proj-val-1',
      workbenchId: 'database.migration',
      name: 'Validation Project',
      description: '',
      notebookId: null,
      linkedFolderPath: tempDir,
      isTrusted: true,
      config: {},
      createdAt: Date.now(),
      updatedAt: Date.now()
    })
  })

  afterEach(() => {
    closeDb()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('validates out-of-order units on disposable PGlite and isolates syntax errors without aborting valid units', async () => {
    const units: ConvertedUnitResult[] = [
      {
        objectId: 'u-view',
        objectName: 'v_emp',
        kind: 'view',
        targetSql: 'CREATE VIEW v_emp AS SELECT id, dept_id FROM employees;',
        overallStatus: 'converted',
        appliedRules: [],
        warnings: []
      },
      {
        objectId: 'u-bad-fn',
        objectName: 'broken_fn',
        kind: 'function',
        targetSql: 'CREATE FUNCTION broken_fn() RETURNS INT AS $$ BEGIN RETURN ???; END; $$ LANGUAGE plpgsql;',
        overallStatus: 'needs_semantic_review',
        appliedRules: [],
        warnings: []
      },
      {
        objectId: 'u-emp',
        objectName: 'employees',
        kind: 'table',
        targetSql: 'CREATE TABLE employees (id INT PRIMARY KEY DEFAULT nextval(\'emp_seq\'), dept_id INT REFERENCES departments(dept_id));',
        overallStatus: 'converted',
        appliedRules: [],
        warnings: []
      },
      {
        objectId: 'u-dept',
        objectName: 'departments',
        kind: 'table',
        targetSql: 'CREATE TABLE departments (dept_id INT PRIMARY KEY);',
        overallStatus: 'converted',
        appliedRules: [],
        warnings: []
      },
      {
        objectId: 'u-seq',
        objectName: 'emp_seq',
        kind: 'sequence',
        targetSql: 'CREATE SEQUENCE emp_seq START 1;',
        overallStatus: 'converted',
        appliedRules: [],
        warnings: []
      }
    ]

    const report = await validateMigrationUnits({
      projectId: 'proj-val-1',
      targetMode: 'pglite',
      units,
      testQueries: [{ name: 'Count departments', sql: 'SELECT COUNT(*) AS cnt FROM departments' }]
    })

    expect(report.passedObjects).toBe(4)
    expect(report.failedObjects).toBe(1)
    expect(report.targetCatalogSummary.tables).toBe(2)
    expect(report.targetCatalogSummary.views).toBe(1)
    const failed = report.objectResults.find((r) => r.objectId === 'u-bad-fn')
    expect(failed?.ok).toBe(false)
    expect(failed?.errorMessage).toBeTruthy()
    expect(report.testQueryResults[0]?.ok).toBe(true)
  }, 15_000)

  it('refuses live postgres validation when connection readOnly === true', async () => {
    const roConn = saveDatabaseConnection({
      name: 'Prod RO',
      engine: 'postgres',
      config: { host: '127.0.0.1', port: 5432, database: 'prod', username: 'reader' },
      readOnly: true
    })

    await expect(
      validateMigrationUnits({
        projectId: 'proj-val-1',
        targetMode: 'postgres-connection',
        connectionId: roConn.id,
        units: []
      })
    ).rejects.toThrow(/Read-Only/i)
  })
})
