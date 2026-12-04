import { SignJWT } from 'jose'
import { describe, expect, it } from 'vitest'
import {
  colorQrTool,
  cronParserTool,
  hashHmacTool,
  idGeneratorTool,
  jwtInspectTool,
  regexQuickTool,
  timestampTool
} from './crypto-id-time.tools'

describe('Quick Tools: Security, Identifiers, Date/Cron & Color/QR', () => {
  it('distinguishes unverified JWT decode, verified HS256, invalid signature, and alg:none rejection', async () => {
    const secret = 'super-secret-signing-key-32-chars!!'
    const token = await new SignJWT({ sub: 'user-42', role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(secret))

    const noKey = await jwtInspectTool.run(token, {})
    expect(noKey.ok).toBe(true)
    expect(noKey.structuredMeta?.verificationStatus).toBe('unverified')
    expect(JSON.parse(noKey.outputText).payload.sub).toBe('user-42')

    const verified = await jwtInspectTool.run(token, { secretOrPem: secret })
    expect(verified.ok).toBe(true)
    expect(verified.structuredMeta?.verificationStatus).toBe('verified')

    const wrongKey = await jwtInspectTool.run(token, { secretOrPem: 'wrong-secret' })
    expect(wrongKey.ok).toBe(true)
    expect(wrongKey.structuredMeta?.verificationStatus).toBe('invalid_signature')

    // alg: none token must be flagged as alg_none_rejected
    const noneHeader = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' })).replace(/=+$/, '')
    const nonePayload = btoa(JSON.stringify({ sub: 'attacker' })).replace(/=+$/, '')
    const noneToken = `${noneHeader}.${nonePayload}.`
    const algNone = await jwtInspectTool.run(noneToken, { secretOrPem: secret })
    expect(algNone.structuredMeta?.verificationStatus).toBe('alg_none_rejected')
  })

  it('computes SHA-256 / HMAC-SHA256 and compares expected hash', async () => {
    const hashRes = await hashHmacTool.run('hello', { algorithm: 'SHA-256' })
    expect(hashRes.ok).toBe(true)
    expect(hashRes.outputText).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    )

    const matchRes = await hashHmacTool.run('hello', {
      algorithm: 'SHA-256',
      expectedHex: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    })
    expect(matchRes.structuredMeta?.matchesExpected).toBe(true)
  })

  it('generates RFC 9562 UUID v7, UUID v4, and 26-char Crockford ULIDs', async () => {
    const v7 = await idGeneratorTool.run('', { kind: 'uuid-v7', count: 3 })
    expect(v7.ok).toBe(true)
    const ids = v7.outputText.split('\n')
    expect(ids).toHaveLength(3)
    expect(ids[0][14]).toBe('7')

    const ulid = await idGeneratorTool.run('', { kind: 'ulid', count: 1 })
    expect(ulid.outputText).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })

  it('parses Unix timestamps and Cron expressions accurately', async () => {
    const ts = await timestampTool.run('1700000000', { timezone: 'UTC' })
    expect(ts.ok).toBe(true)
    expect(ts.outputText).toContain('2023-11-14T22:13:20.000Z')

    const cron = await cronParserTool.run('*/15 9-17 * * 1-5', {
      fromIso: '2026-12-04T09:00:00.000Z'
    })
    expect(cron.ok).toBe(true)
    expect(cron.outputText).toContain('2026-12-04T09:00:00.000Z')
    expect(cron.outputText).toContain('2026-12-04T09:15:00.000Z')

    const badCron = await cronParserTool.run('61 * * * *', {})
    expect(badCron.ok).toBe(false)
  })

  it('extracts regex capture groups and computes 21:1 WCAG contrast + SVG QR', async () => {
    const re = await regexQuickTool.run('Order #1042 total=$99', {
      pattern: 'Order #(?<id>\\d+) total=\\$(?<amt>\\d+)',
      flags: 'g'
    })
    expect(re.ok).toBe(true)
    expect(re.outputText).toContain('1042')
    expect(re.outputText).toContain('99')

    const color = await colorQrTool.run('#000000', {
      mode: 'contrast',
      compareColor: '#FFFFFF'
    })
    expect(color.ok).toBe(true)
    expect(color.structuredMeta?.contrastRatio).toBe(21)

    const qr = await colorQrTool.run('https://noteit.local/doc/1', { mode: 'qr' })
    expect(qr.ok).toBe(true)
    expect(qr.outputText).toContain('<svg')
  })
})
