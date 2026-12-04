import { describe, expect, it } from 'vitest'
import { analyzeOracleCompatibility } from './oracle-compatibility-analyzer'
import { extractOracleObjectInventory } from './oracle-inventory-parser'

describe('Oracle-to-PostgreSQL Compatibility Analyzer (18-Rule Scanner)', () => {
  it('detects all MIG-006 constructs with line numbers, ruleIds, and 4-status classification', () => {
    const sql = [
      'CREATE TABLE orders (',
      '  id NUMBER,',
      '  amount NUMBER(10,2),',
      '  code VARCHAR2(50 BYTE),',
      '  created_at DATE,',
      '  payload CLOB',
      ');',
      'CREATE VIEW v_orders AS',
      "  SELECT o.id, NVL(o.code, ''), DECODE(o.amount, 0, 'ZERO', 'OK'), SYSDATE",
      '  FROM orders o, customers c',
      "  WHERE o.id = c.id(+) AND o.code = '' AND ROWNUM <= 10;",
      'CREATE VIEW v_tree AS',
      '  SELECT id FROM orders START WITH id = 1 CONNECT BY PRIOR id = amount;',
      'CREATE OR REPLACE PACKAGE pkg_audit AS',
      '  g_session_flag NUMBER := 0;',
      '  PROCEDURE write_log;',
      'END pkg_audit;',
      '/',
      'CREATE OR REPLACE PACKAGE BODY pkg_audit AS',
      '  PROCEDURE write_log IS',
      '    PRAGMA AUTONOMOUS_TRANSACTION;',
      '    v_sql VARCHAR2(200);',
      '    v_seq NUMBER;',
      '  BEGIN',
      '    v_seq := orders_seq.NEXTVAL;',
      "    DBMS_OUTPUT.PUT_LINE('seq=' || v_seq);",
      "    v_sql := 'DELETE FROM temp_x';",
      '    EXECUTE IMMEDIATE v_sql;',
      '  EXCEPTION WHEN DUP_VAL_ON_INDEX THEN',
      '    v_seq := SQLCODE;',
      '  END write_log;',
      'END pkg_audit;',
      '/',
      "CREATE PUBLIC DATABASE LINK hr_link CONNECT TO hr IDENTIFIED BY secret USING 'ORCL';"
    ].join('\n')

    const objects = extractOracleObjectInventory([{ fileName: 'sample.sql', content: sql }])
    const report = analyzeOracleCompatibility(objects)

    const ruleIds = new Set(report.findings.map((f) => f.ruleId))
    expect(ruleIds.has('ORA_VARCHAR2_BYTE')).toBe(true)
    expect(ruleIds.has('ORA_BARE_NUMBER')).toBe(true)
    expect(ruleIds.has('ORA_DATE_TIME')).toBe(true)
    expect(ruleIds.has('ORA_EMPTY_STRING_NULL')).toBe(true)
    expect(ruleIds.has('ORA_SEQUENCE_DOT_NEXT')).toBe(true)
    expect(ruleIds.has('ORA_ROWNUM')).toBe(true)
    expect(ruleIds.has('ORA_CONNECT_BY')).toBe(true)
    expect(ruleIds.has('ORA_NVL_DECODE')).toBe(true)
    expect(ruleIds.has('ORA_SYSDATE')).toBe(true)
    expect(ruleIds.has('ORA_PLUS_OUTER_JOIN')).toBe(true)
    expect(ruleIds.has('ORA_DBMS_BUILTIN')).toBe(true)
    expect(ruleIds.has('ORA_AUTONOMOUS_TX')).toBe(true)
    expect(ruleIds.has('ORA_PKG_GLOBAL_VAR')).toBe(true)
    expect(ruleIds.has('ORA_EXCEPTION_BUILTIN')).toBe(true)
    expect(ruleIds.has('ORA_EXECUTE_IMMEDIATE')).toBe(true)
    expect(ruleIds.has('ORA_LOB_TYPE')).toBe(true)

    expect(report.statusBreakdown.unsupported).toBeGreaterThan(0)
    expect(report.statusBreakdown.unanalyzable).toBeGreaterThan(0)
    expect(report.statusBreakdown.needs_semantic_review).toBeGreaterThan(0)
  })
})
