import React, { useCallback, useEffect, useState } from 'react'
import { Check, Cpu, KeyRound, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { Badge, Button, SegmentedControl } from '@renderer/components/ui'
import type {
  EmbeddingConfig,
  EmbeddingIndexStatus,
  EmbeddingProviderKind
} from '@shared/types/domain'

const PROVIDER_OPTIONS: Array<{ value: EmbeddingProviderKind; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'ollama', label: 'Ollama' },
  { value: 'openai-compat', label: 'Custom' },
  { value: 'local', label: 'Local' }
]

const PROVIDER_HINT: Record<EmbeddingProviderKind, string> = {
  auto: 'Uses OpenAI or Gemini embeddings when configured, otherwise offline 256-dim local vectors.',
  openai: 'Uses your stored OpenAI key (text-embedding-3-small).',
  gemini: 'Uses your stored Gemini key (text-embedding-004).',
  ollama: 'Runs locally via Ollama batch /api/embed (default nomic-embed-text).',
  'openai-compat': 'Any OpenAI-compatible /v1/embeddings endpoint.',
  local: '100% offline 256-dim feature hashing with zero network calls.'
}

export const EmbeddingSettingsCard: React.FC = () => {
  const [config, setConfig] = useState<EmbeddingConfig | null>(null)
  const [status, setStatus] = useState<EmbeddingIndexStatus | null>(null)
  const [baseUrlInput, setBaseUrlInput] = useState('')
  const [modelInput, setModelInput] = useState('')
  const [keyInput, setKeyInput] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isRebuilding, setIsRebuilding] = useState(false)
  const [feedback, setFeedback] = useState('')

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [cfg, st] = await Promise.all([
        window.noteitAPI?.getEmbeddingConfig?.() ?? Promise.resolve(null),
        window.noteitAPI?.getEmbeddingStatus?.() ?? Promise.resolve(null)
      ])
      if (cfg) {
        setConfig(cfg)
        setBaseUrlInput(cfg.baseUrl)
        setModelInput(cfg.model)
      }
      if (st) setStatus(st)
    } catch {
      // ignore in test env
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!config) return null

  const persist = async (
    patch: Parameters<typeof window.noteitAPI.saveEmbeddingConfig>[0]
  ): Promise<void> => {
    setIsSaving(true)
    setFeedback('')
    try {
      const next = await window.noteitAPI.saveEmbeddingConfig(patch)
      setConfig(next)
      setBaseUrlInput(next.baseUrl)
      setModelInput(next.model)
      const st = await window.noteitAPI.getEmbeddingStatus()
      setStatus(st)
    } finally {
      setIsSaving(false)
    }
  }

  const handleRebuild = async (): Promise<void> => {
    setIsRebuilding(true)
    setFeedback('')
    try {
      const res = await window.noteitAPI.rebuildEmbeddingIndex()
      const st = await window.noteitAPI.getEmbeddingStatus()
      setStatus(st)
      setFeedback(`Indexed ${res.indexedChunks} chunks across ${res.indexedPages} pages (${res.modelId}).`)
    } finally {
      setIsRebuilding(false)
    }
  }

  const showEndpointInputs = config.provider === 'ollama' || config.provider === 'openai-compat'

  return (
    <section
      aria-labelledby="embeddings-heading"
      className="rounded-[12px] border border-border-hairline bg-surface-elevated p-4 space-y-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            id="embeddings-heading"
            className="flex items-center gap-2 text-[13px] font-semibold text-ink-primary"
          >
            <Cpu size={14} className="text-ink-secondary" aria-hidden="true" />
            <span>Semantic search &amp; embeddings</span>
          </h3>
          <p className="mt-1 text-[12px] text-ink-secondary text-pretty">
            Powers Ctrl+K conceptual matching and AI workspace retrieval using heading-aware Int8
            vectors.
          </p>
        </div>
        {status && (
          <Badge tone="neutral" size="sm" className="font-mono shrink-0">
            {status.indexedChunks} chunks
          </Badge>
        )}
      </div>

      <div className="space-y-2">
        <span className="block font-mono text-[10px] uppercase text-ink-muted">
          Embedding provider
        </span>
        <SegmentedControl
          options={PROVIDER_OPTIONS}
          value={config.provider}
          onChange={(value) => void persist({ provider: value })}
          ariaLabel="Embedding provider"
        />
        <p className="text-[11.5px] text-ink-muted">{PROVIDER_HINT[config.provider]}</p>
      </div>

      {showEndpointInputs && (
        <div className="space-y-2.5">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor="embedding-base-url"
                className="block font-mono text-[10px] uppercase text-ink-muted mb-1"
              >
                Base URL
              </label>
              <input
                id="embedding-base-url"
                type="url"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                placeholder="http://localhost:11434"
                className="w-full px-2.5 py-1.5 rounded bg-surface-chrome border border-border-hairline font-mono text-xs text-ink-primary focus:outline-none focus:border-accent-cobalt focus-visible:ring-2 focus-visible:ring-accent-cobalt"
              />
            </div>
            <div>
              <label
                htmlFor="embedding-model-name"
                className="block font-mono text-[10px] uppercase text-ink-muted mb-1"
              >
                Model ID
              </label>
              <input
                id="embedding-model-name"
                type="text"
                value={modelInput}
                onChange={(e) => setModelInput(e.target.value)}
                placeholder={
                  config.provider === 'ollama' ? 'nomic-embed-text' : 'text-embedding-3-small'
                }
                className="w-full px-2.5 py-1.5 rounded bg-surface-chrome border border-border-hairline font-mono text-xs text-ink-primary focus:outline-none focus:border-accent-cobalt focus-visible:ring-2 focus-visible:ring-accent-cobalt"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={isSaving}
              onClick={() => void persist({ baseUrl: baseUrlInput, model: modelInput })}
            >
              <Check size={12} aria-hidden="true" />
              <span>Save endpoint</span>
            </Button>

            {config.provider === 'openai-compat' && (
              <>
                <input
                  type="password"
                  aria-label="Custom embedding API key"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder={
                    config.hasCustomKey ? 'Encrypted key stored' : 'API key (optional for localhost)'
                  }
                  className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded bg-surface-chrome border border-border-hairline font-mono text-xs text-ink-primary"
                />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!keyInput.trim()}
                  onClick={() => {
                    void persist({ customApiKey: keyInput.trim() })
                    setKeyInput('')
                  }}
                >
                  Save key
                </Button>
                {config.hasCustomKey && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void persist({ clearCustomKey: true })}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    <span>Clear</span>
                  </Button>
                )}
                {config.hasCustomKey ? (
                  <ShieldCheck size={14} className="text-accent-teal" aria-hidden="true" />
                ) : (
                  <KeyRound size={14} className="text-ink-muted" aria-hidden="true" />
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border-subtle">
        <div role="status" aria-live="polite" className="text-[11.5px] text-ink-secondary">
          {feedback ||
            (status
              ? `${status.indexedChunks} chunks across ${status.indexedPages}/${status.totalPages} pages · ${status.activeModelId}`
              : 'Index ready')}
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={isRebuilding}
          onClick={() => void handleRebuild()}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>Rebuild index</span>
        </Button>
      </div>
    </section>
  )
}
