export type MigrationEngineId = 'builtin-ts' | 'ora2pg' | 'transqlate' | 'sqlglot'

export type MigrationObjectKind =
  | 'table'
  | 'sequence'
  | 'view'
  | 'materialized_view'
  | 'index'
  | 'constraint'
  | 'function'
  | 'procedure'
  | 'package_spec'
  | 'package_body'
  | 'trigger'
  | 'type'
  | 'synonym'
  | 'db_link'
  | 'job'

export type ConversionStatus =
  | 'converted'
  | 'needs_semantic_review'
  | 'unsupported'
  | 'unanalyzable'

export type CompatibilityComplexity = 'low' | 'medium' | 'high' | 'manual-redesign'

export interface SourceInventoryObject {
  id: string
  fileName: string
  schema: string | null
  name: string
  kind: MigrationObjectKind
  startLine: number
  endLine: number
  sourceSql: string
  columnCount?: number
  dependencies: string[]
}

export interface CompatibilityFinding {
  ruleId: string
  objectId: string
  objectName: string
  fileName: string
  line: number
  severity: 'info' | 'warning' | 'error'
  recommendedStatus: ConversionStatus
  complexity: CompatibilityComplexity
  message: string
  snippet: string
}

export interface MigrationConversionRule {
  id: string
  name: string
  description: string
  pattern: string
  flags: string
  replacement: string
  enabled: boolean
  builtIn: boolean
  objectKinds?: MigrationObjectKind[]
  category: 'datatype' | 'function' | 'syntax' | 'plsql' | 'custom'
}

export interface AppliedRuleRecord {
  ruleId: string
  line: number
  explanation: string
}

export interface ConvertedUnitResult {
  objectId: string
  objectName: string
  kind: MigrationObjectKind
  targetSql: string
  overallStatus: ConversionStatus
  appliedRules: AppliedRuleRecord[]
  warnings: CompatibilityFinding[]
}

export interface MigrationEngineStatus {
  id: MigrationEngineId
  label: string
  available: boolean
  executable: string
  version: string | null
  diagnostic?: string
}

export interface MigrationRunSummary {
  runId: string
  projectId: string
  engineId: MigrationEngineId
  startedAt: number
  finishedAt: number
  totalObjects: number
  statusBreakdown: Record<ConversionStatus, number>
  results: ConvertedUnitResult[]
  targetArtifactIds: string[]
  stdoutPreview?: string
  stderrPreview?: string
}
