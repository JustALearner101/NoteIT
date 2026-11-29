import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import zlib from 'node:zlib'

export interface SafeHttpRequestOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  timeoutMs?: number
  maxBytes?: number
  maxRedirects?: number
  allowLoopback?: boolean
  signal?: AbortSignal
}

export interface SafeHttpResponse {
  url: string
  status: number
  headers: Record<string, string>
  contentType: string
  bodyText: string
  truncatedByByteCap: boolean
}

const DEFAULT_TIMEOUT_MS = 8_000
const DEFAULT_MAX_BYTES = 1_500_000 // 1.5 MB decompressed cap (guards RAM & gzip bombs)
const DEFAULT_MAX_REDIRECTS = 3

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref_src',
  'ref_url',
  'igshid',
  'si',
  'spm'
])

/**
 * Normalizes a URL for deterministic deduplication and cache keys:
 * lowercases scheme/host, removes fragments, and strips common analytics/tracking parameters.
 */
export function canonicalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return rawUrl.trim()
    }
    parsed.hash = ''
    const keysToDelete: string[] = []
    parsed.searchParams.forEach((_val, key) => {
      const lower = key.toLowerCase()
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
        keysToDelete.push(key)
      }
    })
    for (const k of keysToDelete) {
      parsed.searchParams.delete(k)
    }
    // Strip default ports
    if (
      (parsed.protocol === 'http:' && parsed.port === '80') ||
      (parsed.protocol === 'https:' && parsed.port === '443')
    ) {
      parsed.port = ''
    }
    return parsed.href
  } catch {
    return rawUrl.trim()
  }
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1))
  if (nums.some((n) => n < 0 || n > 255)) return null
  return [nums[0], nums[1], nums[2], nums[3]]
}

function isPrivateOrReservedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b, c] = octets
  if (a === 0) return true // 0.0.0.0/8 "this network"
  if (a === 10) return true // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 CGNAT
  if (a === 127) return true // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false
}

function expandIpv6ToWords(raw: string): number[] | null {
  const zoneIdx = raw.indexOf('%')
  const ip = (zoneIdx >= 0 ? raw.slice(0, zoneIdx) : raw).toLowerCase()

  // Handle embedded IPv4 suffix (e.g., ::ffff:127.0.0.1)
  const lastColon = ip.lastIndexOf(':')
  let normalized = ip
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const octets = parseIpv4Octets(ip.slice(lastColon + 1))
    if (!octets) return null
    const hi = ((octets[0] << 8) | octets[1]).toString(16)
    const lo = ((octets[2] << 8) | octets[3]).toString(16)
    normalized = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = normalized.split('::')
  if (halves.length > 2) return null

  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - (left.length + right.length)
  if (halves.length === 1 && missing !== 0) return null
  if (halves.length === 2 && missing < 1) return null

  const full = [...left, ...new Array<string>(missing).fill('0'), ...right]
  if (full.length !== 8) return null

  const words: number[] = []
  for (const part of full) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null
    words.push(parseInt(part, 16))
  }
  return words
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to a loopback, private, link-local,
 * CGNAT, multicast, or reserved range that must be blocked for SSRF protection.
 */
export function isPrivateOrReservedIp(rawIp: string, allowLoopback = false): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '')
  const version = net.isIP(ip)
  if (version === 0) return true // Reject unparseable values fail-closed

  if (version === 4) {
    const octets = parseIpv4Octets(ip)
    if (!octets) return true
    if (allowLoopback && octets[0] === 127) return false
    return isPrivateOrReservedIpv4(octets)
  }

  // IPv6
  const words = expandIpv6ToWords(ip)
  if (!words) return true

  const allZero = words.every((w) => w === 0)
  if (allZero) return true // :: unspecified

  const isLoopbackV6 = words.slice(0, 7).every((w) => w === 0) && words[7] === 1
  if (isLoopbackV6) return !allowLoopback // ::1

  // IPv4-mapped IPv6 (::ffff:0:0/96) or IPv4-compatible (::/96)
  const isV4Mapped = words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff
  const isV4Compat = words.slice(0, 6).every((w) => w === 0)
  if (isV4Mapped || isV4Compat) {
    const octets: [number, number, number, number] = [
      (words[6] >> 8) & 0xff,
      words[6] & 0xff,
      (words[7] >> 8) & 0xff,
      words[7] & 0xff
    ]
    if (allowLoopback && octets[0] === 127) return false
    return isPrivateOrReservedIpv4(octets)
  }

  // 64:ff9b::/96 NAT64 well-known prefix (embeds IPv4 in last 32 bits)
  if (words[0] === 0x0064 && words[1] === 0xff9b && words.slice(2, 6).every((w) => w === 0)) {
    const octets: [number, number, number, number] = [
      (words[6] >> 8) & 0xff,
      words[6] & 0xff,
      (words[7] >> 8) & 0xff,
      words[7] & 0xff
    ]
    return isPrivateOrReservedIpv4(octets)
  }

  // fc00::/7 Unique Local Address (ULA)
  if ((words[0] & 0xfe00) === 0xfc00) return true
  // fe80::/10 Link-local
  if ((words[0] & 0xffc0) === 0xfe80) return true
  // fec0::/10 Site-local (deprecated)
  if ((words[0] & 0xffc0) === 0xfec0) return true
  // ff00::/8 Multicast
  if ((words[0] & 0xff00) === 0xff00) return true
  // 2001:db8::/32 Documentation
  if (words[0] === 0x2001 && words[1] === 0x0db8) return true

  return false
}

export function validateExternalUrl(rawUrl: string, allowLoopback = false): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsupported URL protocol "${parsed.protocol}". Only http/https allowed.`)
  }

  if (parsed.username || parsed.password) {
    throw new Error('Blocked URL containing embedded credentials.')
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) {
    throw new Error('URL hostname is required.')
  }

  if (!allowLoopback) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      throw new Error(`Blocked private/local hostname "${host}" for SSRF protection.`)
    }
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host, allowLoopback)) {
    throw new Error(`Blocked private or reserved IP address "${host}" for SSRF protection.`)
  }

  return parsed
}

/**
 * Socket-level DNS lookup hook for node:http / node:https.
 * Validates EVERY resolved IPv4/IPv6 address right at socket connection time
 * to prevent TOCTOU DNS-rebinding attacks while preserving TLS SNI.
 */
export function createPinnedLookup(allowLoopback = false): http.RequestOptions['lookup'] {
  return (hostname, options, callback) => {
    const cb = typeof options === 'function' ? options : callback
    const wantAll = typeof options === 'object' && options !== null && Boolean(options.all)

    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) {
        ;(cb as (err: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void)(err)
        return
      }
      if (!addresses || addresses.length === 0) {
        const notFound = new Error(`DNS lookup returned no addresses for "${hostname}"`) as NodeJS.ErrnoException
        ;(cb as (err: NodeJS.ErrnoException | null) => void)(notFound)
        return
      }

      for (const entry of addresses) {
        if (isPrivateOrReservedIp(entry.address, allowLoopback)) {
          const blocked = new Error(
            `SSRF protection: "${hostname}" resolved to blocked IP ${entry.address}`
          ) as NodeJS.ErrnoException
          blocked.code = 'ERR_SSRF_BLOCKED'
          ;(cb as (err: NodeJS.ErrnoException | null) => void)(blocked)
          return
        }
      }

      if (wantAll) {
        ;(cb as (err: null, addresses: dns.LookupAddress[]) => void)(null, addresses)
      } else {
        ;(cb as (err: null, address: string, family: number) => void)(
          null,
          addresses[0].address,
          addresses[0].family
        )
      }
    })
  }
}

function executeSingleHttpHop(
  targetUrl: URL,
  options: {
    method: 'GET' | 'POST'
    headers: Record<string, string>
    body?: string
    timeoutMs: number
    maxBytes: number
    allowLoopback: boolean
    signal?: AbortSignal
  }
): Promise<{
  status: number
  headers: Record<string, string>
  bodyText: string
  truncatedByByteCap: boolean
}> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      const abortErr = new Error('Request aborted')
      abortErr.name = 'AbortError'
      reject(abortErr)
      return
    }

    const isHttps = targetUrl.protocol === 'https:'
    const client = isHttps ? https : http

    const reqHeaders: Record<string, string> = {
      'User-Agent': 'NoteIT-Workbench/2.4 (+https://noteit.local)',
      Accept: 'text/markdown, text/html;q=0.9, text/plain;q=0.8, application/json;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
      ...options.headers
    }

    const bodyBuf = options.body !== undefined ? Buffer.from(options.body, 'utf-8') : undefined
    if (bodyBuf && !reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
      reqHeaders['Content-Length'] = String(bodyBuf.byteLength)
    }

    let settled = false
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null

    const finish = (err: Error | null, result?: {
      status: number
      headers: Record<string, string>
      bodyText: string
      truncatedByByteCap: boolean
    }): void => {
      if (settled) return
      settled = true
      if (timeoutHandle) clearTimeout(timeoutHandle)
      options.signal?.removeEventListener('abort', onAbort)
      if (err) reject(err)
      else if (result) resolve(result)
    }

    const req = client.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || (isHttps ? 443 : 80),
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method: options.method,
        headers: reqHeaders,
        lookup: createPinnedLookup(options.allowLoopback)
      },
      (res) => {
        const status = res.statusCode ?? 0
        const flatHeaders: Record<string, string> = {}
        for (const [k, v] of Object.entries(res.headers)) {
          if (v === undefined) continue
          flatHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v)
        }

        // Redirects don't need body reading; destroy and return headers cleanly
        if (status >= 300 && status < 400 && flatHeaders.location) {
          res.resume()
          finish(null, {
            status,
            headers: flatHeaders,
            bodyText: '',
            truncatedByByteCap: false
          })
          return
        }

        const encoding = (flatHeaders['content-encoding'] || '').toLowerCase().trim()
        let stream: NodeJS.ReadableStream = res
        let decompressor: zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress | null = null

        if (encoding === 'gzip' || encoding === 'x-gzip') {
          decompressor = zlib.createGunzip()
          stream = res.pipe(decompressor)
        } else if (encoding === 'deflate') {
          decompressor = zlib.createInflate()
          stream = res.pipe(decompressor)
        } else if (encoding === 'br') {
          decompressor = zlib.createBrotliDecompress()
          stream = res.pipe(decompressor)
        }

        const chunks: Buffer[] = []
        let totalBytes = 0
        let truncated = false

        const onStreamError = (streamErr: Error): void => {
          if (truncated) return
          res.destroy()
          finish(streamErr)
        }

        res.on('error', onStreamError)
        if (decompressor) decompressor.on('error', onStreamError)

        stream.on('data', (chunk: Buffer | string) => {
          if (settled || truncated) return
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          const remaining = options.maxBytes - totalBytes
          if (buf.byteLength > remaining) {
            if (remaining > 0) {
              chunks.push(buf.subarray(0, remaining))
              totalBytes += remaining
            }
            truncated = true
            res.destroy()
            decompressor?.destroy()
            finish(null, {
              status,
              headers: flatHeaders,
              bodyText: Buffer.concat(chunks).toString('utf-8'),
              truncatedByByteCap: true
            })
            return
          }
          chunks.push(buf)
          totalBytes += buf.byteLength
        })

        stream.on('end', () => {
          finish(null, {
            status,
            headers: flatHeaders,
            bodyText: Buffer.concat(chunks).toString('utf-8'),
            truncatedByByteCap: truncated
          })
        })
      }
    )

    const onAbort = (): void => {
      req.destroy()
      const abortErr = new Error('Request aborted')
      abortErr.name = 'AbortError'
      finish(abortErr)
    }

    if (options.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    timeoutHandle = setTimeout(() => {
      req.destroy()
      finish(new Error(`Request timed out after ${options.timeoutMs}ms`))
    }, options.timeoutMs)

    req.on('error', (err) => finish(err))

    if (bodyBuf) {
      req.write(bodyBuf)
    }
    req.end()
  })
}

/**
 * Executes an HTTP/HTTPS request with socket-level DNS rebinding protection,
 * manual redirect re-validation, timeout, AbortSignal cancellation, and decompressed byte cap.
 */
export async function safeHttpRequest(
  rawUrl: string,
  options: SafeHttpRequestOptions = {}
): Promise<SafeHttpResponse> {
  const method = options.method ?? 'GET'
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const allowLoopback = options.allowLoopback ?? false
  const headers = options.headers ?? {}

  let currentUrl = rawUrl
  let currentMethod: 'GET' | 'POST' = method
  let currentBody = options.body

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validatedUrl = validateExternalUrl(currentUrl, allowLoopback)
    const res = await executeSingleHttpHop(validatedUrl, {
      method: currentMethod,
      headers,
      body: currentBody,
      timeoutMs,
      maxBytes,
      allowLoopback,
      signal: options.signal
    })

    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      if (hop === maxRedirects) {
        throw new Error(`Exceeded maximum redirects (${maxRedirects})`)
      }
      const nextUrl = new URL(res.headers.location, validatedUrl).href
      currentUrl = nextUrl
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        currentMethod = 'GET'
        currentBody = undefined
      }
      continue
    }

    return {
      url: validatedUrl.href,
      status: res.status,
      headers: res.headers,
      contentType: (res.headers['content-type'] || '').toLowerCase(),
      bodyText: res.bodyText,
      truncatedByByteCap: res.truncatedByByteCap
    }
  }

  throw new Error(`Exceeded maximum redirects (${maxRedirects})`)
}
