import { compactVerify, importSPKI } from 'jose'
import QRCode from 'qrcode'
import type { QuickToolDefinition } from './types'

const encoder = new TextEncoder()

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  let normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
  while (normalized.length % 4 !== 0) normalized += '='
  const binary = atob(normalized)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JWT segment is not a JSON object')
  }
  return parsed as Record<string, unknown>
}

function getExpStatus(payload: Record<string, unknown>): string {
  const nowSec = Math.floor(Date.now() / 1000)
  if (typeof payload.nbf === 'number' && nowSec < payload.nbf) {
    return 'not_yet_valid'
  }
  if (typeof payload.exp === 'number') {
    return nowSec >= payload.exp ? 'expired' : 'valid'
  }
  return 'no_exp'
}

export const jwtInspectTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.jwt-inspect',
    name: 'JWT Inspector & Verifier',
    code: 'QT-JWT',
    description: 'Decode JWT headers and claims, reject alg=none, and verify HMAC or PEM signatures.',
    category: 'security',
    keywords: ['jwt', 'token', 'claims', 'hmac', 'verify', 'jose'],
    inputContentTypes: ['text/plain', 'application/jwt'],
    outputContentTypes: ['application/json'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'secretOrPem',
      label: 'Secret or Public Key (PEM)',
      type: 'text',
      defaultValue: '',
      placeholder: 'Optional HMAC secret or -----BEGIN PUBLIC KEY-----',
      secret: true
    }
  ],
  sampleInput:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyIsIm5hbWUiOiJOb3RlSVQiLCJpYXQiOjE3MDAwMDAwMDB9.signature',
  async run(input, options) {
    const token = input.trim()
    if (!token) {
      return { ok: false, outputText: '', outputContentType: 'application/json', error: { message: 'Enter a JWT string.' } }
    }
    const parts = token.split('.')
    if (parts.length !== 3) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'application/json',
        error: { message: 'JWT must have 3 dot-separated segments (header.payload.signature).' }
      }
    }
    let header: Record<string, unknown>
    let payload: Record<string, unknown>
    try {
      header = decodeBase64UrlJson(parts[0])
      payload = decodeBase64UrlJson(parts[1])
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'application/json',
        error: { message: err instanceof Error ? err.message : 'Invalid JWT Base64URL encoding' }
      }
    }

    const alg = typeof header.alg === 'string' ? header.alg : ''
    const expStatus = getExpStatus(payload)
    const secretOrPem = String(options.secretOrPem ?? '').trim()
    const warnings: string[] = []
    let verificationStatus: 'unverified' | 'verified' | 'invalid_signature' | 'alg_none_rejected' =
      'unverified'

    if (alg.toLowerCase() === 'none' || !alg) {
      verificationStatus = 'alg_none_rejected'
      warnings.push('Algorithm "none" is rejected for verification.')
    } else if (secretOrPem) {
      try {
        if (alg.startsWith('HS')) {
          await compactVerify(token, encoder.encode(secretOrPem), { algorithms: [alg] })
          verificationStatus = 'verified'
        } else {
          const key = await importSPKI(secretOrPem, alg)
          await compactVerify(token, key, { algorithms: [alg] })
          verificationStatus = 'verified'
        }
      } catch {
        verificationStatus = 'invalid_signature'
      }
    }

    return {
      ok: true,
      outputText: JSON.stringify({ header, payload, expStatus, verificationStatus }, null, 2),
      outputContentType: 'application/json',
      structuredMeta: { alg, expStatus, verificationStatus },
      warnings: warnings.length > 0 ? warnings : undefined
    }
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export const hashHmacTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.hash-hmac',
    name: 'Hash & HMAC Generator',
    code: 'QT-HASH',
    description: 'Compute SHA-256/384/512 digests and HMAC signatures with expected-hash comparison.',
    category: 'security',
    keywords: ['hash', 'sha256', 'sha512', 'hmac', 'checksum', 'digest'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'algorithm',
      label: 'Algorithm',
      type: 'select',
      defaultValue: 'SHA-256',
      options: [
        { value: 'SHA-256', label: 'SHA-256' },
        { value: 'SHA-384', label: 'SHA-384' },
        { value: 'SHA-512', label: 'SHA-512' },
        { value: 'HMAC-SHA256', label: 'HMAC-SHA256' },
        { value: 'HMAC-SHA512', label: 'HMAC-SHA512' }
      ]
    },
    {
      key: 'secret',
      label: 'HMAC Secret',
      type: 'text',
      defaultValue: '',
      placeholder: 'Required for HMAC algorithms',
      secret: true
    },
    {
      key: 'expectedHex',
      label: 'Expected Hex (compare)',
      type: 'text',
      defaultValue: '',
      placeholder: 'Optional expected digest to verify'
    }
  ],
  sampleInput: 'hello',
  async run(input, options) {
    const algorithm = String(options.algorithm ?? 'SHA-256')
    const data = encoder.encode(input)
    let digestBytes: Uint8Array

    if (algorithm.startsWith('HMAC-')) {
      const hashAlg = algorithm === 'HMAC-SHA512' ? 'SHA-512' : 'SHA-256'
      const secret = String(options.secret ?? '')
      if (!secret) {
        return {
          ok: false,
          outputText: '',
          outputContentType: 'text/plain',
          error: { message: 'HMAC secret is required for HMAC algorithms.' }
        }
      }
      const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: hashAlg },
        false,
        ['sign']
      )
      digestBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, data))
    } else {
      const hashAlg =
        algorithm === 'SHA-384' || algorithm === 'SHA-512' ? algorithm : 'SHA-256'
      digestBytes = new Uint8Array(await crypto.subtle.digest(hashAlg, data))
    }

    const hex = bytesToHex(digestBytes)
    const expected = String(options.expectedHex ?? '').trim().toLowerCase()
    const matchesExpected = expected ? constantTimeEqual(hex, expected) : undefined

    return {
      ok: true,
      outputText: hex,
      outputContentType: 'text/plain',
      structuredMeta: {
        algorithm,
        byteLength: digestBytes.length,
        ...(matchesExpected !== undefined ? { matchesExpected } : {})
      }
    }
  }
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const NANOID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-'

function generateUuidV7(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const now = BigInt(Date.now())
  bytes[0] = Number((now >> 40n) & 0xffn)
  bytes[1] = Number((now >> 32n) & 0xffn)
  bytes[2] = Number((now >> 24n) & 0xffn)
  bytes[3] = Number((now >> 16n) & 0xffn)
  bytes[4] = Number((now >> 8n) & 0xffn)
  bytes[5] = Number(now & 0xffn)
  bytes[6] = (bytes[6] & 0x0f) | 0x70
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytesToHex(bytes)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function generateUlid(): string {
  let time = Date.now()
  let timeChars = ''
  for (let i = 0; i < 10; i++) {
    timeChars = CROCKFORD[time % 32] + timeChars
    time = Math.floor(time / 32)
  }
  const rand = new Uint8Array(16)
  crypto.getRandomValues(rand)
  let randChars = ''
  for (let i = 0; i < 16; i++) {
    randChars += CROCKFORD[rand[i] & 31]
  }
  return timeChars + randChars
}

function generateNanoId(size = 21): string {
  const rand = new Uint8Array(size)
  crypto.getRandomValues(rand)
  let out = ''
  for (let i = 0; i < size; i++) {
    out += NANOID_ALPHABET[rand[i] & 63]
  }
  return out
}

export const idGeneratorTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.id-generator',
    name: 'UUID, ULID & Token Generator',
    code: 'QT-ID',
    description: 'Generate RFC 9562 UUID v7, UUID v4, Crockford ULIDs, NanoIDs, or hex tokens.',
    category: 'identifiers',
    keywords: ['uuid', 'uuidv7', 'ulid', 'nanoid', 'token', 'random'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'kind',
      label: 'Format',
      type: 'select',
      defaultValue: 'uuid-v7',
      options: [
        { value: 'uuid-v7', label: 'UUID v7 (Time-ordered)' },
        { value: 'uuid-v4', label: 'UUID v4 (Random)' },
        { value: 'ulid', label: 'ULID (26-char Crockford)' },
        { value: 'nanoid', label: 'NanoID (21-char)' },
        { value: 'token-hex', label: 'Hex Token (256-bit)' }
      ]
    },
    { key: 'count', label: 'Count', type: 'number', defaultValue: 5, min: 1, max: 100 }
  ],
  sampleInput: '',
  run(_input, options) {
    const kind = String(options.kind ?? 'uuid-v7')
    const rawCount = Number(options.count ?? 5)
    const count = Math.min(100, Math.max(1, Number.isFinite(rawCount) ? Math.floor(rawCount) : 5))
    const ids: string[] = []
    for (let i = 0; i < count; i++) {
      if (kind === 'uuid-v4') ids.push(crypto.randomUUID())
      else if (kind === 'ulid') ids.push(generateUlid())
      else if (kind === 'nanoid') ids.push(generateNanoId())
      else if (kind === 'token-hex') {
        const b = new Uint8Array(32)
        crypto.getRandomValues(b)
        ids.push(bytesToHex(b))
      } else {
        ids.push(generateUuidV7())
      }
    }
    return {
      ok: true,
      outputText: ids.join('\n'),
      outputContentType: 'text/plain',
      structuredMeta: { kind, count }
    }
  }
}

export const timestampTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.timestamp',
    name: 'Timestamp & Timezone Converter',
    code: 'QT-TIME',
    description: 'Convert Unix timestamps (s/ms/us) and ISO 8601 dates across timezones.',
    category: 'datetime',
    keywords: ['timestamp', 'epoch', 'unix', 'iso8601', 'timezone', 'date'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'timezone',
      label: 'Target IANA Timezone',
      type: 'text',
      defaultValue: 'UTC',
      placeholder: 'e.g. UTC, Asia/Jakarta, America/New_York'
    }
  ],
  sampleInput: '1700000000',
  run(input, options) {
    const raw = input.trim()
    const timezone = String(options.timezone ?? 'UTC').trim() || 'UTC'
    let date: Date
    let detectedUnit = 'iso'

    if (!raw || raw.toLowerCase() === 'now') {
      date = new Date()
      detectedUnit = 'now'
    } else if (/^-?\d+(\.\d+)?$/.test(raw)) {
      const num = Number(raw)
      const abs = Math.abs(num)
      if (abs >= 1e14) {
        date = new Date(num / 1000)
        detectedUnit = 'microseconds'
      } else if (abs >= 1e11) {
        date = new Date(num)
        detectedUnit = 'milliseconds'
      } else {
        date = new Date(num * 1000)
        detectedUnit = 'seconds'
      }
    } else {
      const parsed = Date.parse(raw)
      if (Number.isNaN(parsed)) {
        return {
          ok: false,
          outputText: '',
          outputContentType: 'text/plain',
          error: { message: `Could not parse "${raw}" as Unix epoch or ISO date.` }
        }
      }
      date = new Date(parsed)
    }

    if (Number.isNaN(date.getTime())) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: 'Timestamp is out of valid Date range.' }
      }
    }

    let zoned = ''
    try {
      zoned = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZoneName: 'short'
      }).format(date)
    } catch {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: `Invalid IANA timezone: "${timezone}".` }
      }
    }

    const ms = date.getTime()
    const sec = Math.floor(ms / 1000)
    const lines = [
      `ISO 8601 (UTC): ${date.toISOString()}`,
      `Target (${timezone}): ${zoned}`,
      `Unix Seconds: ${sec}`,
      `Unix Milliseconds: ${ms}`,
      `Detected Input: ${detectedUnit}`
    ]

    return {
      ok: true,
      outputText: lines.join('\n'),
      outputContentType: 'text/plain',
      structuredMeta: { unixSeconds: sec, unixMs: ms, iso: date.toISOString(), timezone }
    }
  }
}

const MONTH_ALIASES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
}
const DOW_ALIASES: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6
}

function parseCronField(
  expr: string,
  min: number,
  max: number,
  aliases?: Record<string, number>,
  wrapSevenToZero = false
): Set<number> {
  const result = new Set<number>()
  const parts = expr.split(',')
  for (const rawPart of parts) {
    const part = rawPart.trim().toLowerCase()
    if (!part) throw new Error(`Empty cron segment in "${expr}"`)
    const slashParts = part.split('/')
    if (slashParts.length > 2) throw new Error(`Invalid step syntax "${rawPart}"`)
    const rangeExpr = slashParts[0]
    const step = slashParts.length === 2 ? Number(slashParts[1]) : 1
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Invalid cron step "${slashParts[1]}"`)
    }

    const parseAtom = (val: string): number => {
      if (aliases && val in aliases) return aliases[val]
      if (!/^\d+$/.test(val)) throw new Error(`Invalid cron value "${val}"`)
      const n = Number(val)
      if (n < min || n > max) throw new Error(`Cron value ${n} out of range [${min}, ${max}]`)
      return wrapSevenToZero && n === 7 ? 0 : n
    }

    let start = min
    let end = max
    if (rangeExpr !== '*') {
      const bounds = rangeExpr.split('-')
      if (bounds.length === 1) {
        const v = parseAtom(bounds[0])
        start = v
        end = slashParts.length === 2 ? max : v
      } else if (bounds.length === 2) {
        start = parseAtom(bounds[0])
        end = parseAtom(bounds[1])
        if (start > end) throw new Error(`Invalid cron range "${rangeExpr}"`)
      } else {
        throw new Error(`Invalid cron range "${rangeExpr}"`)
      }
    }

    for (let v = start; v <= end; v += step) {
      result.add(wrapSevenToZero && v === 7 ? 0 : v)
    }
  }
  return result
}

export const cronParserTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.cron-parser',
    name: 'Cron Expression Parser',
    code: 'QT-CRON',
    description: 'Validate 5-field Cron expressions and preview the next 5 UTC trigger times.',
    category: 'datetime',
    keywords: ['cron', 'schedule', 'interval', 'next run', 'timer'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'fromIso',
      label: 'Start From (ISO 8601)',
      type: 'text',
      defaultValue: '',
      placeholder: 'Leave blank for current UTC time'
    }
  ],
  sampleInput: '*/15 9-17 * * 1-5',
  run(input, options) {
    const expr = input.trim()
    const fields = expr.split(/\s+/)
    if (fields.length !== 5) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: 'Cron expression must have exactly 5 fields: minute hour day month weekday.' }
      }
    }

    let minutes: Set<number>, hours: Set<number>, doms: Set<number>, months: Set<number>, dows: Set<number>
    try {
      minutes = parseCronField(fields[0], 0, 59)
      hours = parseCronField(fields[1], 0, 23)
      doms = parseCronField(fields[2], 1, 31)
      months = parseCronField(fields[3], 1, 12, MONTH_ALIASES)
      dows = parseCronField(fields[4], 0, 7, DOW_ALIASES, true)
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : 'Invalid cron expression' }
      }
    }

    const fromRaw = String(options.fromIso ?? '').trim()
    const startMs = fromRaw ? Date.parse(fromRaw) : Date.now()
    if (Number.isNaN(startMs)) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: `Invalid start ISO date: "${fromRaw}".` }
      }
    }

    const cursor = new Date(startMs)
    if (cursor.getUTCSeconds() > 0 || cursor.getUTCMilliseconds() > 0) {
      cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)
    }
    cursor.setUTCSeconds(0, 0)

    const domWild = fields[2] === '*'
    const dowWild = fields[4] === '*'
    const nextRuns: string[] = []
    const maxIterations = 60 * 24 * 366 * 2 // 2 years of minutes

    for (let i = 0; i < maxIterations && nextRuns.length < 5; i++) {
      const m = cursor.getUTCMonth() + 1
      const d = cursor.getUTCDate()
      const w = cursor.getUTCDay()
      const h = cursor.getUTCHours()
      const min = cursor.getUTCMinutes()

      const dayMatch =
        domWild && dowWild
          ? true
          : domWild
            ? dows.has(w)
            : dowWild
              ? doms.has(d)
              : doms.has(d) || dows.has(w)

      if (months.has(m) && dayMatch && hours.has(h) && minutes.has(min)) {
        nextRuns.push(cursor.toISOString())
      }
      cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)
    }

    const summary = `Cron: ${expr} (UTC)\nNext ${nextRuns.length} runs:\n${nextRuns.map((r, idx) => `${idx + 1}. ${r}`).join('\n')}`
    return {
      ok: true,
      outputText: summary,
      outputContentType: 'text/plain',
      structuredMeta: { expression: expr, nextRuns }
    }
  }
}

export const regexQuickTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.regex-tester',
    name: 'Regex Tester & Extractor',
    code: 'QT-REGEX',
    description: 'Test regular expressions, inspect named/numbered capture groups, and preview replacements.',
    category: 'text',
    keywords: ['regex', 'regexp', 'match', 'capture', 'replace'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'pattern',
      label: 'Pattern',
      type: 'text',
      defaultValue: '(?<word>\\w+)',
      placeholder: 'Regular expression without delimiters'
    },
    {
      key: 'flags',
      label: 'Flags',
      type: 'text',
      defaultValue: 'g',
      placeholder: 'e.g. g, gi, gm'
    },
    {
      key: 'replacement',
      label: 'Replacement (optional)',
      type: 'text',
      defaultValue: '',
      placeholder: 'Leave blank to list matches only'
    }
  ],
  sampleInput: 'Order #1042 total=$99\nOrder #1043 total=$145',
  run(input, options) {
    const pattern = String(options.pattern ?? '')
    const flags = String(options.flags ?? 'g')
    const replacement = String(options.replacement ?? '')
    if (!pattern) {
      return { ok: false, outputText: '', outputContentType: 'text/plain', error: { message: 'Enter a regex pattern.' } }
    }
    let re: RegExp
    try {
      re = new RegExp(pattern, flags)
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : 'Invalid regular expression' }
      }
    }

    const matches: Array<{ index: number; match: string; groups?: Record<string, string>; captures: (string | undefined)[] }> = []
    if (re.global || re.sticky) {
      let m: RegExpExecArray | null
      while ((m = re.exec(input)) !== null && matches.length < 500) {
        matches.push({
          index: m.index,
          match: m[0],
          groups: m.groups ? { ...m.groups } : undefined,
          captures: m.slice(1)
        })
        if (m[0].length === 0) re.lastIndex++
      }
    } else {
      const m = re.exec(input)
      if (m) {
        matches.push({
          index: m.index,
          match: m[0],
          groups: m.groups ? { ...m.groups } : undefined,
          captures: m.slice(1)
        })
      }
    }

    const lines: string[] = [`Matches: ${matches.length}`]
    for (const [i, item] of matches.entries()) {
      lines.push(`#${i + 1} @${item.index}: ${JSON.stringify(item.match)}`)
      if (item.captures.length > 0) {
        lines.push(`  captures: ${JSON.stringify(item.captures)}`)
      }
      if (item.groups && Object.keys(item.groups).length > 0) {
        lines.push(`  groups: ${JSON.stringify(item.groups)}`)
      }
    }
    if (replacement) {
      lines.push('', '--- Replacement Preview ---', input.replace(re, replacement))
    }

    return {
      ok: true,
      outputText: lines.join('\n'),
      outputContentType: 'text/plain',
      structuredMeta: { matchCount: matches.length }
    }
  }
}

interface RgbColor {
  r: number
  g: number
  b: number
}

function parseColor(raw: string): RgbColor | null {
  const s = raw.trim()
  const hexMatch = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)
  if (hexMatch) {
    let hex = hexMatch[1]
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2]
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16)
    }
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(s)
  if (rgbMatch) {
    const r = Number(rgbMatch[1])
    const g = Number(rgbMatch[2])
    const b = Number(rgbMatch[3])
    if (r <= 255 && g <= 255 && b <= 255) return { r, g, b }
  }
  return null
}

function toHex({ r, g, b }: RgbColor): string {
  return (
    '#' +
    [r, g, b].map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('').toUpperCase()
  )
}

function toHsl({ r, g, b }: RgbColor): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h /= 6
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) }
}

function relativeLuminance({ r, g, b }: RgbColor): number {
  const lin = [r, g, b].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
}

export const colorQrTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.color-qr',
    name: 'Color Converter, WCAG Contrast & QR',
    code: 'QT-COLOR',
    description: 'Convert HEX/RGB/HSL colors, check WCAG 2.1 contrast ratios, or generate SVG QR codes.',
    category: 'design',
    keywords: ['color', 'hex', 'rgb', 'hsl', 'wcag', 'contrast', 'qr', 'qrcode'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain', 'image/svg+xml'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'convert',
      options: [
        { value: 'convert', label: 'Convert Color' },
        { value: 'contrast', label: 'WCAG Contrast' },
        { value: 'qr', label: 'QR Code (SVG)' }
      ]
    },
    {
      key: 'compareColor',
      label: 'Background / Compare Color',
      type: 'text',
      defaultValue: '#FFFFFF',
      placeholder: '#FFFFFF or rgb(255, 255, 255)'
    },
    {
      key: 'qrErrorCorrection',
      label: 'QR Error Correction',
      type: 'select',
      defaultValue: 'M',
      options: [
        { value: 'L', label: 'Low (7%)' },
        { value: 'M', label: 'Medium (15%)' },
        { value: 'Q', label: 'Quartile (25%)' },
        { value: 'H', label: 'High (30%)' }
      ]
    }
  ],
  sampleInput: '#4A56D4',
  async run(input, options) {
    const mode = String(options.mode ?? 'convert')
    if (mode === 'qr') {
      const payload = input.trim()
      if (!payload) {
        return { ok: false, outputText: '', outputContentType: 'text/plain', error: { message: 'Enter text or URL to encode as QR.' } }
      }
      const ecl = String(options.qrErrorCorrection ?? 'M') as 'L' | 'M' | 'Q' | 'H'
      const rawSvg = await QRCode.toString(payload, {
        type: 'svg',
        errorCorrectionLevel: ecl,
        margin: 2
      })
      return {
        ok: true,
        outputText: sanitizeSvg(rawSvg),
        outputContentType: 'image/svg+xml',
        structuredMeta: { mode: 'qr', errorCorrectionLevel: ecl }
      }
    }

    const fg = parseColor(input)
    if (!fg) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: 'Enter a valid HEX (#RRGGBB) or rgb(r, g, b) color.' }
      }
    }

    if (mode === 'contrast') {
      const bg = parseColor(String(options.compareColor ?? '#FFFFFF'))
      if (!bg) {
        return {
          ok: false,
          outputText: '',
          outputContentType: 'text/plain',
          error: { message: 'Invalid compare color. Use HEX or rgb(r, g, b).' }
        }
      }
      const l1 = relativeLuminance(fg)
      const l2 = relativeLuminance(bg)
      const ratio = Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100
      const aaNormal = ratio >= 4.5
      const aaLarge = ratio >= 3
      const aaaNormal = ratio >= 7
      const aaaLarge = ratio >= 4.5
      return {
        ok: true,
        outputText: [
          `Foreground: ${toHex(fg)}`,
          `Background: ${toHex(bg)}`,
          `Contrast Ratio: ${ratio}:1`,
          `WCAG AA Normal (>= 4.5): ${aaNormal ? 'PASS' : 'FAIL'}`,
          `WCAG AA Large (>= 3.0): ${aaLarge ? 'PASS' : 'FAIL'}`,
          `WCAG AAA Normal (>= 7.0): ${aaaNormal ? 'PASS' : 'FAIL'}`,
          `WCAG AAA Large (>= 4.5): ${aaaLarge ? 'PASS' : 'FAIL'}`
        ].join('\n'),
        outputContentType: 'text/plain',
        structuredMeta: { contrastRatio: ratio, aaNormal, aaLarge, aaaNormal, aaaLarge }
      }
    }

    const hsl = toHsl(fg)
    return {
      ok: true,
      outputText: [
        `HEX: ${toHex(fg)}`,
        `RGB: rgb(${fg.r}, ${fg.g}, ${fg.b})`,
        `HSL: hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`,
        `Relative Luminance: ${relativeLuminance(fg).toFixed(4)}`
      ].join('\n'),
      outputContentType: 'text/plain',
      structuredMeta: { hex: toHex(fg), rgb: fg, hsl }
    }
  }
}
