export type DatabaseEngine =
  | 'pglite'
  | 'postgres'
  | 'oracle'
  | 'sqlite'
  | 'mysql'
  | 'mariadb'
  | 'mssql'

export interface DatabaseConnectionConfig {
  host?: string
  port?: number
  database?: string
  serviceName?: string
  username?: string
  filePath?: string
  ssl?: boolean
  oracleMode?: 'thin' | 'thick'
  instantClientDir?: string
  defaultSchema?: string
}

export interface WorkbenchDatabaseConnection {
  id: string
  projectId: string | null
  name: string
  engine: DatabaseEngine
  config: DatabaseConnectionConfig
  readOnly: boolean
  hasSecret: boolean
  ephemeralSecret: boolean
  builtIn?: boolean
  createdAt: number
  updatedAt: number
}

export interface SaveDbConnectionInput {
  id?: string
  projectId?: string | null
  name: string
  engine: DatabaseEngine
  config: DatabaseConnectionConfig
  password?: string | null
  readOnly?: boolean
  ephemeralSecret?: boolean
}

export interface DatabaseColumnInfo {
  name: string
  dataType: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isUnique: boolean
  comment?: string | null
}

export interface DatabaseForeignKeyInfo {
  name: string
  column: string
  referencedSchema: string
  referencedTable: string
  referencedColumn: string
  onDelete?: string | null
  onUpdate?: string | null
}

export interface DatabaseIndexInfo {
  name: string
  columns: string[]
  isUnique: boolean
  isPrimary: boolean
  definition?: string | null
}

export interface DatabaseTableInfo {
  schema: string
  name: string
  kind: 'table' | 'view' | 'materialized_view'
  rowCountEstimate: number | null
  columns: DatabaseColumnInfo[]
  primaryKeys: string[]
  foreignKeys: DatabaseForeignKeyInfo[]
  indexes: DatabaseIndexInfo[]
  ddl?: string | null
}

export interface DatabaseRoutineInfo {
  schema: string
  name: string
  kind: 'function' | 'procedure' | 'package' | 'package_body' | 'sequence'
  returnType?: string | null
  language?: string | null
  definition?: string | null
}

export interface DatabaseTriggerInfo {
  schema: string
  name: string
  tableName: string
  timing: string
  event: string
  definition?: string | null
}

export interface DatabaseSchemaNode {
  name: string
  tables: DatabaseTableInfo[]
  views: DatabaseTableInfo[]
  routines: DatabaseRoutineInfo[]
  triggers: DatabaseTriggerInfo[]
}

export interface DatabaseCatalogSnapshot {
  connectionId: string
  engine: DatabaseEngine
  databaseName: string
  introspectedAt: string
  schemas: DatabaseSchemaNode[]
}

export type DatabaseCellValue =
  | { kind: 'null' }
  | { kind: 'empty-string' }
  | { kind: 'number'; value: number }
  | { kind: 'bigint'; text: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'string'; text: string }
  | { kind: 'bytes'; byteLength: number; hexPreview: string }
  | { kind: 'json'; text: string }
  | { kind: 'date'; iso: string }

export interface DatabaseColumnMeta {
  name: string
  dataType?: string
}

export interface DatabaseQueryResult {
  queryRunId: string
  connectionId: string
  columns: DatabaseColumnMeta[]
  rows: DatabaseCellValue[][]
  rowCount: number
  truncated: boolean
  durationMs: number
  statementKind: string
  notice?: string
}

export interface NormalizedExplainNode {
  id: string
  operation: string
  relation?: string
  costEstimate?: number
  actualTimeMs?: number
  estimatedRows?: number
  actualRows?: number
  filter?: string
  children: NormalizedExplainNode[]
}

export interface DatabaseExplainResult {
  engine: DatabaseEngine
  rawPlan: string
  rootNodes: NormalizedExplainNode[]
  durationMs: number
}

export interface DatabaseTestConnectionResult {
  ok: boolean
  latencyMs: number
  serverVersion?: string
  error?: string
}

export interface SqlSnippetRecord {
  id: string
  name: string
  description: string
  dialect: DatabaseEngine | 'any'
  sql: string
  createdAt: number
  updatedAt: number
}
