import type {
  DatabaseCatalogSnapshot,
  DatabaseConnectionConfig,
  DatabaseEngine,
  DatabaseExplainResult,
  DatabaseQueryResult,
  DatabaseTestConnectionResult
} from '../../../shared/db-workbench/types'

export interface ResolvedDbConnection {
  id: string
  engine: DatabaseEngine
  config: DatabaseConnectionConfig
  readOnly: boolean
  secret: string | null
}

export interface DbDriverSession {
  connectionId: string
  engine: DatabaseEngine
  readOnly: boolean
  secret: string | null
  handle: unknown
}

export interface QueryExecutionOptions {
  maxRows?: number
  signal?: AbortSignal
  queryRunId?: string
  params?: Record<string, unknown> | unknown[]
}

export interface DatabaseDriverAdapter {
  readonly engine: DatabaseEngine
  openSession(conn: ResolvedDbConnection): Promise<DbDriverSession>
  closeSession(session: DbDriverSession): Promise<void>
  testConnection(conn: ResolvedDbConnection): Promise<DatabaseTestConnectionResult>
  introspectCatalog(session: DbDriverSession, connectionId: string): Promise<DatabaseCatalogSnapshot>
  executeQuery(
    session: DbDriverSession,
    sql: string,
    options?: QueryExecutionOptions
  ): Promise<DatabaseQueryResult>
  explainQuery(session: DbDriverSession, sql: string): Promise<DatabaseExplainResult>
}
