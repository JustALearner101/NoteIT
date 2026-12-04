import type { DatabaseCellValue, DatabaseEngine, DatabaseQueryResult } from './types'

export type GridRowMutation =
  | {
      kind: 'update'
      primaryKeyValues: Record<string, DatabaseCellValue>
      changes: Record<string, DatabaseCellValue>
    }
  | {
      kind: 'insert'
      values: Record<string, DatabaseCellValue>
    }
  | {
      kind: 'delete'
      primaryKeyValues: Record<string, DatabaseCellValue>
    }

export interface BuiltMutationStatement {
  sql: string
  params: unknown[]
  previewSql: string
}

export type BuildGridMutationBatchResult =
  | { ok: true; statements: BuiltMutationStatement[] }
  | { ok: false; error: string }

function quoteIdent(engine: DatabaseEngine, name: string): string {
  if (engine === 'mysql' || engine === 'mariadb') {
    return `\`${name.replace(/`/g, '``')}\``
  }
  if (engine === 'mssql') {
    return `[${name.replace(/\]/g, ']]')}]`
  }
  return `"${name.replace(/"/g, '""')}"`
}

function qualifyTable(engine: DatabaseEngine, schema: string | undefined, table: string): string {
  if (schema && schema.trim().length > 0) {
    return `${quoteIdent(engine, schema.trim())}.${quoteIdent(engine, table)}`
  }
  return quoteIdent(engine, table)
}

function placeholderFor(engine: DatabaseEngine, index: number): string {
  if (engine === 'postgres' || engine === 'pglite') return `$${index}`
  if (engine === 'oracle') return `:p${index}`
  if (engine === 'mssql') return `@p${index}`
  return '?'
}

export function cellToRawParam(cell: DatabaseCellValue): unknown {
  switch (cell.kind) {
    case 'null':
      return null
    case 'empty-string':
      return ''
    case 'number':
      return cell.value
    case 'bigint':
      return cell.text
    case 'boolean':
      return cell.value
    case 'string':
      return cell.text
    case 'json':
      return cell.text
    case 'date':
      return cell.iso
    case 'bytes':
      return Buffer.from(cell.hexPreview, 'hex')
  }
}

export function cellToSqlLiteral(cell: DatabaseCellValue): string {
  switch (cell.kind) {
    case 'null':
      return 'NULL'
    case 'empty-string':
      return "''"
    case 'number':
      return Number.isFinite(cell.value) ? String(cell.value) : 'NULL'
    case 'bigint':
      return cell.text
    case 'boolean':
      return cell.value ? 'TRUE' : 'FALSE'
    case 'string':
      return `'${cell.text.replace(/'/g, "''")}'`
    case 'json':
      return `'${cell.text.replace(/'/g, "''")}'`
    case 'date':
      return `'${cell.iso.replace(/'/g, "''")}'`
    case 'bytes':
      return `'\\x${cell.hexPreview}'`
  }
}

export function buildGridMutationBatch(input: {
  engine: DatabaseEngine
  schema?: string
  table: string
  primaryKeyColumns: string[]
  edits: GridRowMutation[]
}): BuildGridMutationBatchResult {
  if (input.primaryKeyColumns.length === 0) {
    return { ok: false, error: 'Primary key required for inline editing.' }
  }

  const target = qualifyTable(input.engine, input.schema, input.table)
  const statements: BuiltMutationStatement[] = []

  for (const edit of input.edits) {
    if (edit.kind === 'update') {
      const changeEntries = Object.entries(edit.changes)
      if (changeEntries.length === 0) continue

      const params: unknown[] = []
      let pIdx = 1

      const setClauses: string[] = []
      const previewSet: string[] = []
      for (const [col, val] of changeEntries) {
        const qCol = quoteIdent(input.engine, col)
        setClauses.push(`${qCol} = ${placeholderFor(input.engine, pIdx++)}`)
        previewSet.push(`${qCol} = ${cellToSqlLiteral(val)}`)
        params.push(cellToRawParam(val))
      }

      const whereClauses: string[] = []
      const previewWhere: string[] = []
      for (const pkCol of input.primaryKeyColumns) {
        const pkVal = edit.primaryKeyValues[pkCol]
        if (!pkVal || pkVal.kind === 'null') {
          return { ok: false, error: `Missing primary key value for '${pkCol}'.` }
        }
        const qCol = quoteIdent(input.engine, pkCol)
        whereClauses.push(`${qCol} = ${placeholderFor(input.engine, pIdx++)}`)
        previewWhere.push(`${qCol} = ${cellToSqlLiteral(pkVal)}`)
        params.push(cellToRawParam(pkVal))
      }

      statements.push({
        sql: `UPDATE ${target} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')}`,
        params,
        previewSql: `UPDATE ${target} SET ${previewSet.join(', ')} WHERE ${previewWhere.join(' AND ')};`
      })
      continue
    }

    if (edit.kind === 'delete') {
      const params: unknown[] = []
      let pIdx = 1
      const whereClauses: string[] = []
      const previewWhere: string[] = []

      for (const pkCol of input.primaryKeyColumns) {
        const pkVal = edit.primaryKeyValues[pkCol]
        if (!pkVal || pkVal.kind === 'null') {
          return { ok: false, error: `Missing primary key value for '${pkCol}'.` }
        }
        const qCol = quoteIdent(input.engine, pkCol)
        whereClauses.push(`${qCol} = ${placeholderFor(input.engine, pIdx++)}`)
        previewWhere.push(`${qCol} = ${cellToSqlLiteral(pkVal)}`)
        params.push(cellToRawParam(pkVal))
      }

      statements.push({
        sql: `DELETE FROM ${target} WHERE ${whereClauses.join(' AND ')}`,
        params,
        previewSql: `DELETE FROM ${target} WHERE ${previewWhere.join(' AND ')};`
      })
      continue
    }

    if (edit.kind === 'insert') {
      const entries = Object.entries(edit.values)
      if (entries.length === 0) continue

      const cols = entries.map(([c]) => quoteIdent(input.engine, c))
      const placeholders = entries.map((_, idx) => placeholderFor(input.engine, idx + 1))
      const params = entries.map(([, val]) => cellToRawParam(val))
      const previewVals = entries.map(([, val]) => cellToSqlLiteral(val))

      statements.push({
        sql: `INSERT INTO ${target} (${cols.join(', ')}) VALUES (${placeholders.join(', ')})`,
        params,
        previewSql: `INSERT INTO ${target} (${cols.join(', ')}) VALUES (${previewVals.join(', ')});`
      })
    }
  }

  return { ok: true, statements }
}

function escapeCsvCell(cell: DatabaseCellValue): string {
  switch (cell.kind) {
    case 'null':
      return ''
    case 'empty-string':
      return '""'
    case 'number':
      return String(cell.value)
    case 'bigint':
      return cell.text
    case 'boolean':
      return cell.value ? 'true' : 'false'
    case 'bytes':
      return `0x${cell.hexPreview}`
    case 'date':
      return cell.iso
    case 'json':
    case 'string': {
      const s = cell.text
      if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
        return `"${s.replace(/"/g, '""')}"`
      }
      return s
    }
  }
}

function cellToJsonValue(cell: DatabaseCellValue): unknown {
  switch (cell.kind) {
    case 'null':
      return null
    case 'empty-string':
      return ''
    case 'number':
      return cell.value
    case 'bigint':
      return cell.text
    case 'boolean':
      return cell.value
    case 'string':
      return cell.text
    case 'json':
      try {
        return JSON.parse(cell.text)
      } catch {
        return cell.text
      }
    case 'date':
      return cell.iso
    case 'bytes':
      return `0x${cell.hexPreview}`
  }
}

export function serializeQueryResult(
  result: DatabaseQueryResult,
  format: 'csv' | 'json' | 'sql-insert',
  tableName = 'exported_table'
): string {
  const colNames = result.columns.map((c) => c.name)

  if (format === 'csv') {
    const header = colNames
      .map((name) =>
        name.includes(',') || name.includes('"') || name.includes('\n')
          ? `"${name.replace(/"/g, '""')}"`
          : name
      )
      .join(',')
    const lines = result.rows.map((row) => row.map(escapeCsvCell).join(','))
    return [header, ...lines].join('\n')
  }

  if (format === 'json') {
    const objects = result.rows.map((row) => {
      const obj: Record<string, unknown> = {}
      colNames.forEach((col, idx) => {
        obj[col] = row[idx] ? cellToJsonValue(row[idx]) : null
      })
      return obj
    })
    return JSON.stringify(objects, null, 2)
  }

  // sql-insert
  return result.rows
    .map((row) => {
      const vals = row.map(cellToSqlLiteral).join(', ')
      return `INSERT INTO ${tableName} (${colNames.join(', ')}) VALUES (${vals});`
    })
    .join('\n')
}

export function truncateLargeCellPreview(text: string, maxChars = 160): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 1)}…`
}
