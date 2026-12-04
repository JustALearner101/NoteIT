import { randomUUID } from 'node:crypto'
import { Connection as TediousConnection, Request as TediousRequest } from 'tedious'
import { assertReadOnlySafeSql, redactDatabaseSecrets } from '../../../../shared/db-workbench/connection-uri'
import type {
  DatabaseCatalogSnapshot,
  DatabaseExplainResult,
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

export interface MssqlCatalogRawInput {
  tables: Array<{ schema_name: string; table_name: string; kind: string }>
  columns: Array<{
    schema_name: string
    table_name: string
    column_name: string
    data_type: string
    is_nullable: boolean
    default_value?: string | null
    is_pk?: boolean
  }>
  fks: Array<{
    schema_name: string
    table_name: string
    fk_name: string
    column_name: string
    ref_schema: string
    ref_table: string
    ref_column: string
  }>
  indexes: Array<{
    schema_name: string
    table_name: string
    index_name: string
    is_unique: boolean
    is_primary_key: boolean
    column_name: string
  }>
  routines: Array<{ schema_name: string; routine_name: string; kind: string }>
}

export function mapMssqlCatalogRows(
  connectionId: string,
  databaseName: string,
  raw: MssqlCatalogRawInput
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
    const schema = ensureSchema(row.schema_name)
    const kind = row.kind === 'view' ? 'view' : 'table'
    const tbl: DatabaseTableInfo = {
      schema: row.schema_name,
      name: row.table_name,
      kind,
      rowCountEstimate: null,
      columns: [],
      primaryKeys: [],
      foreignKeys: [],
      indexes: []
    }
    tableMap.set(`${row.schema_name}.${row.table_name}`, tbl)
    if (kind === 'view') schema.views.push(tbl)
    else schema.tables.push(tbl)
  }

  for (const col of raw.columns) {
    const tbl = tableMap.get(`${col.schema_name}.${col.table_name}`)
    if (!tbl) continue
    tbl.columns.push({
      name: col.column_name,
      dataType: col.data_type,
      nullable: col.is_nullable,
      defaultValue: col.default_value ?? null,
      isPrimaryKey: Boolean(col.is_pk),
      isUnique: false
    })
    if (col.is_pk) tbl.primaryKeys.push(col.column_name)
  }

  for (const fk of raw.fks) {
    const tbl = tableMap.get(`${fk.schema_name}.${fk.table_name}`)
    if (!tbl) continue
    tbl.foreignKeys.push({
      name: fk.fk_name,
      column: fk.column_name,
      referencedSchema: fk.ref_schema,
      referencedTable: fk.ref_table,
      referencedColumn: fk.ref_column
    })
  }

  const idxMap = new Map<string, DatabaseIndexInfo>()
  for (const idx of raw.indexes) {
    const tKey = `${idx.schema_name}.${idx.table_name}`
    const tbl = tableMap.get(tKey)
    if (!tbl) continue
    const idxKey = `${tKey}.${idx.index_name}`
    let existing = idxMap.get(idxKey)
    if (!existing) {
      existing = {
        name: idx.index_name,
        columns: [],
        isUnique: idx.is_unique,
        isPrimary: idx.is_primary_key
      }
      idxMap.set(idxKey, existing)
      tbl.indexes.push(existing)
    }
    if (idx.column_name && !existing.columns.includes(idx.column_name)) {
      existing.columns.push(idx.column_name)
    }
  }

  for (const r of raw.routines) {
    const schema = ensureSchema(r.schema_name)
    schema.routines.push({
      schema: r.schema_name,
      name: r.routine_name,
      kind: r.kind === 'procedure' ? 'procedure' : 'function'
    })
  }

  return {
    connectionId,
    engine: 'mssql',
    databaseName,
    introspectedAt: new Date().toISOString(),
    schemas: Array.from(schemaMap.values())
  }
}

function execTediousSql(
  connection: TediousConnection,
  sql: string,
  signal?: AbortSignal
): Promise<{ columns: string[]; rows: Array<Record<string, unknown>>; rowCount: number }> {
  return new Promise((resolve, reject) => {
    const rows: Array<Record<string, unknown>> = []
    let columns: string[] = []

    const request = new TediousRequest(sql, (err, rowCount) => {
      signal?.removeEventListener('abort', onAbort)
      if (err) {
        reject(err)
        return
      }
      resolve({ columns, rows, rowCount: rowCount ?? rows.length })
    })

    const onAbort = (): void => {
      connection.cancel()
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    request.on('columnMetadata', (cols) => {
      const list = Array.isArray(cols) ? cols : [cols]
      columns = list.map((c) => String((c as { colName?: unknown }).colName ?? ''))
    })

    request.on('row', (rowCols) => {
      const record: Record<string, unknown> = {}
      for (const col of rowCols) {
        record[col.metadata.colName] = col.value
      }
      rows.push(record)
    })

    connection.execSql(request)
  })
}

export const mssqlAdapter: DatabaseDriverAdapter = {
  engine: 'mssql',

  async openSession(conn: ResolvedDbConnection): Promise<DbDriverSession> {
    return new Promise((resolve, reject) => {
      const connection = new TediousConnection({
        server: conn.config.host ?? '127.0.0.1',
        authentication: {
          type: 'default',
          options: {
            userName: conn.config.username ?? 'sa',
            password: conn.secret ?? ''
          }
        },
        options: {
          port: conn.config.port ?? 1433,
          database: conn.config.database ?? 'master',
          encrypt: Boolean(conn.config.ssl),
          trustServerCertificate: true,
          connectTimeout: 4000
        }
      })

      connection.on('connect', (err) => {
        if (err) {
          reject(new Error(redactDatabaseSecrets(err.message, [conn.secret])))
          return
        }
        resolve({
          connectionId: conn.id,
          engine: 'mssql',
          readOnly: conn.readOnly,
          secret: conn.secret,
          handle: { connection, databaseName: conn.config.database ?? 'master' }
        })
      })

      connection.connect()
    })
  },

  async closeSession(session: DbDriverSession): Promise<void> {
    const { connection } = session.handle as { connection: TediousConnection }
    connection.close()
  },

  async testConnection(conn: ResolvedDbConnection): Promise<DatabaseTestConnectionResult> {
    const started = performance.now()
    try {
      const session = await this.openSession(conn)
      try {
        const { connection } = session.handle as { connection: TediousConnection }
        const res = await execTediousSql(connection, 'SELECT @@VERSION AS ver')
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: String(res.rows[0]?.ver ?? 'Microsoft SQL Server').split('\n')[0]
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
      connection: TediousConnection
      databaseName: string
    }
    const tablesRes = await execTediousSql(
      connection,
      `SELECT s.name AS schema_name, o.name AS table_name,
              CASE o.type WHEN 'V' THEN 'view' ELSE 'table' END AS kind
       FROM sys.objects o
       JOIN sys.schemas s ON s.schema_id = o.schema_id
       WHERE o.type IN ('U','V') AND o.is_ms_shipped = 0`
    )
    const colsRes = await execTediousSql(
      connection,
      `SELECT s.name AS schema_name, t.name AS table_name, c.name AS column_name,
              TYPE_NAME(c.user_type_id) AS data_type, c.is_nullable,
              OBJECT_DEFINITION(c.default_object_id) AS default_value,
              CAST(CASE WHEN ic.column_id IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS is_pk
       FROM sys.columns c
       JOIN sys.objects t ON t.object_id = c.object_id
       JOIN sys.schemas s ON s.schema_id = t.schema_id
       LEFT JOIN sys.indexes pk ON pk.object_id = t.object_id AND pk.is_primary_key = 1
       LEFT JOIN sys.index_columns ic ON ic.object_id = pk.object_id AND ic.index_id = pk.index_id AND ic.column_id = c.column_id
       WHERE t.type IN ('U','V') AND t.is_ms_shipped = 0`
    )
    const fksRes = await execTediousSql(
      connection,
      `SELECT s.name AS schema_name, t.name AS table_name, fk.name AS fk_name,
              pc.name AS column_name, rs.name AS ref_schema, rt.name AS ref_table, rc.name AS ref_column
       FROM sys.foreign_keys fk
       JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
       JOIN sys.tables t ON t.object_id = fk.parent_object_id
       JOIN sys.schemas s ON s.schema_id = t.schema_id
       JOIN sys.columns pc ON pc.object_id = t.object_id AND pc.column_id = fkc.parent_column_id
       JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id
       JOIN sys.schemas rs ON rs.schema_id = rt.schema_id
       JOIN sys.columns rc ON rc.object_id = rt.object_id AND rc.column_id = fkc.referenced_column_id`
    )
    const idxRes = await execTediousSql(
      connection,
      `SELECT s.name AS schema_name, t.name AS table_name, i.name AS index_name,
              i.is_unique, i.is_primary_key, c.name AS column_name
       FROM sys.indexes i
       JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
       JOIN sys.columns c ON c.object_id = i.object_id AND c.column_id = ic.column_id
       JOIN sys.tables t ON t.object_id = i.object_id
       JOIN sys.schemas s ON s.schema_id = t.schema_id
       WHERE i.name IS NOT NULL`
    )
    const routinesRes = await execTediousSql(
      connection,
      `SELECT s.name AS schema_name, o.name AS routine_name,
              CASE o.type WHEN 'P' THEN 'procedure' ELSE 'function' END AS kind
       FROM sys.objects o
       JOIN sys.schemas s ON s.schema_id = o.schema_id
       WHERE o.type IN ('P','FN','IF','TF') AND o.is_ms_shipped = 0`
    )

    return mapMssqlCatalogRows(connectionId, databaseName, {
      tables: tablesRes.rows as MssqlCatalogRawInput['tables'],
      columns: colsRes.rows as MssqlCatalogRawInput['columns'],
      fks: fksRes.rows as MssqlCatalogRawInput['fks'],
      indexes: idxRes.rows as MssqlCatalogRawInput['indexes'],
      routines: routinesRes.rows as MssqlCatalogRawInput['routines']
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

    const { connection } = session.handle as { connection: TediousConnection }
    const maxRows = options?.maxRows ?? 1000
    const queryRunId = options?.queryRunId ?? randomUUID()
    const started = performance.now()

    try {
      const res = await execTediousSql(connection, sql, options?.signal)
      const truncated = res.rows.length > maxRows
      const sliced = truncated ? res.rows.slice(0, maxRows) : res.rows
      return {
        queryRunId,
        connectionId: session.connectionId,
        columns: res.columns.map((name) => ({ name })),
        rows: sliced.map((r) => normalizeDbRow(r, res.columns)),
        rowCount: res.rowCount,
        truncated,
        durationMs: Math.round(performance.now() - started),
        statementKind: sql.trim().split(/\s+/)[0]?.toUpperCase() || 'QUERY'
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(redactDatabaseSecrets(msg, [session.secret]))
    }
  },

  async explainQuery(session: DbDriverSession, sql: string): Promise<DatabaseExplainResult> {
    if (session.readOnly) {
      const guard = assertReadOnlySafeSql(sql)
      if (!guard.allowed) throw new Error(guard.reason)
    }
    const { connection } = session.handle as { connection: TediousConnection }
    const started = performance.now()
    await execTediousSql(connection, 'SET SHOWPLAN_TEXT ON')
    try {
      const res = await execTediousSql(connection, sql)
      const lines = res.rows.map((r) => String(Object.values(r)[0] ?? ''))
      return {
        engine: 'mssql',
        rawPlan: lines.join('\n'),
        rootNodes: lines.map((line, i) => ({ id: `ms-${i}`, operation: line, children: [] })),
        durationMs: Math.round(performance.now() - started)
      }
    } finally {
      await execTediousSql(connection, 'SET SHOWPLAN_TEXT OFF').catch(() => undefined)
    }
  }
}
