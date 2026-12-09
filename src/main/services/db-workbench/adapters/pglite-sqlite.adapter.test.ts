import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pgliteAdapter } from './pglite-postgres.adapter'
import { sqliteAdapter } from './sqlite.adapter'

describe('PGlite & SQLite Database Driver Adapters', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('creates schema, introspects tables/PK/FK/indexes/views/functions, and preserves lossless cells in PGlite', async () => {
    const conn = {
      id: 'conn-pglite-test',
      engine: 'pglite' as const,
      config: { filePath: 'memory://test-pglite' },
      readOnly: false,
      secret: null
    }

    const session = await pgliteAdapter.openSession(conn)
    try {
      await pgliteAdapter.executeQuery(
        session,
        `
        CREATE TABLE departments (
          id INT PRIMARY KEY,
          name TEXT NOT NULL
        );
        CREATE TABLE employees (
          id INT PRIMARY KEY,
          dept_id INT NOT NULL REFERENCES departments(id),
          empty_note TEXT,
          nullable_note TEXT,
          score INT,
          big_id BIGINT,
          raw_blob BYTEA
        );
        CREATE INDEX idx_employees_dept ON employees(dept_id);
        CREATE VIEW active_employees AS SELECT id, dept_id FROM employees;
        CREATE FUNCTION add_one(x INT) RETURNS INT AS $$ SELECT x + 1; $$ LANGUAGE SQL;
        INSERT INTO departments VALUES (1, 'Engineering');
        INSERT INTO employees VALUES (10, 1, '', NULL, 0, 9007199254740995, '\\xDEADBEEF'::bytea);
      `
      )

      const catalog = await pgliteAdapter.introspectCatalog(session, conn.id)
      const publicSchema = catalog.schemas.find((s) => s.name === 'public')
      expect(publicSchema).toBeDefined()

      const empTable = publicSchema!.tables.find((t) => t.name === 'employees')
      expect(empTable).toBeDefined()
      expect(empTable!.primaryKeys).toEqual(['id'])
      expect(empTable!.foreignKeys).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            column: 'dept_id',
            referencedTable: 'departments',
            referencedColumn: 'id'
          })
        ])
      )
      expect(empTable!.indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'idx_employees_dept', columns: ['dept_id'] })
        ])
      )
      expect(publicSchema!.views.some((v) => v.name === 'active_employees')).toBe(true)
      expect(publicSchema!.routines.some((r) => r.name === 'add_one')).toBe(true)

      const res = await pgliteAdapter.executeQuery(
        session,
        'SELECT nullable_note, empty_note, score, big_id, raw_blob FROM employees WHERE id = 10'
      )
      expect(res.rowCount).toBe(1)
      expect(res.rows[0][0]).toEqual({ kind: 'null' })
      expect(res.rows[0][1]).toEqual({ kind: 'empty-string' })
      expect(res.rows[0][2]).toEqual({ kind: 'number', value: 0 })
      expect(res.rows[0][3]).toEqual({ kind: 'bigint', text: '9007199254740995' })
      expect(res.rows[0][4]).toEqual({
        kind: 'bytes',
        byteLength: 4,
        hexPreview: 'deadbeef'
      })
    } finally {
      await pgliteAdapter.closeSession(session)
    }
  }, 30_000)

  it('enforces readOnly mode on PGlite and SQLite sessions', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'noteit-sqlite-ro-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'sample.db')

    const rwSession = await sqliteAdapter.openSession({
      id: 'conn-sqlite-rw',
      engine: 'sqlite',
      config: { filePath: dbFile },
      readOnly: false,
      secret: null
    })
    await sqliteAdapter.executeQuery(rwSession, 'CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT)')
    await sqliteAdapter.executeQuery(rwSession, "INSERT INTO items VALUES (1, 'ok')")
    await sqliteAdapter.closeSession(rwSession)

    const roSession = await sqliteAdapter.openSession({
      id: 'conn-sqlite-ro',
      engine: 'sqlite',
      config: { filePath: dbFile },
      readOnly: true,
      secret: null
    })
    try {
      const cat = await sqliteAdapter.introspectCatalog(roSession, 'conn-sqlite-ro')
      expect(cat.schemas[0]?.tables.some((t) => t.name === 'items')).toBe(true)
      const q = await sqliteAdapter.executeQuery(roSession, 'SELECT id, label FROM items')
      expect(q.rows[0][1]).toEqual({ kind: 'string', text: 'ok' })
      await expect(
        sqliteAdapter.executeQuery(roSession, "INSERT INTO items VALUES (2, 'blocked')")
      ).rejects.toThrow(/Read-Only/i)
    } finally {
      await sqliteAdapter.closeSession(roSession)
    }

    const pgRoSession = await pgliteAdapter.openSession({
      id: 'conn-pg-ro',
      engine: 'pglite',
      config: { filePath: 'memory://ro-pglite' },
      readOnly: true,
      secret: null
    })
    try {
      await expect(
        pgliteAdapter.executeQuery(pgRoSession, 'CREATE TABLE nope (id INT)')
      ).rejects.toThrow(/Read-Only/i)
    } finally {
      await pgliteAdapter.closeSession(pgRoSession)
    }
  }, 15_000)
})
