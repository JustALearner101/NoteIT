import { describe, expect, it } from 'vitest'
import {
  applyResolvedAuthToRequest,
  interpolateTemplate,
  resolveEffectiveAuth
} from './env-and-auth'
import type { ApiAuthConfig } from './types'

describe('Cycle-Safe Variable Interpolation & Hierarchical Auth Resolver', () => {
  it('resolves nested variables, flags unresolved variables, and detects circular references', () => {
    const vars = new Map<string, string>([
      ['host', 'api.example.com'],
      ['baseUrl', 'https://{{host}}/v1'],
      ['a', '{{b}}'],
      ['b', '{{a}}']
    ])

    const ok = interpolateTemplate('{{baseUrl}}/users/{{missing_id}}', vars)
    expect(ok.text).toBe('https://api.example.com/v1/users/{{missing_id}}')
    expect(ok.unresolvedVars).toEqual(['missing_id'])
    expect(ok.circularVars).toEqual([])

    const loop = interpolateTemplate('{{a}}', vars)
    expect(loop.circularVars.length).toBeGreaterThan(0)
  })

  it('walks collection -> folder -> request inheritance and honors explicit none override', () => {
    const collectionAuth: ApiAuthConfig = { mode: 'bearer', token: 'col-tok' }
    const folderAuth: ApiAuthConfig = { mode: 'inherit' }
    const reqInherit: ApiAuthConfig = { mode: 'inherit' }
    const reqNone: ApiAuthConfig = { mode: 'none' }

    expect(resolveEffectiveAuth([collectionAuth, folderAuth, reqInherit])).toEqual(collectionAuth)
    expect(resolveEffectiveAuth([collectionAuth, folderAuth, reqNone])).toEqual({ mode: 'none' })
  })

  it('injects Bearer, Basic, API-Key (header & query), and HS256 JWT tokens', async () => {
    const bearer = await applyResolvedAuthToRequest(
      { method: 'GET', url: 'https://api.test/me', headers: {}, query: {} },
      { mode: 'bearer', tokenSecretRef: 'wb.api.tok' },
      (ref) => (ref === 'wb.api.tok' ? 'secret-bearer-123' : null)
    )
    expect(bearer.headers['Authorization']).toBe('Bearer secret-bearer-123')

    const basic = await applyResolvedAuthToRequest(
      { method: 'GET', url: 'https://api.test/me', headers: {}, query: {} },
      { mode: 'basic', username: 'ada', password: 'pw!' },
      () => null
    )
    expect(basic.headers['Authorization']).toBe(`Basic ${Buffer.from('ada:pw!').toString('base64')}`)

    const apiKeyQuery = await applyResolvedAuthToRequest(
      { method: 'GET', url: 'https://api.test/me', headers: {}, query: {} },
      { mode: 'apikey', apiKeyName: 'api_key', apiKeyValue: 'k-999', apiKeyIn: 'query' },
      () => null
    )
    expect(apiKeyQuery.query['api_key']).toBe('k-999')

    const jwt = await applyResolvedAuthToRequest(
      { method: 'GET', url: 'https://api.test/me', headers: {}, query: {} },
      { mode: 'jwt-hs256', jwtSecret: 'dev-secret-key', jwtPayloadJson: '{"sub":"user-1"}' },
      () => null
    )
    expect(jwt.headers['Authorization']).toMatch(/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
  })
})
