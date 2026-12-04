import { describe, expect, it } from 'vitest'
import { parseDBML } from '../dbml-parser'
import {
  catalogToDbml,
  compareDatabaseCatalogs,
  generateSchemaDiffSql
} from './schema-diff-dbml'
import type { DatabaseCatalogSnapshot } from './types'

const makeCatalog = (opts: { includeExtraColumn?: boolean; includeOrdersFk?: boolean; dropLegacy?: boolean }): DatabaseCatalogSnapshot => ({
  connectionId: 'c1',
  engine: 'postgres',
  databaseName: 'app',
  introspectedAt: '2026-12-04T00:00:00Z',
  schemas: [
    {
      name: 'public',
      tables: [
        {
          schema: 'public',
          name: 'users',
          kind: 'table',
          rowCountEstimate: 10,
          columns: [
            { name: 'id', dataType: 'integer', nullable: false, defaultValue: null, isPrimaryKey: true, isUnique: true },
            { name: 'email', dataType: 'text', nullable: false, defaultValue: null, isPrimaryKey: false, isUnique: true },
            ...(opts.includeExtraColumn
              ? [{ name: 'phone', dataType: 'text', nullable: true, defaultValue: null, isPrimaryKey: false, isUnique: false }]
              : []),
            ...(!opts.dropLegacy
              ? [{ name: 'legacy_code', dataType: 'text', nullable: true, defaultValue: null, isPrimaryKey: false, isUnique: false }]
              : [])
          ],
          primaryKeys: ['id'],
          foreignKeys: [],
          indexes: []
        },
        ...(opts.includeOrdersFk
          ? [
              {
                schema: 'public',
                name: 'orders',
                kind: 'table' as const,
                rowCountEstimate: 0,
                columns: [
                  { name: 'id', dataType: 'integer', nullable: false, defaultValue: null, isPrimaryKey: true, isUnique: true },
                  { name: 'user_id', dataType: 'integer', nullable: false, defaultValue: null, isPrimaryKey: false, isUnique: false }
                ],
                primaryKeys: ['id'],
                foreignKeys: [
                  {
                    name: 'fk_orders_user',
                    column: 'user_id',
                    referencedSchema: 'public',
                    referencedTable: 'users',
                    referencedColumn: 'id'
                  }
                ],
                indexes: []
              }
            ]
          : [])
      ],
      views: [],
      routines: [],
      triggers: []
    }
  ]
})

describe('Catalog <-> DBML Bridge & Dependency-Ordered Schema Diff', () => {
  it('round-trips DatabaseCatalogSnapshot into valid DBML AST', () => {
    const catalog = makeCatalog({ includeOrdersFk: true })
    const dbml = catalogToDbml(catalog)
    expect(dbml).toContain('Table "users"')
    expect(dbml).toContain('Table "orders"')
    expect(dbml).toContain('Ref:')

    const ast = parseDBML(dbml)
    expect(ast.errors).toEqual([])
    expect(ast.tables.map((t) => t.name)).toEqual(['users', 'orders'])
    expect(ast.refs).toHaveLength(1)
  })

  it('orders CREATE TABLE before ADD CONSTRAINT FOREIGN KEY, drops FK before DROP COLUMN, and warns on destructive drops', () => {
    const source = makeCatalog({ includeOrdersFk: true, dropLegacy: false })
    const target = makeCatalog({ includeOrdersFk: false, includeExtraColumn: true, dropLegacy: true })

    // Diffing source -> target (source is current, target is desired):
    // orders should be dropped (with fk_orders_user dropped first),
    // users.phone added, users.legacy_code dropped (with destructive warning).
    const diff = compareDatabaseCatalogs(source, target)
    expect(diff.warnings.some((w) => w.kind === 'drop-table' && w.target === 'public.orders')).toBe(true)
    expect(diff.warnings.some((w) => w.kind === 'drop-column' && w.target.includes('legacy_code'))).toBe(true)

    const ddl = generateSchemaDiffSql(diff, 'postgres')
    const dropFkIdx = ddl.indexOf('DROP CONSTRAINT')
    const dropTableIdx = ddl.indexOf('DROP TABLE')
    expect(dropFkIdx).toBeGreaterThan(-1)
    expect(dropTableIdx).toBeGreaterThan(dropFkIdx)
    expect(ddl).toContain('ADD COLUMN "phone" text')
    expect(ddl).toContain('DROP COLUMN "legacy_code"')

    // Reverse diff: target -> source creates orders table BEFORE adding fk_orders_user
    const reverseDiff = compareDatabaseCatalogs(target, source)
    const reverseDdl = generateSchemaDiffSql(reverseDiff, 'postgres')
    const createTableIdx = reverseDdl.indexOf('CREATE TABLE "public"."orders"')
    const addFkIdx = reverseDdl.indexOf('ADD CONSTRAINT "fk_orders_user" FOREIGN KEY')
    expect(createTableIdx).toBeGreaterThan(-1)
    expect(addFkIdx).toBeGreaterThan(createTableIdx)
  })
})
