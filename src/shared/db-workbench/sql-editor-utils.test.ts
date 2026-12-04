import { describe, expect, it } from 'vitest'
import type { DatabaseCatalogSnapshot } from './types'
import {
  catalogToCodeMirrorSchema,
  extractSqlBindParameters,
  resolveActiveSqlStatement
} from './sql-editor-utils'

describe('SQL Editor Utils (Statement Splitter, Bind Lexer, Schema Mapper)', () => {
  it('ignores ::casts, quoted strings, dollar-quoted blocks, and comments when extracting bind parameters', () => {
    expect(
      extractSqlBindParameters(
        "SELECT '2026-12-04T10:20:30'::timestamptz, ':not_a_param' -- :also_not\n/* :block_comment */"
      )
    ).toEqual([])

    expect(
      extractSqlBindParameters(
        'SELECT * FROM orders WHERE customer_id = :customer_id AND status = :status AND total > $1 AND :customer_id IS NOT NULL'
      )
    ).toEqual(['customer_id', 'status', '$1'])
  })

  it('splits statements cleanly while preserving $$ ... $$ and BEGIN ... END; procedural blocks', () => {
    const doc = [
      'SELECT 1;',
      '',
      'CREATE FUNCTION add_two(x INT) RETURNS INT AS $$',
      'BEGIN',
      '  RETURN x + 2;',
      'END;',
      '$$ LANGUAGE plpgsql;',
      '',
      'SELECT * FROM customers WHERE id = :min_id;'
    ].join('\n')

    // Cursor inside CREATE FUNCTION $$ ... $$ block
    const insideFnOffset = doc.indexOf('RETURN x + 2;') + 3
    const fnStmt = resolveActiveSqlStatement(doc, insideFnOffset)
    expect(fnStmt.sql).toContain('CREATE FUNCTION add_two')
    expect(fnStmt.sql).toContain('$$ LANGUAGE plpgsql')

    // Cursor inside final SELECT
    const lastOffset = doc.indexOf('SELECT * FROM customers') + 5
    const lastStmt = resolveActiveSqlStatement(doc, lastOffset)
    expect(lastStmt.sql).toBe('SELECT * FROM customers WHERE id = :min_id')

    // Explicit non-empty selection overrides cursor splitting
    const selected = resolveActiveSqlStatement(doc, 0, {
      from: doc.indexOf('SELECT * FROM customers'),
      to: doc.length
    })
    expect(selected.sql).toContain('SELECT * FROM customers')
  })

  it('preserves Oracle CREATE OR REPLACE PROCEDURE ... BEGIN ... END; blocks', () => {
    const doc = [
      'SELECT 1 FROM DUAL;',
      'CREATE OR REPLACE PROCEDURE bump_sal IS',
      'BEGIN',
      '  UPDATE emp SET sal = sal + 100;',
      'END;',
      'SELECT 2 FROM DUAL;'
    ].join('\n')

    const insideProc = doc.indexOf('UPDATE emp') + 2
    const stmt = resolveActiveSqlStatement(doc, insideProc)
    expect(stmt.sql).toContain('CREATE OR REPLACE PROCEDURE bump_sal')
    expect(stmt.sql).toContain('END;')
  })

  it('maps DatabaseCatalogSnapshot into CodeMirror sql schema completion structure', () => {
    const catalog: DatabaseCatalogSnapshot = {
      connectionId: 'c1',
      engine: 'pglite',
      databaseName: 'postgres',
      introspectedAt: '2026-12-04T00:00:00Z',
      schemas: [
        {
          name: 'public',
          tables: [
            {
              schema: 'public',
              name: 'customers',
              kind: 'table',
              rowCountEstimate: 10,
              columns: [
                { name: 'id', dataType: 'int4', nullable: false, defaultValue: null, isPrimaryKey: true, isUnique: true },
                { name: 'email', dataType: 'text', nullable: true, defaultValue: null, isPrimaryKey: false, isUnique: false }
              ],
              primaryKeys: ['id'],
              foreignKeys: [],
              indexes: []
            }
          ],
          views: [],
          routines: [],
          triggers: []
        }
      ]
    }

    const mapped = catalogToCodeMirrorSchema(catalog)
    expect(mapped.defaultSchema).toBe('public')
    expect(mapped.schema['customers']).toEqual(['id', 'email'])
    expect(mapped.schema['public.customers']).toEqual(['id', 'email'])
  })
})
