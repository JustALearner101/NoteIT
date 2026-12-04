import { randomUUID } from 'node:crypto'
import http from 'node:http'
import { request as undiciRequest } from 'undici'
import WebSocket from 'ws'
import type { MockRouteDefinition } from '../../../shared/api-workbench/openapi-studio'

export interface MockRequestLogEntry {
  id: string
  timestamp: number
  method: string
  path: string
  statusCode: number
}

export interface RealtimeFrameEvent {
  sessionId: string
  direction: 'in' | 'out' | 'system'
  timestamp: number
  payload: string
}

const mockServers = new Map<string, { server: http.Server; host: '127.0.0.1'; port: number }>()
const wsSessions = new Map<string, WebSocket>()
const sseControllers = new Map<string, AbortController>()

function matchRoutePath(
  pattern: string,
  actualPath: string
): { matched: boolean; params: Record<string, string> } {
  const patParts = pattern.replace(/\/+$/, '').split('/').filter(Boolean)
  const actParts = actualPath.replace(/\/+$/, '').split('/').filter(Boolean)
  if (patParts.length !== actParts.length) {
    return { matched: false, params: {} }
  }
  const params: Record<string, string> = {}
  for (let i = 0; i < patParts.length; i++) {
    const p = patParts[i]!
    const a = actParts[i]!
    if (p.startsWith(':')) {
      params[p.slice(1)] = decodeURIComponent(a)
    } else if (p !== a) {
      return { matched: false, params: {} }
    }
  }
  return { matched: true, params }
}

function interpolateMockTemplate(template: string, params: Record<string, string>): string {
  return template
    .replace(/\{\{\s*\$uuid\s*\}\}/g, () => randomUUID())
    .replace(/\{\{\s*\$isoTimestamp\s*\}\}/g, () => new Date().toISOString())
    .replace(/\{\{\s*req\.params\.([A-Za-z0-9_]+)\s*\}\}/g, (_, k: string) => params[k] ?? '')
}

export async function startLoopbackMockServer(config: {
  serverId: string
  port?: number
  routes: MockRouteDefinition[]
  onRequestLogged?: (entry: MockRequestLogEntry) => void
}): Promise<{ serverId: string; host: '127.0.0.1'; port: number }> {
  await stopLoopbackMockServer(config.serverId)

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
    const reqMethod = (req.method || 'GET').toUpperCase()

    let matchedRoute: MockRouteDefinition | undefined
    let matchedParams: Record<string, string> = {}

    for (const route of config.routes) {
      if (route.method.toUpperCase() !== reqMethod) continue
      const m = matchRoutePath(route.path, urlObj.pathname)
      if (m.matched) {
        matchedRoute = route
        matchedParams = m.params
        break
      }
    }

    const finalize = (): void => {
      const statusCode = matchedRoute ? matchedRoute.statusCode : 404
      config.onRequestLogged?.({
        id: randomUUID(),
        timestamp: Date.now(),
        method: reqMethod,
        path: urlObj.pathname,
        statusCode
      })

      if (!matchedRoute) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: `No mock route matched ${reqMethod} ${urlObj.pathname}` }))
        return
      }

      const body = interpolateMockTemplate(matchedRoute.bodyTemplate, matchedParams)
      res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        ...matchedRoute.headers
      })
      res.end(body)
    }

    const delay = matchedRoute?.latencyMs ?? 0
    if (delay > 0) {
      setTimeout(finalize, delay)
    } else {
      finalize()
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(config.port ?? 0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve()
    })
  })

  const actualPort = (server.address() as { port: number }).port
  mockServers.set(config.serverId, { server, host: '127.0.0.1', port: actualPort })
  return { serverId: config.serverId, host: '127.0.0.1', port: actualPort }
}

export async function stopLoopbackMockServer(serverId: string): Promise<void> {
  const entry = mockServers.get(serverId)
  if (!entry) return
  mockServers.delete(serverId)
  entry.server.closeAllConnections?.()
  await new Promise<void>((resolve) => entry.server.close(() => resolve()))
}

export function listRunningMockServers(): Array<{ serverId: string; host: '127.0.0.1'; port: number }> {
  return Array.from(mockServers.entries()).map(([serverId, info]) => ({
    serverId,
    host: info.host,
    port: info.port
  }))
}

export async function openWebSocketSession(input: {
  sessionId: string
  url: string
  headers?: Record<string, string>
  onFrame: (frame: RealtimeFrameEvent) => void
}): Promise<{ ok: boolean }> {
  await closeWebSocketSession(input.sessionId)
  const ws = new WebSocket(input.url, { headers: input.headers })
  wsSessions.set(input.sessionId, ws)

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => {
      input.onFrame({
        sessionId: input.sessionId,
        direction: 'system',
        timestamp: Date.now(),
        payload: `Connected to ${input.url}`
      })
      resolve()
    })
    ws.once('error', (err) => {
      reject(err)
    })
  })

  ws.on('message', (data) => {
    input.onFrame({
      sessionId: input.sessionId,
      direction: 'in',
      timestamp: Date.now(),
      payload: data.toString()
    })
  })

  ws.on('close', () => {
    wsSessions.delete(input.sessionId)
    input.onFrame({
      sessionId: input.sessionId,
      direction: 'system',
      timestamp: Date.now(),
      payload: 'WebSocket closed'
    })
  })

  return { ok: true }
}

export function sendWebSocketFrame(sessionId: string, payload: string): { ok: boolean } {
  const ws = wsSessions.get(sessionId)
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return { ok: false }
  }
  ws.send(payload)
  return { ok: true }
}

export async function closeWebSocketSession(sessionId: string): Promise<void> {
  const ws = wsSessions.get(sessionId)
  if (!ws) return
  wsSessions.delete(sessionId)
  ws.close()
}

export async function startSseStream(input: {
  sessionId: string
  url: string
  headers?: Record<string, string>
  onFrame: (frame: RealtimeFrameEvent) => void
}): Promise<void> {
  stopSseStream(input.sessionId)
  const controller = new AbortController()
  sseControllers.set(input.sessionId, controller)

  const res = await undiciRequest(input.url, {
    method: 'GET',
    headers: { Accept: 'text/event-stream', ...(input.headers ?? {}) },
    signal: controller.signal
  })

  void (async () => {
    try {
      for await (const chunk of res.body) {
        input.onFrame({
          sessionId: input.sessionId,
          direction: 'in',
          timestamp: Date.now(),
          payload: Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
        })
      }
    } catch {
      // Aborted or ended
    } finally {
      sseControllers.delete(input.sessionId)
    }
  })()
}

export function stopSseStream(sessionId: string): void {
  const c = sseControllers.get(sessionId)
  if (!c) return
  sseControllers.delete(sessionId)
  c.abort()
}

export async function disposeAllApiSessions(): Promise<void> {
  for (const id of Array.from(sseControllers.keys())) {
    stopSseStream(id)
  }
  for (const id of Array.from(wsSessions.keys())) {
    await closeWebSocketSession(id)
  }
  for (const id of Array.from(mockServers.keys())) {
    await stopLoopbackMockServer(id)
  }
}
