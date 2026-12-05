import React, { useState } from 'react'
import { Plus, Send, Square, Trash2 } from 'lucide-react'
import type {
  ApiAuthConfig,
  ApiKeyValuePair,
  ApiRequestSpec,
  AuthMode,
  HttpMethod
} from '@shared/api-workbench/types'

export interface HttpRequestComposerProps {
  request: ApiRequestSpec
  sending: boolean
  onChange: (next: ApiRequestSpec) => void
  onSend: () => void
  onCancel: () => void
}

type ComposerTab = 'params' | 'headers' | 'auth' | 'body' | 'settings'

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

const KvTable: React.FC<{
  rows: ApiKeyValuePair[]
  onChange: (rows: ApiKeyValuePair[]) => void
  keyPlaceholder: string
}> = ({ rows, onChange, keyPlaceholder }) => (
  <div className="space-y-1.5">
    {rows.map((row, idx) => (
      <div key={idx} className="grid grid-cols-[auto_1fr_1fr_auto] gap-1.5 items-center">
        <input
          type="checkbox"
          aria-label={`Enable ${row.key || keyPlaceholder}`}
          checked={row.enabled}
          onChange={(e) =>
            onChange(rows.map((r, i) => (i === idx ? { ...r, enabled: e.target.checked } : r)))
          }
        />
        <input
          type="text"
          value={row.key}
          onChange={(e) =>
            onChange(rows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
          }
          placeholder={keyPlaceholder}
          className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
        />
        <input
          type="text"
          value={row.value}
          onChange={(e) =>
            onChange(rows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
          }
          placeholder="Value"
          className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
        />
        <button
          type="button"
          aria-label="Remove row"
          onClick={() => onChange(rows.filter((_, i) => i !== idx))}
          className="p-1 text-ink-secondary hover:text-red-500"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    ))}
    <button
      type="button"
      onClick={() => onChange([...rows, { key: '', value: '', enabled: true }])}
      className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary"
    >
      <Plus className="w-3 h-3" />
      Add Row
    </button>
  </div>
)

export const HttpRequestComposer: React.FC<HttpRequestComposerProps> = ({
  request,
  sending,
  onChange,
  onSend,
  onCancel
}) => {
  const [tab, setTab] = useState<ComposerTab>('params')

  const updateAuth = (patch: Partial<ApiAuthConfig>): void => {
    onChange({ ...request, auth: { ...request.auth, ...patch } })
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-recessed">
      {/* URL Bar */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border-subtle bg-surface-elevated">
        <select
          aria-label="HTTP Method"
          value={request.method}
          onChange={(e) => onChange({ ...request, method: e.target.value as HttpMethod })}
          className="h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] font-semibold text-ink-primary"
        >
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <input
          type="text"
          aria-label="Request URL"
          value={request.url}
          onChange={(e) => onChange({ ...request, url: e.target.value })}
          placeholder="https://api.example.com/v1/resource"
          className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12.5px] text-ink-primary"
        />

        {sending ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[5px] border border-red-500/40 bg-red-500/10 text-red-500 text-[12px] font-medium"
          >
            <Square className="w-3.5 h-3.5" />
            Cancel
          </button>
        ) : (
          <button
            type="button"
            disabled={!request.url.trim()}
            onClick={onSend}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        )}
      </div>

      {/* Composer Sub-Tabs */}
      <div className="flex items-center gap-1 px-3 py-1 border-b border-border-subtle bg-surface-elevated/60">
        {(
          [
            { id: 'params', label: `Params (${request.queryParams.length})` },
            { id: 'headers', label: `Headers (${request.headers.length})` },
            { id: 'auth', label: 'Auth' },
            { id: 'body', label: 'Body' },
            { id: 'settings', label: 'Settings' }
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
        aria-label="HTTP request configuration"
        className="flex-1 min-h-0 overflow-y-auto p-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {tab === 'params' && (
          <KvTable
            rows={request.queryParams}
            keyPlaceholder="Query key"
            onChange={(queryParams) => onChange({ ...request, queryParams })}
          />
        )}

        {tab === 'headers' && (
          <KvTable
            rows={request.headers}
            keyPlaceholder="Header name"
            onChange={(headers) => onChange({ ...request, headers })}
          />
        )}

        {tab === 'auth' && (
          <div className="space-y-3 max-w-md">
            <div>
              <label className="block text-[11px] font-medium text-ink-secondary mb-1">
                Auth Mode
              </label>
              <select
                aria-label="Auth mode"
                value={request.auth.mode}
                onChange={(e) => updateAuth({ mode: e.target.value as AuthMode })}
                className="w-full h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
              >
                <option value="inherit">Inherit from Collection</option>
                <option value="none">None</option>
                <option value="bearer">Bearer Token</option>
                <option value="basic">Basic Auth</option>
                <option value="apikey">API Key</option>
                <option value="jwt-hs256">JWT (HS256)</option>
              </select>
            </div>

            {request.auth.mode === 'bearer' && (
              <input
                type="password"
                aria-label="Bearer token"
                value={request.auth.token ?? ''}
                onChange={(e) => updateAuth({ token: e.target.value })}
                placeholder="Bearer token or {{API_TOKEN}}"
                className="w-full h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
              />
            )}

            {request.auth.mode === 'basic' && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="Basic auth username"
                  value={request.auth.username ?? ''}
                  onChange={(e) => updateAuth({ username: e.target.value })}
                  placeholder="Username"
                  className="h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
                />
                <input
                  type="password"
                  aria-label="Basic auth password"
                  value={request.auth.password ?? ''}
                  onChange={(e) => updateAuth({ password: e.target.value })}
                  placeholder="Password"
                  className="h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
                />
              </div>
            )}

            {request.auth.mode === 'apikey' && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={request.auth.apiKeyName ?? 'X-API-Key'}
                  onChange={(e) => updateAuth({ apiKeyName: e.target.value })}
                  placeholder="Key Name"
                  className="h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
                />
                <input
                  type="password"
                  value={request.auth.apiKeyValue ?? ''}
                  onChange={(e) => updateAuth({ apiKeyValue: e.target.value })}
                  placeholder="Value"
                  className="h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
                />
                <select
                  value={request.auth.apiKeyIn ?? 'header'}
                  onChange={(e) => updateAuth({ apiKeyIn: e.target.value as 'header' | 'query' })}
                  className="h-8 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
                >
                  <option value="header">Header</option>
                  <option value="query">Query</option>
                </select>
              </div>
            )}
          </div>
        )}

        {tab === 'body' && (
          <div className="space-y-2 h-full flex flex-col">
            <select
              aria-label="Body mode"
              value={request.body.mode}
              onChange={(e) =>
                onChange({
                  ...request,
                  body: {
                    ...request.body,
                    mode: e.target.value as ApiRequestSpec['body']['mode']
                  }
                })
              }
              className="w-44 h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
            >
              <option value="none">None</option>
              <option value="json">JSON</option>
              <option value="graphql">GraphQL</option>
              <option value="raw">Raw Text / XML</option>
              <option value="urlencoded">Form URL-Encoded</option>
              <option value="formdata">Multipart Form-Data</option>
            </select>

            {(request.body.mode === 'json' ||
              request.body.mode === 'raw' ||
              request.body.mode === 'graphql') && (
              <textarea
                aria-label="Request body editor"
                rows={6}
                value={request.body.raw ?? ''}
                onChange={(e) =>
                  onChange({ ...request, body: { ...request.body, raw: e.target.value } })
                }
                placeholder='{"key": "value"}'
                className="w-full flex-1 p-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary resize-none"
              />
            )}

            {(request.body.mode === 'urlencoded' || request.body.mode === 'formdata') && (
              <KvTable
                rows={request.body.formFields ?? []}
                keyPlaceholder="Field name"
                onChange={(formFields) =>
                  onChange({ ...request, body: { ...request.body, formFields } })
                }
              />
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-2.5 max-w-sm text-[12px]">
            <div>
              <label className="block text-[11px] text-ink-secondary mb-1">Timeout (ms)</label>
              <input
                type="number"
                value={request.settings?.timeoutMs ?? 30000}
                onChange={(e) =>
                  onChange({
                    ...request,
                    settings: { ...request.settings, timeoutMs: Number(e.target.value) || 30000 }
                  })
                }
                className="w-36 h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-ink-primary"
              />
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-ink-primary">
              <input
                type="checkbox"
                checked={request.settings?.followRedirects ?? true}
                onChange={(e) =>
                  onChange({
                    ...request,
                    settings: { ...request.settings, followRedirects: e.target.checked }
                  })
                }
              />
              Follow HTTP Redirects
            </label>
          </div>
        )}
      </div>
    </div>
  )
}
