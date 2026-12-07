import type { DatabaseSync } from 'node:sqlite'
import { getDb } from '../client'
import type {
  ArtifactType,
  ExecutionOperationType,
  ExecutionStatus,
  WorkbenchArtifact,
  WorkbenchConnection,
  WorkbenchConnectionKind,
  WorkbenchExecution,
  WorkbenchProject,
  WorkbenchRule,
  WorkbenchSession
} from '@shared/types/workbench'

function resolveDb(dbOverride?: DatabaseSync): DatabaseSync {
  return dbOverride ?? getDb()
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

interface ProjectRow {
  id: string
  name: string
  description: string
  workbench_id: string
  notebook_id: string | null
  linked_folder_path: string | null
  is_trusted: number
  config_json: string
  created_at: number
  updated_at: number
}

function mapProjectRow(row: ProjectRow): WorkbenchProject {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    workbenchId: row.workbench_id,
    notebookId: row.notebook_id,
    linkedFolderPath: row.linked_folder_path,
    isTrusted: row.is_trusted === 1,
    config: parseJsonObject(row.config_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function upsertProject(
  project: WorkbenchProject,
  dbOverride?: DatabaseSync
): WorkbenchProject {
  const db = resolveDb(dbOverride)
  db.prepare(
    `INSERT INTO workbench_projects (
       id, name, description, workbench_id, notebook_id,
       linked_folder_path, is_trusted, config_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       workbench_id = excluded.workbench_id,
       notebook_id = excluded.notebook_id,
       linked_folder_path = excluded.linked_folder_path,
       is_trusted = excluded.is_trusted,
       config_json = excluded.config_json,
       updated_at = excluded.updated_at`
  ).run(
    project.id,
    project.name,
    project.description,
    project.workbenchId,
    project.notebookId,
    project.linkedFolderPath,
    project.isTrusted ? 1 : 0,
    JSON.stringify(project.config ?? {}),
    project.createdAt,
    project.updatedAt
  )
  return getProject(project.id, db)!
}

export function getProject(id: string, dbOverride?: DatabaseSync): WorkbenchProject | null {
  const db = resolveDb(dbOverride)
  const row = db
    .prepare('SELECT * FROM workbench_projects WHERE id = ?')
    .get(id) as ProjectRow | undefined
  return row ? mapProjectRow(row) : null
}

export function listProjects(
  workbenchId?: string,
  dbOverride?: DatabaseSync
): WorkbenchProject[] {
  const db = resolveDb(dbOverride)
  const rows = workbenchId
    ? (db
        .prepare(
          'SELECT * FROM workbench_projects WHERE workbench_id = ? ORDER BY updated_at DESC'
        )
        .all(workbenchId) as unknown as ProjectRow[])
    : (db
        .prepare('SELECT * FROM workbench_projects ORDER BY updated_at DESC')
        .all() as unknown as ProjectRow[])
  return rows.map(mapProjectRow)
}

export function deleteProject(id: string, dbOverride?: DatabaseSync): void {
  const db = resolveDb(dbOverride)
  db.prepare('DELETE FROM workbench_projects WHERE id = ?').run(id)
}

interface SessionRow {
  id: string
  project_id: string | null
  workbench_id: string
  title: string
  session_state_json: string
  opened_at: number
  last_active_at: number
}

function mapSessionRow(row: SessionRow): WorkbenchSession {
  return {
    id: row.id,
    projectId: row.project_id,
    workbenchId: row.workbench_id,
    title: row.title,
    state: parseJsonObject(row.session_state_json),
    openedAt: row.opened_at,
    lastActiveAt: row.last_active_at
  }
}

export function upsertSession(
  session: WorkbenchSession,
  dbOverride?: DatabaseSync
): WorkbenchSession {
  const db = resolveDb(dbOverride)
  db.prepare(
    `INSERT INTO workbench_sessions (
       id, project_id, workbench_id, title, session_state_json, opened_at, last_active_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       project_id = excluded.project_id,
       workbench_id = excluded.workbench_id,
       title = excluded.title,
       session_state_json = excluded.session_state_json,
       last_active_at = excluded.last_active_at`
  ).run(
    session.id,
    session.projectId,
    session.workbenchId,
    session.title,
    JSON.stringify(session.state ?? {}),
    session.openedAt,
    session.lastActiveAt
  )
  return getSession(session.id, db)!
}

export function getSession(id: string, dbOverride?: DatabaseSync): WorkbenchSession | null {
  const db = resolveDb(dbOverride)
  const row = db
    .prepare('SELECT * FROM workbench_sessions WHERE id = ?')
    .get(id) as SessionRow | undefined
  return row ? mapSessionRow(row) : null
}

export function listSessions(
  filter?: { workbenchId?: string; projectId?: string },
  dbOverride?: DatabaseSync
): WorkbenchSession[] {
  const db = resolveDb(dbOverride)
  const clauses: string[] = []
  const params: string[] = []
  if (filter?.workbenchId) {
    clauses.push('workbench_id = ?')
    params.push(filter.workbenchId)
  }
  if (filter?.projectId) {
    clauses.push('project_id = ?')
    params.push(filter.projectId)
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM workbench_sessions ${where} ORDER BY last_active_at DESC`)
    .all(...params) as unknown as SessionRow[]
  return rows.map(mapSessionRow)
}

export function deleteSession(id: string, dbOverride?: DatabaseSync): void {
  const db = resolveDb(dbOverride)
  db.prepare('DELETE FROM workbench_sessions WHERE id = ?').run(id)
}

interface ArtifactRow {
  id: string
  project_id: string | null
  workbench_id: string
  type: string
  name: string
  description: string
  content_type: string
  asset_id: string | null
  inline_content: string | null
  plain_text: string
  metadata_json: string
  created_at: number
  updated_at: number
}

function mapArtifactRow(row: ArtifactRow): WorkbenchArtifact {
  return {
    id: row.id,
    projectId: row.project_id,
    workbenchId: row.workbench_id,
    type: row.type as ArtifactType,
    name: row.name,
    description: row.description,
    contentType: row.content_type,
    assetId: row.asset_id,
    inlineContent: row.inline_content,
    plainText: row.plain_text,
    metadata: parseJsonObject(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function insertOrUpdateArtifactRow(
  artifact: WorkbenchArtifact,
  dbOverride?: DatabaseSync
): WorkbenchArtifact {
  const db = resolveDb(dbOverride)
  db.prepare(
    `INSERT INTO workbench_artifacts (
       id, project_id, workbench_id, type, name, description, content_type,
       asset_id, inline_content, plain_text, metadata_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       project_id = excluded.project_id,
       workbench_id = excluded.workbench_id,
       type = excluded.type,
       name = excluded.name,
       description = excluded.description,
       content_type = excluded.content_type,
       asset_id = excluded.asset_id,
       inline_content = excluded.inline_content,
       plain_text = excluded.plain_text,
       metadata_json = excluded.metadata_json,
       updated_at = excluded.updated_at`
  ).run(
    artifact.id,
    artifact.projectId,
    artifact.workbenchId,
    artifact.type,
    artifact.name,
    artifact.description,
    artifact.contentType,
    artifact.assetId,
    artifact.inlineContent,
    artifact.plainText,
    JSON.stringify(artifact.metadata ?? {}),
    artifact.createdAt,
    artifact.updatedAt
  )
  return getArtifactRow(artifact.id, db)!
}

export function getArtifactRow(id: string, dbOverride?: DatabaseSync): WorkbenchArtifact | null {
  const db = resolveDb(dbOverride)
  const row = db
    .prepare('SELECT * FROM workbench_artifacts WHERE id = ?')
    .get(id) as ArtifactRow | undefined
  return row ? mapArtifactRow(row) : null
}

export function listArtifactRows(
  filter?: { projectId?: string; workbenchId?: string; type?: ArtifactType; limit?: number },
  dbOverride?: DatabaseSync
): WorkbenchArtifact[] {
  const db = resolveDb(dbOverride)
  const clauses: string[] = []
  const params: Array<string | number> = []
  if (filter?.projectId) {
    clauses.push('project_id = ?')
    params.push(filter.projectId)
  }
  if (filter?.workbenchId) {
    clauses.push('workbench_id = ?')
    params.push(filter.workbenchId)
  }
  if (filter?.type) {
    clauses.push('type = ?')
    params.push(filter.type)
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = Math.max(1, Math.min(filter?.limit ?? 200, 5000))
  params.push(limit)
  const rows = db
    .prepare(`SELECT * FROM workbench_artifacts ${where} ORDER BY updated_at DESC LIMIT ?`)
    .all(...params) as unknown as ArtifactRow[]
  return rows.map(mapArtifactRow)
}

function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-zA-Z0-9_.-]/g, ''))
    .filter(Boolean)
  if (tokens.length === 0) return ''
  return tokens.map((t) => `"${t}"*`).join(' AND ')
}

export function searchWorkbenchArtifacts(
  query: string,
  limit: number = 50,
  dbOverride?: DatabaseSync
): WorkbenchArtifact[] {
  const db = resolveDb(dbOverride)
  const safeLimit = Math.max(1, Math.min(limit, 200))
  const ftsQuery = sanitizeFtsQuery(query)
  if (!ftsQuery) {
    return listArtifactRows({ limit: safeLimit }, db)
  }
  const rows = db
    .prepare(
      `SELECT a.*
       FROM workbench_artifacts_fts f
       JOIN workbench_artifacts a ON a.id = f.artifact_id
       WHERE workbench_artifacts_fts MATCH ?
       ORDER BY rank, a.updated_at DESC
       LIMIT ?`
    )
    .all(ftsQuery, safeLimit) as unknown as ArtifactRow[]
  return rows.map(mapArtifactRow)
}

export function deleteArtifactRow(id: string, dbOverride?: DatabaseSync): void {
  const db = resolveDb(dbOverride)
  db.prepare('DELETE FROM workbench_artifacts WHERE id = ?').run(id)
}

interface ExecutionRow {
  id: string
  project_id: string | null
  workbench_id: string
  operation_type: string
  command_summary: string
  cwd: string | null
  status: string
  started_at: number
  finished_at: number | null
  duration_ms: number | null
  exit_code: number | null
  stdout_preview: string
  stderr_preview: string
  output_artifact_id: string | null
  input_metadata_json: string
  output_metadata_json: string
  error_summary: string | null
}

function mapExecutionRow(row: ExecutionRow): WorkbenchExecution {
  return {
    id: row.id,
    projectId: row.project_id,
    workbenchId: row.workbench_id,
    operationType: row.operation_type as ExecutionOperationType,
    commandSummary: row.command_summary,
    cwd: row.cwd,
    status: row.status as ExecutionStatus,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs: row.duration_ms,
    exitCode: row.exit_code,
    stdoutPreview: row.stdout_preview,
    stderrPreview: row.stderr_preview,
    outputArtifactId: row.output_artifact_id,
    inputMetadata: parseJsonObject(row.input_metadata_json),
    outputMetadata: parseJsonObject(row.output_metadata_json),
    errorSummary: row.error_summary
  }
}

export function insertExecution(exec: WorkbenchExecution, dbOverride?: DatabaseSync): void {
  const db = resolveDb(dbOverride)
  db.prepare(
    `INSERT INTO workbench_executions (
       id, project_id, workbench_id, operation_type, command_summary, cwd, status,
       started_at, finished_at, duration_ms, exit_code, stdout_preview, stderr_preview,
       output_artifact_id, input_metadata_json, output_metadata_json, error_summary
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    exec.id,
    exec.projectId,
    exec.workbenchId,
    exec.operationType,
    exec.commandSummary,
    exec.cwd,
    exec.status,
    exec.startedAt,
    exec.finishedAt,
    exec.durationMs,
    exec.exitCode,
    exec.stdoutPreview,
    exec.stderrPreview,
    exec.outputArtifactId,
    JSON.stringify(exec.inputMetadata ?? {}),
    JSON.stringify(exec.outputMetadata ?? {}),
    exec.errorSummary
  )
}

export function updateExecution(
  id: string,
  patch: Partial<WorkbenchExecution>,
  dbOverride?: DatabaseSync
): void {
  const db = resolveDb(dbOverride)
  const assignments: string[] = []
  const values: Array<string | number | null> = []

  if (patch.status !== undefined) {
    assignments.push('status = ?')
    values.push(patch.status)
  }
  if (patch.finishedAt !== undefined) {
    assignments.push('finished_at = ?')
    values.push(patch.finishedAt)
  }
  if (patch.durationMs !== undefined) {
    assignments.push('duration_ms = ?')
    values.push(patch.durationMs)
  }
  if (patch.exitCode !== undefined) {
    assignments.push('exit_code = ?')
    values.push(patch.exitCode)
  }
  if (patch.stdoutPreview !== undefined) {
    assignments.push('stdout_preview = ?')
    values.push(patch.stdoutPreview)
  }
  if (patch.stderrPreview !== undefined) {
    assignments.push('stderr_preview = ?')
    values.push(patch.stderrPreview)
  }
  if (patch.outputArtifactId !== undefined) {
    assignments.push('output_artifact_id = ?')
    values.push(patch.outputArtifactId)
  }
  if (patch.outputMetadata !== undefined) {
    assignments.push('output_metadata_json = ?')
    values.push(JSON.stringify(patch.outputMetadata))
  }
  if (patch.errorSummary !== undefined) {
    assignments.push('error_summary = ?')
    values.push(patch.errorSummary)
  }

  if (assignments.length === 0) return
  values.push(id)
  db.prepare(`UPDATE workbench_executions SET ${assignments.join(', ')} WHERE id = ?`).run(...values)
}

export function getExecution(id: string, dbOverride?: DatabaseSync): WorkbenchExecution | null {
  const db = resolveDb(dbOverride)
  const row = db
    .prepare('SELECT * FROM workbench_executions WHERE id = ?')
    .get(id) as ExecutionRow | undefined
  return row ? mapExecutionRow(row) : null
}

export function listExecutions(
  filter?: { projectId?: string; workbenchId?: string; limit?: number },
  dbOverride?: DatabaseSync
): WorkbenchExecution[] {
  const db = resolveDb(dbOverride)
  const clauses: string[] = []
  const params: Array<string | number> = []
  if (filter?.projectId) {
    clauses.push('project_id = ?')
    params.push(filter.projectId)
  }
  if (filter?.workbenchId) {
    clauses.push('workbench_id = ?')
    params.push(filter.workbenchId)
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = Math.max(1, Math.min(filter?.limit ?? 100, 500))
  params.push(limit)
  const rows = db
    .prepare(`SELECT * FROM workbench_executions ${where} ORDER BY started_at DESC LIMIT ?`)
    .all(...params) as unknown as ExecutionRow[]
  return rows.map(mapExecutionRow)
}

interface ConnectionRow {
  id: string
  workbench_id: string
  project_id: string | null
  connection_type: string
  display_name: string
  read_only: number
  configuration_json: string
  secret_key_ref: string | null
  created_at: number
  updated_at: number
}

function mapConnectionRow(row: ConnectionRow): Omit<WorkbenchConnection, 'hasSecret'> {
  return {
    id: row.id,
    workbenchId: row.workbench_id,
    projectId: row.project_id,
    connectionType: row.connection_type as WorkbenchConnectionKind,
    displayName: row.display_name,
    readOnly: row.read_only === 1,
    configuration: parseJsonObject(row.configuration_json),
    secretKeyRef: row.secret_key_ref,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function upsertConnection(
  conn: Omit<WorkbenchConnection, 'hasSecret'>,
  dbOverride?: DatabaseSync
): void {
  const db = resolveDb(dbOverride)
  db.prepare(
    `INSERT INTO workbench_connections (
       id, workbench_id, project_id, connection_type, display_name, read_only,
       configuration_json, secret_key_ref, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       workbench_id = excluded.workbench_id,
       project_id = excluded.project_id,
       connection_type = excluded.connection_type,
       display_name = excluded.display_name,
       read_only = excluded.read_only,
       configuration_json = excluded.configuration_json,
       secret_key_ref = excluded.secret_key_ref,
       updated_at = excluded.updated_at`
  ).run(
    conn.id,
    conn.workbenchId,
    conn.projectId,
    conn.connectionType,
    conn.displayName,
    conn.readOnly ? 1 : 0,
    JSON.stringify(conn.configuration ?? {}),
    conn.secretKeyRef,
    conn.createdAt,
    conn.updatedAt
  )
}

export function getConnectionRow(
  id: string,
  dbOverride?: DatabaseSync
): Omit<WorkbenchConnection, 'hasSecret'> | null {
  const db = resolveDb(dbOverride)
  const row = db
    .prepare('SELECT * FROM workbench_connections WHERE id = ?')
    .get(id) as ConnectionRow | undefined
  return row ? mapConnectionRow(row) : null
}

export function listConnectionRows(
  workbenchId?: string,
  projectId?: string,
  dbOverride?: DatabaseSync
): Omit<WorkbenchConnection, 'hasSecret'>[] {
  const db = resolveDb(dbOverride)
  const clauses: string[] = []
  const params: string[] = []
  if (workbenchId) {
    clauses.push('workbench_id = ?')
    params.push(workbenchId)
  }
  if (projectId) {
    clauses.push('project_id = ?')
    params.push(projectId)
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM workbench_connections ${where} ORDER BY updated_at DESC`)
    .all(...params) as unknown as ConnectionRow[]
  return rows.map(mapConnectionRow)
}

export function deleteConnectionRow(id: string, dbOverride?: DatabaseSync): void {
  const db = resolveDb(dbOverride)
  db.prepare('DELETE FROM workbench_connections WHERE id = ?').run(id)
}

interface RuleRow {
  id: string
  workbench_id: string
  project_id: string | null
  name: string
  rule_type: string
  source_pattern: string
  target_pattern: string
  configuration_json: string
  enabled: number
  created_at: number
  updated_at: number
}

function mapRuleRow(row: RuleRow): WorkbenchRule {
  return {
    id: row.id,
    workbenchId: row.workbench_id,
    projectId: row.project_id,
    name: row.name,
    ruleType: row.rule_type,
    sourcePattern: row.source_pattern,
    targetPattern: row.target_pattern,
    configuration: parseJsonObject(row.configuration_json),
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function upsertRule(rule: WorkbenchRule, dbOverride?: DatabaseSync): WorkbenchRule {
  const db = resolveDb(dbOverride)
  db.prepare(
    `INSERT INTO workbench_rules (
       id, workbench_id, project_id, name, rule_type, source_pattern, target_pattern,
       configuration_json, enabled, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       workbench_id = excluded.workbench_id,
       project_id = excluded.project_id,
       name = excluded.name,
       rule_type = excluded.rule_type,
       source_pattern = excluded.source_pattern,
       target_pattern = excluded.target_pattern,
       configuration_json = excluded.configuration_json,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`
  ).run(
    rule.id,
    rule.workbenchId,
    rule.projectId,
    rule.name,
    rule.ruleType,
    rule.sourcePattern,
    rule.targetPattern,
    JSON.stringify(rule.configuration ?? {}),
    rule.enabled ? 1 : 0,
    rule.createdAt,
    rule.updatedAt
  )
  const row = db
    .prepare('SELECT * FROM workbench_rules WHERE id = ?')
    .get(rule.id) as unknown as RuleRow
  return mapRuleRow(row)
}

export function listRules(
  workbenchId: string,
  projectId?: string | null,
  dbOverride?: DatabaseSync
): WorkbenchRule[] {
  const db = resolveDb(dbOverride)
  if (projectId !== undefined && projectId !== null) {
    const rows = db
      .prepare(
        `SELECT * FROM workbench_rules
         WHERE workbench_id = ? AND (project_id = ? OR project_id IS NULL)
         ORDER BY updated_at DESC`
      )
      .all(workbenchId, projectId) as unknown as RuleRow[]
    return rows.map(mapRuleRow)
  }
  const rows = db
    .prepare('SELECT * FROM workbench_rules WHERE workbench_id = ? ORDER BY updated_at DESC')
    .all(workbenchId) as unknown as RuleRow[]
  return rows.map(mapRuleRow)
}

export function deleteRule(id: string, dbOverride?: DatabaseSync): void {
  const db = resolveDb(dbOverride)
  db.prepare('DELETE FROM workbench_rules WHERE id = ?').run(id)
}
