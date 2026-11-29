import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../db/client'
import type { SafeHttpResponse } from './web/safe-http'
import {
  clearWebSearchCache,
  fetchWebPages,
  getWebSearchConfig,
  parseDuckDuckGoHtml,
  saveWebSearchConfig,
  searchWeb,
  setWebSearchHttpTransportForTests
} from './web-search.service'

function res(partial: Partial<SafeHttpResponse> & { bodyText: string }): SafeHttpResponse {
  return {
    url: 'https://example.com/',
    status: 200,
    headers: {},
    contentType: 'text/html',
    truncatedByByteCap: false,
    ...partial
  }
}

const DDG_HTML = `
<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freact.dev%2Flearn%3Futm_source%3Dx&rut=1">Learn <b>React</b></a>
<a class="result__snippet">The library for web UIs.</a></div>
<div class="result"><a class="result__a" href="https://electronjs.org/docs">Electron Docs</a>
<a class="result__snippet">Build desktop apps.</a></div>
<div class="result"><a class="result__a" href="https://react.dev/learn">Duplicate</a>
<a class="result__snippet">dup</a></div>`

describe('parseDuckDuckGoHtml', () => {
  it('decodes uddg redirects, dedupes by canonical URL, and attaches snippets', () => {
    const items = parseDuckDuckGoHtml(DDG_HTML, 5)
    expect(items).toHaveLength(2)
    expect(items[0].url).toBe('https://react.dev/learn?utm_source=x')
    expect(items[0].canonicalUrl).toBe('https://react.dev/learn')
    expect(items[0].title).toBe('Learn React')
    expect(items[0].snippet).toBe('The library for web UIs.')
    expect(items[1].domain).toBe('electronjs.org')
  })

  it('fails cleanly on anti-bot challenge pages without bypassing', () => {
    expect(() => parseDuckDuckGoHtml('<div class="anomaly-modal">verify</div>', 3)).toThrow(
      /rate-limited|challenged/i
    )
  })
})

describe('web-search.service', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteit-websearch-test-'))
    initDatabase(tmpDir)
    clearWebSearchCache()
  })

  afterEach(() => {
    setWebSearchHttpTransportForTests(null)
    closeDb()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('persists config and encrypted key presence without echoing secrets', () => {
    expect(getWebSearchConfig().provider).toBe('duckduckgo')
    const saved = saveWebSearchConfig({
      provider: 'tavily',
      tavilyApiKey: 'tvly-secret',
      maxResults: 20,
      searxngBaseUrl: 'http://localhost:8080/'
    })
    expect(saved.provider).toBe('tavily')
    expect(saved.hasTavilyKey).toBe(true)
    expect(saved.maxResults).toBe(8)
    expect(saved.searxngBaseUrl).toBe('http://localhost:8080')
    expect(JSON.stringify(saved)).not.toContain('tvly-secret')
    expect(saveWebSearchConfig({ clearTavilyKey: true }).hasTavilyKey).toBe(false)
  })

  it('searches DuckDuckGo with domain/recency mapping and caches repeat queries', async () => {
    const urls: string[] = []
    setWebSearchHttpTransportForTests(async (url) => {
      urls.push(url)
      return res({ bodyText: DDG_HTML })
    })
    const first = await searchWeb({ query: 'react hooks', domains: ['https://www.react.dev/x'], recency: 'week' })
    expect(first.cached).toBe(false)
    expect(first.citations[0].status).toBe('searched')
    const q = new URL(urls[0]).searchParams
    expect(q.get('q')).toContain('site:react.dev')
    expect(q.get('df')).toBe('w')

    const second = await searchWeb({ query: 'react hooks', domains: ['react.dev'], recency: 'week' })
    expect(second.cached).toBe(true)
    expect(urls).toHaveLength(1)
  })

  it('maps HTTP 429 to an actionable error', async () => {
    setWebSearchHttpTransportForTests(async () => res({ status: 429, bodyText: '' }))
    await expect(searchWeb({ query: 'anything' })).rejects.toThrow(/Tavily, Brave Search, or SearXNG/)
  })

  it('fetches pages in parallel, uses the native markdown fast-path, and isolates failures', async () => {
    setWebSearchHttpTransportForTests(async (url) => {
      if (url.includes('md.example')) {
        return res({
          url,
          contentType: 'text/markdown; charset=utf-8',
          bodyText: '# Native Doc\n\nClean markdown body.'
        })
      }
      if (url.includes('pdf.example')) {
        return res({ url, contentType: 'application/pdf', bodyText: '%PDF' })
      }
      return res({
        url,
        bodyText: `<html><head><title>HTML Page</title></head><body><article><p>${'Body text. '.repeat(40)}</p></article></body></html>`
      })
    })
    const out = await fetchWebPages({
      urls: [
        'https://md.example/a?utm_source=z',
        'https://md.example/a',
        'https://html.example/b',
        'https://pdf.example/c',
        'https://extra.example/d'
      ]
    })
    expect(out.pages).toHaveLength(3) // dedup + cap at 3
    const md = out.pages.find((p) => p.domain === 'md.example')!
    expect(md.usedNativeMarkdown).toBe(true)
    expect(md.title).toBe('Native Doc')
    expect(out.pages.find((p) => p.domain === 'html.example')!.title).toBe('HTML Page')
    expect(out.pages.find((p) => p.domain === 'pdf.example')!.error).toMatch(/Unsupported/)
    expect(out.citations.filter((c) => c.status === 'read')).toHaveLength(2)
  })
})
