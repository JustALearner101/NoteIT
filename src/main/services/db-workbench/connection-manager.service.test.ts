import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb, initDatabase } from '../../db/client'
import { getSecret, hasSecret } from '../secret.service'
import {
  BUILTIN_PGLITE_SANDBOX_ID,
  deleteDatabaseConnection,
  disposeAllDatabaseSessions,
  executeDatabaseQuery,
  introspectDatabaseCatalog,
  listDatabaseConnections,
  saveDatabaseConnection
} from './connection-manager.service'

describe('Database Connection Manager Service', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'noteit-conn-mgr-'))
    initDatabase(tempDir)
  })

  afterEach(async () => {
    await disposeAllDatabaseSessions()
    closeDb()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('provides built-in Local Sandbox (PGlite) profile that runs DDL/DML and introspects out-of-the-box', async () => {
    const connections = listDatabaseConnections()
    const sandbox = connections.find((c) => c.id === BUILTIN_PGLITE_SANDBOX_ID)
    expect(sandbox).toBeDefined()
    expect(sandbox?.engine).toBe('pglite')
    expect(sandbox?.builtIn).toBe(true)

    await executeDatabaseQuery(
      BUILTIN_PGLITE_SANDBOX_ID,
      'CREATE TABLE sandbox_notes (id INT PRIMARY KEY, title TEXT)'
    )
    await executeDatabaseQuery(
      BUILTIN_PGLITE_SANDBOX_ID,
      "INSERT INTO sandbox_notes VALUES (1, 'Hello PGlite')"
    )
    const res = await executeDatabaseQuery(BUILTIN_PGLITE_SANDBOX_ID, 'SELECT * FROM sandbox_notes')
    expect(res.rowCount).toBe(1)
    expect(res.rows[0][1]).toEqual({ kind: 'string', text: 'Hello PGlite' })

    const catalog = await introspectDatabaseCatalog(BUILTIN_PGLITE_SANDBOX_ID)
    expect(catalog.schemas.some((s) => s.tables.some((t) => t.name === 'sandbox_notes'))).toBe(true)
  }, 15_000)

  it('encrypts persistent secret in secret.service and keeps ephemeralSecret strictly in RAM', async () => {
    const persistent = saveDatabaseConnection({
      name: 'Prod Replica',
      engine: 'postgres',
      config: { host: 'db.local', port: 5432, database: 'app', username: 'reader' },
      password: 'PersistentPassword!42',
      readOnly: true
    })
    expect(persistent.hasSecret).toBe(true)
    expect(persistent.ephemeralSecret).toBe(false)
    expect(hasSecret(`wb.conn.${persistent.id}`)).toBe(true)
    expect(getSecret(`wb.conn.${persistent.id}`)).toBe('PersistentPassword!42')

    // Ensure zero plaintext secret in workbench_connections row
    const rawRow = getDb()
      .prepare('SELECT configuration_json, secret_key_ref FROM workbench_connections WHERE id = ?')
      .get(persistent.id) as { configuration_json: string; secret_key_ref: string | null }
    expect(rawRow.configuration_json).not.toContain('PersistentPassword!42')
    expect(rawRow.secret_key_ref).toBe(`wb.conn.${persistent.id}`)

    // Ephemeral profile
    const temp = saveDatabaseConnection({
      name: 'Temp Session',
      engine: 'postgres',
      config: { host: 'tmp.local', port: 5432, database: 'tmp', username: 'temp' },
      password: 'EphemeralPassword!99',
      ephemeralSecret: true
    })
    expect(temp.hasSecret).toBe(true)
    expect(temp.ephemeralSecret).toBe(true)
    expect(hasSecret(`wb.conn.${temp.id}`)).toBe(false)

    await disposeAllDatabaseSessions()
    const afterDispose = listDatabaseConnections().find((c) => c.id === temp.id)
    expect(afterDispose?.hasSecret).toBe(false)

    // Deleting persistent profile deletes both row and secret
    deleteDatabaseConnection(persistent.id)
    expect(hasSecret(`wb.conn.${persistent.id}`)).toBe(false)
    expect(listDatabaseConnections().some((c) => c.id === persistent.id)).toBe(false)
  })
})
