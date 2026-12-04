import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { Client as PgClient, types as pgTypes } from 'pg'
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
  DatabaseTriggerInfo,
  NormalizedExplainNode
} from '../../../../shared/db-workbench/types'
import { normalizeDbRow } from '../cell-normalizer'
import type {
  DatabaseDriverAdapter,
  DbDriverSession,
  QueryExecutionOptions,
  ResolvedDbConnection
} from '../driver-types'

// Preserve 64-bit BIGINT (OID 20) as native BigInt across pg & PGlite
pgTypes.setTypeParser(20, (val: string) => BigInt(val))

interface PgRawResult {
  fields: Array<{ name: string; dataTypeID?: number }>
  rows: Array<Record<string, unknown>>
  rowCount?: number | null
  command?: string
}

interface PgExecutor {
  query(sql: string, params?: unknown[]): Promise<PgRawResult>
  execMulti(sql: string): Promise<PgRawResult[]>
  cancel?(): Promise<void>
  close(): Promise<void>
}

const PG_CATALOG_TABLES_SQL = `
  SELECT
    n.nspname AS schema_name,
    c.relname AS table_name,
    CASE c.relkind
      WHEN 'v' THEN 'view'
      WHEN 'm' THEN 'materialized_view'
      ELSE 'table'
    END AS table_kind,
    GREATEST(c.reltuples::bigint, 0) AS row_estimate
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    AND n.nspname NOT LIKE 'pg_temp_%'
  ORDER BY n.nspname, c.relname
`

const PG_CATALOG_COLUMNS_SQL = `
  SELECT
    n.nspname AS schema_name,
    c.relname AS table_name,
    a.attname AS column_name,
    pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
    NOT a.attnotnull AS is_nullable,
    pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS default_value,
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint pk
      WHERE pk.conrelid = c.oid
        AND pk.contype = 'p'
        AND a.attnum = ANY(pk.conkey)
    ) AS is_pk,
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint uq
      WHERE uq.conrelid = c.oid
        AND uq.contype = 'u'
        AND a.attnum = ANY(uq.conkey)
    ) AS is_unique
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
  WHERE a.attnum > 0
    AND NOT a.attisdropped
    AND c.relkind IN ('r', 'p', 'v', 'm')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    AND n.nspname NOT LIKE 'pg_temp_%'
  ORDER BY n.nspname, c.relname, a.attnum
`

const PG_CATALOG_FKS_SQL = `
  SELECT
    ns.nspname AS schema_name,
    cl.relname AS table_name,
    con.conname AS fk_name,
    att.attname AS column_name,
    fns.nspname AS ref_schema,
    fcl.relname AS ref_table,
    fatt.attname AS ref_column,
    con.confdeltype::text AS del_type,
    con.confupdtype::text AS upd_type
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
  JOIN pg_catalog.pg_namespace ns ON ns.oid = cl.relnamespace
  JOIN pg_catalog.pg_class fcl ON fcl.oid = con.confrelid
  JOIN pg_catalog.pg_namespace fns ON fns.oid = fcl.relnamespace
  JOIN pg_catalog.pg_attribute att ON att.attrelid = cl.oid AND att.attnum = con.conkey[1]
  JOIN pg_catalog.pg_attribute fatt ON fatt.attrelid = fcl.oid AND fatt.attnum = con.confkey[1]
  WHERE con.contype = 'f'
    AND ns.nspname NOT IN ('pg_catalog', 'information_schema')
  ORDER BY ns.nspname, cl.relname, con.conname
`

const PG_CATALOG_INDEXES_SQL = `
  SELECT
    ns.nspname AS schema_name,
    tbl.relname AS table_name,
    idx_cls.relname AS index_name,
    ix.indisunique AS is_unique,
    ix.indisprimary AS is_primary,
    pg_catalog.pg_get_indexdef(idx_cls.oid) AS definition,
    ARRAY(
      SELECT a.attname
      FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_catalog.pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = k.attnum
      ORDER BY k.ord
    ) AS columns
  FROM pg_catalog.pg_index ix
  JOIN pg_catalog.pg_class tbl ON tbl.oid = ix.indrelid
  JOIN pg_catalog.pg_class idx_cls ON idx_cls.oid = ix.indexrelid
  JOIN pg_catalog.pg_namespace ns ON ns.oid = tbl.relnamespace
  WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  ORDER BY ns.nspname, tbl.relname, idx_cls.relname
`

const PG_CATALOG_ROUTINES_SQL = `
  SELECT
    n.nspname AS schema_name,
    p.proname AS routine_name,
    CASE p.prokind WHEN 'p' THEN 'procedure' ELSE 'function' END AS routine_kind,
    pg_catalog.pg_get_function_result(p.oid) AS return_type,
    l.lanname AS language_name
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_catalog.pg_language l ON l.oid = p.prolang
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  ORDER BY n.nspname, p.proname
`

const PG_CATALOG_TRIGGERS_SQL = `
  SELECT
    n.nspname AS schema_name,
    t.tgname AS trigger_name,
    c.relname AS table_name,
    pg_catalog.pg_get_triggerdef(t.oid) AS definition
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  ORDER BY n.nspname, c.relname, t.tgname
`

function fkActionLabel(code: string | undefined): string | null {
  switch (code) {
    case 'c':
      return 'CASCADE'
    case 'n':
      return 'SET NULL'
    case 'd':
      return 'SET DEFAULT'
    case 'r':
      return 'RESTRICT'
    case 'a':
      return 'NO ACTION'
    default:
      return null
  }
}

function hasMultipleStatements(sql: string): boolean {
  const withoutStrings = sql.replace(/'([^']|'')*'/g, "''").replace(/--.*$/gm, '')
  const trimmed = withoutStrings.trim().replace(/;\s*$/, '')
  return trimmed.includes(';')
}

async function introspectPgExecutor(
  exec: PgExecutor,
  connectionId: string,
  engine: 'pglite' | 'postgres',
  databaseName: string
): Promise<DatabaseCatalogSnapshot> {
  const [tablesRes, colsRes, fksRes, idxRes, routinesRes, triggersRes] = await Promise.all([
    exec.query(PG_CATALOG_TABLES_SQL),
    exec.query(PG_CATALOG_COLUMNS_SQL),
    exec.query(PG_CATALOG_FKS_SQL),
    exec.query(PG_CATALOG_INDEXES_SQL),
    exec.query(PG_CATALOG_ROUTINES_SQL),
    exec.query(PG_CATALOG_TRIGGERS_SQL)
  ])

  const schemaMap = new Map<string, DatabaseSchemaNode>()
  const ensureSchema = (name: string): DatabaseSchemaNode => {
    let existing = schemaMap.get(name)
    if (!existing) {
      existing = { name, tables: [], views: [], routines: [], triggers: [] }
      schemaMap.set(name, existing)
    }
    return existing
  }

  const tableIndex = new Map<string, DatabaseTableInfo>()

  for (const row of tablesRes.rows) {
    const schemaName = String(row.schema_name)
    const tableName = String(row.table_name)
    const kind = (row.table_kind as DatabaseTableInfo['kind']) ?? 'table'
    const schema = ensureSchema(schemaName)
    const info: DatabaseTableInfo = {
      schema: schemaName,
      name: tableName,
      kind,
      rowCountEstimate: row.row_estimate !== null ? Number(row.row_estimate) : null,
      columns: [],
      primaryKeys: [],
      foreignKeys: [],
      indexes: []
    }
    tableIndex.set(`${schemaName}.${tableName}`, info)
    if (kind === 'table') {
      schema.tables.push(info)
    } else {
      schema.views.push(info)
    }
  }

  for (const row of colsRes.rows) {
    const key = `${String(row.schema_name)}.${String(row.table_name)}`
    const tbl = tableIndex.get(key)
    if (!tbl) continue
    const col: DatabaseColumnInfo = {
      name: String(row.column_name),
      dataType: String(row.data_type),
      nullable: Boolean(row.is_nullable),
      defaultValue: row.default_value !== null && row.default_value !== undefined ? String(row.default_value) : null,
      isPrimaryKey: Boolean(row.is_pk),
      isUnique: Boolean(row.is_unique)
    }
    tbl.columns.push(col)
    if (col.isPrimaryKey) {
      tbl.primaryKeys.push(col.name)
    }
  }

  for (const row of fksRes.rows) {
    const key = `${String(row.schema_name)}.${String(row.table_name)}`
    const tbl = tableIndex.get(key)
    if (!tbl) continue
    const fk: DatabaseForeignKeyInfo = {
      name: String(row.fk_name),
      column: String(row.column_name),
      referencedSchema: String(row.ref_schema),
      referencedTable: String(row.ref_table),
      referencedColumn: String(row.ref_column),
      onDelete: fkActionLabel(row.del_type ? String(row.del_type) : undefined),
      onUpdate: fkActionLabel(row.upd_type ? String(row.upd_type) : undefined)
    }
    tbl.foreignKeys.push(fk)
  }

  for (const row of idxRes.rows) {
    const key = `${String(row.schema_name)}.${String(row.table_name)}`
    const tbl = tableIndex.get(key)
    if (!tbl) continue
    const cols = Array.isArray(row.columns)
      ? row.columns.map((c) => String(c))
      : typeof row.columns === 'string'
        ? row.columns.replace(/[{}]/g, '').split(',').filter(Boolean)
        : []
    const idx: DatabaseIndexInfo = {
      name: String(row.index_name),
      columns: cols,
      isUnique: Boolean(row.is_unique),
      isPrimary: Boolean(row.is_primary),
      definition: row.definition ? String(row.definition) : null
    }
    tbl.indexes.push(idx)
  }

  for (const row of routinesRes.rows) {
    const schema = ensureSchema(String(row.schema_name))
    const routine: DatabaseRoutineInfo = {
      schema: String(row.schema_name),
      name: String(row.routine_name),
      kind: row.routine_kind === 'procedure' ? 'procedure' : 'function',
      returnType: row.return_type ? String(row.return_type) : null,
      language: row.language_name ? String(row.language_name) : null
    }
    schema.routines.push(routine)
  }

  for (const row of triggersRes.rows) {
    const schema = ensureSchema(String(row.schema_name))
    const trig: DatabaseTriggerInfo = {
      schema: String(row.schema_name),
      name: String(row.trigger_name),
      tableName: String(row.table_name),
      timing: 'TRIGGER',
      event: '',
      definition: row.definition ? String(row.definition) : null
    }
    schema.triggers.push(trig)
  }

  if (schemaMap.size === 0) {
    ensureSchema('public')
  }

  return {
    connectionId,
    engine,
    databaseName,
    introspectedAt: new Date().toISOString(),
    schemas: Array.from(schemaMap.values())
  }
}

async function executePgExecutor(
  exec: PgExecutor,
  session: DbDriverSession,
  sql: string,
  options?: QueryExecutionOptions
): Promise<DatabaseQueryResult> {
  if (session.readOnly) {
    const guard = assertReadOnlySafeSql(sql)
    if (!guard.allowed) {
      throw new Error(guard.reason)
    }
  }

  const maxRows = options?.maxRows ?? 1000
  const queryRunId = options?.queryRunId ?? randomUUID()
  const started = performance.now()

  const abortHandler = (): void => {
    void exec.cancel?.()
  }
  options?.signal?.addEventListener('abort', abortHandler, { once: true })

  try {
    let raw: PgRawResult
    const paramValues = Array.isArray(options?.params)
      ? options.params
      : options?.params
        ? Object.values(options.params)
        : undefined

    if (hasMultipleStatements(sql) && (!paramValues || paramValues.length === 0)) {
      const results = await exec.execMulti(sql)
      raw = results[results.length - 1] ?? { fields: [], rows: [], rowCount: 0, command: 'OK' }
    } else {
      raw = await exec.query(sql, paramValues)
    }

    const colNames = raw.fields.map((f) => f.name)
    const truncated = raw.rows.length > maxRows
    const sliced = truncated ? raw.rows.slice(0, maxRows) : raw.rows

    return {
      queryRunId,
      connectionId: session.connectionId,
      columns: colNames.map((name) => ({ name })),
      rows: sliced.map((r) => normalizeDbRow(r, colNames)),
      rowCount: raw.rowCount ?? sliced.length,
      truncated,
      durationMs: Math.round(performance.now() - started),
      statementKind: raw.command ?? 'QUERY'
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(redactDatabaseSecrets(msg, [session.secret]))
  } finally {
    options?.signal?.removeEventListener('abort', abortHandler)
  }
}

function mapPgPlanNode(plan: Record<string, unknown>, prefix = 'n0'): NormalizedExplainNode {
  const childrenRaw = Array.isArray(plan.Plans) ? (plan.Plans as Array<Record<string, unknown>>) : []
  return {
    id: prefix,
    operation: String(plan['Node Type'] ?? 'Step'),
    relation: plan['Relation Name'] ? String(plan['Relation Name']) : undefined,
    costEstimate: typeof plan['Total Cost'] === 'number' ? plan['Total Cost'] : undefined,
    actualTimeMs: typeof plan['Actual Total Time'] === 'number' ? plan['Actual Total Time'] : undefined,
    estimatedRows: typeof plan['Plan Rows'] === 'number' ? plan['Plan Rows'] : undefined,
    actualRows: typeof plan['Actual Rows'] === 'number' ? plan['Actual Rows'] : undefined,
    filter: plan.Filter ? String(plan.Filter) : undefined,
    children: childrenRaw.map((child, idx) => mapPgPlanNode(child, `${prefix}.${idx}`))
  }
}

async function explainPgExecutor(
  exec: PgExecutor,
  session: DbDriverSession,
  sql: string
): Promise<DatabaseExplainResult> {
  if (session.readOnly) {
    const guard = assertReadOnlySafeSql(sql)
    if (!guard.allowed) {
      throw new Error(guard.reason)
    }
  }
  const started = performance.now()
  const res = await exec.query(`EXPLAIN (FORMAT JSON) ${sql}`)
  const firstRow = res.rows[0] ?? {}
  const rawJson = firstRow['QUERY PLAN']
  const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson
  const rootNodes: NormalizedExplainNode[] = Array.isArray(parsed)
    ? parsed.map((item: { Plan?: Record<string, unknown> }, i: number) =>
        mapPgPlanNode(item.Plan ?? {}, `r${i}`)
      )
    : []

  return {
    engine: session.engine,
    rawPlan: typeof rawJson === 'string' ? rawJson : JSON.stringify(parsed, null, 2),
    rootNodes,
    durationMs: Math.round(performance.now() - started)
  }
}

export const pgliteAdapter: DatabaseDriverAdapter = {
  engine: 'pglite',

  async openSession(conn: ResolvedDbConnection): Promise<DbDriverSession> {
    const target = conn.config.filePath && conn.config.filePath !== 'memory://sandbox'
      ? conn.config.filePath
      : undefined
    const db = new PGlite(target, {
      parsers: {
        20: (val: string) => BigInt(val)
      }
    })
    await db.waitReady
    if (conn.readOnly) {
      await db.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY')
    }
    const exec: PgExecutor = {
      async query(sql, params) {
        const res = await db.query(sql, params)
        return {
          fields: res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
          rows: res.rows as Array<Record<string, unknown>>,
          rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
          command: 'QUERY'
        }
      },
      async execMulti(sql) {
        const results = await db.exec(sql)
        return results.map((r) => ({
          fields: r.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
          rows: r.rows as Array<Record<string, unknown>>,
          rowCount: r.rows.length > 0 ? r.rows.length : (r.affectedRows ?? 0),
          command: 'EXEC'
        }))
      },
      async close() {
        await db.close()
      }
    }
    return {
      connectionId: conn.id,
      engine: 'pglite',
      readOnly: conn.readOnly,
      secret: null,
      handle: exec
    }
  },

  async closeSession(session) {
    const exec = session.handle as PgExecutor
    await exec.close()
  },

  async testConnection(conn) {
    const started = performance.now()
    try {
      const session = await this.openSession(conn)
      try {
        const res = await (session.handle as PgExecutor).query('SELECT version() AS ver')
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: String(res.rows[0]?.ver ?? 'PGlite (PostgreSQL WASM)')
        }
      } finally {
        await this.closeSession(session)
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        error: err instanceof Error ? err.message : String(err)
      }
    }
  },

  async introspectCatalog(session, connectionId) {
    return introspectPgExecutor(session.handle as PgExecutor, connectionId, 'pglite', 'postgres')
  },

  async executeQuery(session, sql, options) {
    return executePgExecutor(session.handle as PgExecutor, session, sql, options)
  },

  async explainQuery(session, sql) {
    return explainPgExecutor(session.handle as PgExecutor, session, sql)
  }
}

export const postgresAdapter: DatabaseDriverAdapter = {
  engine: 'postgres',

  async openSession(conn: ResolvedDbConnection): Promise<DbDriverSession> {
    const client = new PgClient({
      host: conn.config.host ?? '127.0.0.1',
      port: conn.config.port ?? 5432,
      database: conn.config.database ?? 'postgres',
      user: conn.config.username ?? 'postgres',
      password: conn.secret ?? undefined,
      ssl: conn.config.ssl ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 8000
    })

    try {
      await client.connect()
      if (conn.readOnly) {
        await client.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY')
      }
    } catch (err) {
      await client.end().catch(() => undefined)
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(redactDatabaseSecrets(msg, [conn.secret]))
    }

    const exec: PgExecutor = {
      async query(sql, params) {
        const res = await client.query(sql, params)
        return {
          fields: res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
          rows: res.rows as Array<Record<string, unknown>>,
          rowCount: res.rowCount,
          command: res.command
        }
      },
      async execMulti(sql) {
        const res = await client.query(sql)
        const arr = Array.isArray(res) ? res : [res]
        return arr.map((r) => ({
          fields: r.fields.map((f: { name: string; dataTypeID?: number }) => ({
            name: f.name,
            dataTypeID: f.dataTypeID
          })),
          rows: r.rows as Array<Record<string, unknown>>,
          rowCount: r.rowCount,
          command: r.command
        }))
      },
      async cancel() {
        // Send PG backend query cancellation via pg_cancel_backend on a side connection if needed
        const pid = (client as unknown as { processID?: number }).processID
        if (!pid) return
        const cancelClient = new PgClient({
          host: conn.config.host ?? '127.0.0.1',
          port: conn.config.port ?? 5432,
          database: conn.config.database ?? 'postgres',
          user: conn.config.username ?? 'postgres',
          password: conn.secret ?? undefined,
          ssl: conn.config.ssl ? { rejectUnauthorized: false } : undefined
        })
        try {
          await cancelClient.connect()
          await cancelClient.query('SELECT pg_cancel_backend($1)', [pid])
        } finally {
          await cancelClient.end().catch(() => undefined)
        }
      },
      async close() {
        await client.end()
      }
    }

    return {
      connectionId: conn.id,
      engine: 'postgres',
      readOnly: conn.readOnly,
      secret: conn.secret,
      handle: exec
    }
  },

  async closeSession(session) {
    await (session.handle as PgExecutor).close()
  },

  async testConnection(conn) {
    const started = performance.now()
    try {
      const session = await this.openSession(conn)
      try {
        const res = await (session.handle as PgExecutor).query('SELECT version() AS ver')
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: String(res.rows[0]?.ver ?? 'PostgreSQL')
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

  async introspectCatalog(session, connectionId) {
    return introspectPgExecutor(
      session.handle as PgExecutor,
      connectionId,
      'postgres',
      'postgres'
    )
  },

  async executeQuery(session, sql, options) {
    return executePgExecutor(session.handle as PgExecutor, session, sql, options)
  },

  async explainQuery(session, sql) {
    return explainPgExecutor(session.handle as PgExecutor, session, sql)
  }
}
