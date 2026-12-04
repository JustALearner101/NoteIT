import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { transpileOracleObjectToPostgres } from '../../../shared/migration-studio/builtin-oracle-pg-transpiler'
import { analyzeOracleCompatibility } from '../../../shared/migration-studio/oracle-compatibility-analyzer'
import { extractOracleObjectInventory } from '../../../shared/migration-studio/oracle-inventory-parser'
import { BUILTIN_CONVERSION_RULES } from '../../../shared/migration-studio/rule-engine'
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
import { listArtifactRows } from '../../db/repository/workbench.repository'
import { readArtifactContent, saveArtifact } from '../artifact.service'
import { introspectDatabaseCatalog } from '../db-workbench/connection-manager.service'
import { runCliMigrationAdapter } from './cli-adapters'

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
  const sourceArtifacts = listArtifactRows({ projectId, workbenchId: MIGRATION_WORKBENCH_ID }).filter(
    (a) => a.metadata?.role === 'migration-source'
  )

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
}): Promise<MigrationRunSummary> {
  const startedAt = Date.now()
  const runId = `migrun-${randomUUID().slice(0, 10)}`
  const inventory = getProjectMigrationInventory(input.projectId)
  const selectedObjects =
    input.objectIds && input.objectIds.length > 0
      ? inventory.filter((o) => input.objectIds!.includes(o.id))
      : inventory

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
        overallStatus: unitResult.overallStatus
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
