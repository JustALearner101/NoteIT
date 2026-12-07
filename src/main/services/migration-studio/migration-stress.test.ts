import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../../db/client'
import { upsertProject } from '../../db/repository/workbench.repository'
import { validateCustomConversionRule } from '../../../shared/migration-studio/rule-engine'
import {
  analyzeProjectMigrationCompatibility,
  deleteProjectConversionRule,
  exportMigrationDeliverables,
  getLatestTargetUnits,
  getProjectAssessmentReport,
  getProjectMigrationInventory,
  importMigrationSources,
  listProjectConversionRules,
  runMigrationConversion,
  saveProjectConversionRule,
  saveReviewedTargetUnit,
  validateMigrationProject
} from './migration-orchestrator.service'

function generateDummyOracleSchema(dir: string, opts: {
  tables: number
  views: number
  sequences: number
  functions: number
  includeBrokenObject?: boolean
}): void {
  const tableLines: string[] = []
  for (let i = 1; i <= opts.tables; i += 1) {
    const fk =
      i > 1
        ? `, parent_id NUMBER(10) REFERENCES tbl_${String(i - 1).padStart(3, '0')}(id)`
        : ''
    tableLines.push(
      `CREATE TABLE tbl_${String(i).padStart(3, '0')} (id NUMBER(10) PRIMARY KEY, code VARCHAR2(64) NOT NULL, amount NUMBER(12,2), created_at DATE${fk});`
    )
  }
  writeFileSync(join(dir, '01_tables.sql'), tableLines.join('\n'))

  const seqLines: string[] = []
  for (let i = 1; i <= opts.sequences; i += 1) {
    seqLines.push(
      `CREATE SEQUENCE seq_${String(i).padStart(3, '0')} START WITH 1 INCREMENT BY 1;`
    )
  }
  writeFileSync(join(dir, '02_sequences.sql'), seqLines.join('\n'))

  const viewLines: string[] = []
  for (let i = 1; i <= opts.views; i += 1) {
    const targetTbl = `tbl_${String(((i - 1) % opts.tables) + 1).padStart(3, '0')}`
    viewLines.push(
      `CREATE OR REPLACE VIEW vw_${String(i).padStart(3, '0')} AS SELECT id, code, NVL(amount, 0) AS net_amount FROM ${targetTbl};`
    )
  }
  writeFileSync(join(dir, '03_views.sql'), viewLines.join('\n'))

  const fnLines: string[] = []
  for (let i = 1; i <= opts.functions; i += 1) {
    fnLines.push(
      `CREATE OR REPLACE FUNCTION fn_calc_${String(i).padStart(3, '0')}(p_val IN NUMBER(10,2)) RETURN NUMBER(10,2) IS BEGIN RETURN NVL(p_val, 0) * 1.05; END;`
    )
  }
  writeFileSync(join(dir, '04_functions.pkb'), fnLines.join('\n/\n'))

  if (opts.includeBrokenObject) {
    writeFileSync(
      join(dir, '05_broken.sql'),
      'CREATE TABLE broken_syntax_tbl (id NUMBER(10) INVALID_CONSTRAINT_TOKEN ???);'
    )
  }
}

describe('Migration Studio Stress, Integration & Edge Injection Suite', () => {
  let tempDir: string
  let srcDir: string
  let exportDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'noteit-mig-stress-'))
    srcDir = join(tempDir, 'oracle-100')
    exportDir = join(tempDir, 'export-bundle')
    mkdirSync(srcDir, { recursive: true })
    initDatabase(tempDir)

    upsertProject({
      id: 'proj-stress-1',
      workbenchId: 'database.migration',
      name: 'Stress 100 Objects',
      description: 'Injected 100-object Oracle schema benchmark',
      notebookId: null,
      linkedFolderPath: srcDir,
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

  it('handles 100 injected Oracle objects end-to-end (import -> compat -> convert -> manual lock -> PGlite validate -> export) within latency budget', async () => {
    generateDummyOracleSchema(srcDir, {
      tables: 40,
      sequences: 20,
      views: 20,
      functions: 20
    })

    const t0 = performance.now()
    const imported = await importMigrationSources('proj-stress-1', [srcDir])
    const tImport = performance.now() - t0

    expect(imported.importedFiles).toBe(4)
    expect(imported.inventoryCount).toBe(100)

    const inventory = getProjectMigrationInventory('proj-stress-1')
    expect(inventory).toHaveLength(100)

    const tCompatStart = performance.now()
    const compat = analyzeProjectMigrationCompatibility('proj-stress-1')
    const tCompat = performance.now() - tCompatStart
    expect(compat.findings.length).toBeGreaterThanOrEqual(0)

    const tConvStart = performance.now()
    const run = await runMigrationConversion({
      projectId: 'proj-stress-1',
      engineId: 'builtin-ts'
    })
    const tConvert = performance.now() - tConvStart

    expect(run.totalObjects).toBe(100)
    expect(run.targetArtifactIds).toHaveLength(100)

    // Verify manual edit lock survives re-conversion across 100 objects
    const targetObj = inventory.find((o) => o.name === 'tbl_001')!
    const customSql =
      'CREATE TABLE tbl_001 (id BIGINT PRIMARY KEY, code VARCHAR(64) NOT NULL, amount NUMERIC(12,2), created_at TIMESTAMP, reviewed_flag BOOLEAN DEFAULT TRUE);'
    saveReviewedTargetUnit({
      projectId: 'proj-stress-1',
      objectId: targetObj.id,
      editedTargetSql: customSql
    })

    await runMigrationConversion({
      projectId: 'proj-stress-1',
      engineId: 'builtin-ts'
    })
    const latestUnits = getLatestTargetUnits('proj-stress-1')
    const locked = latestUnits.find((u) => u.objectId === targetObj.id)
    expect(locked?.hasManualEdits).toBe(true)
    expect(locked?.unit.targetSql).toContain('reviewed_flag BOOLEAN DEFAULT TRUE')

    // Real PGlite validation across all 100 objects in topological order
    const tValStart = performance.now()
    const validation = await validateMigrationProject({
      projectId: 'proj-stress-1',
      targetMode: 'pglite'
    })
    const tValidate = performance.now() - tValStart

    expect(validation.passedObjects).toBe(100)
    expect(validation.failedObjects).toBe(0)
    expect(validation.targetCatalogSummary.tables).toBe(40)
    expect(validation.targetCatalogSummary.views).toBe(20)

    // Export complete deliverables bundle
    const tExpStart = performance.now()
    const exported = exportMigrationDeliverables('proj-stress-1', exportDir)
    const tExport = performance.now() - tExpStart

    expect(exported.filesWritten.length).toBeGreaterThan(0)
    expect(existsSync(join(exportDir, 'sql', '03_tables.sql'))).toBe(true)
    expect(existsSync(join(exportDir, 'sql', '05_views.sql'))).toBe(true)
    expect(existsSync(join(exportDir, 'sql', '06_routines.sql'))).toBe(true)
    expect(existsSync(join(exportDir, 'reports', 'assessment-report.md'))).toBe(true)

    const assessment = getProjectAssessmentReport('proj-stress-1')
    expect(assessment.totalSourceObjects).toBe(100)

    // Sanity performance budgets for 100-object desktop workbench
    expect(tImport).toBeLessThan(5000)
    expect(tCompat).toBeLessThan(3000)
    expect(tConvert).toBeLessThan(5000)
    expect(tValidate).toBeLessThan(20000)
    expect(tExport).toBeLessThan(3000)

    console.info(
      `[Migration 100-Object Stress Metrics] import=${tImport.toFixed(1)}ms | compat=${tCompat.toFixed(1)}ms | convert=${tConvert.toFixed(1)}ms | pgliteValidate=${tValidate.toFixed(1)}ms | export=${tExport.toFixed(1)}ms`
    )
  }, 30000)

  it('isolates broken SQL in PGlite, rejects invalid/ReDoS custom rules, and handles rule CRUD cleanly', async () => {
    generateDummyOracleSchema(srcDir, {
      tables: 3,
      sequences: 1,
      views: 1,
      functions: 1,
      includeBrokenObject: true
    })

    // 1. Invalid regex & catastrophic backtracking (ReDoS) rule rejection
    const invalidSyntax = validateCustomConversionRule({
      name: 'Broken Regex',
      pattern: '([a-z+',
      flags: 'gi',
      replacement: 'x'
    })
    expect(invalidSyntax.ok).toBe(false)

    const redos = validateCustomConversionRule({
      name: 'ReDoS Pattern',
      pattern: '(a+)+$',
      flags: 'gi',
      replacement: 'x'
    })
    expect(redos.ok).toBe(false)

    // 2. Save + List + Delete custom rule lifecycle
    const valid = validateCustomConversionRule({
      name: 'Custom Multiplier',
      pattern: '1\\.05',
      flags: 'gi',
      replacement: '1.10'
    })
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      saveProjectConversionRule('proj-stress-1', valid.rule)
      expect(listProjectConversionRules('proj-stress-1').filter((r) => !r.builtIn)).toHaveLength(1)
      deleteProjectConversionRule(valid.rule.id)
      expect(listProjectConversionRules('proj-stress-1').filter((r) => !r.builtIn)).toHaveLength(0)
    }

    // 3. Import mixed valid + broken SQL and verify PGlite isolates failure
    await importMigrationSources('proj-stress-1', [srcDir])
    await runMigrationConversion({
      projectId: 'proj-stress-1',
      engineId: 'builtin-ts'
    })

    const validation = await validateMigrationProject({
      projectId: 'proj-stress-1',
      targetMode: 'pglite'
    })
    expect(validation.passedObjects).toBe(6)
    expect(validation.failedObjects).toBe(1)
    const brokenResult = validation.objectResults.find((r) => r.objectName === 'broken_syntax_tbl')
    expect(brokenResult?.ok).toBe(false)
    expect(brokenResult?.errorMessage).toBeTruthy()
  }, 20000)

  it('throws a clear error when importing a non-existent path', async () => {
    await expect(
      importMigrationSources('proj-stress-1', [join(tempDir, 'does-not-exist-path-xyz.sql')])
    ).rejects.toThrow()
  })
})
