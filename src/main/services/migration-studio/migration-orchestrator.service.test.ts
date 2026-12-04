import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../../db/client'
import { listArtifactRows, upsertProject } from '../../db/repository/workbench.repository'
import { readArtifactContent } from '../artifact.service'
import { detectMigrationEngines, runCliMigrationAdapter } from './cli-adapters'
import {
  acknowledgeCompatibilityWarning,
  exportMigrationDeliverables,
  importMigrationSources,
  runMigrationConversion,
  saveProjectConversionRule,
  saveReviewedTargetUnit,
  validateMigrationProject
} from './migration-orchestrator.service'

describe('Migration Orchestrator Service & CLI Adapters', () => {
  let tempDir: string
  let srcDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'noteit-mig-orch-'))
    srcDir = join(tempDir, 'oracle-sources')
    mkdirSync(srcDir, { recursive: true })
    initDatabase(tempDir)

    upsertProject({
      id: 'proj-ora-1',
      workbenchId: 'database.migration',
      name: 'HR Oracle Migration',
      description: 'Test project',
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

  it('imports .sql/.pks/.pkb directory into immutable source artifacts and preserves them across re-conversions', async () => {
    writeFileSync(
      join(srcDir, 'tables.sql'),
      'CREATE TABLE emp (id NUMBER(10) PRIMARY KEY, name VARCHAR2(80));'
    )
    writeFileSync(
      join(srcDir, 'hr_pkg.pks'),
      'CREATE OR REPLACE PACKAGE hr_pkg AS FUNCTION get_name(p_id NUMBER) RETURN VARCHAR2; END hr_pkg;'
    )
    writeFileSync(
      join(srcDir, 'hr_pkg.pkb'),
      'CREATE OR REPLACE PACKAGE BODY hr_pkg AS FUNCTION get_name(p_id NUMBER) RETURN VARCHAR2 IS BEGIN RETURN DBMS_RANDOM.STRING; END get_name; END hr_pkg;'
    )

    const imported = await importMigrationSources('proj-ora-1', [srcDir])
    expect(imported.importedFiles).toBe(3)
    expect(imported.inventoryCount).toBe(3)

    const sourceArtifactsBefore = listArtifactRows({ projectId: 'proj-ora-1' }).filter(
      (a) => a.metadata?.role === 'migration-source'
    )
    expect(sourceArtifactsBefore).toHaveLength(3)
    const beforePkb = readArtifactContent(
      sourceArtifactsBefore.find((a) => a.name.endsWith('hr_pkg.pkb'))!.id
    ).text

    // Run 1 (builtin-ts)
    const run1 = await runMigrationConversion({
      projectId: 'proj-ora-1',
      engineId: 'builtin-ts'
    })
    expect(run1.totalObjects).toBe(3)
    expect(run1.targetArtifactIds.length).toBeGreaterThan(0)

    // Add custom rule and re-run (Run 2)
    saveProjectConversionRule('proj-ora-1', {
      id: 'rule-rand-str',
      name: 'Replace DBMS_RANDOM.STRING',
      description: 'Replace with md5(random()::text)',
      pattern: 'DBMS_RANDOM\\.STRING',
      flags: 'gi',
      replacement: 'md5(random()::text)',
      enabled: true,
      builtIn: false,
      category: 'custom'
    })

    const run2 = await runMigrationConversion({
      projectId: 'proj-ora-1',
      engineId: 'builtin-ts'
    })
    const pkbResult = run2.results.find((r) => r.objectName === 'hr_pkg' && r.kind === 'package_body')
    expect(pkbResult?.targetSql).toContain('md5(random()::text)')

    // Source artifact content MUST remain completely unchanged (immutable)
    const afterPkb = readArtifactContent(
      sourceArtifactsBefore.find((a) => a.name.endsWith('hr_pkg.pkb'))!.id
    ).text
    expect(afterPkb).toBe(beforePkb)
  })

  it('reports builtin-ts always available and returns graceful diagnostics when ora2pg is missing', async () => {
    const statuses = await detectMigrationEngines({
      ora2pg: 'nonexistent-ora2pg-binary-xyz',
      transqlate: 'nonexistent-transqlate-xyz',
      sqlglot: 'nonexistent-sqlglot-xyz'
    })

    const builtin = statuses.find((s) => s.id === 'builtin-ts')
    expect(builtin?.available).toBe(true)

    const ora = statuses.find((s) => s.id === 'ora2pg')
    expect(ora?.available).toBe(false)

    const cliRun = await runCliMigrationAdapter({
      engineId: 'ora2pg',
      executableOverride: 'nonexistent-ora2pg-binary-xyz',
      sourceSql: 'SELECT 1 FROM DUAL;'
    })
    expect(cliRun.ok).toBe(false)
    if (!cliRun.ok) {
      expect(cliRun.diagnostic).toBeTruthy()
    }
  })

  it('protects manually reviewed units across re-conversions and exports complete Migration Deliverables Bundle', async () => {
    writeFileSync(
      join(srcDir, 'events.sql'),
      'CREATE TABLE events (id NUMBER(10) PRIMARY KEY, happened_at DATE);'
    )
    await importMigrationSources('proj-ora-1', [srcDir])
    const run1 = await runMigrationConversion({ projectId: 'proj-ora-1', engineId: 'builtin-ts' })
    const eventsUnit = run1.results[0]!

    // Manually edit the target SQL
    const edited = saveReviewedTargetUnit({
      projectId: 'proj-ora-1',
      objectId: eventsUnit.objectId,
      editedTargetSql: 'CREATE TABLE events (id BIGINT PRIMARY KEY, happened_at TIMESTAMPTZ);'
    })
    expect(edited.targetSql).toContain('TIMESTAMPTZ')

    // Re-running conversion without forceOverwriteManualEdits must preserve manual edit!
    const run2 = await runMigrationConversion({ projectId: 'proj-ora-1', engineId: 'builtin-ts' })
    expect(run2.results[0]?.targetSql).toContain('TIMESTAMPTZ')

    // Acknowledge DATE semantic warning and validate on PGlite
    for (const w of eventsUnit.warnings) {
      acknowledgeCompatibilityWarning({
        projectId: 'proj-ora-1',
        warningId: `${w.objectId}:${w.ruleId}:${w.line}`,
        acknowledged: true
      })
    }

    const validation = await validateMigrationProject({
      projectId: 'proj-ora-1',
      targetMode: 'pglite'
    })
    expect(validation.passedObjects).toBe(1)

    const outDir = join(tempDir, 'bundle-export')
    const exported = exportMigrationDeliverables('proj-ora-1', outDir)
    expect(exported.filesWritten.length).toBeGreaterThanOrEqual(5)
    expect(existsSync(join(outDir, 'reports', 'assessment-report.md'))).toBe(true)
    expect(existsSync(join(outDir, 'reports', 'compatibility-findings.json'))).toBe(true)
    expect(existsSync(join(outDir, 'reports', 'unresolved-objects.md'))).toBe(true)
    expect(existsSync(join(outDir, 'rules', 'custom-rules.json'))).toBe(true)
    expect(existsSync(join(outDir, 'noteit-project.json'))).toBe(true)
    expect(readFileSync(join(outDir, 'reports', 'assessment-report.md'), 'utf8')).toContain(
      'validated_and_reviewed'
    )
  }, 15_000)
})
