import React, { useCallback, useEffect, useState } from 'react'
import { Check, Globe, KeyRound, PlugZap, ShieldCheck, Trash2 } from 'lucide-react'
import { Badge, Button, SegmentedControl, cn } from '@renderer/components/ui'
import type {
  WebSearchConfig,
  WebSearchProviderKind,
  WebSearchTestResult
} from '@shared/types/domain'

const PROVIDER_OPTIONS = [
  { value: 'duckduckgo', label: 'DuckDuckGo' },
  { value: 'tavily', label: 'Tavily' },
  { value: 'brave', label: 'Brave' },
  { value: 'searxng', label: 'SearXNG' }
] as const

const PROVIDER_HINT: Record<WebSearchProviderKind, string> = {
  duckduckgo: 'Works without an account. May be rate limited on busy networks.',
  tavily: 'Search API with clean results. Needs an API key.',
  brave: 'Independent search index. Needs an API key.',
  searxng: 'Self-hosted metasearch. Needs a base URL with JSON output enabled.'
}

export const WebSearchSettingsCard: React.FC = () => {
  const [config, setConfig] = useState<WebSearchConfig | null>(null)
  const [keyInput, setKeyInput] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<WebSearchTestResult | null>(null)

  useEffect(() => {
    let active = true
    void window.noteitAPI?.getWebSearchConfig?.().then((cfg) => {
      if (!active) return
      setConfig(cfg)
      setUrlInput(cfg.searxngBaseUrl)
    })
    return () => {
      active = false
    }
  }, [])

  const persist = useCallback(
    async (patch: Parameters<typeof window.noteitAPI.saveWebSearchConfig>[0]): Promise<void> => {
      setIsSaving(true)
      try {
        const next = await window.noteitAPI.saveWebSearchConfig(patch)
        setConfig(next)
        setTestResult(null)
      } finally {
        setIsSaving(false)
      }
    },
    []
  )

  if (!config) return null

  const needsKey = config.provider === 'tavily' || config.provider === 'brave'
  const hasKey = config.provider === 'tavily' ? config.hasTavilyKey : config.hasBraveKey

  const handleSaveKey = async (): Promise<void> => {
    if (!keyInput.trim()) return
    await persist(
      config.provider === 'tavily'
        ? { tavilyApiKey: keyInput.trim() }
        : { braveApiKey: keyInput.trim() }
    )
    setKeyInput('')
  }

  const handleTest = async (): Promise<void> => {
    setIsTesting(true)
    try {
      setTestResult(await window.noteitAPI.testWebSearch({ provider: config.provider }))
    } finally {
      setIsTesting(false)
    }
  }

  return (
    <section
      aria-labelledby="web-search-heading"
      className="rounded-[12px] border border-border-hairline bg-surface-elevated p-4 space-y-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            id="web-search-heading"
            className="flex items-center gap-2 text-[13px] font-semibold text-ink-primary"
          >
            <Globe size={14} className="text-ink-secondary" aria-hidden="true" />
            <span>Web search and page reader</span>
          </h3>
          <p className="mt-1 text-[12px] text-ink-secondary text-pretty">
            Lets AI Chat look up public pages and cite them. Web content is treated as untrusted:
            auto-insert pauses for approval after a page is read.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-[12px] text-ink-primary shrink-0 cursor-pointer">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => void persist({ enabled: e.target.checked })}
            className="size-4 accent-[var(--accent-cobalt)]"
          />
          <span>Enabled</span>
        </label>
      </div>

      <div className={cn('space-y-3', !config.enabled && 'opacity-60')}>
        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] uppercase text-ink-muted">Provider</span>
          <SegmentedControl
            options={PROVIDER_OPTIONS}
            value={config.provider}
            onChange={(value) => void persist({ provider: value })}
            ariaLabel="Search provider"
          />
          <p className="text-[11.5px] text-ink-muted">{PROVIDER_HINT[config.provider]}</p>
        </div>

        {needsKey && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="web-search-key"
                className="block font-mono text-[10px] uppercase text-ink-muted"
              >
                {config.provider === 'tavily' ? 'Tavily' : 'Brave Search'} API key
              </label>
              {hasKey ? (
                <Badge tone="teal" size="sm">
                  <ShieldCheck size={11} aria-hidden="true" />
                  <span>Encrypted key stored</span>
                </Badge>
              ) : (
                <Badge tone="neutral" size="sm">
                  <KeyRound size={11} aria-hidden="true" />
                  <span>No key stored</span>
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                id="web-search-key"
                type="password"
                autoComplete="off"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={hasKey ? 'Enter a new key to replace the stored one' : 'Paste API key'}
                className="flex-1 min-w-[220px] px-3 py-1.5 rounded bg-surface-chrome border border-border-hairline font-mono text-xs text-ink-primary focus:outline-none focus:border-accent-cobalt focus-visible:ring-2 focus-visible:ring-accent-cobalt"
              />
              <Button
                variant="primary"
                size="sm"
                disabled={!keyInput.trim()}
                loading={isSaving}
                onClick={() => void handleSaveKey()}
              >
                <Check size={12} aria-hidden="true" />
                <span>Save key</span>
              </Button>
              {hasKey && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void persist(
                      config.provider === 'tavily' ? { clearTavilyKey: true } : { clearBraveKey: true }
                    )
                  }
                >
                  <Trash2 size={12} aria-hidden="true" />
                  <span>Clear key</span>
                </Button>
              )}
            </div>
          </div>
        )}

        {config.provider === 'searxng' && (
          <div className="space-y-1.5">
            <label
              htmlFor="web-search-searxng"
              className="block font-mono text-[10px] uppercase text-ink-muted"
            >
              SearXNG base URL
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="web-search-searxng"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="http://localhost:8080"
                className="flex-1 min-w-[220px] px-3 py-1.5 rounded bg-surface-chrome border border-border-hairline font-mono text-xs text-ink-primary focus:outline-none focus:border-accent-cobalt focus-visible:ring-2 focus-visible:ring-accent-cobalt"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={urlInput.trim() === config.searxngBaseUrl}
                loading={isSaving}
                onClick={() => void persist({ searxngBaseUrl: urlInput })}
              >
                <Check size={12} aria-hidden="true" />
                <span>Save URL</span>
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="web-search-max" className="text-[12px] text-ink-secondary">
              Results per search
            </label>
            <select
              id="web-search-max"
              value={config.maxResults}
              onChange={(e) => void persist({ maxResults: Number(e.target.value) })}
              className="px-2 py-1 rounded bg-surface-chrome border border-border-hairline font-mono text-[11px] text-ink-primary"
            >
              {[3, 5, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={isTesting}
            onClick={() => void handleTest()}
          >
            <PlugZap size={12} aria-hidden="true" />
            <span>Test search</span>
          </Button>
        </div>

        <div role="status" aria-live="polite" className="min-h-4 text-[11.5px]">
          {testResult &&
            (testResult.ok ? (
              <span className="text-ink-secondary">
                {testResult.resultCount} results in {testResult.latencyMs} ms
                {testResult.sampleTitle ? `. First: ${testResult.sampleTitle}` : ''}
              </span>
            ) : (
              <span className="text-accent-rose">{testResult.error || 'Search failed.'}</span>
            ))}
        </div>
      </div>
    </section>
  )
}
