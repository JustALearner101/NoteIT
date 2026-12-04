import http from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../../db/client'
import { listExecutions, upsertProject } from '../../db/repository/workbench.repository'
import { readArtifactContent } from '../artifact.service'
import { setSecret } from '../secret.service'
import {
  MAX_INLINE_RESPONSE_BYTES,
  sendApiHttpRequest,
  syncCollectionWithLinkedFolder
} from './api-http.service'

describe('Main-Process undici HTTP Service & Linked-Folder Sync', () => {
  let server: http.Server
  let baseUrl = ''
  let tempDir: string

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url?.startsWith('/echo')) {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', () => {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Set-Cookie': 'sid=abc123; Path=/'
          })
          res.end(
            JSON.stringify({
              method: req.method,
              url: req.url,
              headers: req.headers,
              body: Buffer.concat(chunks).toString('utf8')
            })
          )
        })
        return
      }

      if (req.url === '/redirect') {
        res.writeHead(302, { Location: `${baseUrl}/echo` })
        res.end()
        return
      }

      if (req.url === '/large-6mb') {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        res.end('X'.repeat(6 * 1024 * 1024))
        return
      }

      if (req.url === '/slow') {
        setTimeout(() => {
          res.writeHead(200)
          res.end('late')
        }, 1000)
        return
      }

      res.writeHead(404)
      res.end('not found')
    })

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number }
        baseUrl = `http://127.0.0.1:${addr.port}`
        resolve()
      })
    })
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'noteit-api-http-'))
    initDatabase(tempDir)
  })

  afterEach(() => {
    closeDb()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('executes GET/POST/multipart, honors followRedirects, enforces timeout, and redacts secrets in execution logs', async () => {
    setSecret('wb.api.env.tok', 'SuperSecretToken999!')

    const postRes = await sendApiHttpRequest({
      request: {
        id: 'r1',
        name: 'Echo POST',
        method: 'POST',
        url: `${baseUrl}/echo`,
        queryParams: [{ key: 'tag', value: 'v3', enabled: true }],
        headers: [{ key: 'X-Custom', value: 'hello', enabled: true }],
        auth: { mode: 'bearer', tokenSecretRef: 'wb.api.env.tok' },
        body: { mode: 'json', raw: '{"hello":"world"}' }
      }
    })
    expect(postRes.status).toBe(200)
    const parsed = JSON.parse(postRes.previewText)
    expect(parsed.method).toBe('POST')
    expect(parsed.headers.authorization).toBe('Bearer SuperSecretToken999!')
    expect(postRes.cookies[0]).toContain('sid=abc123')

    const execs = listExecutions({ workbenchId: 'api.studio' })
    expect(execs.length).toBeGreaterThanOrEqual(1)
    expect(JSON.stringify(execs)).not.toContain('SuperSecretToken999!')

    // Redirect stop vs follow
    const noRedirect = await sendApiHttpRequest({
      request: {
        id: 'r2',
        name: 'No Follow',
        method: 'GET',
        url: `${baseUrl}/redirect`,
        queryParams: [],
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'none' },
        settings: { followRedirects: false }
      }
    })
    expect(noRedirect.status).toBe(302)

    const followRes = await sendApiHttpRequest({
      request: {
        id: 'r3',
        name: 'Follow',
        method: 'GET',
        url: `${baseUrl}/redirect`,
        queryParams: [],
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'none' },
        settings: { followRedirects: true }
      }
    })
    expect(followRes.status).toBe(200)

    // Timeout
    await expect(
      sendApiHttpRequest({
        request: {
          id: 'r4',
          name: 'Timeout',
          method: 'GET',
          url: `${baseUrl}/slow`,
          queryParams: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'none' },
          settings: { timeoutMs: 80 }
        }
      })
    ).rejects.toThrow()
  })

  it('spills > 5MB responses into WorkbenchArtifact with truncatedForInlinePreview: true', async () => {
    expect(MAX_INLINE_RESPONSE_BYTES).toBe(5 * 1024 * 1024)
    const res = await sendApiHttpRequest({
      request: {
        id: 'r-big',
        name: 'Big 6MB',
        method: 'GET',
        url: `${baseUrl}/large-6mb`,
        queryParams: [],
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'none' }
      }
    })

    expect(res.byteLength).toBe(6 * 1024 * 1024)
    expect(res.truncatedForInlinePreview).toBe(true)
    expect(res.previewText.length).toBeLessThan(128 * 1024)
    expect(res.fullBodyArtifactId).toBeTruthy()
    const full = readArtifactContent(res.fullBodyArtifactId!)
    expect(full.text?.length).toBe(6 * 1024 * 1024)
  })

  it('syncs collections with linked folder YAML files without leaking secrets', async () => {
    const syncDir = join(tempDir, 'api-repo')
    mkdirSync(syncDir, { recursive: true })
    writeFileSync(
      join(syncDir, 'health.yaml'),
      `id: req-health\nname: Healthcheck\nmethod: GET\nurl: https://api.local/health\nqueryParams: []\nheaders: []\nauth:\n  mode: none\nbody:\n  mode: none\n`
    )

    upsertProject({
      id: 'proj-api-1',
      workbenchId: 'api.studio',
      name: 'Core API',
      description: '',
      notebookId: null,
      linkedFolderPath: syncDir,
      isTrusted: true,
      config: {
        requests: [
          {
            id: 'req-users',
            name: 'List Users',
            method: 'GET',
            url: 'https://api.local/users',
            queryParams: [],
            headers: [{ key: 'Authorization', value: 'Bearer SecretLeak!', enabled: true, isSecret: true }],
            auth: { mode: 'bearer', token: 'SecretTokenLeak!' },
            body: { mode: 'none' }
          }
        ]
      },
      createdAt: Date.now(),
      updatedAt: Date.now()
    })

    const res = await syncCollectionWithLinkedFolder('proj-api-1')
    expect(res.imported).toBe(1)
    expect(res.exported).toBe(1)
    const exportedYaml = readFileSync(join(syncDir, 'list-users.yaml'), 'utf8')
    expect(exportedYaml).not.toContain('SecretTokenLeak!')
    expect(exportedYaml).not.toContain('SecretLeak!')
  })
})
