import { PGlite } from '@electric-sql/pglite'
import { Client as PgClient } from 'pg'
import {
  orderMigrationUnitsForExecution,
  type MigrationValidationReport,
  type ValidationObjectOutcome
} from '../../../shared/migration-studio/topological-order-and-report'
import type { DatabaseConnectionConfig } from '../../../shared/db-workbench/types'
import type { ConvertedUnitResult } from '../../../shared/migration-studio/types'
import { getConnectionRow } from '../../db/repository/workbench.repository'
import { getSecret } from '../secret.service'

async function executeAgainstPgClient(
  runExec: (sql: string) => Promise<void>,
  runQuery: (sql: string) => Promise<number>,
  projectId: string,
  targetMode: 'pglite' | 'postgres-connection',
  orderedUnits: ConvertedUnitResult[],
  testQueries: Array<{ name: string; sql: string }>
): Promise<MigrationValidationReport> {
  const objectResults: ValidationObjectOutcome[] = []
  let passedObjects = 0
  let failedObjects = 0

  for (const unit of orderedUnits) {
    if (unit.overallStatus === 'unsupported' && !unit.targetSql.trim()) {
      objectResults.push({
        objectId: unit.objectId,
        objectName: unit.objectName,
        kind: unit.kind,
        ok: false,
        errorMessage: 'Skipped unsupported object'
      })
      failedObjects++
      continue
    }

    try {
      await runExec(unit.targetSql)
      objectResults.push({
        objectId: unit.objectId,
        objectName: unit.objectName,
        kind: unit.kind,
        ok: true
      })
      passedObjects++
    } catch (err) {
      const e = err as { code?: string; message?: string }
      objectResults.push({
        objectId: unit.objectId,
        objectName: unit.objectName,
        kind: unit.kind,
        ok: false,
        sqlState: e.code,
        errorMessage: e.message ?? String(err)
      })
      failedObjects++
    }
  }

  const testQueryResults: MigrationValidationReport['testQueryResults'] = []
  for (const tq of testQueries) {
    try {
      const rowCount = await runQuery(tq.sql)
      testQueryResults.push({ name: tq.name, ok: true, rowCount })
    } catch (err) {
      testQueryResults.push({
        name: tq.name,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }

  let tables = 0
  let views = 0
  let routines = 0
  try {
    tables = await runQuery(
      `SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')`
    )
    views = await runQuery(
      `SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('v','m') AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')`
    )
    routines = await runQuery(
      `SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')`
    )
  } catch {
    // non-fatal
  }

  return {
    projectId,
    targetMode,
    validatedAt: Date.now(),
    passedObjects,
    failedObjects,
    objectResults,
    targetCatalogSummary: { tables, views, routines },
    testQueryResults
  }
}

export async function validateMigrationUnits(input: {
  projectId: string
  targetMode: 'pglite' | 'postgres-connection'
  connectionId?: string
  dryRunRollback?: boolean
  units: ConvertedUnitResult[]
  testQueries?: Array<{ name: string; sql: string }>
}): Promise<MigrationValidationReport> {
  const ordered = orderMigrationUnitsForExecution(input.units)
  const testQueries = input.testQueries ?? []

  if (input.targetMode === 'pglite') {
    const db = new PGlite()
    await db.waitReady
    try {
      return await executeAgainstPgClient(
        async (sql) => {
          await db.exec(sql)
        },
        async (sql) => {
          const res = await db.query(sql)
          return res.rows.length
        },
        input.projectId,
        'pglite',
        ordered,
        testQueries
      )
    } finally {
      await db.close()
    }
  }

  // Live PostgreSQL connection validation with read-only & isolated schema safety
  if (!input.connectionId) {
    throw new Error('connectionId is required for postgres-connection validation')
  }
  const connRow = getConnectionRow(input.connectionId)
  if (!connRow) {
    throw new Error(`Connection '${input.connectionId}' not found`)
  }
  if (connRow.readOnly) {
    throw new Error('Cannot run migration validation DDL against a Read-Only connection.')
  }

  const cfg = (connRow.configuration ?? {}) as DatabaseConnectionConfig
  const password = connRow.secretKeyRef ? getSecret(connRow.secretKeyRef) : null
  const client = new PgClient({
    host: cfg.host ?? '127.0.0.1',
    port: cfg.port ?? 5432,
    database: cfg.database ?? 'postgres',
    user: cfg.username ?? 'postgres',
    password: password ?? undefined,
    ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 8000
  })

  await client.connect()
  const valSchema = `noteit_mig_val_${Date.now().toString(36)}`
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${valSchema}"`)
    await client.query(`SET search_path TO "${valSchema}", public`)
    if (input.dryRunRollback) {
      await client.query('BEGIN')
    }
    const report = await executeAgainstPgClient(
      async (sql) => {
        if (input.dryRunRollback) {
          await client.query('SAVEPOINT mig_unit')
          try {
            await client.query(sql)
            await client.query('RELEASE SAVEPOINT mig_unit')
          } catch (err) {
            await client.query('ROLLBACK TO SAVEPOINT mig_unit')
            throw err
          }
        } else {
          await client.query(sql)
        }
      },
      async (sql) => {
        const res = await client.query(sql)
        return res.rows.length
      },
      input.projectId,
      'postgres-connection',
      ordered,
      testQueries
    )
    if (input.dryRunRollback) {
      await client.query('ROLLBACK')
    }
    return report
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${valSchema}" CASCADE`).catch(() => undefined)
    await client.end().catch(() => undefined)
  }
}
