import { request as undiciRequest } from 'undici'
import { setSecret } from '../secret.service'

export async function exchangeOAuth2ClientCredentials(input: {
  tokenUrl: string
  clientId: string
  clientSecret: string
  scope?: string
  secretRefKey: string
}): Promise<{ ok: boolean; expiresIn?: number; error?: string }> {
  try {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: input.clientId,
      client_secret: input.clientSecret,
      ...(input.scope ? { scope: input.scope } : {})
    }).toString()

    const res = await undiciRequest(input.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    })
    const text = await res.body.text()
    if (res.statusCode < 200 || res.statusCode >= 300) {
      return { ok: false, error: `OAuth2 token endpoint returned HTTP ${res.statusCode}` }
    }
    const json = JSON.parse(text) as { access_token?: string; expires_in?: number }
    if (!json.access_token) {
      return { ok: false, error: 'OAuth2 response missing access_token' }
    }
    setSecret(input.secretRefKey, json.access_token)
    return { ok: true, expiresIn: json.expires_in }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
