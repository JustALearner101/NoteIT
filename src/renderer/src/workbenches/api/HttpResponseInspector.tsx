import React, { useMemo, useState } from 'react'
import { FileText, Pin, Save } from 'lucide-react'
import { evaluateSafeJsonPath } from '@shared/api-workbench/safe-jsonpath'
import type { ApiHttpResponse } from '@shared/api-workbench/types'

export interface HttpResponseInspectorProps {
  response: ApiHttpResponse | null
  error: string | null
  onSaveArtifact: (response: ApiHttpResponse) => Promise<void>
  onEmbedInNote: (response: ApiHttpResponse) => Promise<void>
}

type InspectorTab = 'json' | 'raw' | 'headers' | 'diff'

export const HttpResponseInspector: React.FC<HttpResponseInspectorProps> = ({
  response,
  error,
  onSaveArtifact,
  onEmbedInNote
}) => {
  const [tab, setTab] = useState<InspectorTab>('json')
  const [jsonPath, setJsonPath] = useState('$')
  const [baselineText, setBaselineText] = useState<string | null>(null)
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  const parsedJson = useMemo(() => {
    if (!response) return null
    try {
      return JSON.parse(response.previewText) as unknown
    } catch {
      return null
    }
  }, [response])

  const jsonPathResult = useMemo(() => {
    if (parsedJson === null) return null
    if (!jsonPath.trim() || jsonPath.trim() === '$') {
      return { ok: true as const, matches: [parsedJson] }
    }
    return evaluateSafeJsonPath(parsedJson, jsonPath)
  }, [parsedJson, jsonPath])

  if (error) {
    return <div className="p-4 text-[12px] font-mono text-red-500 break-words">{error}</div>
  }

  if (!response) {
    return (
      <div className="h-full flex items-center justify-center p-4 text-[12px] text-ink-secondary">
        Click Send to inspect HTTP status, latency, headers, cookies, and JSONPath output.
      </div>
    )
  }

  const sizeKb = (response.byteLength / 1024).toFixed(1)

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-recessed">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-3 font-mono text-[11.5px] tabular-nums">
          <span
            className={`px-2 py-0.5 rounded font-semibold ${
              response.status >= 200 && response.status < 300
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {response.status} {response.statusText}
          </span>
          <span className="text-ink-secondary">{response.timing.totalMs} ms</span>
          <span className="text-ink-secondary">{sizeKb} KB</span>
          {response.truncatedForInlinePreview && (
            <span className="text-amber-600 dark:text-amber-400">Preview truncated (&gt;5 MB)</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBaselineText(response.previewText)}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary"
          >
            <Pin className="w-3 h-3" />
            Pin Snapshot
          </button>
          <button
            type="button"
            onClick={async () => {
              await onSaveArtifact(response)
              setStatusNotice('Saved response artifact.')
            }}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary"
          >
            <Save className="w-3 h-3" />
            Save Artifact
          </button>
          <button
            type="button"
            onClick={async () => {
              await onEmbedInNote(response)
              setStatusNotice('Embedded response in active Note.')
            }}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-primary hover:bg-surface-hover"
          >
            <FileText className="w-3 h-3 text-ink-secondary" />
            Embed in Note
          </button>
        </div>
      </div>

      {statusNotice && (
        <div className="px-3 py-1 text-[11.5px] text-emerald-600 dark:text-emerald-400 border-b border-border-subtle">
          {statusNotice}
        </div>
      )}

      <div className="flex items-center gap-1 px-3 py-1 border-b border-border-subtle bg-surface-elevated/60">
        {(
          [
            { id: 'json', label: 'JSON & JSONPath' },
            { id: 'raw', label: 'Raw' },
            { id: 'headers', label: `Headers (${Object.keys(response.headers).length})` },
            { id: 'diff', label: 'Compare Snapshot' }
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`h-6 px-2.5 rounded-[4px] text-[11.5px] ${
              tab === t.id
                ? 'bg-surface-recessed text-ink-primary font-medium border border-border-hairline'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="HTTP response inspector"
        className="flex-1 min-h-0 overflow-y-auto p-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {tab === 'json' && (
          <div className="space-y-2">
            <input
              type="text"
              aria-label="JSONPath filter expression"
              value={jsonPath}
              onChange={(e) => setJsonPath(e.target.value)}
              placeholder="$.items[*].id"
              className="w-full h-7 px-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary"
            />
            {parsedJson === null ? (
              <pre className="font-mono text-[12px] text-ink-primary whitespace-pre-wrap">
                {response.previewText}
              </pre>
            ) : jsonPathResult && jsonPathResult.ok ? (
              <pre className="font-mono text-[12px] text-ink-primary whitespace-pre-wrap">
                {JSON.stringify(
                  jsonPath.trim() === '$' ? parsedJson : jsonPathResult.matches,
                  null,
                  2
                )}
              </pre>
            ) : (
              <div className="text-[12px] text-red-500 font-mono">
                {jsonPathResult && !jsonPathResult.ok ? jsonPathResult.error : 'Invalid JSONPath'}
              </div>
            )}
          </div>
        )}

        {tab === 'raw' && (
          <pre className="font-mono text-[12px] text-ink-primary whitespace-pre-wrap break-all">
            {response.previewText}
          </pre>
        )}

        {tab === 'headers' && (
          <div className="space-y-3">
            <table className="w-full text-left border-collapse font-mono text-[11.5px]">
              <tbody>
                {Object.entries(response.headers).map(([k, v]) => (
                  <tr key={k} className="border-b border-border-subtle">
                    <td className="py-1 pr-3 font-medium text-ink-secondary">{k}</td>
                    <td className="py-1 text-ink-primary break-all">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {response.cookies.length > 0 && (
              <div>
                <div className="text-[11px] font-medium uppercase text-ink-secondary mb-1">
                  Cookies
                </div>
                {response.cookies.map((c, i) => (
                  <div key={i} className="font-mono text-[11.5px] text-ink-primary">
                    {c}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'diff' && (
          <div className="grid grid-cols-2 gap-3 font-mono text-[11.5px]">
            <div>
              <div className="text-ink-secondary mb-1">Pinned Snapshot</div>
              <pre className="p-2 rounded border border-border-subtle bg-surface-elevated whitespace-pre-wrap">
                {baselineText ?? 'Click "Pin Snapshot" to capture baseline.'}
              </pre>
            </div>
            <div>
              <div className="text-ink-secondary mb-1">Current Response</div>
              <pre className="p-2 rounded border border-border-subtle bg-surface-elevated whitespace-pre-wrap">
                {response.previewText}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
