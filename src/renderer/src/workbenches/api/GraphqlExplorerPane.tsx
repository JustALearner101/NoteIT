import React, { useMemo, useState } from 'react'
import { Play, Wand2 } from 'lucide-react'
import { formatAndValidateGraphql } from '@shared/api-workbench/graphql-utils'
import type { ApiHttpResponse } from '@shared/api-workbench/types'

export interface GraphqlExplorerPaneProps {
  onSendGraphql: (url: string, query: string, variablesJson: string) => Promise<ApiHttpResponse>
}

export const GraphqlExplorerPane: React.FC<GraphqlExplorerPaneProps> = ({ onSendGraphql }) => {
  const [endpointUrl, setEndpointUrl] = useState('https://countries.trevorblades.com/graphql')
  const [query, setQuery] = useState('query Countries {\n  countries {\n    code\n    name\n  }\n}')
  const [variablesJson, setVariablesJson] = useState('{}')
  const [running, setRunning] = useState(false)
  const [resultText, setResultText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const syntax = useMemo(() => formatAndValidateGraphql(query), [query])

  const handleRun = async (): Promise<void> => {
    if (!endpointUrl.trim()) return
    setRunning(true)
    setError(null)
    try {
      const res = await onSendGraphql(endpointUrl.trim(), query, variablesJson)
      setResultText(res.previewText)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GraphQL request failed')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 p-3 space-y-2.5 overflow-hidden">
      <div className="flex items-center gap-2">
        <input
          type="text"
          aria-label="GraphQL endpoint URL"
          value={endpointUrl}
          onChange={(e) => setEndpointUrl(e.target.value)}
          className="flex-1 h-8 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
        />
        <button
          type="button"
          onClick={() => {
            if (syntax.ok) setQuery(syntax.formatted)
          }}
          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover"
        >
          <Wand2 className="w-3.5 h-3.5 text-ink-secondary" />
          Format
        </button>
        <button
          type="button"
          disabled={running || !syntax.ok}
          onClick={() => void handleRun()}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running…' : 'Execute Query'}
        </button>
      </div>

      {!syntax.ok && (
        <div className="text-[11.5px] font-mono text-red-500">
          Syntax error{syntax.line ? ` (line ${syntax.line})` : ''}: {syntax.error}
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3 overflow-hidden">
        <div className="flex flex-col min-h-0 gap-2">
          <textarea
            aria-label="GraphQL query editor"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1 p-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary resize-none"
          />
          <textarea
            aria-label="GraphQL variables JSON"
            rows={4}
            value={variablesJson}
            onChange={(e) => setVariablesJson(e.target.value)}
            className="p-2 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary resize-none"
          />
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="GraphQL response output"
          className="min-h-0 overflow-auto p-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          {error ? (
            <span className="text-red-500">{error}</span>
          ) : (
            <pre className="whitespace-pre-wrap">{resultText || 'Execute a GraphQL query to see output.'}</pre>
          )}
        </div>
      </div>
    </div>
  )
}
