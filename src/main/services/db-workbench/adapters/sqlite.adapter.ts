import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { assertReadOnlySafeSql } from '../../../../shared/db-workbench/connection-uri'
import type {
  DatabaseCatalogSnapshot,
  DatabaseColumnInfo,
  DatabaseExplainResult,
  DatabaseForeignKeyInfo,
  DatabaseIndexInfo,
  DatabaseQueryResult,
  DatabaseTableInfo,
  DatabaseTriggerInfo
} from '../../../../shared/db-workbench/types'
import { normalizeDbRow } from '../cell-normalizer'
import type {
  DatabaseDriverAdapter,
  DbDriverSession,
  QueryExecutionOptions,
  ResolvedDbConnection
} from '../driver-types'

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

export const sqliteAdapter: DatabaseDriverAdapter = {
  engine: 'sqlite',

  async openSession(conn: ResolvedDbConnection): Promise<DbDriverSession> {
    const filePath = conn.config.filePath || ':memory:'
    const db = new DatabaseSync(filePath, {
      readOnly: conn.readOnly && filePath !== ':memory:'
    })
    if (conn.readOnly) {
      db.exec('PRAGMA query_only = ON')
    }
    return {
      connectionId: conn.id,
      engine: 'sqlite',
      readOnly: conn.readOnly,
      secret: null,
      handle: { db, filePath }
    }
  },

  async closeSession(session: DbDriverSession): Promise<void> {
    const { db } = session.handle as { db: DatabaseSync }
    db.close()
  },

  async testConnection(conn: ResolvedDbConnection) {
    const started = performance.now()
    try {
      const session = await this.openSession(conn)
      try {
        const { db } = session.handle as { db: DatabaseSync }
        const row = db.prepare('SELECT sqlite_version() AS ver').get() as { ver?: string } | undefined
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: `SQLite ${row?.ver ?? ''}`.trim()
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

  async introspectCatalog(session: DbDriverSession, connectionId: string): Promise<DatabaseCatalogSnapshot> {
    const { db, filePath } = session.handle as { db: DatabaseSync; filePath: string }
    const masterRows = db
      .prepare(
        `SELECT type, name, tbl_name, sql FROM sqlite_master
         WHERE name NOT LIKE 'sqlite_%'
         ORDER BY type, name`
      )
      .all() as Array<{ type: string; name: string; tbl_name: string; sql: string | null }>

    const tables: DatabaseTableInfo[] = []
    const views: DatabaseTableInfo[] = []
    const triggers: DatabaseTriggerInfo[] = []

    for (const item of masterRows) {
      if (item.type === 'trigger') {
        triggers.push({
          schema: 'main',
          name: item.name,
          tableName: item.tbl_name,
          timing: 'TRIGGER',
          event: '',
          definition: item.sql
        })
        continue
      }

      if (item.type !== 'table' && item.type !== 'view') continue
      const safeName = quoteIdent(item.name)

      const pragmaCols = db.prepare(`PRAGMA table_info(${safeName})`).all() as Array<{
        name: string
        type: string
        notnull: number
        dflt_value: string | null
        pk: number
      }>
      const fkRows = db.prepare(`PRAGMA foreign_key_list(${safeName})`).all() as Array<{
        id: number
        table: string
        from: string
        to: string
        on_update: string
        on_delete: string
      }>
      const idxList = db.prepare(`PRAGMA index_list(${safeName})`).all() as Array<{
        name: string
        unique: number
        origin: string
      }>

      const indexes: DatabaseIndexInfo[] = idxList.map((idx) => {
        const idxInfo = db.prepare(`PRAGMA index_info(${quoteIdent(idx.name)})`).all() as Array<{
          name: string
        }>
        return {
          name: idx.name,
          columns: idxInfo.map((c) => c.name).filter(Boolean),
          isUnique: idx.unique === 1,
          isPrimary: idx.origin === 'pk'
        }
      })

      const uniqueCols = new Set(indexes.filter((i) => i.isUnique && i.columns.length === 1).map((i) => i.columns[0]))

      const columns: DatabaseColumnInfo[] = pragmaCols.map((c) => ({
        name: c.name,
        dataType: c.type || 'ANY',
        nullable: c.notnull === 0 && c.pk === 0,
        defaultValue: c.dflt_value ?? null,
        isPrimaryKey: c.pk > 0,
        isUnique: uniqueCols.has(c.name)
      }))

      const foreignKeys: DatabaseForeignKeyInfo[] = fkRows.map((fk) => ({
        name: `fk_${item.name}_${fk.id}`,
        column: fk.from,
        referencedSchema: 'main',
        referencedTable: fk.table,
        referencedColumn: fk.to,
        onDelete: fk.on_delete,
        onUpdate: fk.on_update
      }))

      const info: DatabaseTableInfo = {
        schema: 'main',
        name: item.name,
        kind: item.type === 'view' ? 'view' : 'table',
        rowCountEstimate: null,
        columns,
        primaryKeys: columns.filter((c) => c.isPrimaryKey).map((c) => c.name),
        foreignKeys,
        indexes,
        ddl: item.sql
      }

      if (item.type === 'view') {
        views.push(info)
      } else {
        tables.push(info)
      }
    }

    return {
      connectionId,
      engine: 'sqlite',
      databaseName: filePath === ':memory:' ? ':memory:' : basename(filePath),
      introspectedAt: new Date().toISOString(),
      schemas: [
        {
          name: 'main',
          tables,
          views,
          routines: [],
          triggers
        }
      ]
    }
  },

  async executeQuery(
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

    const { db } = session.handle as { db: DatabaseSync }
    const maxRows = options?.maxRows ?? 1000
    const queryRunId = options?.queryRunId ?? randomUUID()
    const started = performance.now()

    const trimmed = sql.trim()
    const upper = trimmed.replace(/^(--[^\n]*\n|\/\*[\s\S]*?\*\/|\s)+/, '').toUpperCase()
    const returnsRows =
      upper.startsWith('SELECT') ||
      upper.startsWith('WITH') ||
      upper.startsWith('PRAGMA') ||
      upper.startsWith('EXPLAIN') ||
      upper.startsWith('VALUES')

    if (!returnsRows) {
      db.exec(sql)
      return {
        queryRunId,
        connectionId: session.connectionId,
        columns: [],
        rows: [],
        rowCount: 0,
        truncated: false,
        durationMs: Math.round(performance.now() - started),
        statementKind: upper.split(/\s+/)[0] || 'EXEC'
      }
    }

    const stmt = db.prepare(sql)
    const colsMeta = stmt.columns()
    const colNames = colsMeta.map((c) => c.name)
    const rawRows = (Array.isArray(options?.params)
      ? stmt.all(...(options.params as Array<null | number | bigint | string | Uint8Array>))
      : stmt.all()) as Array<Record<string, unknown>>

    const truncated = rawRows.length > maxRows
    const sliced = truncated ? rawRows.slice(0, maxRows) : rawRows

    return {
      queryRunId,
      connectionId: session.connectionId,
      columns: colsMeta.map((c) => ({ name: c.name, dataType: c.type ?? undefined })),
      rows: sliced.map((r) => normalizeDbRow(r, colNames)),
      rowCount: sliced.length,
      truncated,
      durationMs: Math.round(performance.now() - started),
      statementKind: upper.split(/\s+/)[0] || 'SELECT'
    }
  },

  async explainQuery(session: DbDriverSession, sql: string): Promise<DatabaseExplainResult> {
    if (session.readOnly) {
      const guard = assertReadOnlySafeSql(sql)
      if (!guard.allowed) {
        throw new Error(guard.reason)
      }
    }
    const { db } = session.handle as { db: DatabaseSync }
    const started = performance.now()
    const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{
      id: number
      parent: number
      detail: string
    }>

    return {
      engine: 'sqlite',
      rawPlan: rows.map((r) => `${r.id}|${r.parent}|${r.detail}`).join('\n'),
      rootNodes: rows.map((r) => ({
        id: String(r.id),
        operation: r.detail,
        children: []
      })),
      durationMs: Math.round(performance.now() - started)
    }
  }
}
