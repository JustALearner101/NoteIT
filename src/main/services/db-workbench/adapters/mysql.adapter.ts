import { randomUUID } from 'node:crypto'
import mysql from 'mysql2/promise'
import { assertReadOnlySafeSql, redactDatabaseSecrets } from '../../../../shared/db-workbench/connection-uri'
import type {
  DatabaseCatalogSnapshot,
  DatabaseColumnInfo,
  DatabaseEngine,
  DatabaseExplainResult,
  DatabaseForeignKeyInfo,
  DatabaseIndexInfo,
  DatabaseQueryResult,
  DatabaseSchemaNode,
  DatabaseTableInfo,
  DatabaseTestConnectionResult
} from '../../../../shared/db-workbench/types'
import { normalizeDbRow } from '../cell-normalizer'
import type {
  DatabaseDriverAdapter,
  DbDriverSession,
  QueryExecutionOptions,
  ResolvedDbConnection
} from '../driver-types'

export interface MysqlCatalogRawInput {
  tables: Array<{
    TABLE_SCHEMA: string
    TABLE_NAME: string
    TABLE_TYPE: string
    TABLE_ROWS?: number | null
  }>
  columns: Array<{
    TABLE_SCHEMA: string
    TABLE_NAME: string
    COLUMN_NAME: string
    COLUMN_TYPE: string
    IS_NULLABLE: string
    COLUMN_DEFAULT?: string | null
    COLUMN_KEY?: string
  }>
  fks: Array<{
    TABLE_SCHEMA: string
    TABLE_NAME: string
    CONSTRAINT_NAME: string
    COLUMN_NAME: string
    REFERENCED_TABLE_SCHEMA: string
    REFERENCED_TABLE_NAME: string
    REFERENCED_COLUMN_NAME: string
  }>
  indexes: Array<{
    TABLE_SCHEMA: string
    TABLE_NAME: string
    INDEX_NAME: string
    NON_UNIQUE: number
    COLUMN_NAME: string
  }>
  routines: Array<{
    ROUTINE_SCHEMA: string
    ROUTINE_NAME: string
    ROUTINE_TYPE: string
    DATA_TYPE?: string | null
  }>
}

export function mapMysqlCatalogRows(
  connectionId: string,
  engine: 'mysql' | 'mariadb',
  databaseName: string,
  raw: MysqlCatalogRawInput
): DatabaseCatalogSnapshot {
  const schemaMap = new Map<string, DatabaseSchemaNode>()
  const ensureSchema = (name: string): DatabaseSchemaNode => {
    let s = schemaMap.get(name)
    if (!s) {
      s = { name, tables: [], views: [], routines: [], triggers: [] }
      schemaMap.set(name, s)
    }
    return s
  }

  const tableMap = new Map<string, DatabaseTableInfo>()
  for (const row of raw.tables) {
    const schema = ensureSchema(row.TABLE_SCHEMA)
    const kind = row.TABLE_TYPE.includes('VIEW') ? 'view' : 'table'
    const tbl: DatabaseTableInfo = {
      schema: row.TABLE_SCHEMA,
      name: row.TABLE_NAME,
      kind,
      rowCountEstimate: row.TABLE_ROWS ?? null,
      columns: [],
      primaryKeys: [],
      foreignKeys: [],
      indexes: []
    }
    tableMap.set(`${row.TABLE_SCHEMA}.${row.TABLE_NAME}`, tbl)
    if (kind === 'view') schema.views.push(tbl)
    else schema.tables.push(tbl)
  }

  for (const col of raw.columns) {
    const tbl = tableMap.get(`${col.TABLE_SCHEMA}.${col.TABLE_NAME}`)
    if (!tbl) continue
    const isPk = col.COLUMN_KEY === 'PRI'
    const info: DatabaseColumnInfo = {
      name: col.COLUMN_NAME,
      dataType: col.COLUMN_TYPE,
      nullable: col.IS_NULLABLE === 'YES',
      defaultValue: col.COLUMN_DEFAULT ?? null,
      isPrimaryKey: isPk,
      isUnique: col.COLUMN_KEY === 'UNI'
    }
    tbl.columns.push(info)
    if (isPk) tbl.primaryKeys.push(col.COLUMN_NAME)
  }

  for (const fk of raw.fks) {
    const tbl = tableMap.get(`${fk.TABLE_SCHEMA}.${fk.TABLE_NAME}`)
    if (!tbl) continue
    const info: DatabaseForeignKeyInfo = {
      name: fk.CONSTRAINT_NAME,
      column: fk.COLUMN_NAME,
      referencedSchema: fk.REFERENCED_TABLE_SCHEMA,
      referencedTable: fk.REFERENCED_TABLE_NAME,
      referencedColumn: fk.REFERENCED_COLUMN_NAME
    }
    tbl.foreignKeys.push(info)
  }

  const indexGrouping = new Map<string, DatabaseIndexInfo>()
  for (const idx of raw.indexes) {
    const tKey = `${idx.TABLE_SCHEMA}.${idx.TABLE_NAME}`
    const tbl = tableMap.get(tKey)
    if (!tbl) continue
    const idxKey = `${tKey}.${idx.INDEX_NAME}`
    let existing = indexGrouping.get(idxKey)
    if (!existing) {
      existing = {
        name: idx.INDEX_NAME,
        columns: [],
        isUnique: idx.NON_UNIQUE === 0,
        isPrimary: idx.INDEX_NAME === 'PRIMARY'
      }
      indexGrouping.set(idxKey, existing)
      tbl.indexes.push(existing)
    }
    if (idx.COLUMN_NAME && !existing.columns.includes(idx.COLUMN_NAME)) {
      existing.columns.push(idx.COLUMN_NAME)
    }
  }

  for (const r of raw.routines) {
    const schema = ensureSchema(r.ROUTINE_SCHEMA)
    schema.routines.push({
      schema: r.ROUTINE_SCHEMA,
      name: r.ROUTINE_NAME,
      kind: r.ROUTINE_TYPE === 'PROCEDURE' ? 'procedure' : 'function',
      returnType: r.DATA_TYPE ?? null
    })
  }

  return {
    connectionId,
    engine,
    databaseName,
    introspectedAt: new Date().toISOString(),
    schemas: Array.from(schemaMap.values())
  }
}

export function createMysqlAdapter(engine: Extract<DatabaseEngine, 'mysql' | 'mariadb'>): DatabaseDriverAdapter {
  return {
    engine,

    async openSession(conn: ResolvedDbConnection): Promise<DbDriverSession> {
      try {
        const connection = await mysql.createConnection({
          host: conn.config.host ?? '127.0.0.1',
          port: conn.config.port ?? 3306,
          database: conn.config.database,
          user: conn.config.username ?? 'root',
          password: conn.secret ?? undefined,
          ssl: conn.config.ssl ? { rejectUnauthorized: false } : undefined,
          supportBigNumbers: true,
          bigNumberStrings: true,
          connectTimeout: 4000
        })

        if (conn.readOnly) {
          await connection.query('SET SESSION TRANSACTION READ ONLY')
        }

        return {
          connectionId: conn.id,
          engine,
          readOnly: conn.readOnly,
          secret: conn.secret,
          handle: { connection, databaseName: conn.config.database ?? 'mysql', connConfig: conn }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        throw new Error(redactDatabaseSecrets(msg, [conn.secret]))
      }
    },

    async closeSession(session: DbDriverSession): Promise<void> {
      const { connection } = session.handle as { connection: mysql.Connection }
      await connection.end()
    },

    async testConnection(conn: ResolvedDbConnection): Promise<DatabaseTestConnectionResult> {
      const started = performance.now()
      try {
        const session = await this.openSession(conn)
        try {
          const { connection } = session.handle as { connection: mysql.Connection }
          const [rows] = await connection.query<mysql.RowDataPacket[]>('SELECT VERSION() AS ver')
          return {
            ok: true,
            latencyMs: Math.round(performance.now() - started),
            serverVersion: String(rows[0]?.ver ?? engine)
          }
        } finally {
          await this.closeSession(session)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - started),
          error: redactDatabaseSecrets(msg, [conn.secret])
        }
      }
    },

    async introspectCatalog(session: DbDriverSession, connectionId: string): Promise<DatabaseCatalogSnapshot> {
      const { connection, databaseName } = session.handle as {
        connection: mysql.Connection
        databaseName: string
      }

      const [tablesRows] = await connection.query<mysql.RowDataPacket[]>(
        `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, TABLE_ROWS
         FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA NOT IN ('information_schema','mysql','performance_schema','sys')`
      )
      const [colsRows] = await connection.query<mysql.RowDataPacket[]>(
        `SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA NOT IN ('information_schema','mysql','performance_schema','sys')
         ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION`
      )
      const [fksRows] = await connection.query<mysql.RowDataPacket[]>(
        `SELECT TABLE_SCHEMA, TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME,
                REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
         FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
         WHERE REFERENCED_TABLE_NAME IS NOT NULL
           AND TABLE_SCHEMA NOT IN ('information_schema','mysql','performance_schema','sys')`
      )
      const [idxRows] = await connection.query<mysql.RowDataPacket[]>(
        `SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, COLUMN_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA NOT IN ('information_schema','mysql','performance_schema','sys')
         ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`
      )
      const [routinesRows] = await connection.query<mysql.RowDataPacket[]>(
        `SELECT ROUTINE_SCHEMA, ROUTINE_NAME, ROUTINE_TYPE, DATA_TYPE
         FROM INFORMATION_SCHEMA.ROUTINES
         WHERE ROUTINE_SCHEMA NOT IN ('information_schema','mysql','performance_schema','sys')`
      )

      return mapMysqlCatalogRows(connectionId, engine, databaseName, {
        tables: tablesRows as unknown as MysqlCatalogRawInput['tables'],
        columns: colsRows as unknown as MysqlCatalogRawInput['columns'],
        fks: fksRows as unknown as MysqlCatalogRawInput['fks'],
        indexes: idxRows as unknown as MysqlCatalogRawInput['indexes'],
        routines: routinesRows as unknown as MysqlCatalogRawInput['routines']
      })
    },

    async executeQuery(
      session: DbDriverSession,
      sql: string,
      options?: QueryExecutionOptions
    ): Promise<DatabaseQueryResult> {
      if (session.readOnly) {
        const guard = assertReadOnlySafeSql(sql)
        if (!guard.allowed) throw new Error(guard.reason)
      }

      const { connection, connConfig } = session.handle as {
        connection: mysql.Connection
        connConfig: ResolvedDbConnection
      }
      const maxRows = options?.maxRows ?? 1000
      const queryRunId = options?.queryRunId ?? randomUUID()
      const started = performance.now()

      const abortHandler = (): void => {
        const threadId = (connection as unknown as { threadId?: number }).threadId
        if (!threadId) return
        void mysql
          .createConnection({
            host: connConfig.config.host ?? '127.0.0.1',
            port: connConfig.config.port ?? 3306,
            user: connConfig.config.username ?? 'root',
            password: connConfig.secret ?? undefined
          })
          .then(async (killer) => {
            await killer.query(`KILL QUERY ${Number(threadId)}`)
            await killer.end()
          })
          .catch(() => undefined)
      }
      options?.signal?.addEventListener('abort', abortHandler, { once: true })

      try {
        const params = Array.isArray(options?.params) ? options.params : undefined
        const [result, fields] = await connection.query(sql, params)
        if (!Array.isArray(result)) {
          const header = result as mysql.ResultSetHeader
          return {
            queryRunId,
            connectionId: session.connectionId,
            columns: [],
            rows: [],
            rowCount: header.affectedRows ?? 0,
            truncated: false,
            durationMs: Math.round(performance.now() - started),
            statementKind: 'EXEC'
          }
        }

        const rowsArr = result as Array<Record<string, unknown>>
        const colNames = (fields ?? []).map((f) => f.name)
        const truncated = rowsArr.length > maxRows
        const sliced = truncated ? rowsArr.slice(0, maxRows) : rowsArr

        return {
          queryRunId,
          connectionId: session.connectionId,
          columns: colNames.map((name) => ({ name })),
          rows: sliced.map((r) => normalizeDbRow(r, colNames)),
          rowCount: sliced.length,
          truncated,
          durationMs: Math.round(performance.now() - started),
          statementKind: sql.trim().split(/\s+/)[0]?.toUpperCase() || 'SELECT'
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        throw new Error(redactDatabaseSecrets(msg, [session.secret]))
      } finally {
        options?.signal?.removeEventListener('abort', abortHandler)
      }
    },

    async explainQuery(session: DbDriverSession, sql: string): Promise<DatabaseExplainResult> {
      if (session.readOnly) {
        const guard = assertReadOnlySafeSql(sql)
        if (!guard.allowed) throw new Error(guard.reason)
      }
      const { connection } = session.handle as { connection: mysql.Connection }
      const started = performance.now()
      const [rows] = await connection.query<mysql.RowDataPacket[]>(`EXPLAIN FORMAT=JSON ${sql}`)
      const raw = String(rows[0]?.EXPLAIN ?? JSON.stringify(rows))
      return {
        engine,
        rawPlan: raw,
        rootNodes: [{ id: 'my-0', operation: 'MySQL Execution Plan', children: [] }],
        durationMs: Math.round(performance.now() - started)
      }
    }
  }
}

export const mysqlAdapter = createMysqlAdapter('mysql')
export const mariadbAdapter = createMysqlAdapter('mariadb')
