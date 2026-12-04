import { randomUUID } from 'node:crypto'
import oracledb, { type Connection as OracleConnection } from 'oracledb'
import { assertReadOnlySafeSql, redactDatabaseSecrets } from '../../../../shared/db-workbench/connection-uri'
import type {
  DatabaseCatalogSnapshot,
  DatabaseColumnInfo,
  DatabaseExplainResult,
  DatabaseForeignKeyInfo,
  DatabaseIndexInfo,
  DatabaseQueryResult,
  DatabaseRoutineInfo,
  DatabaseSchemaNode,
  DatabaseTableInfo,
  DatabaseTestConnectionResult,
  DatabaseTriggerInfo
} from '../../../../shared/db-workbench/types'
import { normalizeDbRow } from '../cell-normalizer'
import type {
  DatabaseDriverAdapter,
  DbDriverSession,
  QueryExecutionOptions,
  ResolvedDbConnection
} from '../driver-types'

export interface OracleCatalogRawInput {
  tables: Array<{ OWNER: string; TABLE_NAME: string; KIND: string; NUM_ROWS?: number | null }>
  columns: Array<{
    OWNER: string
    TABLE_NAME: string
    COLUMN_NAME: string
    DATA_TYPE: string
    NULLABLE: string
    DATA_DEFAULT?: string | null
  }>
  constraints: Array<{
    OWNER: string
    TABLE_NAME: string
    CONSTRAINT_NAME: string
    CONSTRAINT_TYPE: string
    COLUMN_NAME: string
    R_OWNER?: string | null
    R_TABLE_NAME?: string | null
    R_COLUMN_NAME?: string | null
    DELETE_RULE?: string | null
  }>
  indexes: Array<{
    OWNER: string
    TABLE_NAME: string
    INDEX_NAME: string
    UNIQUENESS: string
    COLUMN_NAME: string
  }>
  objects: Array<{ OWNER: string; OBJECT_NAME: string; OBJECT_TYPE: string }>
  triggers: Array<{
    OWNER: string
    TRIGGER_NAME: string
    TABLE_NAME: string
    TRIGGER_TYPE?: string
    TRIGGERING_EVENT?: string
  }>
}

export function mapOracleCatalogRows(
  connectionId: string,
  databaseName: string,
  raw: OracleCatalogRawInput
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
    const schema = ensureSchema(row.OWNER)
    const kind = row.KIND === 'view' ? 'view' : 'table'
    const tbl: DatabaseTableInfo = {
      schema: row.OWNER,
      name: row.TABLE_NAME,
      kind,
      rowCountEstimate: row.NUM_ROWS ?? null,
      columns: [],
      primaryKeys: [],
      foreignKeys: [],
      indexes: []
    }
    tableMap.set(`${row.OWNER}.${row.TABLE_NAME}`, tbl)
    if (kind === 'view') schema.views.push(tbl)
    else schema.tables.push(tbl)
  }

  const pkCols = new Set<string>()
  const uqCols = new Set<string>()
  for (const con of raw.constraints) {
    const key = `${con.OWNER}.${con.TABLE_NAME}`
    const tbl = tableMap.get(key)
    if (!tbl) continue
    if (con.CONSTRAINT_TYPE === 'P') {
      pkCols.add(`${key}.${con.COLUMN_NAME}`)
      if (!tbl.primaryKeys.includes(con.COLUMN_NAME)) {
        tbl.primaryKeys.push(con.COLUMN_NAME)
      }
    } else if (con.CONSTRAINT_TYPE === 'U') {
      uqCols.add(`${key}.${con.COLUMN_NAME}`)
    } else if (con.CONSTRAINT_TYPE === 'R' && con.R_TABLE_NAME && con.R_COLUMN_NAME) {
      const fk: DatabaseForeignKeyInfo = {
        name: con.CONSTRAINT_NAME,
        column: con.COLUMN_NAME,
        referencedSchema: con.R_OWNER || con.OWNER,
        referencedTable: con.R_TABLE_NAME,
        referencedColumn: con.R_COLUMN_NAME,
        onDelete: con.DELETE_RULE ?? null
      }
      tbl.foreignKeys.push(fk)
    }
  }

  for (const col of raw.columns) {
    const key = `${col.OWNER}.${col.TABLE_NAME}`
    const tbl = tableMap.get(key)
    if (!tbl) continue
    const info: DatabaseColumnInfo = {
      name: col.COLUMN_NAME,
      dataType: col.DATA_TYPE,
      nullable: col.NULLABLE === 'Y',
      defaultValue: col.DATA_DEFAULT ?? null,
      isPrimaryKey: pkCols.has(`${key}.${col.COLUMN_NAME}`),
      isUnique: uqCols.has(`${key}.${col.COLUMN_NAME}`)
    }
    tbl.columns.push(info)
  }

  const indexGrouping = new Map<string, DatabaseIndexInfo>()
  for (const idx of raw.indexes) {
    const tableKey = `${idx.OWNER}.${idx.TABLE_NAME}`
    const tbl = tableMap.get(tableKey)
    if (!tbl) continue
    const idxKey = `${tableKey}.${idx.INDEX_NAME}`
    let existing = indexGrouping.get(idxKey)
    if (!existing) {
      existing = {
        name: idx.INDEX_NAME,
        columns: [],
        isUnique: idx.UNIQUENESS === 'UNIQUE',
        isPrimary: false
      }
      indexGrouping.set(idxKey, existing)
      tbl.indexes.push(existing)
    }
    if (idx.COLUMN_NAME && !existing.columns.includes(idx.COLUMN_NAME)) {
      existing.columns.push(idx.COLUMN_NAME)
    }
  }

  for (const obj of raw.objects) {
    const schema = ensureSchema(obj.OWNER)
    let kind: DatabaseRoutineInfo['kind'] = 'procedure'
    if (obj.OBJECT_TYPE === 'FUNCTION') kind = 'function'
    else if (obj.OBJECT_TYPE === 'PACKAGE') kind = 'package'
    else if (obj.OBJECT_TYPE === 'PACKAGE BODY') kind = 'package_body'
    else if (obj.OBJECT_TYPE === 'SEQUENCE') kind = 'sequence'
    schema.routines.push({
      schema: obj.OWNER,
      name: obj.OBJECT_NAME,
      kind
    })
  }

  for (const trig of raw.triggers) {
    const schema = ensureSchema(trig.OWNER)
    const info: DatabaseTriggerInfo = {
      schema: trig.OWNER,
      name: trig.TRIGGER_NAME,
      tableName: trig.TABLE_NAME,
      timing: trig.TRIGGER_TYPE ?? 'TRIGGER',
      event: trig.TRIGGERING_EVENT ?? ''
    }
    schema.triggers.push(info)
  }

  return {
    connectionId,
    engine: 'oracle',
    databaseName,
    introspectedAt: new Date().toISOString(),
    schemas: Array.from(schemaMap.values())
  }
}

let oracleThickInitialized = false

function buildConnectString(conn: ResolvedDbConnection): string {
  const host = conn.config.host ?? '127.0.0.1'
  const port = conn.config.port ?? 1521
  const service = conn.config.serviceName || conn.config.database || 'ORCL'
  return `${host}:${port}/${service}`
}

export const oracleAdapter: DatabaseDriverAdapter = {
  engine: 'oracle',

  async openSession(conn: ResolvedDbConnection): Promise<DbDriverSession> {
    if (conn.config.oracleMode === 'thick' && conn.config.instantClientDir && !oracleThickInitialized) {
      oracledb.initOracleClient({ libDir: conn.config.instantClientDir })
      oracleThickInitialized = true
    }

    try {
      const connection = await oracledb.getConnection({
        user: conn.config.username ?? '',
        password: conn.secret ?? '',
        connectString: buildConnectString(conn),
        connectTimeout: 4
      })

      if (conn.readOnly) {
        await connection.execute('SET TRANSACTION READ ONLY')
      }

      return {
        connectionId: conn.id,
        engine: 'oracle',
        readOnly: conn.readOnly,
        secret: conn.secret,
        handle: { connection, serviceName: conn.config.serviceName || conn.config.database || 'ORCL' }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(redactDatabaseSecrets(msg, [conn.secret]))
    }
  },

  async closeSession(session: DbDriverSession): Promise<void> {
    const { connection } = session.handle as { connection: OracleConnection }
    await connection.close()
  },

  async testConnection(conn: ResolvedDbConnection): Promise<DatabaseTestConnectionResult> {
    const started = performance.now()
    try {
      const session = await this.openSession(conn)
      try {
        const { connection } = session.handle as { connection: OracleConnection }
        const res = await connection.execute<{ BANNER?: string }>(
          'SELECT BANNER FROM V$VERSION WHERE ROWNUM = 1',
          [],
          { outFormat: oracledb.OUT_FORMAT_OBJECT }
        )
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: res.rows?.[0]?.BANNER ?? 'Oracle Database'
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
    const { connection, serviceName } = session.handle as {
      connection: OracleConnection
      serviceName: string
    }
    const opts = { outFormat: oracledb.OUT_FORMAT_OBJECT }

    const [tablesRes, viewsRes, colsRes, consRes, idxRes, objRes, trigRes] = await Promise.all([
      connection.execute<Record<string, unknown>>(
        `SELECT OWNER, TABLE_NAME, 'table' AS KIND, NUM_ROWS FROM ALL_TABLES
         WHERE OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      ),
      connection.execute<Record<string, unknown>>(
        `SELECT OWNER, VIEW_NAME AS TABLE_NAME, 'view' AS KIND, NULL AS NUM_ROWS FROM ALL_VIEWS
         WHERE OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      ),
      connection.execute<Record<string, unknown>>(
        `SELECT OWNER, TABLE_NAME, COLUMN_NAME, DATA_TYPE, NULLABLE, DATA_DEFAULT FROM ALL_TAB_COLUMNS
         WHERE OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      ),
      connection.execute<Record<string, unknown>>(
        `SELECT c.OWNER, c.TABLE_NAME, c.CONSTRAINT_NAME, c.CONSTRAINT_TYPE, cc.COLUMN_NAME,
                rc.OWNER AS R_OWNER, rc.TABLE_NAME AS R_TABLE_NAME, rcc.COLUMN_NAME AS R_COLUMN_NAME, c.DELETE_RULE
         FROM ALL_CONSTRAINTS c
         JOIN ALL_CONS_COLUMNS cc ON cc.OWNER = c.OWNER AND cc.CONSTRAINT_NAME = c.CONSTRAINT_NAME
         LEFT JOIN ALL_CONSTRAINTS rc ON rc.OWNER = c.R_OWNER AND rc.CONSTRAINT_NAME = c.R_CONSTRAINT_NAME
         LEFT JOIN ALL_CONS_COLUMNS rcc ON rcc.OWNER = rc.OWNER AND rcc.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND rcc.POSITION = cc.POSITION
         WHERE c.CONSTRAINT_TYPE IN ('P','U','R')
           AND c.OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      ),
      connection.execute<Record<string, unknown>>(
        `SELECT i.OWNER, i.TABLE_NAME, i.INDEX_NAME, i.UNIQUENESS, ic.COLUMN_NAME
         FROM ALL_INDEXES i
         JOIN ALL_IND_COLUMNS ic ON ic.INDEX_OWNER = i.OWNER AND ic.INDEX_NAME = i.INDEX_NAME
         WHERE i.OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      ),
      connection.execute<Record<string, unknown>>(
        `SELECT OWNER, OBJECT_NAME, OBJECT_TYPE FROM ALL_OBJECTS
         WHERE OBJECT_TYPE IN ('PACKAGE','PACKAGE BODY','PROCEDURE','FUNCTION','SEQUENCE')
           AND OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      ),
      connection.execute<Record<string, unknown>>(
        `SELECT OWNER, TRIGGER_NAME, TABLE_NAME, TRIGGER_TYPE, TRIGGERING_EVENT FROM ALL_TRIGGERS
         WHERE OWNER NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','APPQOSSYS','XDB','WMSYS','CTXSYS','MDSYS','ORDSYS','ORDDATA')`,
        [],
        opts
      )
    ])

    return mapOracleCatalogRows(connectionId, serviceName, {
      tables: [
        ...((tablesRes.rows ?? []) as OracleCatalogRawInput['tables']),
        ...((viewsRes.rows ?? []) as OracleCatalogRawInput['tables'])
      ],
      columns: (colsRes.rows ?? []) as OracleCatalogRawInput['columns'],
      constraints: (consRes.rows ?? []) as OracleCatalogRawInput['constraints'],
      indexes: (idxRes.rows ?? []) as OracleCatalogRawInput['indexes'],
      objects: (objRes.rows ?? []) as OracleCatalogRawInput['objects'],
      triggers: (trigRes.rows ?? []) as OracleCatalogRawInput['triggers']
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

    const { connection } = session.handle as { connection: OracleConnection }
    const maxRows = options?.maxRows ?? 1000
    const queryRunId = options?.queryRunId ?? randomUUID()
    const started = performance.now()

    const abortHandler = (): void => {
      void connection.break().catch(() => undefined)
    }
    options?.signal?.addEventListener('abort', abortHandler, { once: true })

    try {
      const bindParams = options?.params ?? []
      const res = await connection.execute<Record<string, unknown>>(sql, bindParams, {
        outFormat: oracledb.OUT_FORMAT_OBJECT,
        maxRows: maxRows + 1,
        fetchArraySize: 200,
        fetchInfo: undefined
      })

      const colNames = (res.metaData ?? []).map((m: { name: string }) => m.name)
      const rawRows = res.rows ?? []
      const truncated = rawRows.length > maxRows
      const sliced = truncated ? rawRows.slice(0, maxRows) : rawRows

      return {
        queryRunId,
        connectionId: session.connectionId,
        columns: colNames.map((name: string) => ({ name })),
        rows: sliced.map((r: Record<string, unknown>) => normalizeDbRow(r, colNames)),
        rowCount: res.rowsAffected ?? sliced.length,
        truncated,
        durationMs: Math.round(performance.now() - started),
        statementKind: sql.trim().split(/\s+/)[0]?.toUpperCase() || 'QUERY'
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
    const { connection } = session.handle as { connection: OracleConnection }
    const started = performance.now()
    const stmtId = `NOTEIT_${Date.now()}`
    await connection.execute(`EXPLAIN PLAN SET STATEMENT_ID = '${stmtId}' FOR ${sql}`)
    const planRes = await connection.execute<{ PLAN_TABLE_OUTPUT: string }>(
      `SELECT PLAN_TABLE_OUTPUT FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, :id, 'BASIC +COST'))`,
      { id: stmtId },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    )
    const lines = (planRes.rows ?? []).map((r: { PLAN_TABLE_OUTPUT: string }) => r.PLAN_TABLE_OUTPUT)
    return {
      engine: 'oracle',
      rawPlan: lines.join('\n'),
      rootNodes: lines.map((line: string, i: number) => ({
        id: `ora-${i}`,
        operation: line,
        children: []
      })),
      durationMs: Math.round(performance.now() - started)
    }
  }
}
