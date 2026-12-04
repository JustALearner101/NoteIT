import type {
  ConversionStatus,
  ConvertedUnitResult,
  MigrationObjectKind,
  SourceInventoryObject
} from './types'

export type ReadinessVerdict =
  | 'blocked_unresolved'
  | 'review_required'
  | 'validated_and_reviewed'

export interface ValidationObjectOutcome {
  objectId: string
  objectName: string
  kind: MigrationObjectKind
  ok: boolean
  sqlState?: string
  errorMessage?: string
}

export interface MigrationValidationReport {
  projectId: string
  targetMode: 'pglite' | 'postgres-connection'
  validatedAt: number
  passedObjects: number
  failedObjects: number
  objectResults: ValidationObjectOutcome[]
  targetCatalogSummary: {
    tables: number
    views: number
    routines: number
  }
  testQueryResults: Array<{ name: string; ok: boolean; rowCount?: number; error?: string }>
}

export interface MigrationAssessmentReport {
  projectName: string
  generatedAt: string
  readinessVerdict: ReadinessVerdict
  totalSourceObjects: number
  statusBreakdown: Record<ConversionStatus, number>
  unacknowledgedSemanticWarnings: number
  unresolvedObjects: Array<{ objectName: string; kind: MigrationObjectKind; reason: string }>
  validationSummary: {
    ran: boolean
    passedObjects: number
    failedObjects: number
  }
}

const KIND_PRIORITY: Record<MigrationObjectKind, number> = {
  package_spec: 1,
  type: 2,
  sequence: 3,
  table: 4,
  constraint: 5,
  index: 6,
  view: 7,
  materialized_view: 8,
  function: 9,
  procedure: 10,
  package_body: 11,
  trigger: 12,
  synonym: 13,
  db_link: 14,
  job: 15
}

/**
 * Sorts migration units topologically by object class AND intra-table REFERENCES
 * dependencies so parent tables always execute before child tables with FKs.
 */
export function orderMigrationUnitsForExecution(
  units: ConvertedUnitResult[]
): ConvertedUnitResult[] {
  const byKind = [...units].sort((a, b) => {
    const pa = KIND_PRIORITY[a.kind] ?? 99
    const pb = KIND_PRIORITY[b.kind] ?? 99
    if (pa !== pb) return pa - pb
    return a.objectName.localeCompare(b.objectName)
  })

  // Refine table ordering using REFERENCES <parent_table>
  const tables = byKind.filter((u) => u.kind === 'table')
  if (tables.length <= 1) return byKind

  const tableNames = new Set(tables.map((t) => t.objectName.toLowerCase()))
  const deps = new Map<string, Set<string>>()
  for (const t of tables) {
    const refs = new Set<string>()
    const re = /\bREFERENCES\s+(?:[A-Za-z_][A-Za-z0-9_$]*\.)?"?([A-Za-z_][A-Za-z0-9_$]*)"?/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(t.targetSql)) !== null) {
      const refName = m[1].toLowerCase()
      if (refName !== t.objectName.toLowerCase() && tableNames.has(refName)) {
        refs.add(refName)
      }
    }
    deps.set(t.objectName.toLowerCase(), refs)
  }

  const orderedTables: ConvertedUnitResult[] = []
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const tableByLower = new Map(tables.map((t) => [t.objectName.toLowerCase(), t]))

  const visit = (nameLower: string): void => {
    if (visited.has(nameLower) || visiting.has(nameLower)) return
    visiting.add(nameLower)
    for (const dep of deps.get(nameLower) ?? []) {
      visit(dep)
    }
    visiting.delete(nameLower)
    visited.add(nameLower)
    const tbl = tableByLower.get(nameLower)
    if (tbl) orderedTables.push(tbl)
  }

  for (const t of tables) {
    visit(t.objectName.toLowerCase())
  }

  const firstTableIdx = byKind.findIndex((u) => u.kind === 'table')
  const before = byKind.slice(0, firstTableIdx)
  const after = byKind.slice(firstTableIdx + tables.length)
  return [...before, ...orderedTables, ...after]
}

export function makeWarningId(objectId: string, ruleId: string, line: number): string {
  return `${objectId}:${ruleId}:${line}`
}

export function buildMigrationAssessmentReport(input: {
  projectName: string
  inventory: SourceInventoryObject[]
  units: ConvertedUnitResult[]
  validation: MigrationValidationReport | null
  acknowledgedWarningIds: ReadonlySet<string>
}): MigrationAssessmentReport {
  const statusBreakdown: Record<ConversionStatus, number> = {
    converted: 0,
    needs_semantic_review: 0,
    unsupported: 0,
    unanalyzable: 0
  }

  const unresolvedObjects: MigrationAssessmentReport['unresolvedObjects'] = []
  let unacknowledgedSemanticWarnings = 0

  for (const u of input.units) {
    statusBreakdown[u.overallStatus]++
    if (u.overallStatus === 'unsupported' || u.overallStatus === 'unanalyzable') {
      unresolvedObjects.push({
        objectName: u.objectName,
        kind: u.kind,
        reason: `Status is ${u.overallStatus}`
      })
    }
    for (const w of u.warnings) {
      if (w.recommendedStatus === 'needs_semantic_review') {
        const wId = makeWarningId(w.objectId, w.ruleId, w.line)
        if (!input.acknowledgedWarningIds.has(wId)) {
          unacknowledgedSemanticWarnings++
        }
      }
    }
  }

  if (input.validation) {
    for (const r of input.validation.objectResults) {
      if (!r.ok && !unresolvedObjects.some((x) => x.objectName === r.objectName)) {
        unresolvedObjects.push({
          objectName: r.objectName,
          kind: r.kind,
          reason: r.errorMessage || 'Validation execution failed'
        })
      }
    }
  }

  let readinessVerdict: ReadinessVerdict
  if (
    statusBreakdown.unsupported > 0 ||
    statusBreakdown.unanalyzable > 0 ||
    (input.validation && input.validation.failedObjects > 0)
  ) {
    readinessVerdict = 'blocked_unresolved'
  } else if (unacknowledgedSemanticWarnings > 0 || !input.validation) {
    readinessVerdict = 'review_required'
  } else {
    readinessVerdict = 'validated_and_reviewed'
  }

  return {
    projectName: input.projectName,
    generatedAt: new Date().toISOString(),
    readinessVerdict,
    totalSourceObjects: input.inventory.length,
    statusBreakdown,
    unacknowledgedSemanticWarnings,
    unresolvedObjects,
    validationSummary: {
      ran: Boolean(input.validation),
      passedObjects: input.validation?.passedObjects ?? 0,
      failedObjects: input.validation?.failedObjects ?? 0
    }
  }
}

export function renderAssessmentMarkdown(report: MigrationAssessmentReport): string {
  return [
    `# Migration Assessment Report: ${report.projectName}`,
    '',
    `- **Generated At**: ${report.generatedAt}`,
    `- **Readiness Verdict**: \`${report.readinessVerdict}\``,
    `- **Total Source Objects**: ${report.totalSourceObjects}`,
    `- **Unacknowledged Semantic Warnings**: ${report.unacknowledgedSemanticWarnings}`,
    '',
    '## Conversion Status Breakdown',
    '',
    `- Converted: ${report.statusBreakdown.converted}`,
    `- Needs Semantic Review: ${report.statusBreakdown.needs_semantic_review}`,
    `- Unsupported: ${report.statusBreakdown.unsupported}`,
    `- Unanalyzable: ${report.statusBreakdown.unanalyzable}`,
    '',
    '## Validation Summary',
    '',
    report.validationSummary.ran
      ? `- Passed Objects: ${report.validationSummary.passedObjects}\n- Failed Objects: ${report.validationSummary.failedObjects}`
      : '- Validation has not been executed yet.',
    '',
    ...(report.unresolvedObjects.length > 0
      ? [
          '## Unresolved Objects',
          '',
          ...report.unresolvedObjects.map((u) => `- \`${u.kind}\` **${u.objectName}**: ${u.reason}`)
        ]
      : [])
  ].join('\n')
}
