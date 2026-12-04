import type { DatabaseCellValue } from '../../../shared/db-workbench/types'

export function normalizeDbCell(raw: unknown): DatabaseCellValue {
  if (raw === null || raw === undefined) {
    return { kind: 'null' }
  }
  if (typeof raw === 'string') {
    return raw.length === 0 ? { kind: 'empty-string' } : { kind: 'string', text: raw }
  }
  if (typeof raw === 'bigint') {
    return { kind: 'bigint', text: raw.toString() }
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { kind: 'number', value: raw } : { kind: 'string', text: String(raw) }
  }
  if (typeof raw === 'boolean') {
    return { kind: 'boolean', value: raw }
  }
  if (raw instanceof Date) {
    return { kind: 'date', iso: Number.isNaN(raw.getTime()) ? String(raw) : raw.toISOString() }
  }
  if (Buffer.isBuffer(raw)) {
    return {
      kind: 'bytes',
      byteLength: raw.byteLength,
      hexPreview: raw.subarray(0, 32).toString('hex')
    }
  }
  if (raw instanceof Uint8Array || ArrayBuffer.isView(raw)) {
    const view = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
    return {
      kind: 'bytes',
      byteLength: view.byteLength,
      hexPreview: Buffer.from(view.subarray(0, 32)).toString('hex')
    }
  }
  if (typeof raw === 'object') {
    try {
      return { kind: 'json', text: JSON.stringify(raw) }
    } catch {
      return { kind: 'string', text: String(raw) }
    }
  }
  return { kind: 'string', text: String(raw) }
}

export function normalizeDbRow(
  row: unknown[] | Record<string, unknown>,
  columnNames: string[]
): DatabaseCellValue[] {
  if (Array.isArray(row)) {
    return row.map(normalizeDbCell)
  }
  return columnNames.map((col) => normalizeDbCell(row[col]))
}
