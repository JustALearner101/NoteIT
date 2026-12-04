import { randomUUID } from 'node:crypto'
import { redactDatabaseSecrets } from '../../../shared/db-workbench/connection-uri'
import {
  buildGridMutationBatch,
  type GridRowMutation
} from '../../../shared/db-workbench/grid-mutations-export'
import type {
  DatabaseCatalogSnapshot,
  DatabaseConnectionConfig,
  DatabaseEngine,
  DatabaseExplainResult,
  DatabaseQueryResult,
  DatabaseTestConnectionResult,
  SaveDbConnectionInput,
  SqlSnippetRecord,
  WorkbenchDatabaseConnection
} from '../../../shared/db-workbench/types'
import { getDb } from '../../db/client'
import {
  deleteConnectionRow,
  getConnectionRow,
  insertExecution,
  listConnectionRows,
  upsertConnection
} from '../../db/repository/workbench.repository'
import { deleteSecret, getSecret, hasSecret, setSecret } from '../secret.service'
import { mariadbAdapter, mysqlAdapter } from './adapters/mysql.adapter'
import { mssqlAdapter } from './adapters/mssql.adapter'
import { oracleAdapter } from './adapters/oracle.adapter'
import { pgliteAdapter, postgresAdapter } from './adapters/pglite-postgres.adapter'
import type {
  DatabaseDriverAdapter,
  DbDriverSession,
  QueryExecutionOptions,
  ResolvedDbConnection
} from './driver-types'

export const BUILTIN_PGLITE_SANDBOX_ID = 'wb-db-local-pglite-sandbox'
const DB_WORKBENCH_ID = 'database.studio'

const ADAPTERS: Record<DatabaseEngine, DatabaseDriverAdapter> = {
  pglite: pgliteAdapter,
  postgres: postgresAdapter,
  sqlite: sqliteAdapterPlaceholder(),
  oracle: oracleAdapter,
  mysql: mysqlAdapter,
  mariadb: mariadbAdapter,
  mssql: mssqlAdapter
}

import { sqliteAdapter } from './adapters/sqlite.adapter'
function sqliteAdapterPlaceholder(): DatabaseDriverAdapter {
  return sqliteAdapter
}

const ephemeralSecrets = new Map<string, string>()
const activeSessions = new Map<string, DbDriverSession>()
const activeQueryAbortControllers = new Map<string, AbortController>()

function getSecretKeyName(connectionId: string): string {
  return `wb.conn.${connectionId}`
}

function stripPasswordFromConfig(config: DatabaseConnectionConfig): DatabaseConnectionConfig {
  const clone = { ...config } as Record<string, unknown>
  delete clone.password
  delete clone.secret
  return clone as DatabaseConnectionConfig
}

function getBuiltInSandboxProfile(): WorkbenchDatabaseConnection {
  return {
    id: BUILTIN_PGLITE_SANDBOX_ID,
    projectId: null,
    name: 'Local Sandbox (PGlite)',
    engine: 'pglite',
    config: {
      filePath: 'memory://sandbox',
      database: 'postgres'
    },
    readOnly: false,
    hasSecret: false,
    ephemeralSecret: false,
    builtIn: true,
    createdAt: 0,
    updatedAt: 0
  }
}

export function listDatabaseConnections(projectId?: string | null): WorkbenchDatabaseConnection[] {
  const rows = listConnectionRows(DB_WORKBENCH_ID, projectId ?? undefined)
  const mapped: WorkbenchDatabaseConnection[] = rows.map((row) => {
    const cfg = (row.configuration ?? {}) as DatabaseConnectionConfig & { ephemeralSecret?: boolean }
    const isEphemeral = Boolean(cfg.ephemeralSecret)
    const hasEphemeral = ephemeralSecrets.has(row.id)
    const hasStored = row.secretKeyRef ? hasSecret(row.secretKeyRef) : false
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.displayName,
      engine: row.connectionType as DatabaseEngine,
      config: stripPasswordFromConfig(cfg),
      readOnly: row.readOnly,
      hasSecret: isEphemeral ? hasEphemeral : hasStored,
      ephemeralSecret: isEphemeral,
      builtIn: false,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    }
  })

  return [getBuiltInSandboxProfile(), ...mapped]
}

export function saveDatabaseConnection(input: SaveDbConnectionInput): WorkbenchDatabaseConnection {
  const id = input.id?.trim() || `dbconn-${randomUUID().slice(0, 12)}`
  const existing = getConnectionRow(id)
  const now = Date.now()
  const isEphemeral = Boolean(input.ephemeralSecret)

  const sanitizedConfig: DatabaseConnectionConfig & { ephemeralSecret?: boolean } = {
    ...stripPasswordFromConfig(input.config),
    ...(isEphemeral ? { ephemeralSecret: true } : {})
  }

  let secretKeyRef: string | null = existing?.secretKeyRef ?? null

  if (isEphemeral) {
    // Purge any persistent secret if switched to ephemeral
    if (secretKeyRef) {
      deleteSecret(secretKeyRef)
    }
    deleteSecret(getSecretKeyName(id))
    secretKeyRef = null
    if (input.password !== undefined) {
      if (input.password && input.password.length > 0) {
        ephemeralSecrets.set(id, input.password)
      } else {
        ephemeralSecrets.delete(id)
      }
    }
  } else {
    ephemeralSecrets.delete(id)
    if (input.password && input.password.length > 0) {
      secretKeyRef = getSecretKeyName(id)
      setSecret(secretKeyRef, input.password)
    }
  }

  upsertConnection({
    id,
    workbenchId: DB_WORKBENCH_ID,
    projectId: input.projectId ?? null,
    connectionType: input.engine,
    displayName: input.name.trim() || 'Untitled Connection',
    readOnly: Boolean(input.readOnly),
    configuration: sanitizedConfig as Record<string, unknown>,
    secretKeyRef,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  })

  // Close stale pooled session if config changed
  const existingSession = activeSessions.get(id)
  if (existingSession) {
    activeSessions.delete(id)
    void ADAPTERS[existingSession.engine].closeSession(existingSession).catch(() => undefined)
  }

  const hasAnySecret = isEphemeral
    ? ephemeralSecrets.has(id)
    : Boolean(secretKeyRef && hasSecret(secretKeyRef))

  return {
    id,
    projectId: input.projectId ?? null,
    name: input.name.trim() || 'Untitled Connection',
    engine: input.engine,
    config: stripPasswordFromConfig(sanitizedConfig),
    readOnly: Boolean(input.readOnly),
    hasSecret: hasAnySecret,
    ephemeralSecret: isEphemeral,
    builtIn: false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  }
}

export function deleteDatabaseConnection(connectionId: string): { ok: boolean } {
  if (connectionId === BUILTIN_PGLITE_SANDBOX_ID) {
    return { ok: false }
  }
  const existing = getConnectionRow(connectionId)
  if (existing?.secretKeyRef) {
    deleteSecret(existing.secretKeyRef)
  }
  deleteSecret(getSecretKeyName(connectionId))
  ephemeralSecrets.delete(connectionId)

  const session = activeSessions.get(connectionId)
  if (session) {
    activeSessions.delete(connectionId)
    void ADAPTERS[session.engine].closeSession(session).catch(() => undefined)
  }

  deleteConnectionRow(connectionId)
  return { ok: true }
}

function resolveConnection(connectionId: string): ResolvedDbConnection {
  if (connectionId === BUILTIN_PGLITE_SANDBOX_ID) {
    const sandbox = getBuiltInSandboxProfile()
    return {
      id: sandbox.id,
      engine: 'pglite',
      config: sandbox.config,
      readOnly: false,
      secret: null
    }
  }

  const row = getConnectionRow(connectionId)
  if (!row) {
    throw new Error(`Database connection '${connectionId}' not found`)
  }
  const cfg = (row.configuration ?? {}) as DatabaseConnectionConfig & { ephemeralSecret?: boolean }
  const secret = cfg.ephemeralSecret
    ? (ephemeralSecrets.get(connectionId) ?? null)
    : row.secretKeyRef
      ? getSecret(row.secretKeyRef)
      : null

  return {
    id: row.id,
    engine: row.connectionType as DatabaseEngine,
    config: stripPasswordFromConfig(cfg),
    readOnly: row.readOnly,
    secret
  }
}

async function getOrOpenSession(connectionId: string): Promise<DbDriverSession> {
  const existing = activeSessions.get(connectionId)
  if (existing) return existing

  const resolved = resolveConnection(connectionId)
  const adapter = ADAPTERS[resolved.engine]
  const session = await adapter.openSession(resolved)
  activeSessions.set(connectionId, session)
  return session
}

export async function testDatabaseConnection(
  inputOrId: string | SaveDbConnectionInput
): Promise<DatabaseTestConnectionResult> {
  if (typeof inputOrId === 'string') {
    const resolved = resolveConnection(inputOrId)
    return ADAPTERS[resolved.engine].testConnection(resolved)
  }

  let secret = inputOrId.password ?? null
  if (!secret && inputOrId.id) {
    try {
      secret = resolveConnection(inputOrId.id).secret
    } catch {
      secret = null
    }
  }

  return ADAPTERS[inputOrId.engine].testConnection({
    id: inputOrId.id ?? 'test-probe',
    engine: inputOrId.engine,
    config: stripPasswordFromConfig(inputOrId.config),
    readOnly: Boolean(inputOrId.readOnly),
    secret
  })
}

export async function introspectDatabaseCatalog(connectionId: string): Promise<DatabaseCatalogSnapshot> {
  const session = await getOrOpenSession(connectionId)
  return ADAPTERS[session.engine].introspectCatalog(session, connectionId)
}

export async function executeDatabaseQuery(
  connectionId: string,
  sql: string,
  options?: Omit<QueryExecutionOptions, 'signal'>
): Promise<DatabaseQueryResult> {
  const session = await getOrOpenSession(connectionId)
  const queryRunId = options?.queryRunId ?? randomUUID()
  const controller = new AbortController()
  activeQueryAbortControllers.set(queryRunId, controller)

  const startedAt = Date.now()
  try {
    const result = await ADAPTERS[session.engine].executeQuery(session, sql, {
      ...options,
      queryRunId,
      signal: controller.signal
    })

    try {
      insertExecution({
        id: queryRunId,
        projectId: null,
        workbenchId: DB_WORKBENCH_ID,
        operationType: 'sql-query',
        commandSummary: redactDatabaseSecrets(sql.trim().slice(0, 240), [session.secret]),
        cwd: null,
        status: 'succeeded',
        startedAt,
        finishedAt: Date.now(),
        durationMs: result.durationMs,
        exitCode: 0,
        stdoutPreview: `${result.rowCount} rows (${result.statementKind})`,
        stderrPreview: '',
        outputArtifactId: null,
        inputMetadata: { connectionId, engine: session.engine },
        outputMetadata: { rowCount: result.rowCount, truncated: result.truncated },
        errorSummary: null
      })
    } catch {
      // Non-fatal if execution log insert fails during isolated tests
    }

    return result
  } catch (err) {
    const msg = redactDatabaseSecrets(err instanceof Error ? err.message : String(err), [session.secret])
    try {
      insertExecution({
        id: queryRunId,
        projectId: null,
        workbenchId: DB_WORKBENCH_ID,
        operationType: 'sql-query',
        commandSummary: redactDatabaseSecrets(sql.trim().slice(0, 240), [session.secret]),
        cwd: null,
        status: 'failed',
        startedAt,
        finishedAt: Date.now(),
        durationMs: 0,
        exitCode: 1,
        stdoutPreview: '',
        stderrPreview: msg.slice(0, 240),
        outputArtifactId: null,
        inputMetadata: { connectionId, engine: session.engine },
        outputMetadata: {},
        errorSummary: msg.slice(0, 240)
      })
    } catch {
      // Non-fatal
    }
    throw new Error(msg)
  } finally {
    activeQueryAbortControllers.delete(queryRunId)
  }
}

export function cancelDatabaseQuery(queryRunId: string): { cancelled: boolean } {
  const controller = activeQueryAbortControllers.get(queryRunId)
  if (!controller) return { cancelled: false }
  controller.abort()
  activeQueryAbortControllers.delete(queryRunId)
  return { cancelled: true }
}

export async function explainDatabaseQuery(
  connectionId: string,
  sql: string
): Promise<DatabaseExplainResult> {
  const session = await getOrOpenSession(connectionId)
  return ADAPTERS[session.engine].explainQuery(session, sql)
}

export async function applyGridMutationBatch(
  connectionId: string,
  input: {
    schema?: string
    table: string
    primaryKeyColumns: string[]
    edits: GridRowMutation[]
  }
): Promise<{ appliedCount: number; previewSql: string }> {
  const session = await getOrOpenSession(connectionId)
  if (session.readOnly) {
    throw new Error('Connection is in Read-Only mode. Grid mutations are blocked.')
  }

  const built = buildGridMutationBatch({
    engine: session.engine,
    schema: input.schema,
    table: input.table,
    primaryKeyColumns: input.primaryKeyColumns,
    edits: input.edits
  })
  if (!built.ok) {
    throw new Error(built.error)
  }
  if (built.statements.length === 0) {
    return { appliedCount: 0, previewSql: '' }
  }

  const adapter = ADAPTERS[session.engine]
  const usesExplicitBegin = session.engine !== 'oracle'
  if (usesExplicitBegin) {
    await adapter.executeQuery(session, 'BEGIN')
  }
  try {
    for (const stmt of built.statements) {
      await adapter.executeQuery(session, stmt.sql, { params: stmt.params })
    }
    if (usesExplicitBegin) {
      await adapter.executeQuery(session, 'COMMIT')
    } else {
      await adapter.executeQuery(session, 'COMMIT')
    }
    return {
      appliedCount: built.statements.length,
      previewSql: built.statements.map((s) => s.previewSql).join('\n')
    }
  } catch (err) {
    await adapter.executeQuery(session, 'ROLLBACK').catch(() => undefined)
    throw err
  }
}

export function listSqlSnippets(): SqlSnippetRecord[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT id, name, description, content, metadata_json, created_at, updated_at
       FROM workbench_templates
       WHERE workbench_id = ? AND template_type = 'sql-snippet'
       ORDER BY updated_at DESC`
    )
    .all(DB_WORKBENCH_ID) as Array<{
    id: string
    name: string
    description: string
    content: string
    metadata_json: string
    created_at: number
    updated_at: number
  }>

  return rows.map((r) => {
    let dialect: SqlSnippetRecord['dialect'] = 'any'
    try {
      const meta = JSON.parse(r.metadata_json) as { dialect?: SqlSnippetRecord['dialect'] }
      if (meta.dialect) dialect = meta.dialect
    } catch {
      // ignore
    }
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      dialect,
      sql: r.content,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }
  })
}

export function saveSqlSnippet(input: {
  id?: string
  name: string
  description?: string
  dialect?: SqlSnippetRecord['dialect']
  sql: string
}): SqlSnippetRecord {
  const db = getDb()
  const id = input.id?.trim() || `snippet-${randomUUID().slice(0, 10)}`
  const now = Date.now()
  const existing = db
    .prepare('SELECT created_at FROM workbench_templates WHERE id = ?')
    .get(id) as { created_at: number } | undefined
  const createdAt = existing?.created_at ?? now
  const dialect = input.dialect ?? 'any'
  const description = input.description?.trim() ?? ''

  db.prepare(
    `INSERT INTO workbench_templates (
       id, workbench_id, name, description, template_type, content, metadata_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 'sql-snippet', ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       content = excluded.content,
       metadata_json = excluded.metadata_json,
       updated_at = excluded.updated_at`
  ).run(
    id,
    DB_WORKBENCH_ID,
    input.name.trim() || 'Untitled Snippet',
    description,
    input.sql,
    JSON.stringify({ dialect }),
    createdAt,
    now
  )

  return {
    id,
    name: input.name.trim() || 'Untitled Snippet',
    description,
    dialect,
    sql: input.sql,
    createdAt,
    updatedAt: now
  }
}

export function deleteSqlSnippet(id: string): { ok: boolean } {
  const db = getDb()
  db.prepare(`DELETE FROM workbench_templates WHERE id = ? AND template_type = 'sql-snippet'`).run(id)
  return { ok: true }
}

export async function disposeAllDatabaseSessions(): Promise<void> {
  for (const controller of activeQueryAbortControllers.values()) {
    controller.abort()
  }
  activeQueryAbortControllers.clear()
  ephemeralSecrets.clear()

  const sessions = Array.from(activeSessions.values())
  activeSessions.clear()
  await Promise.all(
    sessions.map((session) => ADAPTERS[session.engine].closeSession(session).catch(() => undefined))
  )
}
