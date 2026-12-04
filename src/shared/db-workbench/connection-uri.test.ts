import { describe, expect, it } from 'vitest'
import {
  assertReadOnlySafeSql,
  parseAndStripConnectionUri,
  redactDatabaseSecrets
} from './connection-uri'

describe('Connection URI Secret Stripper & Read-Only SQL Guard', () => {
  it('parses PostgreSQL URI, extracts URL-decoded secret, and omits password from sanitizedConfig', () => {
    const parsed = parseAndStripConnectionUri(
      'postgresql://hr_user:S3cr3t%401@db.internal:5432/hrprod?sslmode=require'
    )

    expect(parsed.engine).toBe('postgres')
    expect(parsed.extractedSecret).toBe('S3cr3t@1')
    expect(parsed.sanitizedConfig).toEqual({
      host: 'db.internal',
      port: 5432,
      database: 'hrprod',
      username: 'hr_user',
      ssl: true
    })
    expect('password' in parsed.sanitizedConfig).toBe(false)
    expect(JSON.stringify(parsed.sanitizedConfig)).not.toContain('S3cr3t')
  })

  it('parses Oracle, MySQL, MSSQL, and SQLite URIs without leaking credentials', () => {
    const ora = parseAndStripConnectionUri('oracle://scott:tig%23er@ora.local:1521/FREEPDB1')
    expect(ora.engine).toBe('oracle')
    expect(ora.extractedSecret).toBe('tig#er')
    expect(ora.sanitizedConfig).toMatchObject({
      host: 'ora.local',
      port: 1521,
      serviceName: 'FREEPDB1',
      username: 'scott'
    })

    const my = parseAndStripConnectionUri('mysql://app:MyPw@127.0.0.1:3306/orders')
    expect(my.engine).toBe('mysql')
    expect(my.extractedSecret).toBe('MyPw')
    expect(my.sanitizedConfig).toMatchObject({ host: '127.0.0.1', port: 3306, database: 'orders' })

    const ms = parseAndStripConnectionUri('mssql://sa:Strong!1@sqlbox:1433/erp')
    expect(ms.engine).toBe('mssql')
    expect(ms.extractedSecret).toBe('Strong!1')
    expect(ms.sanitizedConfig).toMatchObject({ host: 'sqlbox', port: 1433, database: 'erp' })

    const sq = parseAndStripConnectionUri('sqlite:///C:/data/local.db')
    expect(sq.engine).toBe('sqlite')
    expect(sq.extractedSecret).toBeNull()
    expect(sq.sanitizedConfig.filePath).toContain('local.db')
  })

  it('redacts embedded passwords and explicit secrets from driver error strings', () => {
    const raw =
      'Connection failed for postgresql://admin:MyPass!23@10.0.0.5:5432/erp using secret MyPass!23'
    const safe = redactDatabaseSecrets(raw, ['MyPass!23'])
    expect(safe).not.toContain('MyPass!23')
    expect(safe).toContain('***')
  })

  it('allows read-only SELECT, SHOW, EXPLAIN, PRAGMA, and pure read-only CTEs even when literals mention keywords', () => {
    expect(assertReadOnlySafeSql('SELECT * FROM users WHERE id = 1')).toEqual({ allowed: true })
    expect(assertReadOnlySafeSql('SHOW TABLES')).toEqual({ allowed: true })
    expect(assertReadOnlySafeSql('EXPLAIN ANALYZE SELECT 1')).toEqual({ allowed: true })
    expect(assertReadOnlySafeSql('PRAGMA table_info(users)')).toEqual({ allowed: true })
    expect(
      assertReadOnlySafeSql(
        "-- leading comment\nWITH active AS (SELECT id, 'DELETE FROM users' AS note FROM users) SELECT * FROM active"
      )
    ).toEqual({ allowed: true })
  })

  it('blocks mutating statements hidden in CTEs, multi-statements, comments, or PL/SQL blocks', () => {
    const cteDelete = assertReadOnlySafeSql(
      '/* bypass */ WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d'
    )
    expect(cteDelete.allowed).toBe(false)

    const multiStmt = assertReadOnlySafeSql('SELECT 1; UPDATE t SET x = 1')
    expect(multiStmt.allowed).toBe(false)

    const dropStmt = assertReadOnlySafeSql('SELECT 1; DROP TABLE users;')
    expect(dropStmt.allowed).toBe(false)

    const plsql = assertReadOnlySafeSql('BEGIN my_pkg.mutate_data(); END;')
    expect(plsql.allowed).toBe(false)

    const callStmt = assertReadOnlySafeSql('CALL cleanup_old_rows()')
    expect(callStmt.allowed).toBe(false)

    const mergeStmt = assertReadOnlySafeSql('MERGE INTO target USING src ON (1=1) WHEN MATCHED THEN UPDATE SET a = 1')
    expect(mergeStmt.allowed).toBe(false)
  })
})
