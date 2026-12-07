import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { transpileOracleObjectToPostgres } from '../../../shared/migration-studio/builtin-oracle-pg-transpiler'
import { analyzeOracleCompatibility } from '../../../shared/migration-studio/oracle-compatibility-analyzer'
import { extractOracleObjectInventory } from '../../../shared/migration-studio/oracle-inventory-parser'
import { BUILTIN_CONVERSION_RULES, serializeRuleSet } from '../../../shared/migration-studio/rule-engine'
import {
  buildMigrationAssessmentReport,
  orderMigrationUnitsForExecution,
  renderAssessmentMarkdown,
  type MigrationAssessmentReport,
  type MigrationValidationReport
} from '../../../shared/migration-studio/topological-order-and-report'
import type {
  CompatibilityFinding,
  ConversionStatus,
  ConvertedUnitResult,
  MigrationConversionRule,
  MigrationEngineId,
  MigrationRunSummary,
  SourceInventoryObject
} from '../../../shared/migration-studio/types'
import { getDb } from '../../db/client'
import { getProject, listArtifactRows, upsertProject } from '../../db/repository/workbench.repository'
import { readArtifactContent, saveArtifact } from '../artifact.service'
import { introspectDatabaseCatalog } from '../db-workbench/connection-manager.service'
import { runCliMigrationAdapter } from './cli-adapters'
import { validateMigrationUnits } from './migration-validator.service'

const MIGRATION_WORKBENCH_ID = 'database.migration'
const ALLOWED_SOURCE_EXTS = new Set(['.sql', '.pls', '.pks', '.pkb', '.ddl', '.txt'])

function collectSourceFiles(paths: string[]): string[] {
  const out: string[] = []
  const visit = (p: string): void => {
    const st = statSync(p)
    if (st.isDirectory()) {
      for (const entry of readdirSync(p)) {
        visit(join(p, entry))
      }
    } else if (st.isFile() && ALLOWED_SOURCE_EXTS.has(extname(p).toLowerCase())) {
      out.push(p)
    }
  }
  for (const p of paths) {
    visit(p)
  }
  return out
}

export async function importMigrationSources(
  projectId: string,
  paths: string[]
): Promise<{ importedFiles: number; inventoryCount: number }> {
  const filePaths = collectSourceFiles(paths)
  const parsedInputs: Array<{ fileName: string; content: string }> = []

  for (const fp of filePaths) {
    const content = readFileSync(fp, 'utf8')
    const fileName = basename(fp)
    saveArtifact({
      projectId,
      workbenchId: MIGRATION_WORKBENCH_ID,
      type: 'code.source',
      name: fileName,
      description: `Immutable Oracle source file imported from ${fp}`,
      contentType: 'text/sql',
      content,
      extension: extname(fp).replace(/^\./, '') || 'sql',
      metadata: {
        role: 'migration-source',
        sourcePath: fp,
        immutable: true
      }
    })
    parsedInputs.push({ fileName, content })
  }

  const inventory = extractOracleObjectInventory(parsedInputs)
  return {
    importedFiles: filePaths.length,
    inventoryCount: inventory.length
  }
}

export async function extractMigrationSourcesFromConnection(
  projectId: string,
  connectionId: string,
  schemaFilter?: string
): Promise<{ importedObjects: number }> {
  const catalog = await introspectDatabaseCatalog(connectionId)
  const lines: string[] = []
  let importedObjects = 0

  for (const sch of catalog.schemas) {
    if (schemaFilter && sch.name.toLowerCase() !== schemaFilter.toLowerCase()) continue
    for (const tbl of sch.tables) {
      importedObjects++
      if (tbl.ddl) {
        lines.push(tbl.ddl.trim().endsWith(';') ? tbl.ddl : `${tbl.ddl};`)
      } else {
        const cols = tbl.columns
          .map((c) => `  ${c.name} ${c.dataType}${c.nullable ? '' : ' NOT NULL'}`)
          .join(',\n')
        lines.push(`CREATE TABLE ${tbl.name} (\n${cols}\n);`)
      }
    }
  }

  if (lines.length > 0) {
    saveArtifact({
      projectId,
      workbenchId: MIGRATION_WORKBENCH_ID,
      type: 'code.source',
      name: `${catalog.databaseName || 'live-db'}-extracted.sql`,
      description: `Extracted DDL from connection ${connectionId}`,
      contentType: 'text/sql',
      content: lines.join('\n\n'),
      extension: 'sql',
      metadata: {
        role: 'migration-source',
        connectionId,
        immutable: true
      }
    })
  }

  return { importedObjects }
}

export function getProjectMigrationInventory(projectId: string): SourceInventoryObject[] {
  const sourceArtifacts = listArtifactRows({
    projectId,
    workbenchId: MIGRATION_WORKBENCH_ID,
    type: 'code.source',
    limit: 5000
  }).filter((a) => a.metadata?.role === 'migration-source')

  const files: Array<{ fileName: string; content: string }> = []
  for (const art of sourceArtifacts) {
    const read = readArtifactContent(art.id)
    if (read.text !== null) {
      files.push({ fileName: art.name, content: read.text })
    }
  }

  return extractOracleObjectInventory(files)
}

export function analyzeProjectMigrationCompatibility(projectId: string): {
  findings: CompatibilityFinding[]
  summaryByRule: Record<string, number>
  statusBreakdown: Record<ConversionStatus, number>
} {
  const inventory = getProjectMigrationInventory(projectId)
  return analyzeOracleCompatibility(inventory)
}

export function listProjectConversionRules(projectId: string): MigrationConversionRule[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT id, name, rule_type, source_pattern, target_pattern, configuration_json, enabled
       FROM workbench_rules
       WHERE workbench_id = ? AND (project_id = ? OR project_id IS NULL)
       ORDER BY created_at ASC`
    )
    .all(MIGRATION_WORKBENCH_ID, projectId) as Array<{
    id: string
    name: string
    rule_type: string
    source_pattern: string
    target_pattern: string
    configuration_json: string
    enabled: number
  }>

  const customRules: MigrationConversionRule[] = rows.map((r) => {
    let cfg: Partial<MigrationConversionRule> = {}
    try {
      cfg = JSON.parse(r.configuration_json) as Partial<MigrationConversionRule>
    } catch {
      // ignore
    }
    return {
      id: r.id,
      name: r.name,
      description: cfg.description ?? '',
      pattern: r.source_pattern,
      flags: cfg.flags ?? 'gi',
      replacement: r.target_pattern,
      enabled: r.enabled === 1,
      builtIn: false,
      objectKinds: cfg.objectKinds,
      category: (r.rule_type as MigrationConversionRule['category']) || 'custom'
    }
  })

  return [...BUILTIN_CONVERSION_RULES, ...customRules]
}

export function saveProjectConversionRule(
  projectId: string,
  rule: MigrationConversionRule
): MigrationConversionRule {
  const db = getDb()
  const now = Date.now()
  db.prepare(
    `INSERT INTO workbench_rules (
       id, workbench_id, project_id, name, rule_type, source_pattern, target_pattern,
       configuration_json, enabled, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       rule_type = excluded.rule_type,
       source_pattern = excluded.source_pattern,
       target_pattern = excluded.target_pattern,
       configuration_json = excluded.configuration_json,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`
  ).run(
    rule.id,
    MIGRATION_WORKBENCH_ID,
    projectId,
    rule.name,
    rule.category,
    rule.pattern,
    rule.replacement,
    JSON.stringify({
      description: rule.description,
      flags: rule.flags,
      objectKinds: rule.objectKinds
    }),
    rule.enabled ? 1 : 0,
    now,
    now
  )
  return rule
}

export function deleteProjectConversionRule(ruleId: string): { ok: boolean } {
  const db = getDb()
  db.prepare('DELETE FROM workbench_rules WHERE id = ? AND workbench_id = ?').run(
    ruleId,
    MIGRATION_WORKBENCH_ID
  )
  return { ok: true }
}

export async function runMigrationConversion(input: {
  projectId: string
  engineId: MigrationEngineId
  objectIds?: string[]
  executableOverride?: string
  forceOverwriteManualEdits?: boolean
}): Promise<MigrationRunSummary> {
  const startedAt = Date.now()
  const runId = `migrun-${randomUUID().slice(0, 10)}`
  const inventory = getProjectMigrationInventory(input.projectId)
  const selectedObjects =
    input.objectIds && input.objectIds.length > 0
      ? inventory.filter((o) => input.objectIds!.includes(o.id))
      : inventory

  const existingTargets = new Map(
    getLatestTargetUnits(input.projectId).map((u) => [u.objectId, u])
  )

  const allRules = listProjectConversionRules(input.projectId).filter((r) => !r.builtIn)
  const results: ConvertedUnitResult[] = []
  const statusBreakdown: Record<ConversionStatus, number> = {
    converted: 0,
    needs_semantic_review: 0,
    unsupported: 0,
    unanalyzable: 0
  }
  const targetArtifactIds: string[] = []
  let cliDiagnostic: string | undefined

  for (const obj of selectedObjects) {
    const prev = existingTargets.get(obj.id)
    if (prev?.hasManualEdits && !input.forceOverwriteManualEdits) {
      results.push(prev.unit)
      statusBreakdown[prev.unit.overallStatus]++
      targetArtifactIds.push(prev.artifactId)
      continue
    }

    let unitResult: ConvertedUnitResult
    if (input.engineId === 'builtin-ts') {
      unitResult = transpileOracleObjectToPostgres(obj, allRules)
    } else {
      const cli = await runCliMigrationAdapter({
        projectId: input.projectId,
        engineId: input.engineId,
        sourceSql: obj.sourceSql,
        executableOverride: input.executableOverride
      })
      if (cli.ok) {
        unitResult = {
          objectId: obj.id,
          objectName: obj.name,
          kind: obj.kind,
          targetSql: cli.targetSql,
          overallStatus: 'needs_semantic_review',
          appliedRules: [{ ruleId: input.engineId, line: 1, explanation: `Converted via ${input.engineId}` }],
          warnings: []
        }
      } else {
        cliDiagnostic = cli.diagnostic
        unitResult = {
          objectId: obj.id,
          objectName: obj.name,
          kind: obj.kind,
          targetSql: `-- ${input.engineId} conversion failed: ${cli.diagnostic}\n${obj.sourceSql}`,
          overallStatus: 'unanalyzable',
          appliedRules: [],
          warnings: []
        }
      }
    }

    results.push(unitResult)
    statusBreakdown[unitResult.overallStatus]++

    const saved = saveArtifact({
      projectId: input.projectId,
      workbenchId: MIGRATION_WORKBENCH_ID,
      type: 'database.migration',
      name: `${obj.kind}-${obj.name}.pg.sql`,
      description: `Converted by ${input.engineId} (${unitResult.overallStatus})`,
      contentType: 'text/sql',
      content: unitResult.targetSql,
      extension: 'sql',
      metadata: {
        role: 'migration-target',
        runId,
        engineId: input.engineId,
        objectId: obj.id,
        objectName: obj.name,
        kind: obj.kind,
        overallStatus: unitResult.overallStatus,
        hasManualEdits: false,
        warnings: unitResult.warnings,
        appliedRules: unitResult.appliedRules
      }
    })
    targetArtifactIds.push(saved.id)
  }

  return {
    runId,
    projectId: input.projectId,
    engineId: input.engineId,
    startedAt,
    finishedAt: Date.now(),
    totalObjects: results.length,
    statusBreakdown,
    results,
    targetArtifactIds,
    stderrPreview: cliDiagnostic
  }
}

export function getLatestTargetUnits(projectId: string): Array<{
  artifactId: string
  objectId: string
  hasManualEdits: boolean
  unit: ConvertedUnitResult
}> {
  const rows = listArtifactRows({
    projectId,
    workbenchId: MIGRATION_WORKBENCH_ID,
    type: 'database.migration',
    limit: 5000
  }).filter((a) => a.metadata?.role === 'migration-target')

  const latestByObject = new Map<
    string,
    { artifactId: string; objectId: string; hasManualEdits: boolean; unit: ConvertedUnitResult }
  >()

  // listArtifactRows returns updated_at DESC, so first seen per objectId is newest
  for (const row of rows) {
    const objectId = String(row.metadata?.objectId ?? '')
    if (!objectId || latestByObject.has(objectId)) continue
    const content = readArtifactContent(row.id).text ?? ''
    const unit: ConvertedUnitResult = {
      objectId,
      objectName: String(row.metadata?.objectName ?? row.name),
      kind: (row.metadata?.kind as ConvertedUnitResult['kind']) ?? 'table',
      targetSql: content,
      overallStatus: (row.metadata?.overallStatus as ConversionStatus) ?? 'needs_semantic_review',
      appliedRules: Array.isArray(row.metadata?.appliedRules)
        ? (row.metadata.appliedRules as ConvertedUnitResult['appliedRules'])
        : [],
      warnings: Array.isArray(row.metadata?.warnings)
        ? (row.metadata.warnings as CompatibilityFinding[])
        : []
    }
    latestByObject.set(objectId, {
      artifactId: row.id,
      objectId,
      hasManualEdits: Boolean(row.metadata?.hasManualEdits),
      unit
    })
  }

  return Array.from(latestByObject.values())
}

export function saveReviewedTargetUnit(input: {
  projectId: string
  objectId: string
  editedTargetSql: string
  reviewNote?: string
}): ConvertedUnitResult {
  const existing = getLatestTargetUnits(input.projectId).find(
    (u) => u.objectId === input.objectId
  )
  const invObj = getProjectMigrationInventory(input.projectId).find(
    (o) => o.id === input.objectId
  )

  const objectName = existing?.unit.objectName ?? invObj?.name ?? input.objectId
  const kind = existing?.unit.kind ?? invObj?.kind ?? 'table'
  const warnings = existing?.unit.warnings ?? []
  const appliedRules = existing?.unit.appliedRules ?? []
  const overallStatus = existing?.unit.overallStatus ?? 'needs_semantic_review'

  saveArtifact({
    id: existing?.artifactId,
    projectId: input.projectId,
    workbenchId: MIGRATION_WORKBENCH_ID,
    type: 'database.migration',
    name: `${kind}-${objectName}.pg.sql`,
    description: input.reviewNote?.trim() || 'Manual review revision',
    contentType: 'text/sql',
    content: input.editedTargetSql,
    extension: 'sql',
    metadata: {
      role: 'migration-target',
      objectId: input.objectId,
      objectName,
      kind,
      overallStatus,
      hasManualEdits: true,
      warnings,
      appliedRules
    }
  })

  return {
    objectId: input.objectId,
    objectName,
    kind,
    targetSql: input.editedTargetSql,
    overallStatus,
    appliedRules,
    warnings
  }
}

export function acknowledgeCompatibilityWarning(input: {
  projectId: string
  warningId: string
  acknowledged: boolean
}): { acknowledgedWarningIds: string[] } {
  const project = getProject(input.projectId)
  if (!project) throw new Error(`Migration project '${input.projectId}' not found`)

  const cfg = (project.config ?? {}) as Record<string, unknown>
  const current = new Set<string>(
    Array.isArray(cfg.acknowledgedWarningIds)
      ? (cfg.acknowledgedWarningIds as string[])
      : []
  )
  if (input.acknowledged) {
    current.add(input.warningId)
  } else {
    current.delete(input.warningId)
  }
  const nextList = Array.from(current)

  upsertProject({
    ...project,
    config: { ...cfg, acknowledgedWarningIds: nextList },
    updatedAt: Date.now()
  })

  return { acknowledgedWarningIds: nextList }
}

export async function validateMigrationProject(input: {
  projectId: string
  targetMode: 'pglite' | 'postgres-connection'
  connectionId?: string
  dryRunRollback?: boolean
  testQueries?: Array<{ name: string; sql: string }>
}): Promise<MigrationValidationReport> {
  const units = getLatestTargetUnits(input.projectId).map((u) => u.unit)
  const report = await validateMigrationUnits({
    ...input,
    units
  })

  const project = getProject(input.projectId)
  if (project) {
    const cfg = (project.config ?? {}) as Record<string, unknown>
    upsertProject({
      ...project,
      config: { ...cfg, lastValidation: report },
      updatedAt: Date.now()
    })
  }

  return report
}

export function getProjectAssessmentReport(projectId: string): MigrationAssessmentReport {
  const project = getProject(projectId)
  if (!project) throw new Error(`Migration project '${projectId}' not found`)

  const inventory = getProjectMigrationInventory(projectId)
  const units = getLatestTargetUnits(projectId).map((u) => u.unit)
  const cfg = (project.config ?? {}) as {
    acknowledgedWarningIds?: string[]
    lastValidation?: MigrationValidationReport | null
  }
  const ackSet = new Set<string>(cfg.acknowledgedWarningIds ?? [])

  return buildMigrationAssessmentReport({
    projectName: project.name,
    inventory,
    units,
    validation: cfg.lastValidation ?? null,
    acknowledgedWarningIds: ackSet
  })
}

export function exportMigrationDeliverables(
  projectId: string,
  targetDir: string
): { targetDir: string; filesWritten: string[] } {
  const project = getProject(projectId)
  if (!project) throw new Error(`Migration project '${projectId}' not found`)

  const sqlDir = join(targetDir, 'sql')
  const reportsDir = join(targetDir, 'reports')
  const rulesDir = join(targetDir, 'rules')
  mkdirSync(sqlDir, { recursive: true })
  mkdirSync(reportsDir, { recursive: true })
  mkdirSync(rulesDir, { recursive: true })

  const filesWritten: string[] = []
  const units = orderMigrationUnitsForExecution(
    getLatestTargetUnits(projectId).map((u) => u.unit)
  )

  const bucketMap: Array<{ file: string; kinds: string[] }> = [
    { file: '01_schemas.sql', kinds: ['package_spec', 'type'] },
    { file: '02_sequences.sql', kinds: ['sequence'] },
    { file: '03_tables.sql', kinds: ['table'] },
    { file: '04_constraints_indexes.sql', kinds: ['constraint', 'index'] },
    { file: '05_views.sql', kinds: ['view', 'materialized_view'] },
    { file: '06_routines.sql', kinds: ['function', 'procedure', 'package_body'] },
    { file: '07_triggers.sql', kinds: ['trigger'] }
  ]

  for (const bucket of bucketMap) {
    const matched = units.filter((u) => bucket.kinds.includes(u.kind))
    const p = join(sqlDir, bucket.file)
    const header = `-- NoteIT Migration Studio: ${bucket.file}\n\n`
    writeFileSync(p, header + matched.map((u) => u.targetSql).join('\n\n'), 'utf8')
    filesWritten.push(p)
  }

  const assessment = getProjectAssessmentReport(projectId)
  const assessmentPath = join(reportsDir, 'assessment-report.md')
  writeFileSync(assessmentPath, renderAssessmentMarkdown(assessment), 'utf8')
  filesWritten.push(assessmentPath)

  const compatibility = analyzeProjectMigrationCompatibility(projectId)
  const findingsPath = join(reportsDir, 'compatibility-findings.json')
  writeFileSync(findingsPath, JSON.stringify(compatibility, null, 2), 'utf8')
  filesWritten.push(findingsPath)

  const unresolvedPath = join(reportsDir, 'unresolved-objects.md')
  const unresolvedLines =
    assessment.unresolvedObjects.length > 0
      ? assessment.unresolvedObjects.map((u) => `- [${u.kind}] **${u.objectName}**: ${u.reason}`)
      : ['No unresolved or blocked objects.']
  writeFileSync(unresolvedPath, ['# Unresolved Objects', '', ...unresolvedLines].join('\n'), 'utf8')
  filesWritten.push(unresolvedPath)

  const customRules = listProjectConversionRules(projectId).filter((r) => !r.builtIn)
  const rulesPath = join(rulesDir, 'custom-rules.json')
  writeFileSync(rulesPath, serializeRuleSet(customRules), 'utf8')
  filesWritten.push(rulesPath)

  const projMetaPath = join(targetDir, 'noteit-project.json')
  writeFileSync(
    projMetaPath,
    JSON.stringify(
      {
        id: project.id,
        name: project.name,
        workbenchId: project.workbenchId,
        exportedAt: new Date().toISOString()
      },
      null,
      2
    ),
    'utf8'
  )
  filesWritten.push(projMetaPath)

  return { targetDir, filesWritten }
}
