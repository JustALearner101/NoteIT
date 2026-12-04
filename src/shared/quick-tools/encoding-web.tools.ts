import type { QuickToolDefinition } from './types'

const MAX_GUNZIP_BYTES = 10 * 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

function bytesToBase64(bytes: Uint8Array, urlSafe: boolean): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  const b64 = btoa(binary)
  if (!urlSafe) return b64
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64ToBytes(raw: string, urlSafe: boolean): Uint8Array {
  let normalized = raw.trim()
  if (urlSafe) {
    normalized = normalized.replace(/-/g, '+').replace(/_/g, '/')
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1) {
    throw new Error('Invalid Base64 characters or padding')
  }
  while (normalized.length % 4 !== 0) {
    normalized += '='
  }
  const binary = atob(normalized)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip')
  const writer = cs.writable.getWriter()
  await writer.write(new Uint8Array(bytes))
  await writer.close()
  const chunks: Uint8Array[] = []
  const reader = cs.readable.getReader()
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out
}

async function gunzipBytesCapped(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip')
  const writer = ds.writable.getWriter()
  await writer.write(new Uint8Array(bytes))
  await writer.close()
  const chunks: Uint8Array[] = []
  const reader = ds.readable.getReader()
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_GUNZIP_BYTES) {
      await reader.cancel('Decompressed output exceeds 10 MB safety cap')
      throw new Error('Decompressed output exceeds 10 MB safety limit')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out
}

export const base64Tool: QuickToolDefinition = {
  manifest: {
    id: 'qt.base64',
    name: 'Base64 Encoder / Decoder',
    code: 'QT-B64',
    description: 'UTF-8 safe Standard, URL-safe, and Gzip+Base64 encoding and decoding.',
    category: 'conversion',
    keywords: ['base64', 'gzip', 'encode', 'decode', 'utf8'],
    inputContentTypes: ['text/plain', 'application/json'],
    outputContentTypes: ['text/plain', 'application/json']
  },
  options: [
    {
      key: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'decode-standard',
      options: [
        { value: 'encode-standard', label: 'Encode (Standard Base64)' },
        { value: 'decode-standard', label: 'Decode (Standard Base64)' },
        { value: 'encode-url', label: 'Encode (URL-safe Base64)' },
        { value: 'decode-url', label: 'Decode (URL-safe Base64)' },
        { value: 'gzip-encode', label: 'Gzip + Base64 Encode' },
        { value: 'gzip-decode', label: 'Base64 + Gunzip Decode' }
      ]
    }
  ],
  sampleInput: 'NoteIT 🚀',
  run: async (input, options) => {
    if (!input) {
      return { ok: true, outputText: '', outputContentType: 'text/plain' }
    }
    const mode = String(options.mode ?? 'decode-standard')
    try {
      if (mode === 'encode-standard' || mode === 'encode-url') {
        const bytes = encoder.encode(input)
        return {
          ok: true,
          outputText: bytesToBase64(bytes, mode === 'encode-url'),
          outputContentType: 'text/plain'
        }
      }
      if (mode === 'decode-standard' || mode === 'decode-url') {
        const bytes = base64ToBytes(input, mode === 'decode-url')
        const decoded = decoder.decode(bytes)
        const trimmed = decoded.trim()
        const looksJson =
          (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
          (trimmed.startsWith('[') && trimmed.endsWith(']'))
        return {
          ok: true,
          outputText: decoded,
          outputContentType: looksJson ? 'application/json' : 'text/plain'
        }
      }
      if (mode === 'gzip-encode') {
        const compressed = await gzipBytes(encoder.encode(input))
        return {
          ok: true,
          outputText: bytesToBase64(compressed, false),
          outputContentType: 'text/plain'
        }
      }
      if (mode === 'gzip-decode') {
        const raw = base64ToBytes(input, false)
        const decompressed = await gunzipBytesCapped(raw)
        return {
          ok: true,
          outputText: decoder.decode(decompressed),
          outputContentType: 'text/plain'
        }
      }
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: `Unsupported mode: ${mode}` }
      }
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : String(err) }
      }
    }
  }
}

export const urlCodecTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.url-codec',
    name: 'URL Encoder & Parser',
    code: 'QT-URL',
    description: 'Encode/decode URI components and inspect URL path & query parameters.',
    category: 'web',
    keywords: ['url', 'uri', 'query', 'percent', 'encode', 'decode'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain', 'application/json']
  },
  options: [
    {
      key: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'parse',
      options: [
        { value: 'parse', label: 'Parse URL & Query Params' },
        { value: 'encode', label: 'Encode URI Component' },
        { value: 'decode', label: 'Decode URI Component' }
      ]
    }
  ],
  sampleInput: 'https://api.example.com/v1/search?q=hello%20world&page=2',
  run: (input, options) => {
    const mode = String(options.mode ?? 'parse')
    try {
      if (mode === 'encode') {
        return {
          ok: true,
          outputText: encodeURIComponent(input),
          outputContentType: 'text/plain'
        }
      }
      if (mode === 'decode') {
        return {
          ok: true,
          outputText: decodeURIComponent(input),
          outputContentType: 'text/plain'
        }
      }
      const parsed = new URL(input.trim())
      const query: Record<string, string | string[]> = {}
      for (const [k, v] of parsed.searchParams.entries()) {
        if (k in query) {
          const cur = query[k]
          query[k] = Array.isArray(cur) ? [...cur, v] : [cur, v]
        } else {
          query[k] = v
        }
      }
      return {
        ok: true,
        outputText: JSON.stringify(
          {
            protocol: parsed.protocol,
            host: parsed.host,
            hostname: parsed.hostname,
            port: parsed.port || null,
            pathname: parsed.pathname,
            hash: parsed.hash || null,
            query
          },
          null,
          2
        ),
        outputContentType: 'application/json'
      }
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : String(err) }
      }
    }
  }
}

const HTML_ENCODE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

const HTML_DECODE_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&nbsp;': '\u00A0'
}

export const htmlEntitiesTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.html-entities',
    name: 'HTML Entity Codec',
    code: 'QT-HTML',
    description: 'Escape or unescape HTML reserved characters and numeric entities.',
    category: 'web',
    keywords: ['html', 'entity', 'escape', 'unescape', 'xss'],
    inputContentTypes: ['text/plain', 'text/html'],
    outputContentTypes: ['text/plain', 'text/html']
  },
  options: [
    {
      key: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'encode',
      options: [
        { value: 'encode', label: 'Encode Entities' },
        { value: 'decode', label: 'Decode Entities' }
      ]
    }
  ],
  sampleInput: '<div class="card">Hello & "Welcome"</div>',
  run: (input, options) => {
    if (options.mode === 'decode') {
      const out = input
        .replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#x27);/gi, (m) => HTML_DECODE_MAP[m.toLowerCase()] ?? m)
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      return { ok: true, outputText: out, outputContentType: 'text/plain' }
    }
    const out = input.replace(/[&<>"']/g, (ch) => HTML_ENCODE_MAP[ch] ?? ch)
    return { ok: true, outputText: out, outputContentType: 'text/plain' }
  }
}

export const numberBaseTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.number-base',
    name: 'Number Base & Byte Converter',
    code: 'QT-BASE',
    description: 'Convert arbitrary-precision integers across Hex, Decimal, Octal, and Binary.',
    category: 'math',
    keywords: ['hex', 'binary', 'octal', 'decimal', 'bigint', 'bytes'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain', 'application/json']
  },
  options: [
    {
      key: 'fromBase',
      label: 'Input Base',
      type: 'select',
      defaultValue: '10',
      options: [
        { value: '10', label: 'Decimal (10)' },
        { value: '16', label: 'Hexadecimal (16)' },
        { value: '2', label: 'Binary (2)' },
        { value: '8', label: 'Octal (8)' }
      ]
    }
  ],
  sampleInput: '0xFF',
  run: (input, options) => {
    const raw = input.trim().replace(/_/g, '')
    if (!raw) {
      return { ok: true, outputText: '', outputContentType: 'text/plain' }
    }
    try {
      const base = Number(options.fromBase ?? 10)
      let val: bigint
      if (/^-?0x[0-9a-f]+$/i.test(raw)) {
        val = BigInt(raw)
      } else if (/^-?0b[01]+$/i.test(raw)) {
        val = BigInt(raw)
      } else if (/^-?0o[0-7]+$/i.test(raw)) {
        val = BigInt(raw)
      } else if (base === 16) {
        if (!/^[0-9a-f]+$/i.test(raw)) throw new Error('Invalid hexadecimal digits')
        val = BigInt(`0x${raw}`)
      } else if (base === 2) {
        if (!/^[01]+$/.test(raw)) throw new Error('Invalid binary digits')
        val = BigInt(`0b${raw}`)
      } else if (base === 8) {
        if (!/^[0-7]+$/.test(raw)) throw new Error('Invalid octal digits')
        val = BigInt(`0o${raw}`)
      } else {
        if (!/^-?\d+$/.test(raw)) throw new Error('Invalid decimal integer')
        val = BigInt(raw)
      }

      const lines = [
        `Decimal (10): ${val.toString(10)}`,
        `Hex     (16): 0x${val.toString(16).toUpperCase()}`,
        `Octal   (8):  0o${val.toString(8)}`,
        `Binary  (2):  0b${val.toString(2)}`
      ]
      return { ok: true, outputText: lines.join('\n'), outputContentType: 'text/plain' }
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : String(err) }
      }
    }
  }
}

function splitWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

export const textTransformTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.text-transform',
    name: 'Text Case & Line Utilities',
    code: 'QT-TXT',
    description: 'Convert casing, slugify, sort/dedupe lines, and inspect UTF-8 byte stats.',
    category: 'text',
    keywords: ['case', 'camelCase', 'snake_case', 'slug', 'sort', 'dedupe', 'count'],
    inputContentTypes: ['text/plain'],
    outputContentTypes: ['text/plain']
  },
  options: [
    {
      key: 'transform',
      label: 'Transform',
      type: 'select',
      defaultValue: 'camelCase',
      options: [
        { value: 'camelCase', label: 'camelCase' },
        { value: 'PascalCase', label: 'PascalCase' },
        { value: 'snake_case', label: 'snake_case' },
        { value: 'kebab-case', label: 'kebab-case' },
        { value: 'CONSTANT_CASE', label: 'CONSTANT_CASE' },
        { value: 'slugify', label: 'URL Slug' },
        { value: 'sort-dedupe-lines', label: 'Sort & Deduplicate Lines' },
        { value: 'stats', label: 'Text & UTF-8 Byte Stats' }
      ]
    }
  ],
  sampleInput: 'billing_invoice_total',
  run: (input, options) => {
    const transform = String(options.transform ?? 'camelCase')
    const words = splitWords(input)
    let out = ''

    switch (transform) {
      case 'camelCase':
        out = words
          .map((w, i) =>
            i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
          )
          .join('')
        break
      case 'PascalCase':
        out = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('')
        break
      case 'snake_case':
        out = words.map((w) => w.toLowerCase()).join('_')
        break
      case 'kebab-case':
        out = words.map((w) => w.toLowerCase()).join('-')
        break
      case 'CONSTANT_CASE':
        out = words.map((w) => w.toUpperCase()).join('_')
        break
      case 'slugify':
        out = input
          .toLowerCase()
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
        break
      case 'sort-dedupe-lines': {
        const unique = Array.from(new Set(input.split(/\r?\n/)))
        unique.sort((a, b) => a.localeCompare(b))
        out = unique.join('\n')
        break
      }
      case 'stats': {
        const bytes = encoder.encode(input).length
        const lines = input ? input.split(/\r?\n/).length : 0
        const wordCount = input.trim() ? input.trim().split(/\s+/).length : 0
        out = `Characters: ${input.length}\nWords:      ${wordCount}\nLines:      ${lines}\nUTF-8 Bytes:${bytes}`
        break
      }
      default:
        out = input
    }

    return {
      ok: true,
      outputText: out,
      outputContentType: 'text/plain'
    }
  }
}
