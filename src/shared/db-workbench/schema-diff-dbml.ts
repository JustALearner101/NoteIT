import type {
  DatabaseCatalogSnapshot,
  DatabaseColumnInfo,
  DatabaseEngine,
  DatabaseForeignKeyInfo,
  DatabaseIndexInfo,
  DatabaseTableInfo
} from './types'

export interface SchemaDiffWarning {
  severity: 'warning' | 'destructive'
  kind: 'drop-table' | 'drop-column' | 'type-change' | 'not-null-change'
  target: string
  message: string
}

export interface ColumnModification {
  name: string
  from: DatabaseColumnInfo
  to: DatabaseColumnInfo
}

export interface TableSchemaDiff {
  schema: string
  name: string
  addedColumns: DatabaseColumnInfo[]
  removedColumns: DatabaseColumnInfo[]
  modifiedColumns: ColumnModification[]
  addedForeignKeys: DatabaseForeignKeyInfo[]
  removedForeignKeys: DatabaseForeignKeyInfo[]
  addedIndexes: DatabaseIndexInfo[]
  removedIndexes: DatabaseIndexInfo[]
}

export interface SchemaDiffReport {
  addedTables: DatabaseTableInfo[]
  removedTables: DatabaseTableInfo[]
  tableDiffs: TableSchemaDiff[]
  warnings: SchemaDiffWarning[]
}

function sanitizeDbmlType(dataType: string): string {
  const cleaned = dataType.trim().replace(/\s+/g, '_')
  return cleaned || 'text'
}

export function catalogToDbml(catalog: DatabaseCatalogSnapshot, schemaFilter?: string): string {
  const lines: string[] = []
  const refs: string[] = []

  for (const sch of catalog.schemas) {
    if (schemaFilter && sch.name !== schemaFilter) continue
    for (const tbl of sch.tables) {
      lines.push(`Table "${tbl.name}" {`)
      for (const col of tbl.columns) {
        const attrs: string[] = []
        if (col.isPrimaryKey) attrs.push('pk')
        if (!col.nullable && !col.isPrimaryKey) attrs.push('not null')
        if (col.isUnique && !col.isPrimaryKey) attrs.push('unique')
        const attrSuffix = attrs.length > 0 ? ` [${attrs.join(', ')}]` : ''
        lines.push(`  "${col.name}" ${sanitizeDbmlType(col.dataType)}${attrSuffix}`)
      }
      lines.push('}')
      lines.push('')

      for (const fk of tbl.foreignKeys) {
        refs.push(
          `Ref: ${tbl.name}.${fk.column} > ${fk.referencedTable}.${fk.referencedColumn}`
        )
      }
    }
  }

  if (refs.length > 0) {
    lines.push(...refs)
  }

  return lines.join('\n').trim() + '\n'
}

function indexTables(catalog: DatabaseCatalogSnapshot): Map<string, DatabaseTableInfo> {
  const map = new Map<string, DatabaseTableInfo>()
  for (const sch of catalog.schemas) {
    for (const tbl of sch.tables) {
      map.set(`${sch.name}.${tbl.name}`, tbl)
    }
  }
  return map
}

export function compareDatabaseCatalogs(
  source: DatabaseCatalogSnapshot,
  target: DatabaseCatalogSnapshot
): SchemaDiffReport {
  const sourceTables = indexTables(source)
  const targetTables = indexTables(target)

  const addedTables: DatabaseTableInfo[] = []
  const removedTables: DatabaseTableInfo[] = []
  const tableDiffs: TableSchemaDiff[] = []
  const warnings: SchemaDiffWarning[] = []

  for (const [key, tgtTbl] of targetTables) {
    const srcTbl = sourceTables.get(key)
    if (!srcTbl) {
      addedTables.push(tgtTbl)
      continue
    }

    const srcCols = new Map(srcTbl.columns.map((c) => [c.name, c]))
    const tgtCols = new Map(tgtTbl.columns.map((c) => [c.name, c]))

    const addedColumns: DatabaseColumnInfo[] = []
    const removedColumns: DatabaseColumnInfo[] = []
    const modifiedColumns: ColumnModification[] = []

    for (const col of tgtTbl.columns) {
      const prev = srcCols.get(col.name)
      if (!prev) {
        addedColumns.push(col)
      } else if (
        prev.dataType.toLowerCase() !== col.dataType.toLowerCase() ||
        prev.nullable !== col.nullable
      ) {
        modifiedColumns.push({ name: col.name, from: prev, to: col })
        if (prev.dataType.toLowerCase() !== col.dataType.toLowerCase()) {
          warnings.push({
            severity: 'warning',
            kind: 'type-change',
            target: `${key}.${col.name}`,
            message: `Column type change on ${key}.${col.name}: ${prev.dataType} -> ${col.dataType}`
          })
        }
        if (prev.nullable && !col.nullable) {
          warnings.push({
            severity: 'warning',
            kind: 'not-null-change',
            target: `${key}.${col.name}`,
            message: `Setting NOT NULL on ${key}.${col.name} will fail if NULL rows exist.`
          })
        }
      }
    }

    for (const col of srcTbl.columns) {
      if (!tgtCols.has(col.name)) {
        removedColumns.push(col)
        warnings.push({
          severity: 'destructive',
          kind: 'drop-column',
          target: `${key}.${col.name}`,
          message: `Dropping column ${key}.${col.name} permanently deletes column data.`
        })
      }
    }

    const srcFks = new Map(srcTbl.foreignKeys.map((f) => [f.name, f]))
    const tgtFks = new Map(tgtTbl.foreignKeys.map((f) => [f.name, f]))
    const addedForeignKeys = tgtTbl.foreignKeys.filter((f) => !srcFks.has(f.name))
    const removedForeignKeys = srcTbl.foreignKeys.filter((f) => !tgtFks.has(f.name))

    const srcIdxs = new Map(srcTbl.indexes.map((i) => [i.name, i]))
    const tgtIdxs = new Map(tgtTbl.indexes.map((i) => [i.name, i]))
    const addedIndexes = tgtTbl.indexes.filter((i) => !i.isPrimary && !srcIdxs.has(i.name))
    const removedIndexes = srcTbl.indexes.filter((i) => !i.isPrimary && !tgtIdxs.has(i.name))

    if (
      addedColumns.length > 0 ||
      removedColumns.length > 0 ||
      modifiedColumns.length > 0 ||
      addedForeignKeys.length > 0 ||
      removedForeignKeys.length > 0 ||
      addedIndexes.length > 0 ||
      removedIndexes.length > 0
    ) {
      tableDiffs.push({
        schema: tgtTbl.schema,
        name: tgtTbl.name,
        addedColumns,
        removedColumns,
        modifiedColumns,
        addedForeignKeys,
        removedForeignKeys,
        addedIndexes,
        removedIndexes
      })
    }
  }

  for (const [key, srcTbl] of sourceTables) {
    if (!targetTables.has(key)) {
      removedTables.push(srcTbl)
      warnings.push({
        severity: 'destructive',
        kind: 'drop-table',
        target: key,
        message: `Dropping table ${key} permanently deletes all table rows.`
      })
    }
  }

  return { addedTables, removedTables, tableDiffs, warnings }
}

function qIdent(engine: DatabaseEngine, name: string): string {
  if (engine === 'mysql' || engine === 'mariadb') return `\`${name}\``
  if (engine === 'mssql') return `[${name}]`
  return `"${name}"`
}

function qTable(engine: DatabaseEngine, schema: string, table: string): string {
  if (schema && schema !== 'main') {
    return `${qIdent(engine, schema)}.${qIdent(engine, table)}`
  }
  return qIdent(engine, table)
}

export function generateSchemaDiffSql(diff: SchemaDiffReport, targetEngine: DatabaseEngine): string {
  const stmts: string[] = []

  // 1. Drop FKs before dropping tables or columns
  for (const tbl of diff.removedTables) {
    const qt = qTable(targetEngine, tbl.schema, tbl.name)
    for (const fk of tbl.foreignKeys) {
      if (targetEngine === 'mysql' || targetEngine === 'mariadb') {
        stmts.push(`ALTER TABLE ${qt} DROP FOREIGN KEY ${qIdent(targetEngine, fk.name)};`)
      } else {
        stmts.push(`ALTER TABLE ${qt} DROP CONSTRAINT ${qIdent(targetEngine, fk.name)};`)
      }
    }
  }

  for (const td of diff.tableDiffs) {
    const qt = qTable(targetEngine, td.schema, td.name)
    for (const fk of td.removedForeignKeys) {
      if (targetEngine === 'mysql' || targetEngine === 'mariadb') {
        stmts.push(`ALTER TABLE ${qt} DROP FOREIGN KEY ${qIdent(targetEngine, fk.name)};`)
      } else {
        stmts.push(`ALTER TABLE ${qt} DROP CONSTRAINT ${qIdent(targetEngine, fk.name)};`)
      }
    }
    for (const idx of td.removedIndexes) {
      stmts.push(`DROP INDEX ${qIdent(targetEngine, idx.name)};`)
    }
  }

  // 2. Create newly added tables (without FKs so parent/child order never blocks creation)
  for (const tbl of diff.addedTables) {
    const qt = qTable(targetEngine, tbl.schema, tbl.name)
    const colLines = tbl.columns.map((c) => {
      const nullClause = c.nullable ? '' : ' NOT NULL'
      return `  ${qIdent(targetEngine, c.name)} ${c.dataType}${nullClause}`
    })
    if (tbl.primaryKeys.length > 0) {
      const pkCols = tbl.primaryKeys.map((c) => qIdent(targetEngine, c)).join(', ')
      colLines.push(`  PRIMARY KEY (${pkCols})`)
    }
    stmts.push(`CREATE TABLE ${qt} (\n${colLines.join(',\n')}\n);`)
  }

  // 3. Alter existing tables (add/modify/drop columns)
  for (const td of diff.tableDiffs) {
    const qt = qTable(targetEngine, td.schema, td.name)
    for (const col of td.addedColumns) {
      const nullClause = col.nullable ? '' : ' NOT NULL'
      stmts.push(`ALTER TABLE ${qt} ADD COLUMN ${qIdent(targetEngine, col.name)} ${col.dataType}${nullClause};`)
    }
    for (const mod of td.modifiedColumns) {
      if (targetEngine === 'postgres' || targetEngine === 'pglite') {
        if (mod.from.dataType.toLowerCase() !== mod.to.dataType.toLowerCase()) {
          stmts.push(`ALTER TABLE ${qt} ALTER COLUMN ${qIdent(targetEngine, mod.name)} TYPE ${mod.to.dataType};`)
        }
        if (mod.from.nullable !== mod.to.nullable) {
          stmts.push(
            `ALTER TABLE ${qt} ALTER COLUMN ${qIdent(targetEngine, mod.name)} ${mod.to.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'};`
          )
        }
      } else {
        stmts.push(`-- Review column change ${td.name}.${mod.name}: ${mod.from.dataType} -> ${mod.to.dataType}`)
      }
    }
    for (const col of td.removedColumns) {
      stmts.push(`ALTER TABLE ${qt} DROP COLUMN ${qIdent(targetEngine, col.name)};`)
    }
  }

  // 4. Drop removed tables (after FKs were dropped in step 1)
  for (const tbl of diff.removedTables) {
    const qt = qTable(targetEngine, tbl.schema, tbl.name)
    stmts.push(`DROP TABLE ${qt};`)
  }

  // 5. Add new Foreign Keys (after all new tables & columns exist)
  const allNewFks: Array<{ schema: string; table: string; fk: DatabaseForeignKeyInfo }> = []
  for (const tbl of diff.addedTables) {
    for (const fk of tbl.foreignKeys) {
      allNewFks.push({ schema: tbl.schema, table: tbl.name, fk })
    }
  }
  for (const td of diff.tableDiffs) {
    for (const fk of td.addedForeignKeys) {
      allNewFks.push({ schema: td.schema, table: td.name, fk })
    }
  }
  for (const { schema, table, fk } of allNewFks) {
    const qt = qTable(targetEngine, schema, table)
    const refQt = qTable(targetEngine, fk.referencedSchema, fk.referencedTable)
    stmts.push(
      `ALTER TABLE ${qt} ADD CONSTRAINT ${qIdent(targetEngine, fk.name)} FOREIGN KEY (${qIdent(targetEngine, fk.column)}) REFERENCES ${refQt} (${qIdent(targetEngine, fk.referencedColumn)});`
    )
  }

  // 6. Create new Indexes
  for (const td of diff.tableDiffs) {
    const qt = qTable(targetEngine, td.schema, td.name)
    for (const idx of td.addedIndexes) {
      const unique = idx.isUnique ? 'UNIQUE ' : ''
      const cols = idx.columns.map((c) => qIdent(targetEngine, c)).join(', ')
      stmts.push(`CREATE ${unique}INDEX ${qIdent(targetEngine, idx.name)} ON ${qt} (${cols});`)
    }
  }

  return stmts.join('\n')
}
