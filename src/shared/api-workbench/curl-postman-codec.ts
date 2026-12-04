import YAML from 'yaml'
import type {
  ApiAuthConfig,
  ApiFolderItem,
  ApiKeyValuePair,
  ApiRequestSpec,
  HttpMethod
} from './types'

function tokenizeShellArgs(input: string): string[] {
  // Collapse bash `\` and PowerShell `` ` `` line continuations
  const normalized = input.replace(/\\\r?\n/g, ' ').replace(/`\r?\n/g, ' ')
  const tokens: string[] = []
  let current = ''
  let quote: "'" | '"' | null = null

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else if (ch === '\\' && quote === '"' && i + 1 < normalized.length) {
        current += normalized[++i]
      } else {
        current += ch
      }
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }

    current += ch
  }

  if (current.length > 0) {
    tokens.push(current)
  }
  return tokens
}

function splitUrlAndQuery(rawUrl: string): { url: string; queryParams: ApiKeyValuePair[] } {
  const qIdx = rawUrl.indexOf('?')
  if (qIdx === -1) return { url: rawUrl, queryParams: [] }
  const base = rawUrl.slice(0, qIdx)
  const qs = rawUrl.slice(qIdx + 1)
  const queryParams: ApiKeyValuePair[] = []
  for (const part of qs.split('&')) {
    if (!part) continue
    const eqIdx = part.indexOf('=')
    if (eqIdx === -1) {
      queryParams.push({ key: decodeURIComponent(part), value: '', enabled: true })
    } else {
      queryParams.push({
        key: decodeURIComponent(part.slice(0, eqIdx)),
        value: decodeURIComponent(part.slice(eqIdx + 1)),
        enabled: true
      })
    }
  }
  return { url: base, queryParams }
}

export function parseCurlCommand(
  curlText: string
): { ok: true; request: ApiRequestSpec } | { ok: false; error: string } {
  const tokens = tokenizeShellArgs(curlText.trim())
  if (tokens.length === 0) {
    return { ok: false, error: 'Empty cURL command' }
  }

  let idx = tokens[0]?.toLowerCase() === 'curl' ? 1 : 0
  let method: HttpMethod | null = null
  let rawUrl = ''
  const headers: ApiKeyValuePair[] = []
  const formFields: ApiKeyValuePair[] = []
  let rawBody: string | undefined
  let auth: ApiAuthConfig = { mode: 'inherit' }

  while (idx < tokens.length) {
    const tok = tokens[idx]!
    if (tok === '-X' || tok === '--request') {
      const m = tokens[++idx]?.toUpperCase() as HttpMethod | undefined
      if (m) method = m
    } else if (tok === '-H' || tok === '--header') {
      const hdr = tokens[++idx] ?? ''
      const colonIdx = hdr.indexOf(':')
      if (colonIdx > 0) {
        headers.push({
          key: hdr.slice(0, colonIdx).trim(),
          value: hdr.slice(colonIdx + 1).trim(),
          enabled: true
        })
      }
    } else if (tok === '-u' || tok === '--user') {
      const pair = tokens[++idx] ?? ''
      const colonIdx = pair.indexOf(':')
      auth = {
        mode: 'basic',
        username: colonIdx >= 0 ? pair.slice(0, colonIdx) : pair,
        password: colonIdx >= 0 ? pair.slice(colonIdx + 1) : ''
      }
    } else if (
      tok === '-d' ||
      tok === '--data' ||
      tok === '--data-raw' ||
      tok === '--data-binary'
    ) {
      rawBody = tokens[++idx] ?? ''
    } else if (tok === '-F' || tok === '--form') {
      const pair = tokens[++idx] ?? ''
      const eqIdx = pair.indexOf('=')
      if (eqIdx > 0) {
        formFields.push({
          key: pair.slice(0, eqIdx),
          value: pair.slice(eqIdx + 1),
          enabled: true
        })
      }
    } else if (!tok.startsWith('-') && !rawUrl) {
      rawUrl = tok
    }
    idx++
  }

  if (!rawUrl) {
    return { ok: false, error: 'No URL found in cURL command' }
  }

  const finalMethod: HttpMethod = method ?? (rawBody || formFields.length > 0 ? 'POST' : 'GET')
  const { url, queryParams } = splitUrlAndQuery(rawUrl)

  const bodyMode =
    formFields.length > 0
      ? 'formdata'
      : rawBody !== undefined
        ? rawBody.trim().startsWith('{') || rawBody.trim().startsWith('[')
          ? 'json'
          : 'raw'
        : 'none'

  return {
    ok: true,
    request: {
      id: `req-${Date.now().toString(36)}`,
      name: `${finalMethod} ${url}`,
      method: finalMethod,
      url,
      queryParams,
      headers,
      auth,
      body: {
        mode: bodyMode,
        raw: rawBody,
        rawLanguage: bodyMode === 'json' ? 'json' : 'text',
        formFields: formFields.length > 0 ? formFields : undefined
      }
    }
  }
}

const SENSITIVE_HEADER_RE = /^(authorization|x-api-key|api-key|x-auth-token|cookie)$/i

export function toCurlCommand(
  request: ApiRequestSpec,
  opts?: { maskSecrets?: boolean }
): string {
  const mask = opts?.maskSecrets ?? true
  const qs = request.queryParams
    .filter((q) => q.enabled && q.key)
    .map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value)}`)
    .join('&')
  const fullUrl = qs ? `${request.url}${request.url.includes('?') ? '&' : '?'}${qs}` : request.url

  const parts = [`curl -X ${request.method} '${fullUrl}'`]

  for (const h of request.headers) {
    if (!h.enabled || !h.key) continue
    const val = mask && (h.isSecret || SENSITIVE_HEADER_RE.test(h.key)) ? '<REDACTED>' : h.value
    parts.push(`-H '${h.key}: ${val}'`)
  }

  if (request.auth.mode === 'bearer') {
    const tok = mask ? '<REDACTED>' : (request.auth.token ?? '<REDACTED>')
    parts.push(`-H 'Authorization: Bearer ${tok}'`)
  } else if (request.auth.mode === 'basic') {
    const pass = mask ? '<REDACTED>' : (request.auth.password ?? '')
    parts.push(`-u '${request.auth.username ?? ''}:${pass}'`)
  }

  if (request.body.mode !== 'none' && request.body.raw) {
    parts.push(`--data-raw '${request.body.raw.replace(/'/g, "'\\''")}'`)
  }

  return parts.join(' \\\n  ')
}

export function importPostmanV21Collection(jsonText: string): {
  collectionName: string
  folders: ApiFolderItem[]
  requests: ApiRequestSpec[]
  warnings: string[]
} {
  const parsed = JSON.parse(jsonText) as {
    info?: { name?: string }
    item?: unknown[]
  }
  const collectionName = parsed.info?.name || 'Imported Collection'
  const folders: ApiFolderItem[] = []
  const requests: ApiRequestSpec[] = []
  const warnings: string[] = []

  const visitItems = (items: unknown[], parentFolderId: string | null): void => {
    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue
      const item = rawItem as {
        name?: string
        item?: unknown[]
        request?: {
          method?: string
          url?: string | { raw?: string }
          header?: Array<{ key?: string; value?: string; disabled?: boolean }>
          body?: { mode?: string; raw?: string }
        }
      }

      if (Array.isArray(item.item)) {
        const folderId = `fld-${folders.length + 1}`
        folders.push({
          id: folderId,
          name: item.name || `Folder ${folders.length + 1}`,
          parentFolderId,
          auth: { mode: 'inherit' }
        })
        visitItems(item.item, folderId)
        continue
      }

      if (item.request) {
        const rawUrl =
          typeof item.request.url === 'string'
            ? item.request.url
            : (item.request.url?.raw ?? '')
        const { url, queryParams } = splitUrlAndQuery(rawUrl)
        const method = ((item.request.method || 'GET').toUpperCase() as HttpMethod)
        const headers: ApiKeyValuePair[] = (item.request.header ?? []).map((h) => ({
          key: h.key ?? '',
          value: h.value ?? '',
          enabled: !h.disabled
        }))
        const rawBody = item.request.body?.raw
        requests.push({
          id: `req-${requests.length + 1}`,
          name: item.name || `${method} ${url}`,
          folderId: parentFolderId,
          method,
          url,
          queryParams,
          headers,
          auth: { mode: 'inherit' },
          body: {
            mode: rawBody ? 'json' : 'none',
            raw: rawBody
          }
        })
      }
    }
  }

  if (Array.isArray(parsed.item)) {
    visitItems(parsed.item, null)
  }

  return { collectionName, folders, requests, warnings }
}

export function exportPostmanV21Collection(input: {
  name: string
  folders: ApiFolderItem[]
  requests: ApiRequestSpec[]
}): string {
  const mapReq = (r: ApiRequestSpec) => ({
    name: r.name,
    request: {
      method: r.method,
      header: r.headers.map((h) => ({
        key: h.key,
        value: h.isSecret || SENSITIVE_HEADER_RE.test(h.key) ? '{{SECRET}}' : h.value,
        disabled: !h.enabled
      })),
      url: { raw: r.url },
      ...(r.body.mode !== 'none' && r.body.raw
        ? { body: { mode: 'raw', raw: r.body.raw } }
        : {})
    }
  })

  const rootItems: unknown[] = []
  for (const f of input.folders) {
    rootItems.push({
      name: f.name,
      item: input.requests.filter((r) => r.folderId === f.id).map(mapReq)
    })
  }
  for (const r of input.requests.filter((r) => !r.folderId)) {
    rootItems.push(mapReq(r))
  }

  return JSON.stringify(
    {
      info: {
        name: input.name,
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
      },
      item: rootItems
    },
    null,
    2
  )
}

export function serializeOpenCollectionYaml(request: ApiRequestSpec): string {
  const sanitized: ApiRequestSpec = {
    ...request,
    headers: request.headers.map((h) => ({
      ...h,
      value: h.isSecret || SENSITIVE_HEADER_RE.test(h.key) ? '<REDACTED>' : h.value
    })),
    auth: {
      mode: request.auth.mode,
      tokenSecretRef: request.auth.tokenSecretRef,
      username: request.auth.username,
      passwordSecretRef: request.auth.passwordSecretRef,
      apiKeyName: request.auth.apiKeyName,
      apiKeySecretRef: request.auth.apiKeySecretRef,
      apiKeyIn: request.auth.apiKeyIn
    }
  }
  return YAML.stringify(sanitized)
}

export function parseOpenCollectionYaml(yamlText: string): ApiRequestSpec {
  return YAML.parse(yamlText) as ApiRequestSpec
}
