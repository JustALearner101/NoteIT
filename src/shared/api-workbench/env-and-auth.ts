import { SignJWT } from 'jose'
import type { ApiAuthConfig, HttpMethod } from './types'

const MAX_INTERPOLATION_DEPTH = 10

export function interpolateTemplate(
  template: string,
  vars: ReadonlyMap<string, string>
): { text: string; unresolvedVars: string[]; circularVars: string[] } {
  const unresolvedSet = new Set<string>()
  const circularSet = new Set<string>()

  const resolveText = (input: string, stack: string[]): string => {
    return input.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (match, varName: string) => {
      if (stack.includes(varName) || stack.length >= MAX_INTERPOLATION_DEPTH) {
        circularSet.add(varName)
        return match
      }
      if (!vars.has(varName)) {
        unresolvedSet.add(varName)
        return match
      }
      const rawVal = vars.get(varName) ?? ''
      return resolveText(rawVal, [...stack, varName])
    })
  }

  const text = resolveText(template, [])
  return {
    text,
    unresolvedVars: Array.from(unresolvedSet),
    circularVars: Array.from(circularSet)
  }
}

/**
 * Walks auth inheritance chain `[collection, ...folders, request]` from most specific
 * to least specific. `inherit` continues up the chain; `none` explicitly stops inheritance.
 */
export function resolveEffectiveAuth(chain: readonly ApiAuthConfig[]): ApiAuthConfig {
  for (let i = chain.length - 1; i >= 0; i--) {
    const item = chain[i]
    if (!item) continue
    if (item.mode === 'none') return { mode: 'none' }
    if (item.mode !== 'inherit') return item
  }
  return { mode: 'none' }
}

export interface InterpolatedHttpRequest {
  method: HttpMethod
  url: string
  headers: Record<string, string>
  query: Record<string, string>
}

export async function applyResolvedAuthToRequest(
  req: InterpolatedHttpRequest,
  auth: ApiAuthConfig,
  resolveSecret: (ref: string) => string | null
): Promise<InterpolatedHttpRequest> {
  const headers = { ...req.headers }
  const query = { ...req.query }

  if (auth.mode === 'none' || auth.mode === 'inherit') {
    return { ...req, headers, query }
  }

  if (auth.mode === 'bearer' || auth.mode === 'oauth2') {
    const token =
      (auth.tokenSecretRef ? resolveSecret(auth.tokenSecretRef) : null) ?? auth.token ?? ''
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
    return { ...req, headers, query }
  }

  if (auth.mode === 'basic') {
    const user = auth.username ?? ''
    const pass =
      (auth.passwordSecretRef ? resolveSecret(auth.passwordSecretRef) : null) ??
      auth.password ??
      ''
    const encoded = Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')
    headers['Authorization'] = `Basic ${encoded}`
    return { ...req, headers, query }
  }

  if (auth.mode === 'apikey') {
    const name = auth.apiKeyName?.trim() || 'X-API-Key'
    const val =
      (auth.apiKeySecretRef ? resolveSecret(auth.apiKeySecretRef) : null) ??
      auth.apiKeyValue ??
      ''
    if (val) {
      if (auth.apiKeyIn === 'query') {
        query[name] = val
      } else {
        headers[name] = val
      }
    }
    return { ...req, headers, query }
  }

  if (auth.mode === 'jwt-hs256') {
    const secret = auth.jwtSecret ?? 'dev-secret'
    let payload: Record<string, unknown> = {}
    if (auth.jwtPayloadJson?.trim()) {
      try {
        payload = JSON.parse(auth.jwtPayloadJson) as Record<string, unknown>
      } catch {
        payload = {}
      }
    }
    const secretBytes = new TextEncoder().encode(secret)
    const token = await new SignJWT(payload)
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuedAt()
      .sign(secretBytes)
    headers['Authorization'] = `Bearer ${token}`
    return { ...req, headers, query }
  }

  return { ...req, headers, query }
}
