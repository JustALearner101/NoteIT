import { randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { interpolateTemplate } from '../../../shared/api-workbench/env-and-auth'
import { evaluateSafeJsonPath } from '../../../shared/api-workbench/safe-jsonpath'
import type {
  ApiEnvironment,
  ApiHttpResponse,
  ApiRequestSpec
} from '../../../shared/api-workbench/types'
import { getProject } from '../../db/repository/workbench.repository'
import { saveArtifact } from '../artifact.service'
import { sendApiHttpRequest } from './api-http.service'
import { TEST_SCRIPT_WORKER_SOURCE } from './test-script.worker'

export type DeclarativeAssertion =
  | { id: string; kind: 'status'; expected: number }
  | { id: string; kind: 'latencyMs'; maxMs: number }
  | { id: string; kind: 'header'; name: string; expected: string }
  | { id: string; kind: 'jsonPath'; path: string; expected: unknown }
  | { id: string; kind: 'jsonSchema'; schema: Record<string, unknown> }

export interface AssertionOutcome {
  id: string
  kind: DeclarativeAssertion['kind']
  passed: boolean
  message?: string
}

export interface ApiRequestTestOutcome {
  requestId: string
  requestName: string
  status: number
  durationMs: number
  assertions: AssertionOutcome[]
  scriptStatus?: 'passed' | 'script_error' | 'timed_out' | 'blocked'
  scriptBlockedReason?: 'untrusted_project'
  scriptError?: string
  passed: boolean
}

export interface ApiCollectionTestReport {
  reportId: string
  projectId: string | null
  startedAt: number
  finishedAt: number
  totalRequests: number
  passedRequests: number
  failedRequests: number
  results: ApiRequestTestOutcome[]
  artifactId: string
}

const ajv = new Ajv({ allErrors: true })
addFormats(ajv)

function evaluateAssertions(
  assertions: DeclarativeAssertion[],
  res: ApiHttpResponse
): AssertionOutcome[] {
  let parsedBody: unknown = undefined
  try {
    parsedBody = JSON.parse(res.previewText)
  } catch {
    parsedBody = undefined
  }

  return assertions.map((a) => {
    if (a.kind === 'status') {
      const passed = res.status === a.expected
      return {
        id: a.id,
        kind: a.kind,
        passed,
        message: passed ? undefined : `Expected status ${a.expected}, got ${res.status}`
      }
    }

    if (a.kind === 'latencyMs') {
      const passed = res.timing.totalMs <= a.maxMs
      return {
        id: a.id,
        kind: a.kind,
        passed,
        message: passed ? undefined : `Latency ${res.timing.totalMs}ms exceeded ${a.maxMs}ms`
      }
    }

    if (a.kind === 'header') {
      const key = Object.keys(res.headers).find((k) => k.toLowerCase() === a.name.toLowerCase())
      const actual = key ? res.headers[key] : undefined
      const passed = actual === a.expected
      return {
        id: a.id,
        kind: a.kind,
        passed,
        message: passed ? undefined : `Header ${a.name}: expected '${a.expected}', got '${actual ?? ''}'`
      }
    }

    if (a.kind === 'jsonPath') {
      if (parsedBody === undefined) {
        return { id: a.id, kind: a.kind, passed: false, message: 'Response is not valid JSON' }
      }
      const jp = evaluateSafeJsonPath(parsedBody, a.path)
      if (!jp.ok) {
        return { id: a.id, kind: a.kind, passed: false, message: jp.error }
      }
      const first = jp.matches[0]
      const passed = JSON.stringify(first) === JSON.stringify(a.expected)
      return {
        id: a.id,
        kind: a.kind,
        passed,
        message: passed
          ? undefined
          : `JSONPath ${a.path}: expected ${JSON.stringify(a.expected)}, got ${JSON.stringify(first)}`
      }
    }

    if (a.kind === 'jsonSchema') {
      if (parsedBody === undefined) {
        return { id: a.id, kind: a.kind, passed: false, message: 'Response is not valid JSON' }
      }
      try {
        const validate = ajv.compile(a.schema)
        const passed = Boolean(validate(parsedBody))
        return {
          id: a.id,
          kind: a.kind,
          passed,
          message: passed ? undefined : ajv.errorsText(validate.errors)
        }
      } catch (err) {
        return {
          id: a.id,
          kind: a.kind,
          passed: false,
          message: err instanceof Error ? err.message : String(err)
        }
      }
    }

    return { id: 'unknown', kind: 'status', passed: false, message: 'Unknown assertion' }
  })
}

async function runSandboxedScript(input: {
  script: string
  req: { method: string; url: string }
  res: { status: number; json: unknown; text: string; headers: Record<string, string> }
  env: Record<string, string>
}): Promise<{
  status: 'passed' | 'script_error' | 'timed_out'
  envUpdates: Record<string, string>
  error?: string
}> {
  return new Promise((resolve) => {
    let settled = false
    const worker = new Worker(TEST_SCRIPT_WORKER_SOURCE, {
      eval: true,
      workerData: input,
      resourceLimits: { maxOldGenerationSizeMb: 64 }
    })

    const killer = setTimeout(() => {
      if (settled) return
      settled = true
      void worker.terminate()
      resolve({ status: 'timed_out', envUpdates: {}, error: 'Script exceeded 3000ms timeout' })
    }, 3200)

    worker.on(
      'message',
      (msg: { status: 'passed' | 'script_error'; envUpdates?: Record<string, string>; error?: string }) => {
        if (settled) return
        settled = true
        clearTimeout(killer)
        void worker.terminate()
        resolve({
          status: msg.status,
          envUpdates: msg.envUpdates ?? {},
          error: msg.error
        })
      }
    )

    worker.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(killer)
      resolve({ status: 'script_error', envUpdates: {}, error: err.message })
    })
  })
}

export async function runApiTestCollection(input: {
  projectId: string | null
  requests: ApiRequestSpec[]
  environment?: ApiEnvironment
  assertionsByRequestId?: Record<string, DeclarativeAssertion[]>
  executionMode: 'sequential' | 'parallel'
  maxConcurrency?: number
}): Promise<ApiCollectionTestReport> {
  const startedAt = Date.now()
  const reportId = `apirep-${randomUUID().slice(0, 10)}`
  const project = input.projectId ? getProject(input.projectId) : null
  const isTrusted = Boolean(project?.isTrusted)

  const runtimeEnv = new Map<string, string>()
  for (const v of input.environment?.variables ?? []) {
    if (v.enabled && v.key && !v.isSecret) {
      runtimeEnv.set(v.key, v.value)
    }
  }

  const executeOne = async (reqSpec: ApiRequestSpec): Promise<ApiRequestTestOutcome> => {
    const resolvedReq: ApiRequestSpec = {
      ...reqSpec,
      url: interpolateTemplate(reqSpec.url, runtimeEnv).text,
      body: {
        ...reqSpec.body,
        raw: reqSpec.body.raw ? interpolateTemplate(reqSpec.body.raw, runtimeEnv).text : reqSpec.body.raw
      }
    }

    const res = await sendApiHttpRequest({
      projectId: input.projectId,
      request: resolvedReq,
      environmentId: input.environment?.id ?? null
    })

    const assertions = evaluateAssertions(
      input.assertionsByRequestId?.[reqSpec.id] ?? [],
      res
    )

    let scriptStatus: ApiRequestTestOutcome['scriptStatus']
    let scriptBlockedReason: ApiRequestTestOutcome['scriptBlockedReason']
    let scriptError: string | undefined

    if (reqSpec.testScript && reqSpec.testScript.trim().length > 0) {
      if (!isTrusted) {
        scriptStatus = 'blocked'
        scriptBlockedReason = 'untrusted_project'
      } else {
        let jsonBody: unknown = null
        try {
          jsonBody = JSON.parse(res.previewText)
        } catch {
          jsonBody = null
        }

        const envObj: Record<string, string> = {}
        for (const [k, v] of runtimeEnv.entries()) envObj[k] = v

        const scriptRes = await runSandboxedScript({
          script: reqSpec.testScript,
          req: { method: resolvedReq.method, url: resolvedReq.url },
          res: {
            status: res.status,
            json: jsonBody,
            text: res.previewText,
            headers: res.headers
          },
          env: envObj
        })

        scriptStatus = scriptRes.status
        scriptError = scriptRes.error
        for (const [k, v] of Object.entries(scriptRes.envUpdates)) {
          runtimeEnv.set(k, v)
        }
      }
    }

    const assertionsPassed = assertions.every((a) => a.passed)
    const scriptPassed = !scriptStatus || scriptStatus === 'passed' || scriptStatus === 'blocked'
    return {
      requestId: reqSpec.id,
      requestName: reqSpec.name,
      status: res.status,
      durationMs: res.timing.totalMs,
      assertions,
      scriptStatus,
      scriptBlockedReason,
      scriptError,
      passed: assertionsPassed && scriptPassed
    }
  }

  const results: ApiRequestTestOutcome[] = []
  if (input.executionMode === 'sequential') {
    for (const r of input.requests) {
      results.push(await executeOne(r))
    }
  } else {
    const batch = await Promise.all(input.requests.map((r) => executeOne(r)))
    results.push(...batch)
  }

  const passedRequests = results.filter((r) => r.passed).length
  const failedRequests = results.length - passedRequests
  const finishedAt = Date.now()

  const summaryPayload = {
    reportId,
    projectId: input.projectId,
    startedAt,
    finishedAt,
    totalRequests: results.length,
    passedRequests,
    failedRequests,
    results
  }

  const saved = saveArtifact({
    projectId: input.projectId,
    workbenchId: 'api.studio',
    type: 'api.test-report',
    name: `api-test-report-${reportId}.json`,
    description: `${passedRequests}/${results.length} API tests passed`,
    contentType: 'application/json',
    content: JSON.stringify(summaryPayload, null, 2)
  })

  return {
    ...summaryPayload,
    artifactId: saved.id
  }
}
