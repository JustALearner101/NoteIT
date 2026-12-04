import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, initDatabase } from '../../db/client'
import { upsertProject } from '../../db/repository/workbench.repository'
import { runApiTestCollection } from './api-test-runner.service'
import { disposeAllApiSessions, startLoopbackMockServer } from './mock-and-realtime.service'

describe('Declarative Assertions & Worker-Sandboxed API Test Runner', () => {
  let tempDir: string
  let mockBase = ''

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'noteit-api-runner-'))
    initDatabase(tempDir)

    const srv = await startLoopbackMockServer({
      serverId: 'test-runner-mock',
      port: 0,
      routes: [
        {
          id: 'r-create',
          method: 'POST',
          path: '/users',
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          bodyTemplate: '{"user":{"id":"42","name":"Ada"}}'
        },
        {
          id: 'r-get',
          method: 'GET',
          path: '/users/:id',
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          bodyTemplate: '{"id":"{{req.params.id}}","status":"active"}'
        }
      ]
    })
    mockBase = `http://127.0.0.1:${srv.port}`

    upsertProject({
      id: 'proj-untrusted',
      workbenchId: 'api.studio',
      name: 'Untrusted API',
      description: '',
      notebookId: null,
      linkedFolderPath: null,
      isTrusted: false,
      config: {},
      createdAt: Date.now(),
      updatedAt: Date.now()
    })

    upsertProject({
      id: 'proj-trusted',
      workbenchId: 'api.studio',
      name: 'Trusted API',
      description: '',
      notebookId: null,
      linkedFolderPath: null,
      isTrusted: true,
      config: {},
      createdAt: Date.now(),
      updatedAt: Date.now()
    })
  })

  afterEach(async () => {
    await disposeAllApiSessions()
    closeDb()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('runs declarative assertions on untrusted projects while blocking custom test scripts', async () => {
    const report = await runApiTestCollection({
      projectId: 'proj-untrusted',
      executionMode: 'sequential',
      requests: [
        {
          id: 't1',
          name: 'Create User',
          method: 'POST',
          url: `${mockBase}/users`,
          queryParams: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'json', raw: '{}' },
          testScript: 'expect(res.status).toBe(200);'
        }
      ],
      assertionsByRequestId: {
        t1: [
          { id: 'a1', kind: 'status', expected: 200 },
          { id: 'a2', kind: 'jsonPath', path: '$.user.id', expected: '42' },
          {
            id: 'a3',
            kind: 'jsonSchema',
            schema: {
              type: 'object',
              required: ['user'],
              properties: { user: { type: 'object', required: ['id'] } }
            }
          }
        ]
      }
    })

    expect(report.passedRequests).toBe(1)
    expect(report.results[0]?.assertions.every((a) => a.passed)).toBe(true)
    expect(report.results[0]?.scriptBlockedReason).toBe('untrusted_project')
  })

  it('chains env.set -> {{var}} across sequential requests on trusted projects', async () => {
    const report = await runApiTestCollection({
      projectId: 'proj-trusted',
      executionMode: 'sequential',
      requests: [
        {
          id: 'step-1',
          name: 'Step 1',
          method: 'POST',
          url: `${mockBase}/users`,
          queryParams: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'json', raw: '{}' },
          testScript: 'env.set("userId", res.json.user.id); expect(res.status).toBe(200);'
        },
        {
          id: 'step-2',
          name: 'Step 2',
          method: 'GET',
          url: `${mockBase}/users/{{userId}}`,
          queryParams: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'none' }
        }
      ],
      assertionsByRequestId: {
        'step-2': [{ id: 'a-id', kind: 'jsonPath', path: '$.id', expected: '42' }]
      }
    })

    expect(report.passedRequests).toBe(2)
    expect(report.results[1]?.assertions[0]?.passed).toBe(true)
  })

  it('blocks sandbox escape attempts and terminates infinite loops within 3.5s', async () => {
    const start = Date.now()
    const report = await runApiTestCollection({
      projectId: 'proj-trusted',
      executionMode: 'sequential',
      requests: [
        {
          id: 'escape',
          name: 'Sandbox Escape',
          method: 'GET',
          url: `${mockBase}/users/42`,
          queryParams: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'none' },
          testScript: 'const p = this.constructor.constructor("return process")(); expect(p).toBeTruthy();'
        },
        {
          id: 'hang',
          name: 'Infinite Loop',
          method: 'GET',
          url: `${mockBase}/users/42`,
          queryParams: [],
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'none' },
          testScript: 'while (true) {}'
        }
      ]
    })

    const elapsed = Date.now() - start
    expect(elapsed).toBeLessThan(6500)
    expect(report.results[0]?.scriptStatus).toBe('script_error')
    expect(report.results[1]?.scriptStatus).toBe('timed_out')
  }, 15_000)
})
