import React, { useEffect, useState } from 'react'
import { Plug, Send, Square } from 'lucide-react'

export const RealtimeWsSsePane: React.FC = () => {
  const [mode, setMode] = useState<'ws' | 'sse'>('ws')
  const [url, setUrl] = useState('ws://127.0.0.1:8080')
  const [connected, setConnected] = useState(false)
  const [outbound, setOutbound] = useState('{"type":"ping"}')
  const [frames, setFrames] = useState<Array<{ direction: string; timestamp: number; payload: string }>>([])
  const sessionId = 'rt-default-1'

  useEffect(() => {
    const unsub = window.noteitAPI.apiWorkbench.onRealtimeFrame((frame) => {
      if (frame.sessionId !== sessionId) return
      setFrames((prev) => [...prev.slice(-200), frame])
    })
    return () => unsub()
  }, [])

  const handleConnect = async (): Promise<void> => {
    if (mode === 'ws') {
      await window.noteitAPI.apiWorkbench.openWebSocket({ sessionId, url })
    } else {
      await window.noteitAPI.apiWorkbench.startSseStream({ sessionId, url })
    }
    setConnected(true)
  }

  const handleDisconnect = async (): Promise<void> => {
    if (mode === 'ws') {
      await window.noteitAPI.apiWorkbench.closeWebSocket(sessionId)
    } else {
      await window.noteitAPI.apiWorkbench.stopSseStream(sessionId)
    }
    setConnected(false)
  }

  const handleSendFrame = async (): Promise<void> => {
    if (!outbound.trim()) return
    await window.noteitAPI.apiWorkbench.sendWebSocketFrame(sessionId, outbound)
    setFrames((prev) => [
      ...prev.slice(-200),
      { direction: 'out', timestamp: Date.now(), payload: outbound }
    ])
  }

  return (
    <div className="flex flex-col h-full min-h-0 p-3 space-y-2.5 overflow-hidden">
      <div className="flex items-center gap-2">
        <select
          aria-label="Realtime protocol"
          value={mode}
          onChange={(e) => setMode(e.target.value as 'ws' | 'sse')}
          className="h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
        >
          <option value="ws">WebSocket</option>
          <option value="sse">Server-Sent Events (SSE)</option>
        </select>

        <input
          type="text"
          aria-label="Realtime endpoint URL"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
        />

        {connected ? (
          <button
            type="button"
            onClick={() => void handleDisconnect()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[5px] border border-red-500/40 bg-red-500/10 text-red-500 text-[12px] font-medium"
          >
            <Square className="w-3.5 h-3.5" />
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleConnect()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90"
          >
            <Plug className="w-3.5 h-3.5" />
            Connect
          </button>
        )}
      </div>

      {mode === 'ws' && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="WebSocket message frame"
            value={outbound}
            onChange={(e) => setOutbound(e.target.value)}
            className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary"
          />
          <button
            type="button"
            disabled={!connected}
            onClick={() => void handleSendFrame()}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5 text-ink-secondary" />
            Send Frame
          </button>
        </div>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-label="Realtime frame transcript"
        className="flex-1 min-h-0 overflow-y-auto p-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[11.5px] space-y-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
      >
        {frames.length === 0 ? (
          <div className="text-ink-secondary">No frames captured yet.</div>
        ) : (
          frames.map((f, i) => (
            <div key={i} className="flex items-start gap-2 border-b border-border-subtle/50 pb-1">
              <span className="uppercase text-[10px] font-semibold px-1 rounded bg-surface-hover text-ink-primary">
                {f.direction}
              </span>
              <span className="text-ink-primary break-all">{f.payload}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
