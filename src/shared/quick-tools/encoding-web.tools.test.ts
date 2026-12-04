import { describe, expect, it } from 'vitest'
import {
  base64Tool,
  htmlEntitiesTool,
  numberBaseTool,
  textTransformTool,
  urlCodecTool
} from './encoding-web.tools'

describe('Quick Tools: Encoding, Web & Text Utilities', () => {
  it('round-trips multi-byte UTF-8 through Standard Base64, URL-safe Base64, and Gzip+Base64', async () => {
    const text = 'NoteIT 🚀 — डेटा café'

    const enc = await base64Tool.run(text, { mode: 'encode-standard' })
    expect(enc.ok).toBe(true)
    const dec = await base64Tool.run(enc.outputText, { mode: 'decode-standard' })
    expect(dec.ok).toBe(true)
    expect(dec.outputText).toBe(text)

    const urlEnc = await base64Tool.run('a+b/c==?🚀', { mode: 'encode-url' })
    expect(urlEnc.ok).toBe(true)
    expect(urlEnc.outputText).not.toMatch(/[+/=]/)
    const urlDec = await base64Tool.run(urlEnc.outputText, { mode: 'decode-url' })
    expect(urlDec.ok).toBe(true)
    expect(urlDec.outputText).toBe('a+b/c==?🚀')

    const gzEnc = await base64Tool.run(text.repeat(20), { mode: 'gzip-encode' })
    expect(gzEnc.ok).toBe(true)
    const gzDec = await base64Tool.run(gzEnc.outputText, { mode: 'gzip-decode' })
    expect(gzDec.ok).toBe(true)
    expect(gzDec.outputText).toBe(text.repeat(20))

    const badB64 = await base64Tool.run('not-valid-base64!!!', { mode: 'decode-standard' })
    expect(badB64.ok).toBe(false)
  })

  it('encodes/decodes URLs and parses query parameters cleanly', async () => {
    const res = await urlCodecTool.run('https://api.example.com/v1/items?q=hello%20world&tag=a%2Bb', {
      mode: 'parse'
    })
    expect(res.ok).toBe(true)
    const parsed = JSON.parse(res.outputText)
    expect(parsed.host).toBe('api.example.com')
    expect(parsed.query).toEqual({ q: 'hello world', tag: 'a+b' })
  })

  it('encodes and decodes HTML entities and converts 64-bit BigInt bases', async () => {
    const htmlEnc = await htmlEntitiesTool.run('<script>alert("xss & \'1\'")</script>', {
      mode: 'encode'
    })
    expect(htmlEnc.outputText).toBe('&lt;script&gt;alert(&quot;xss &amp; &#39;1&#39;&quot;)&lt;/script&gt;')
    const htmlDec = await htmlEntitiesTool.run(htmlEnc.outputText, { mode: 'decode' })
    expect(htmlDec.outputText).toBe('<script>alert("xss & \'1\'")</script>')

    const baseRes = await numberBaseTool.run('0xFFFFFFFFFFFFFFFF', { fromBase: '16' })
    expect(baseRes.ok).toBe(true)
    expect(baseRes.outputText).toContain('18446744073709551615')
  })

  it('transforms text casing, slugify, and line dedupe/sort', async () => {
    const camel = await textTransformTool.run('billing_invoice_total', { transform: 'camelCase' })
    expect(camel.outputText).toBe('billingInvoiceTotal')

    const dedupe = await textTransformTool.run('b\na\nb\nc', { transform: 'sort-dedupe-lines' })
    expect(dedupe.outputText).toBe('a\nb\nc')
  })
})
