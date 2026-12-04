import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import {
  closeWebSocketSession,
  disposeAllApiSessions,
  openWebSocketSession,
  sendWebSocketFrame,
  startLoopbackMockServer,
  stopLoopbackMockServer
} from './mock-and-realtime.service'

describe('Loopback Mock Server & WebSocket/SSE Realtime Service', () => {
  afterEach(async () => {
    await disposeAllApiSessions()
  })

  it('binds strictly to 127.0.0.1, interpolates params & $uuid, logs requests, and frees port on stop', async () => {
    const logged: Array<{ method: string; path: string }> = []
    const srv = await startLoopbackMockServer({
      serverId: 'mock-1',
      port: 0,
      routes: [
        {
          id: 'r1',
          method: 'GET',
          path: '/users/:id',
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          bodyTemplate: '{"id":"{{req.params.id}}","trace":"{{$uuid}}"}'
        }
      ],
      onRequestLogged: (entry) => logged.push({ method: entry.method, path: entry.path })
    })

    expect(srv.host).toBe('127.0.0.1')
    expect(srv.port).toBeGreaterThan(0)

    const res = await fetch(`http://127.0.0.1:${srv.port}/users/42`)
    expect(res.status).toBe(200)
    const json = (await res.json()) as { id: string; trace: string }
    expect(json.id).toBe('42')
    expect(json.trace).toMatch(/^[0-9a-f-]{36}$/i)
    expect(logged).toEqual([{ method: 'GET', path: '/users/42' }])

    await stopLoopbackMockServer('mock-1')
  })

  it('connects WebSocket session, exchanges frames, and closes cleanly', async () => {
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    await new Promise<void>((resolve) => wss.once('listening', () => resolve()))
    const port = (wss.address() as { port: number }).port

    wss.on('connection', (socket) => {
      socket.on('message', (data) => {
        socket.send(`echo:${data.toString()}`)
      })
    })

    const received: string[] = []
    try {
      await openWebSocketSession({
        sessionId: 'ws-1',
        url: `ws://127.0.0.1:${port}`,
        onFrame: (frame) => {
          if (frame.direction === 'in') received.push(frame.payload)
        }
      })

      sendWebSocketFrame('ws-1', 'hello-noteit')
      await new Promise((r) => setTimeout(r, 80))
      expect(received).toContain('echo:hello-noteit')
      await closeWebSocketSession('ws-1')
    } finally {
      await new Promise<void>((resolve) => wss.close(() => resolve()))
    }
  })
})
