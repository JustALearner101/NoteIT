import { describe, expect, it } from 'vitest'
import {
  buildGridMutationBatch,
  serializeQueryResult,
  truncateLargeCellPreview
} from './grid-mutations-export'
import type { DatabaseQueryResult } from './types'

describe('PK-Safe Grid Mutation Generator & Lossless Exporter', () => {
  it('refuses mutation generation when primaryKeyColumns is empty', () => {
    const res = buildGridMutationBatch({
      engine: 'postgres',
      schema: 'public',
      table: 'audit_logs',
      primaryKeyColumns: [],
      edits: [
        {
          kind: 'update',
          primaryKeyValues: {},
          changes: { msg: { kind: 'string', text: 'edited' } }
        }
      ]
    })

    expect(res).toEqual({
      ok: false,
      error: 'Primary key required for inline editing.'
    })
  })

  it('quotes identifiers per dialect and preserves NULL vs empty string vs 0 in UPDATE/INSERT/DELETE', () => {
    const pgBatch = buildGridMutationBatch({
      engine: 'pglite',
      schema: 'public',
      table: 'customers',
      primaryKeyColumns: ['id'],
      edits: [
        {
          kind: 'update',
          primaryKeyValues: { id: { kind: 'number', value: 1 } },
          changes: {
            name: { kind: 'string', text: 'Ada Lovelace' },
            note: { kind: 'empty-string' },
            deleted_at: { kind: 'null' },
            score: { kind: 'number', value: 0 }
          }
        },
        {
          kind: 'delete',
          primaryKeyValues: { id: { kind: 'number', value: 2 } }
        }
      ]
    })
    expect(pgBatch.ok).toBe(true)
    if (!pgBatch.ok) return
    expect(pgBatch.statements).toHaveLength(2)
    expect(pgBatch.statements[0].sql).toContain('UPDATE "public"."customers" SET')
    expect(pgBatch.statements[0].sql).toContain('WHERE "id" = $5')
    expect(pgBatch.statements[0].params).toEqual(['Ada Lovelace', '', null, 0, 1])
    expect(pgBatch.statements[0].previewSql).toContain("'Ada Lovelace'")
    expect(pgBatch.statements[0].previewSql).toContain("''")
    expect(pgBatch.statements[0].previewSql).toContain('NULL')
    expect(pgBatch.statements[1].sql).toBe('DELETE FROM "public"."customers" WHERE "id" = $1')

    const myBatch = buildGridMutationBatch({
      engine: 'mysql',
      table: 'orders',
      primaryKeyColumns: ['id'],
      edits: [
        {
          kind: 'insert',
          values: { id: { kind: 'number', value: 9 }, note: { kind: 'empty-string' } }
        }
      ]
    })
    expect(myBatch.ok).toBe(true)
    if (myBatch.ok) {
      expect(myBatch.statements[0].sql).toContain('INSERT INTO `orders` (`id`, `note`) VALUES (?, ?)')
    }

    const msBatch = buildGridMutationBatch({
      engine: 'mssql',
      schema: 'dbo',
      table: 'items',
      primaryKeyColumns: ['id'],
      edits: [
        {
          kind: 'delete',
          primaryKeyValues: { id: { kind: 'number', value: 5 } }
        }
      ]
    })
    expect(msBatch.ok).toBe(true)
    if (msBatch.ok) {
      expect(msBatch.statements[0].sql).toBe('DELETE FROM [dbo].[items] WHERE [id] = @p1')
    }
  })

  it('serializes NULL, empty string, 0, and 64-bit bigint losslessly across CSV, JSON, and SQL INSERT', () => {
    const result: DatabaseQueryResult = {
      queryRunId: 'q1',
      connectionId: 'c1',
      columns: [{ name: 'id' }, { name: 'note' }, { name: 'score' }, { name: 'big' }],
      rows: [
        [
          { kind: 'number', value: 1 },
          { kind: 'null' },
          { kind: 'number', value: 0 },
          { kind: 'bigint', text: '9007199254740995' }
        ],
        [
          { kind: 'number', value: 2 },
          { kind: 'empty-string' },
          { kind: 'number', value: 10 },
          { kind: 'bigint', text: '42' }
        ]
      ],
      rowCount: 2,
      truncated: false,
      durationMs: 4,
      statementKind: 'SELECT'
    }

    const csv = serializeQueryResult(result, 'csv')
    expect(csv.split('\n')).toEqual([
      'id,note,score,big',
      '1,,0,9007199254740995',
      '2,"",10,42'
    ])

    const json = JSON.parse(serializeQueryResult(result, 'json'))
    expect(json[0]).toEqual({ id: 1, note: null, score: 0, big: '9007199254740995' })
    expect(json[1]).toEqual({ id: 2, note: '', score: 10, big: '42' })

    const sqlIns = serializeQueryResult(result, 'sql-insert', 'customers')
    expect(sqlIns).toContain("INSERT INTO customers (id, note, score, big) VALUES (1, NULL, 0, 9007199254740995);")
    expect(sqlIns).toContain("INSERT INTO customers (id, note, score, big) VALUES (2, '', 10, 42);")

    expect(truncateLargeCellPreview('a'.repeat(300), 120)).toContain('…')
  })
})
