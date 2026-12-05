import React, { useMemo, useState } from 'react'
import { CheckCircle2, Code2, Layers, XCircle } from 'lucide-react'
import {
  generateCollectionFromOpenApi,
  generateTypeScriptClientFromOpenApi,
  parseAndValidateOpenApi,
  type MockRouteDefinition
} from '@shared/api-workbench/openapi-studio'
import type { ApiRequestSpec } from '@shared/api-workbench/types'

export interface OpenApiStudioPaneProps {
  onGenerateCollectionAndMock: (
    requests: ApiRequestSpec[],
    mockRoutes: MockRouteDefinition[]
  ) => void
  onExportTsClientToCodeWorkbench: (title: string, tsCode: string) => Promise<void>
}

const SAMPLE_OPENAPI = `openapi: 3.1.0
info:
  title: Orders Service
  version: 1.0.0
paths:
  /orders:
    get:
      summary: List Orders
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  items:
                    type: array
                    items:
                      type: object
                      properties:
                        id:
                          type: string
                        status:
                          type: string
`

export const OpenApiStudioPane: React.FC<OpenApiStudioPaneProps> = ({
  onGenerateCollectionAndMock,
  onExportTsClientToCodeWorkbench
}) => {
  const [specText, setSpecText] = useState(SAMPLE_OPENAPI)
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  const validation = useMemo(() => parseAndValidateOpenApi(specText), [specText])

  const handleGenerate = (): void => {
    if (!validation.spec) return
    const { requests, mockRoutes } = generateCollectionFromOpenApi(validation.spec, 'mockBaseUrl')
    onGenerateCollectionAndMock(requests, mockRoutes)
    setStatusNotice(
      `Generated ${requests.length} API requests and ${mockRoutes.length} Mock Server routes.`
    )
  }

  const handleGenerateClient = async (): Promise<void> => {
    if (!validation.spec) return
    const code = generateTypeScriptClientFromOpenApi(validation.spec)
    await onExportTsClientToCodeWorkbench(validation.spec.title, code)
    setStatusNotice('Saved TypeScript client artifact and opened Code & Script Workbench.')
  }

  return (
    <div className="h-full min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle overflow-hidden">
      <div className="flex flex-col min-h-0 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
            OpenAPI 3.0 / 3.1 Specification (YAML or JSON)
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border-hairline text-[11px] font-medium text-ink-primary bg-surface-elevated`}
          >
            {validation.valid ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                Valid ({validation.endpoints.length} endpoints)
              </>
            ) : (
              <>
                <XCircle className="w-3 h-3 text-red-500" />
                {validation.errors.length} errors
              </>
            )}
          </span>
        </div>

        <textarea
          aria-label="OpenAPI specification editor"
          value={specText}
          onChange={(e) => setSpecText(e.target.value)}
          className="flex-1 min-h-[220px] p-2.5 rounded-[5px] border border-border-hairline bg-surface-elevated font-mono text-[12px] text-ink-primary resize-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!validation.valid}
            onClick={handleGenerate}
            className="inline-flex items-center gap-1.5 h-7 px-3 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            <Layers className="w-3.5 h-3.5" />
            Generate Collection &amp; Mock Routes
          </button>

          <button
            type="button"
            disabled={!validation.valid}
            onClick={() => void handleGenerateClient()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40"
          >
            <Code2 className="w-3.5 h-3.5 text-ink-secondary" />
            Generate TypeScript Client
          </button>
        </div>

        {statusNotice && (
          <div className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary">
            <CheckCircle2 className="w-3.5 h-3.5 text-accent-emerald shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="OpenAPI endpoint reference"
        className="min-h-0 overflow-y-auto p-3 space-y-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
          Endpoint Reference
        </div>
        {!validation.valid && (
          <div className="space-y-1">
            {validation.errors.map((err, i) => (
              <div key={i} className="p-2 rounded border border-red-500/40 bg-red-500/10 text-[12px] text-red-500">
                {err}
              </div>
            ))}
          </div>
        )}
        {validation.endpoints.map((ep, idx) => (
          <div
            key={`${ep.method}-${ep.path}-${idx}`}
            className="p-2.5 rounded-[5px] border border-border-subtle bg-surface-elevated space-y-1"
          >
            <div className="flex items-center gap-2 font-mono text-[12px]">
              <span className="font-semibold text-ink-primary">{ep.method}</span>
              <span className="text-ink-primary">{ep.path}</span>
              <span className="ml-auto text-[11px] text-ink-secondary">{ep.responseStatus}</span>
            </div>
            <div className="text-[12px] text-ink-secondary">{ep.summary}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
