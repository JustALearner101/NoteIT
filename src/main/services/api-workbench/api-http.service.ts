import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { Agent, FormData as UndiciFormData, request as undiciRequest } from 'undici'
import {
  parseOpenCollectionYaml,
  serializeOpenCollectionYaml
} from '../../../shared/api-workbench/curl-postman-codec'
import {
  applyResolvedAuthToRequest,
  interpolateTemplate,
  resolveEffectiveAuth
} from '../../../shared/api-workbench/env-and-auth'
import type {
  ApiAuthConfig,
  ApiEnvironment,
  ApiHttpResponse,
  ApiRequestSpec
} from '../../../shared/api-workbench/types'
import { getDb } from '../../db/client'
import { getProject, insertExecution, upsertProject } from '../../db/repository/workbench.repository'
import { saveArtifact } from '../artifact.service'
import { deleteSecret, getSecret, redactSecrets, setSecret } from '../secret.service'

export const MAX_INLINE_RESPONSE_BYTES = 5 * 1024 * 1024
const PREVIEW_CAP_BYTES = 64 * 1024
const API_WORKBENCH_ID = 'api.studio'

const activeRequestControllers = new Map<string, AbortController>()

export interface SendApiHttpInput {
  requestRunId?: string
  projectId?: string | null
  request: ApiRequestSpec
  authChain?: ApiAuthConfig[]
  environmentId?: string | null
}

function buildEnvVarMap(environmentId?: string | null): {
  vars: Map<string, string>
  secretValues: string[]
} {
  const vars = new Map<string, string>()
  const secretValues: string[] = []
  if (!environmentId) return { vars, secretValues }

  const env = listApiEnvironments().find((e) => e.id === environmentId)
  if (!env) return { vars, secretValues }

  for (const v of env.variables) {
    if (!v.enabled || !v.key) continue
    if (v.isSecret && v.secretRef) {
      const sec = getSecret(v.secretRef)
      if (sec !== null) {
        vars.set(v.key, sec)
        secretValues.push(sec)
      }
    } else {
      vars.set(v.key, v.value)
    }
  }

  return { vars, secretValues }
}

function buildDispatcher(settings?: ApiRequestSpec['settings']): Agent | undefined {
  if (!settings) return undefined
  if (
    settings.rejectUnauthorized === false ||
    settings.caCertPath ||
    settings.clientCertPath ||
    settings.clientKeyPath
  ) {
    const connectOpts: Record<string, unknown> = {
      rejectUnauthorized: settings.rejectUnauthorized ?? true
    }
    if (settings.caCertPath) connectOpts.ca = readFileSync(settings.caCertPath)
    if (settings.clientCertPath) connectOpts.cert = readFileSync(settings.clientCertPath)
    if (settings.clientKeyPath) connectOpts.key = readFileSync(settings.clientKeyPath)
    if (settings.clientKeyPassphraseRef) {
      const pass = getSecret(settings.clientKeyPassphraseRef)
      if (pass !== null) connectOpts.passphrase = pass
    }
    return new Agent({ connect: connectOpts })
  }
  return undefined
}

export async function sendApiHttpRequest(input: SendApiHttpInput): Promise<ApiHttpResponse> {
  const requestRunId = input.requestRunId ?? randomUUID()
  const controller = new AbortController()
  activeRequestControllers.set(requestRunId, controller)

  const startedAt = Date.now()
  const perfStart = performance.now()
  const timeoutMs = input.request.settings?.timeoutMs ?? 30_000
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs)

  const { vars, secretValues } = buildEnvVarMap(input.environmentId)
  const dispatcher = buildDispatcher(input.request.settings)

  try {
    const req = input.request
    const urlInterp = interpolateTemplate(req.url, vars)
    if (urlInterp.circularVars.length > 0) {
      throw new Error(`Circular environment variable detected: ${urlInterp.circularVars.join(', ')}`)
    }

    const headerMap: Record<string, string> = {}
    for (const h of req.headers) {
      if (!h.enabled || !h.key) continue
      const rawVal = h.isSecret && h.secretRef ? (getSecret(h.secretRef) ?? h.value) : h.value
      const val = interpolateTemplate(rawVal, vars).text
      if (h.isSecret && val) secretValues.push(val)
      headerMap[interpolateTemplate(h.key, vars).text] = val
    }

    const queryMap: Record<string, string> = {}
    for (const q of req.queryParams) {
      if (!q.enabled || !q.key) continue
      queryMap[interpolateTemplate(q.key, vars).text] = interpolateTemplate(q.value, vars).text
    }

    const effectiveAuth = resolveEffectiveAuth([...(input.authChain ?? []), req.auth])
    const authed = await applyResolvedAuthToRequest(
      { method: req.method, url: urlInterp.text, headers: headerMap, query: queryMap },
      effectiveAuth,
      (ref) => {
        const s = getSecret(ref)
        if (s) secretValues.push(s)
        return s
      }
    )

    const targetUrl = new URL(authed.url)
    for (const [k, v] of Object.entries(authed.query)) {
      targetUrl.searchParams.set(k, v)
    }

    let bodyPayload: string | UndiciFormData | undefined
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (req.body.mode === 'json' || req.body.mode === 'raw') {
        bodyPayload = interpolateTemplate(req.body.raw ?? '', vars).text
        if (req.body.mode === 'json' && !Object.keys(authed.headers).some((k) => k.toLowerCase() === 'content-type')) {
          authed.headers['Content-Type'] = 'application/json'
        }
      } else if (req.body.mode === 'graphql') {
        let variables: unknown = {}
        if (req.body.graphqlVariablesJson?.trim()) {
          try {
            variables = JSON.parse(interpolateTemplate(req.body.graphqlVariablesJson, vars).text)
          } catch {
            variables = {}
          }
        }
        bodyPayload = JSON.stringify({
          query: interpolateTemplate(req.body.raw ?? '', vars).text,
          variables
        })
        authed.headers['Content-Type'] = 'application/json'
      } else if (req.body.mode === 'urlencoded') {
        const params = new URLSearchParams()
        for (const f of req.body.formFields ?? []) {
          if (f.enabled && f.key) params.append(f.key, interpolateTemplate(f.value, vars).text)
        }
        bodyPayload = params.toString()
        authed.headers['Content-Type'] = 'application/x-www-form-urlencoded'
      } else if (req.body.mode === 'formdata') {
        const fd = new UndiciFormData()
        for (const f of req.body.formFields ?? []) {
          if (f.enabled && f.key) fd.append(f.key, interpolateTemplate(f.value, vars).text)
        }
        bodyPayload = fd
      }
    }

    const followRedirects = req.settings?.followRedirects ?? true
    const maxRedirects = followRedirects ? (req.settings?.maxRedirects ?? 5) : 0
    let currentUrl = targetUrl.toString()
    let currentMethod = authed.method
    let currentBody = bodyPayload
    let redirects = 0

    let response = await undiciRequest(currentUrl, {
      method: currentMethod,
      headers: authed.headers,
      body: currentBody,
      signal: controller.signal,
      dispatcher
    })

    while (
      redirects < maxRedirects &&
      [301, 302, 303, 307, 308].includes(response.statusCode) &&
      response.headers.location
    ) {
      await response.body.dump()
      const loc = Array.isArray(response.headers.location)
        ? response.headers.location[0]
        : response.headers.location
      currentUrl = new URL(loc, currentUrl).toString()
      if (response.statusCode === 303 || (response.statusCode === 302 && currentMethod === 'POST')) {
        currentMethod = 'GET'
        currentBody = undefined
      }
      redirects++
      response = await undiciRequest(currentUrl, {
        method: currentMethod,
        headers: authed.headers,
        body: currentBody,
        signal: controller.signal,
        dispatcher
      })
    }

    const ttfbMs = Math.round(performance.now() - perfStart)

    const chunks: Buffer[] = []
    let byteLength = 0
    for await (const rawChunk of response.body) {
      const buf = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk)
      byteLength += buf.byteLength
      chunks.push(buf)
    }
    const fullBuffer = Buffer.concat(chunks)
    const truncatedForInlinePreview = byteLength > MAX_INLINE_RESPONSE_BYTES

    const flatHeaders: Record<string, string> = {}
    const cookies: string[] = []
    for (const [k, v] of Object.entries(response.headers)) {
      if (v === undefined) continue
      if (k.toLowerCase() === 'set-cookie') {
        if (Array.isArray(v)) cookies.push(...v)
        else cookies.push(v)
      }
      flatHeaders[k] = Array.isArray(v) ? v.join(', ') : v
    }

    const contentType = flatHeaders['content-type'] ?? 'application/octet-stream'
    let fullBodyArtifactId: string | undefined
    let previewText: string

    if (truncatedForInlinePreview) {
      const art = saveArtifact({
        projectId: input.projectId ?? null,
        workbenchId: API_WORKBENCH_ID,
        type: 'api.response',
        name: `${req.name || req.method}-response.bin`,
        description: `HTTP ${response.statusCode} oversized payload (${byteLength} bytes)`,
        contentType,
        content: fullBuffer,
        metadata: {
          status: response.statusCode,
          url: targetUrl.origin + targetUrl.pathname,
          byteLength
        }
      })
      fullBodyArtifactId = art.id
      previewText = fullBuffer.subarray(0, PREVIEW_CAP_BYTES).toString('utf8')
    } else {
      previewText = fullBuffer.toString('utf8')
    }

    const totalMs = Math.round(performance.now() - perfStart)

    try {
      insertExecution({
        id: requestRunId,
        projectId: input.projectId ?? null,
        workbenchId: API_WORKBENCH_ID,
        operationType: 'http-request',
        commandSummary: redactSecrets(`${req.method} ${targetUrl.origin}${targetUrl.pathname}`),
        cwd: null,
        status: 'succeeded',
        startedAt,
        finishedAt: Date.now(),
        durationMs: totalMs,
        exitCode: response.statusCode,
        stdoutPreview: `${response.statusCode} (${byteLength} B)`,
        stderrPreview: '',
        outputArtifactId: fullBodyArtifactId ?? null,
        inputMetadata: { method: req.method },
        outputMetadata: { status: response.statusCode, byteLength },
        errorSummary: null
      })
    } catch {
      // Non-fatal
    }

    return {
      requestRunId,
      status: response.statusCode,
      statusText: String(response.statusCode),
      headers: flatHeaders,
      cookies,
      contentType,
      byteLength,
      truncatedForInlinePreview,
      previewText,
      fullBodyArtifactId,
      timing: { totalMs, ttfbMs }
    }
  } finally {
    clearTimeout(timer)
    activeRequestControllers.delete(requestRunId)
    if (dispatcher) {
      await dispatcher.close().catch(() => undefined)
    }
  }
}

export function cancelApiHttpRequest(requestRunId: string): { cancelled: boolean } {
  const c = activeRequestControllers.get(requestRunId)
  if (!c) return { cancelled: false }
  c.abort(new Error('Request cancelled by user'))
  activeRequestControllers.delete(requestRunId)
  return { cancelled: true }
}

export function listApiEnvironments(): ApiEnvironment[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT id, name, content FROM workbench_templates
       WHERE workbench_id = ? AND template_type = 'api-env'
       ORDER BY updated_at DESC`
    )
    .all(API_WORKBENCH_ID) as Array<{ id: string; name: string; content: string }>

  return rows.map((r) => {
    let variables: ApiEnvironment['variables'] = []
    try {
      variables = JSON.parse(r.content) as ApiEnvironment['variables']
    } catch {
      variables = []
    }
    return { id: r.id, name: r.name, variables }
  })
}

export function saveApiEnvironment(env: ApiEnvironment): ApiEnvironment {
  const db = getDb()
  const id = env.id?.trim() || `apienv-${randomUUID().slice(0, 10)}`
  const now = Date.now()

  const sanitizedVars = env.variables.map((v) => {
    if (v.isSecret) {
      const secretRef = v.secretRef || `wb.api.env.${id}.${v.key}`
      if (v.value && v.value.length > 0) {
        setSecret(secretRef, v.value)
      }
      return {
        key: v.key,
        value: '',
        isSecret: true,
        secretRef,
        enabled: v.enabled
      }
    }
    return {
      key: v.key,
      value: v.value,
      isSecret: false,
      enabled: v.enabled
    }
  })

  db.prepare(
    `INSERT INTO workbench_templates (
       id, workbench_id, name, description, template_type, content, metadata_json, created_at, updated_at
     ) VALUES (?, ?, ?, '', 'api-env', ?, '{}', ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       content = excluded.content,
       updated_at = excluded.updated_at`
  ).run(id, API_WORKBENCH_ID, env.name.trim() || 'Environment', JSON.stringify(sanitizedVars), now, now)

  return { id, name: env.name.trim() || 'Environment', variables: sanitizedVars }
}

export function deleteApiEnvironment(envId: string): { ok: boolean } {
  const existing = listApiEnvironments().find((e) => e.id === envId)
  if (existing) {
    for (const v of existing.variables) {
      if (v.secretRef) deleteSecret(v.secretRef)
    }
  }
  const db = getDb()
  db.prepare(`DELETE FROM workbench_templates WHERE id = ? AND template_type = 'api-env'`).run(envId)
  return { ok: true }
}

function slugifyFileName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'request'
  )
}

export async function syncCollectionWithLinkedFolder(
  projectId: string
): Promise<{ imported: number; exported: number }> {
  const project = getProject(projectId)
  if (!project || !project.linkedFolderPath) {
    throw new Error('Project has no linked folder path configured')
  }

  const folder = project.linkedFolderPath
  const cfg = (project.config ?? {}) as { requests?: ApiRequestSpec[] }
  const currentRequests = [...(cfg.requests ?? [])]
  let exported = 0
  let imported = 0

  for (const req of currentRequests) {
    const filePath = join(folder, `${slugifyFileName(req.name)}.yaml`)
    writeFileSync(filePath, serializeOpenCollectionYaml(req), 'utf8')
    exported++
  }

  const seenIds = new Set(currentRequests.map((r) => r.id))
  for (const entry of readdirSync(folder)) {
    const ext = extname(entry).toLowerCase()
    if (ext !== '.yaml' && ext !== '.yml') continue
    const parsed = parseOpenCollectionYaml(readFileSync(join(folder, entry), 'utf8'))
    if (parsed && parsed.id && !seenIds.has(parsed.id)) {
      currentRequests.push(parsed)
      seenIds.add(parsed.id)
      imported++
    }
  }

  upsertProject({
    ...project,
    config: { ...cfg, requests: currentRequests },
    updatedAt: Date.now()
  })

  return { imported, exported }
}
