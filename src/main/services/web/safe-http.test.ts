import { describe, expect, it } from 'vitest'
import { canonicalizeUrl, isPrivateOrReservedIp, validateExternalUrl } from './safe-http'

describe('isPrivateOrReservedIp', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.5',
    '64:ff9b::7f00:1'
  ])('blocks %s', (ip) => {
    expect(isPrivateOrReservedIp(ip)).toBe(true)
  })

  it.each(['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'allows public %s',
    (ip) => {
      expect(isPrivateOrReservedIp(ip)).toBe(false)
    }
  )

  it('permits loopback only when explicitly allowed', () => {
    expect(isPrivateOrReservedIp('127.0.0.1', true)).toBe(false)
    expect(isPrivateOrReservedIp('::1', true)).toBe(false)
    expect(isPrivateOrReservedIp('10.0.0.1', true)).toBe(true)
  })

  it('fails closed on garbage input', () => {
    expect(isPrivateOrReservedIp('not-an-ip')).toBe(true)
  })
})

describe('validateExternalUrl', () => {
  it('rejects non-http protocols', () => {
    expect(() => validateExternalUrl('file:///etc/passwd')).toThrow(/protocol/i)
    expect(() => validateExternalUrl('ftp://example.com')).toThrow(/protocol/i)
    expect(() => validateExternalUrl('javascript:alert(1)')).toThrow()
  })

  it('rejects embedded credentials and local hostnames', () => {
    expect(() => validateExternalUrl('https://user:pw@example.com')).toThrow(/credentials/i)
    expect(() => validateExternalUrl('http://localhost:3000')).toThrow(/private/i)
    expect(() => validateExternalUrl('http://printer.local/')).toThrow(/private/i)
    expect(() => validateExternalUrl('http://169.254.169.254/latest')).toThrow(/blocked/i)
    expect(() => validateExternalUrl('http://[::1]/')).toThrow(/blocked/i)
  })

  it('accepts public URLs and allows loopback when opted in', () => {
    expect(validateExternalUrl('https://react.dev/learn').hostname).toBe('react.dev')
    expect(validateExternalUrl('http://localhost:8080', true).hostname).toBe('localhost')
  })
})

describe('canonicalizeUrl', () => {
  it('strips tracking params, fragments, and default ports', () => {
    expect(
      canonicalizeUrl('HTTPS://Example.com:443/docs?utm_source=x&id=7&fbclid=abc#section')
    ).toBe('https://example.com/docs?id=7')
  })

  it('leaves unparseable input untouched', () => {
    expect(canonicalizeUrl('  not a url ')).toBe('not a url')
  })
})
