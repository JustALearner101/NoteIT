import { describe, expect, it } from 'vitest'
import { extractOracleObjectInventory } from './oracle-inventory-parser'

describe('Oracle Q-Quote Lexer & 15-Class Object Inventory Parser', () => {
  it('parses multi-object Oracle script with q-quotes, nested BEGIN..END, and SQL*Plus slash terminators without phantom objects', () => {
    const script = [
      'CREATE TABLE departments (dept_id NUMBER(6) PRIMARY KEY, dept_name VARCHAR2(50));',
      '/',
      'ALTER TABLE employees ADD CONSTRAINT emp_dept_fk FOREIGN KEY (dept_id) REFERENCES departments(dept_id);',
      'CREATE SEQUENCE emp_seq START WITH 100 INCREMENT BY 1;',
      'CREATE MATERIALIZED VIEW mv_dept_counts AS SELECT dept_id, COUNT(*) cnt FROM employees GROUP BY dept_id;',
      'CREATE OR REPLACE PACKAGE emp_pkg AS',
      '  g_counter NUMBER := 0;',
      '  FUNCTION get_label(p_id NUMBER) RETURN VARCHAR2;',
      'END emp_pkg;',
      '/',
      'CREATE OR REPLACE PACKAGE BODY emp_pkg AS',
      '  FUNCTION get_label(p_id NUMBER) RETURN VARCHAR2 IS',
      '    v_txt VARCHAR2(200);',
      '  BEGIN',
      "    v_txt := q'[CREATE TABLE not_real (x INT); Don't split here!]';",
      '    BEGIN',
      '      SELECT dept_name INTO v_txt FROM departments WHERE dept_id = p_id;',
      '    EXCEPTION WHEN NO_DATA_FOUND THEN',
      "      v_txt := 'UNKNOWN';",
      '    END;',
      '    RETURN v_txt;',
      '  END get_label;',
      'END emp_pkg;',
      '/',
      "CREATE PUBLIC DATABASE LINK hr_link CONNECT TO hr IDENTIFIED BY secret USING 'ORCL';",
      "BEGIN DBMS_SCHEDULER.CREATE_JOB(job_name => 'NIGHTLY_SYNC', job_type => 'STORED_PROCEDURE', job_action => 'emp_pkg.sync'); END;",
      '/'
    ].join('\n')

    const objects = extractOracleObjectInventory([{ fileName: 'hr_schema.sql', content: script }])
    const kinds = objects.map((o) => `${o.kind}:${o.name}`)

    expect(kinds).toEqual([
      'table:departments',
      'constraint:emp_dept_fk',
      'sequence:emp_seq',
      'materialized_view:mv_dept_counts',
      'package_spec:emp_pkg',
      'package_body:emp_pkg',
      'db_link:hr_link',
      'job:NIGHTLY_SYNC'
    ])

    // Zero phantom objects from q'[CREATE TABLE not_real ...]'
    expect(objects.some((o) => o.name.toLowerCase() === 'not_real')).toBe(false)

    const tbl = objects.find((o) => o.kind === 'table')!
    expect(tbl.columnCount).toBe(2)
    expect(tbl.startLine).toBe(1)

    const pkgBody = objects.find((o) => o.kind === 'package_body')!
    expect(pkgBody.sourceSql).toContain("q'[CREATE TABLE not_real")
    expect(pkgBody.dependencies).toContain('departments')
  })
})
