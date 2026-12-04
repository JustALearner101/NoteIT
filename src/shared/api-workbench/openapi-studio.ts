import YAML from 'yaml'
import type { ApiFolderItem, ApiRequestSpec, HttpMethod } from './types'

export interface MockRouteDefinition {
  id: string
  method: HttpMethod
  path: string
  statusCode: number
  headers: Record<string, string>
  bodyTemplate: string
  latencyMs?: number
}

export interface OpenApiEndpointSummary {
  method: HttpMethod
  path: string
  summary: string
  operationId?: string
  requestSchema?: Record<string, unknown>
  responseStatus: number
  responseSchema?: Record<string, unknown>
}

export interface ParsedOpenApiSpec {
  title: string
  version: string
  openApiVersion: string
  servers: string[]
  endpoints: OpenApiEndpointSummary[]
  schemas: Record<string, Record<string, unknown>>
  raw: Record<string, unknown>
}

export interface OpenApiValidationResult {
  valid: boolean
  errors: string[]
  endpoints: OpenApiEndpointSummary[]
  spec?: ParsedOpenApiSpec
}

export interface OpenApiDiffReport {
  breakingChanges: string[]
  nonBreakingChanges: string[]
}

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

function collectExternalRefs(node: unknown, errors: string[], seen = new Set<unknown>()): void {
  if (!node || typeof node !== 'object' || seen.has(node)) return
  seen.add(node)
  if (Array.isArray(node)) {
    for (const item of node) collectExternalRefs(item, errors, seen)
    return
  }
  const rec = node as Record<string, unknown>
  if (typeof rec.$ref === 'string' && !rec.$ref.startsWith('#/')) {
    errors.push(`External $ref is blocked for security: ${rec.$ref}`)
  }
  for (const val of Object.values(rec)) {
    collectExternalRefs(val, errors, seen)
  }
}

function resolvePointer(root: Record<string, unknown>, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined
  const parts = ref
    .slice(2)
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
  let cur: unknown = root
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

function resolveSchemaWithCycleGuard(
  root: Record<string, unknown>,
  schema: unknown,
  stack = new Set<string>()
): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object') return undefined
  const rec = schema as Record<string, unknown>
  if (typeof rec.$ref === 'string') {
    const ref = rec.$ref
    if (stack.has(ref)) {
      return { type: 'object', description: `Circular ref (${ref})` }
    }
    const target = resolvePointer(root, ref)
    if (!target || typeof target !== 'object') return undefined
    const nextStack = new Set(stack)
    nextStack.add(ref)
    return resolveSchemaWithCycleGuard(root, target, nextStack)
  }
  return rec
}

function synthesizeExampleFromSchema(
  root: Record<string, unknown>,
  schema: unknown,
  stack = new Set<string>(),
  depth = 0
): unknown {
  if (depth > 4 || !schema || typeof schema !== 'object') return {}
  const rec = schema as Record<string, unknown>
  if (typeof rec.$ref === 'string') {
    if (stack.has(rec.$ref)) return {}
    const target = resolvePointer(root, rec.$ref)
    const nextStack = new Set(stack)
    nextStack.add(rec.$ref)
    return synthesizeExampleFromSchema(root, target, nextStack, depth + 1)
  }

  if (rec.example !== undefined) return rec.example
  if (Array.isArray(rec.enum) && rec.enum.length > 0) return rec.enum[0]

  const t = rec.type
  if (t === 'string') return 'sample'
  if (t === 'integer' || t === 'number') return 1
  if (t === 'boolean') return true
  if (t === 'array') {
    return [synthesizeExampleFromSchema(root, rec.items, stack, depth + 1)]
  }

  const props = rec.properties as Record<string, unknown> | undefined
  if (props && typeof props === 'object') {
    const obj: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(props)) {
      obj[k] = synthesizeExampleFromSchema(root, v, stack, depth + 1)
    }
    return obj
  }

  return {}
}

export function parseAndValidateOpenApi(rawText: string): OpenApiValidationResult {
  const errors: string[] = []
  let raw: Record<string, unknown>
  try {
    const trimmed = rawText.trim()
    const parsed = trimmed.startsWith('{') ? JSON.parse(trimmed) : YAML.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, errors: ['OpenAPI document must be a JSON/YAML object.'], endpoints: [] }
    }
    raw = parsed as Record<string, unknown>
  } catch (err) {
    return {
      valid: false,
      errors: [`Parse error: ${err instanceof Error ? err.message : String(err)}`],
      endpoints: []
    }
  }

  const oaVer = String(raw.openapi ?? '')
  if (!/^3\.[01]\.\d+$/.test(oaVer)) {
    errors.push(`Unsupported or missing OpenAPI version '${oaVer}' (expected 3.0.x or 3.1.x).`)
  }

  const info = raw.info as { title?: string; version?: string } | undefined
  if (!info?.title) {
    errors.push('Missing info.title.')
  }

  collectExternalRefs(raw, errors)

  const paths = (raw.paths ?? {}) as Record<string, Record<string, unknown>>
  const endpoints: OpenApiEndpointSummary[] = []

  for (const [pathKey, pathObj] of Object.entries(paths)) {
    if (!pathObj || typeof pathObj !== 'object') continue
    for (const method of HTTP_METHODS) {
      const op = pathObj[method.toLowerCase()] as Record<string, unknown> | undefined
      if (!op || typeof op !== 'object') continue

      const reqBody = op.requestBody as
        | { content?: Record<string, { schema?: Record<string, unknown> }> }
        | undefined
      const reqSchemaRaw = reqBody?.content?.['application/json']?.schema
      const requestSchema = resolveSchemaWithCycleGuard(raw, reqSchemaRaw)

      const responses = (op.responses ?? {}) as Record<
        string,
        { content?: Record<string, { schema?: Record<string, unknown> }> }
      >
      const statusKeys = Object.keys(responses).sort()
      const firstStatus = statusKeys.find((k) => /^2\d\d$/.test(k)) ?? statusKeys[0] ?? '200'
      const resSchemaRaw = responses[firstStatus]?.content?.['application/json']?.schema
      const responseSchema = resolveSchemaWithCycleGuard(raw, resSchemaRaw)

      endpoints.push({
        method,
        path: pathKey,
        summary: String(op.summary ?? `${method} ${pathKey}`),
        operationId: op.operationId ? String(op.operationId) : undefined,
        requestSchema,
        responseStatus: /^\d+$/.test(firstStatus) ? Number(firstStatus) : 200,
        responseSchema
      })
    }
  }

  const components = (raw.components ?? {}) as { schemas?: Record<string, Record<string, unknown>> }
  const schemas = components.schemas ?? {}

  if (errors.length > 0) {
    return { valid: false, errors, endpoints }
  }

  const servers = Array.isArray(raw.servers)
    ? (raw.servers as Array<{ url?: string }>).map((s) => String(s.url ?? '')).filter(Boolean)
    : []

  return {
    valid: true,
    errors: [],
    endpoints,
    spec: {
      title: String(info?.title ?? 'API'),
      version: String(info?.version ?? '1.0.0'),
      openApiVersion: oaVer,
      servers,
      endpoints,
      schemas,
      raw
    }
  }
}

export function generateCollectionFromOpenApi(
  spec: ParsedOpenApiSpec,
  baseUrlVar = 'baseUrl'
): {
  folders: ApiFolderItem[]
  requests: ApiRequestSpec[]
  mockRoutes: MockRouteDefinition[]
} {
  const requests: ApiRequestSpec[] = []
  const mockRoutes: MockRouteDefinition[] = []

  spec.endpoints.forEach((ep, idx) => {
    const reqExample = ep.requestSchema
      ? JSON.stringify(synthesizeExampleFromSchema(spec.raw, ep.requestSchema), null, 2)
      : undefined
    const resExample = ep.responseSchema
      ? JSON.stringify(synthesizeExampleFromSchema(spec.raw, ep.responseSchema), null, 2)
      : JSON.stringify({ ok: true })

    requests.push({
      id: `oa-req-${idx + 1}`,
      name: ep.summary || `${ep.method} ${ep.path}`,
      method: ep.method,
      url: `{{${baseUrlVar}}}${ep.path}`,
      queryParams: [],
      headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
      auth: { mode: 'inherit' },
      body: reqExample
        ? { mode: 'json', raw: reqExample, rawLanguage: 'json' }
        : { mode: 'none' }
    })

    mockRoutes.push({
      id: `oa-mock-${idx + 1}`,
      method: ep.method,
      path: ep.path.replace(/\{([^}]+)\}/g, ':$1'),
      statusCode: ep.responseStatus,
      headers: { 'Content-Type': 'application/json' },
      bodyTemplate: resExample
    })
  })

  return { folders: [], requests, mockRoutes }
}

function schemaTypeToTs(schema: Record<string, unknown> | undefined): string {
  if (!schema) return 'unknown'
  if (typeof schema.$ref === 'string') {
    return schema.$ref.split('/').pop() || 'unknown'
  }
  switch (schema.type) {
    case 'string':
      return Array.isArray(schema.enum)
        ? schema.enum.map((v) => JSON.stringify(v)).join(' | ')
        : 'string'
    case 'integer':
    case 'number':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'array':
      return `Array<${schemaTypeToTs(schema.items as Record<string, unknown> | undefined)}>`
    case 'object':
      return 'Record<string, unknown>'
    default:
      return 'unknown'
  }
}

export function generateTypeScriptClientFromOpenApi(spec: ParsedOpenApiSpec): string {
  const lines: string[] = [
    `// Generated by NoteIT OpenAPI Studio for ${spec.title} v${spec.version}`,
    ''
  ]

  for (const [name, schema] of Object.entries(spec.schemas)) {
    const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : [])
    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
    lines.push(`export interface ${name} {`)
    for (const [propName, propSchema] of Object.entries(props)) {
      const opt = required.has(propName) ? '' : '?'
      lines.push(`  ${propName}${opt}: ${schemaTypeToTs(propSchema)}`)
    }
    lines.push('}', '')
  }

  const className = `${spec.title.replace(/[^A-Za-z0-9]/g, '') || 'Api'}Client`
  lines.push(`export class ${className} {`)
  lines.push(`  constructor(private readonly baseUrl: string) {}`)
  lines.push('')
  spec.endpoints.forEach((ep, idx) => {
    const methodName =
      ep.operationId?.replace(/[^A-Za-z0-9_]/g, '') ||
      `${ep.method.toLowerCase()}${ep.path.replace(/[^A-Za-z0-9]+/g, '_')}_${idx + 1}`
    lines.push(`  async ${methodName}(init?: RequestInit): Promise<Response> {`)
    lines.push(
      `    return fetch(\`\${this.baseUrl}${ep.path}\`, { method: '${ep.method}', ...init })`
    )
    lines.push('  }')
  })
  lines.push('}')

  return lines.join('\n')
}

export function compareOpenApiSpecs(beforeText: string, afterText: string): OpenApiDiffReport {
  const b = parseAndValidateOpenApi(beforeText)
  const a = parseAndValidateOpenApi(afterText)
  const breakingChanges: string[] = []
  const nonBreakingChanges: string[] = []

  const bMap = new Map(b.endpoints.map((e) => [`${e.method} ${e.path}`, e]))
  const aMap = new Map(a.endpoints.map((e) => [`${e.method} ${e.path}`, e]))

  for (const key of bMap.keys()) {
    if (!aMap.has(key)) {
      breakingChanges.push(`Removed endpoint: ${key}`)
    }
  }

  for (const [key, afterEp] of aMap.entries()) {
    const beforeEp = bMap.get(key)
    if (!beforeEp) {
      nonBreakingChanges.push(`Added endpoint: ${key}`)
      continue
    }
    const beforeReq = new Set(
      Array.isArray(beforeEp.requestSchema?.required)
        ? (beforeEp.requestSchema.required as string[])
        : []
    )
    const afterReq = Array.isArray(afterEp.requestSchema?.required)
      ? (afterEp.requestSchema.required as string[])
      : []
    for (const field of afterReq) {
      if (!beforeReq.has(field)) {
        breakingChanges.push(`Newly required request field '${field}' on ${key}`)
      }
    }
  }

  return { breakingChanges, nonBreakingChanges }
}
