export type WorkbenchCategory =
  | 'development'
  | 'database'
  | 'data'
  | 'diagrams'
  | 'infrastructure'
  | 'automation'
  | 'security'
  | 'documents'
  | 'ai'
  | 'learning'

export type WorkbenchPermission =
  | 'filesystem:read'
  | 'filesystem:write'
  | 'network:outbound'
  | 'database:read'
  | 'database:write'
  | 'process:execute'
  | 'secrets:read'
  | 'artifacts:read'
  | 'artifacts:write'
  | 'ai:invoke'
  | 'mcp:connect'

export type ArtifactType =
  | 'database.schema'
  | 'database.query'
  | 'database.result'
  | 'database.migration'
  | 'api.openapi'
  | 'api.collection'
  | 'api.response'
  | 'api.test-report'
  | 'data.csv'
  | 'data.profile'
  | 'code.source'
  | 'code.diff'
  | 'code.dto'
  | 'diagram.dbml'
  | 'diagram.mermaid'
  | 'diagram.graphviz'
  | 'diagram.svg'
  | 'document.pdf'
  | 'security.report'
  | 'automation.workflow'
  | 'testing.report'

export interface WorkbenchManifest {
  id: string // e.g. 'diagrams.modeling', 'code.workbench', 'database.studio', 'database.migration', 'api.studio'
  name: string
  shortName: string
  code: string // Indexed Spec Stamp e.g. 'WB-DIAG', 'WB-CODE', 'WB-SQL', 'WB-MIG', 'WB-API'
  description: string
  version: string
  category: WorkbenchCategory
  icon: string
  capabilities: readonly string[]
  permissions: readonly WorkbenchPermission[]
  supportedFileTypes?: readonly string[]
  producedArtifacts?: readonly ArtifactType[]
  consumedArtifacts?: readonly ArtifactType[]
  defaultPanels?: {
    explorer?: boolean
    inspector?: boolean
    console?: boolean
  }
}

export type QuickToolCategory =
  | 'text'
  | 'conversion'
  | 'datetime'
  | 'identifiers'
  | 'web'
  | 'security'
  | 'math'
  | 'design'

export interface QuickToolManifest {
  id: string // e.g. 'qt.json-format', 'qt.jwt-inspect'
  name: string
  code: string // Indexed Spec Stamp e.g. 'QT-JSON', 'QT-JWT'
  description: string
  category: QuickToolCategory
  keywords: readonly string[]
  inputContentTypes: readonly string[]
  outputContentTypes: readonly string[]
  producesArtifactType?: ArtifactType
}

export interface WorkbenchProject {
  id: string
  name: string
  description: string
  workbenchId: string
  notebookId: string | null
  linkedFolderPath: string | null
  isTrusted: boolean
  config: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export interface WorkbenchSession {
  id: string
  projectId: string | null
  workbenchId: string
  title: string
  state: Record<string, unknown>
  openedAt: number
  lastActiveAt: number
}

export interface WorkbenchArtifact {
  id: string
  projectId: string | null
  workbenchId: string
  type: ArtifactType
  name: string
  description: string
  contentType: string
  assetId: string | null // SHA-256 asset id in workspace/assets/ when > 64 KB or binary
  inlineContent: string | null // UTF-8 inline payload when <= 64 KB text
  plainText: string // FTS5 searchable summary/text
  metadata: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export type ExecutionOperationType =
  | 'executable'
  | 'node-script'
  | 'python-script'
  | 'shell'
  | 'sql-query'
  | 'http-request'
  | 'migration-run'
  | 'api-test'
  | 'task'

export type ExecutionStatus =
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'interrupted'

export interface WorkbenchExecution {
  id: string
  projectId: string | null
  workbenchId: string
  operationType: ExecutionOperationType
  commandSummary: string
  cwd: string | null
  status: ExecutionStatus
  startedAt: number
  finishedAt: number | null
  durationMs: number | null
  exitCode: number | null
  stdoutPreview: string
  stderrPreview: string
  outputArtifactId: string | null
  inputMetadata: Record<string, unknown>
  outputMetadata: Record<string, unknown>
  errorSummary: string | null
}

export type DatabaseEngine =
  | 'postgres'
  | 'pglite'
  | 'oracle'
  | 'sqlite'
  | 'mysql'
  | 'mariadb'
  | 'mssql'

export type WorkbenchConnectionKind = DatabaseEngine | 'http-env' | 'docker' | 'k8s'

export interface WorkbenchConnection {
  id: string
  workbenchId: string
  projectId: string | null
  connectionType: WorkbenchConnectionKind
  displayName: string
  readOnly: boolean
  configuration: Record<string, unknown>
  secretKeyRef: string | null
  hasSecret: boolean
  createdAt: number
  updatedAt: number
}

export interface WorkbenchTemplate {
  id: string
  workbenchId: string
  name: string
  description: string
  templateType: string
  content: string
  metadata: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export interface WorkbenchRule {
  id: string
  workbenchId: string
  projectId: string | null
  name: string
  ruleType: string
  sourcePattern: string
  targetPattern: string
  configuration: Record<string, unknown>
  enabled: boolean
  createdAt: number
  updatedAt: number
}
