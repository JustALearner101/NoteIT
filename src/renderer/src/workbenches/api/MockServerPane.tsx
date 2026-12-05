import React, { useEffect, useState } from 'react'
import { Play, Plus, Server, Square, Trash2 } from 'lucide-react'
import type { MockRouteDefinition } from '@shared/api-workbench/openapi-studio'
import type { HttpMethod } from '@shared/api-workbench/types'

export interface MockServerPaneProps {
  routes: MockRouteDefinition[]
  onChangeRoutes: (routes: MockRouteDefinition[]) => void
  onMockBaseUrlChanged: (baseUrl: string | null) => void
}

export const MockServerPane: React.FC<MockServerPaneProps> = ({
  routes,
  onChangeRoutes,
  onMockBaseUrlChanged
}) => {
  const [runningInfo, setRunningInfo] = useState<{ host: string; port: number } | null>(null)
  const [logs, setLogs] = useState<Array<{ method: string; path: string; statusCode: number }>>([])
  const serverId = 'wb-api-mock-1'

  useEffect(() => {
    const unsub = window.noteitAPI.apiWorkbench.onMockRequestLogged((entry) => {
      if (entry.serverId !== serverId) return
      setLogs((prev) => [entry, ...prev.slice(0, 50)])
    })
    return () => unsub()
  }, [])

  const handleStart = async (): Promise<void> => {
    const started = await window.noteitAPI.apiWorkbench.startMockServer({
      serverId,
      port: 0,
      routes
    })
    setRunningInfo({ host: started.host, port: started.port })
    onMockBaseUrlChanged(`http://${started.host}:${started.port}`)
  }

  const handleStop = async (): Promise<void> => {
    await window.noteitAPI.apiWorkbench.stopMockServer(serverId)
    setRunningInfo(null)
    onMockBaseUrlChanged(null)
  }

  return (
    <div className="flex flex-col h-full min-h-0 p-3 space-y-3 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-ink-secondary" />
          <span className="text-[13px] font-medium text-ink-primary">
            Loopback Mock Server (127.0.0.1)
          </span>
          {runningInfo ? (
            <span className="px-2 py-0.5 rounded border border-border-hairline bg-surface-elevated font-mono text-[11.5px] text-ink-primary">
              Running on http://{runningInfo.host}:{runningInfo.port}
            </span>
          ) : (
            <span className="text-[11.5px] text-ink-secondary">Stopped</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onChangeRoutes([
                ...routes,
                {
                  id: `mock-${Date.now().toString(36)}`,
                  method: 'GET',
                  path: '/health',
                  statusCode: 200,
                  headers: { 'Content-Type': 'application/json' },
                  bodyTemplate: '{"status":"ok"}'
                }
              ])
            }
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover"
          >
            <Plus className="w-3.5 h-3.5 text-ink-secondary" />
            Add Route
          </button>

          {runningInfo ? (
            <button
              type="button"
              onClick={() => void handleStop()}
              className="inline-flex items-center gap-1.5 h-7 px-3 rounded-[5px] border text-[12px] font-medium hover:opacity-90"
              style={{
                backgroundColor: 'var(--pill-red-bg)',
                color: 'var(--pill-red-text)',
                borderColor: 'var(--pill-red-border)'
              }}
            >
              <Square className="w-3 h-3" />
              Stop Mock Server
            </button>
          ) : (
            <button
              type="button"
              disabled={routes.length === 0}
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-1.5 h-7 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
            >
              <Play className="w-3 h-3" />
              Start Mock Server
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3 overflow-hidden">
        <div
          tabIndex={0}
          role="region"
          aria-label="Mock server routes"
          className="min-h-0 overflow-y-auto space-y-2 p-2 rounded-[5px] border border-border-subtle bg-surface-elevated focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          {routes.map((r, idx) => (
            <div key={r.id} className="p-2 rounded border border-border-subtle bg-surface-recessed space-y-1.5">
              <div className="flex items-center gap-1.5">
                <select
                  value={r.method}
                  onChange={(e) =>
                    onChangeRoutes(
                      routes.map((item, i) =>
                        i === idx ? { ...item, method: e.target.value as HttpMethod } : item
                      )
                    )
                  }
                  className="h-7 px-1.5 rounded border border-border-hairline bg-surface-recessed font-mono text-[11.5px]"
                >
                  {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as HttpMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={r.path}
                  onChange={(e) =>
                    onChangeRoutes(
                      routes.map((item, i) => (i === idx ? { ...item, path: e.target.value } : item))
                    )
                  }
                  className="flex-1 h-7 px-2 rounded border border-border-hairline bg-surface-recessed font-mono text-[11.5px]"
                />
                <input
                  type="number"
                  value={r.statusCode}
                  onChange={(e) =>
                    onChangeRoutes(
                      routes.map((item, i) =>
                        i === idx ? { ...item, statusCode: Number(e.target.value) || 200 } : item
                      )
                    )
                  }
                  className="w-16 h-7 px-1.5 rounded border border-border-hairline bg-surface-recessed font-mono text-[11.5px]"
                />
                <button
                  type="button"
                  aria-label="Delete mock route"
                  onClick={() => onChangeRoutes(routes.filter((_, i) => i !== idx))}
                  className="p-1 text-ink-secondary hover:text-red-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={6}
                value={r.bodyTemplate}
                onChange={(e) =>
                  onChangeRoutes(
                    routes.map((item, i) =>
                      i === idx ? { ...item, bodyTemplate: e.target.value } : item
                    )
                  )
                }
                className="w-full min-h-[120px] p-2 rounded border border-border-hairline bg-surface-recessed font-mono text-[11.5px] text-ink-primary"
              />
            </div>
          ))}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Mock server request log"
          className="min-h-0 overflow-y-auto p-2 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] space-y-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          <div className="text-[11px] font-sans font-medium uppercase tracking-wider text-ink-secondary mb-1">
            Live Request Log ({logs.length})
          </div>
          {logs.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="font-semibold text-ink-primary">{l.statusCode}</span>
              <span className="text-ink-secondary">{l.method}</span>
              <span className="text-ink-primary">{l.path}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
