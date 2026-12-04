import { describe, expect, it } from 'vitest'
import { normalizeDbCell } from './cell-normalizer'

describe('Lossless Database Cell Normalizer', () => {
  it('distinguishes NULL, empty string, zero, booleans, dates, and strings', () => {
    expect(normalizeDbCell(null)).toEqual({ kind: 'null' })
    expect(normalizeDbCell(undefined)).toEqual({ kind: 'null' })
    expect(normalizeDbCell('')).toEqual({ kind: 'empty-string' })
    expect(normalizeDbCell(0)).toEqual({ kind: 'number', value: 0 })
    expect(normalizeDbCell(false)).toEqual({ kind: 'boolean', value: false })
    expect(normalizeDbCell('hello')).toEqual({ kind: 'string', text: 'hello' })

    const dt = new Date('2026-12-04T10:20:30.000Z')
    expect(normalizeDbCell(dt)).toEqual({ kind: 'date', iso: '2026-12-04T10:20:30.000Z' })
  })

  it('preserves BigInt precision above MAX_SAFE_INTEGER and formats binary buffers as hexPreview', () => {
    expect(normalizeDbCell(9007199254740995n)).toEqual({
      kind: 'bigint',
      text: '9007199254740995'
    })

    const buf = Buffer.from([0xde, 0xad, 0xbe, 0xef])
    expect(normalizeDbCell(buf)).toEqual({
      kind: 'bytes',
      byteLength: 4,
      hexPreview: 'deadbeef'
    })

    const u8 = new Uint8Array([0xca, 0xfe, 0xba, 0xbe])
    expect(normalizeDbCell(u8)).toEqual({
      kind: 'bytes',
      byteLength: 4,
      hexPreview: 'cafebabe'
    })

    expect(normalizeDbCell({ ok: true, count: 2 })).toEqual({
      kind: 'json',
      text: '{"ok":true,"count":2}'
    })
  })
})
