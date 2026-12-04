import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'
import { transpileOracleObjectToPostgres } from './builtin-oracle-pg-transpiler'
import { extractOracleObjectInventory } from './oracle-inventory-parser'

describe('Built-in TypeScript Oracle -> PostgreSQL Transpiler (4-Status)', () => {
  it('converts Oracle DDL and PL/SQL function to executable PostgreSQL verified on PGlite', async () => {
    const oracleSql = [
      'CREATE TABLE invoices (',
      '  id NUMBER(10) PRIMARY KEY,',
      '  code VARCHAR2(120 CHAR) NOT NULL,',
      '  amount NUMBER(12,2),',
      '  notes CLOB,',
      '  payload BLOB,',
      '  token RAW(16),',
      '  issued_at DATE DEFAULT SYSDATE',
      ');',
      'CREATE OR REPLACE FUNCTION calc_tax(p_amt IN NUMBER) RETURN NUMBER IS',
      '  v_rate NUMBER := 0.11;',
      'BEGIN',
      '  RETURN NVL(p_amt, 0) * v_rate;',
      'END;'
    ].join('\n')

    const objects = extractOracleObjectInventory([{ fileName: 'billing.sql', content: oracleSql }])
    expect(objects).toHaveLength(2)

    const ddlRes = transpileOracleObjectToPostgres(objects[0])
    expect(ddlRes.targetSql).toContain('BIGINT PRIMARY KEY')
    expect(ddlRes.targetSql).toContain('VARCHAR(120) NOT NULL')
    expect(ddlRes.targetSql).toContain('NUMERIC(12,2)')
    expect(ddlRes.targetSql).toContain('TEXT')
    expect(ddlRes.targetSql).toContain('BYTEA')
    expect(ddlRes.targetSql).toContain('TIMESTAMP(0) DEFAULT CURRENT_TIMESTAMP(0)')
    expect(ddlRes.overallStatus).toBe('needs_semantic_review')

    const fnRes = transpileOracleObjectToPostgres(objects[1])
    expect(fnRes.targetSql).toContain('RETURNS NUMERIC')
    expect(fnRes.targetSql).toContain('LANGUAGE plpgsql')
    expect(fnRes.targetSql).toContain('COALESCE(p_amt, 0)')

    // Execute generated PostgreSQL DDL and PL/pgSQL on real PGlite
    const db = new PGlite()
    await db.waitReady
    try {
      await db.exec(ddlRes.targetSql)
      await db.exec(fnRes.targetSql)
      await db.query("INSERT INTO invoices (id, code, amount) VALUES (1, 'INV-1', 100.00)")
      const taxRes = await db.query<{ tax: string }>('SELECT calc_tax(100) AS tax')
      expect(Number(taxRes.rows[0]?.tax)).toBeCloseTo(11, 4)
    } finally {
      await db.close()
    }
  }, 15_000)

  it('decomposes PACKAGE/BODY into PostgreSQL schema + routines and converts TRIGGER cleanly', () => {
    const oracleSql = [
      'CREATE OR REPLACE PACKAGE hr_pkg AS',
      '  g_counter NUMBER := 0;',
      '  FUNCTION get_bonus(p_sal IN NUMBER) RETURN NUMBER;',
      'END hr_pkg;',
      '/',
      'CREATE OR REPLACE PACKAGE BODY hr_pkg AS',
      '  FUNCTION get_bonus(p_sal IN NUMBER) RETURN NUMBER IS',
      '  BEGIN',
      '    RETURN p_sal * 0.1;',
      '  END get_bonus;',
      '  PROCEDURE dynamic_cleanup(p_tbl IN VARCHAR2) IS',
      '    PRAGMA AUTONOMOUS_TRANSACTION;',
      '  BEGIN',
      "    EXECUTE IMMEDIATE 'TRUNCATE TABLE ' || p_tbl;",
      '  END dynamic_cleanup;',
      'END hr_pkg;',
      '/',
      'CREATE OR REPLACE TRIGGER trg_emp_audit',
      'BEFORE INSERT ON employees',
      'FOR EACH ROW',
      'BEGIN',
      '  :NEW.created_at := SYSDATE;',
      'END;'
    ].join('\n')

    const objects = extractOracleObjectInventory([{ fileName: 'pkg.sql', content: oracleSql }])
    const pkgSpec = transpileOracleObjectToPostgres(objects[0])
    expect(pkgSpec.targetSql).toContain('CREATE SCHEMA IF NOT EXISTS hr_pkg;')
    expect(pkgSpec.overallStatus).toBe('needs_semantic_review')

    const pkgBody = transpileOracleObjectToPostgres(objects[1])
    expect(pkgBody.targetSql).toContain('hr_pkg.get_bonus')
    expect(pkgBody.overallStatus).toBe('unanalyzable')

    const trig = transpileOracleObjectToPostgres(objects[2])
    expect(trig.targetSql).toContain('RETURNS TRIGGER')
    expect(trig.targetSql).toContain('NEW.created_at := CURRENT_TIMESTAMP(0)')
    expect(trig.targetSql).toContain('CREATE TRIGGER trg_emp_audit')
    expect(trig.targetSql).toContain('EXECUTE FUNCTION trg_emp_audit_fn()')
  })
})
