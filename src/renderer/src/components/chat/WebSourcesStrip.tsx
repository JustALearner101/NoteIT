import React from 'react'
import { ChevronRight, ExternalLink, FilePlus2, Globe } from 'lucide-react'
import { Badge } from '@renderer/components/ui'
import type { WebSourceCitation } from '@shared/types/domain'

export interface WebSourcesStripProps {
  sources: WebSourceCitation[]
  activePageCode?: string
  onOpenInAppBrowser: (url: string) => void
  onOpenExternal: (url: string) => void
  onInsertSourcesToPage?: () => void
}

export const WebSourcesStrip: React.FC<WebSourcesStripProps> = React.memo(
  ({
    sources,
    activePageCode,
    onOpenInAppBrowser,
    onOpenExternal,
    onInsertSourcesToPage
  }) => {
    if (!sources || sources.length === 0) return null

    const readCount = sources.filter((s) => s.status === 'read').length

    return (
      <div className="mt-3 rounded-[10px] bg-surface-chrome/70 border border-border-subtle">
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
          <details className="disclosure-panel flex-1 min-w-0" open={sources.length <= 4}>
            <summary className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink-primary select-none cursor-pointer rounded-[4px] py-0.5 pr-2">
              <ChevronRight
                size={12}
                className="disclosure-chevron text-ink-muted shrink-0"
                aria-hidden="true"
              />
              <Globe size={11.5} className="text-ink-muted shrink-0" aria-hidden="true" />
              <span className="font-mono text-[10.5px] uppercase tracking-wide">
                Sources ({sources.length})
              </span>
              {readCount > 0 && (
                <span className="font-mono text-[10px] text-ink-muted">
                  · {readCount} read
                </span>
              )}
            </summary>

            <ul
              aria-label="Referenced web sources"
              className="mt-2 pb-1 flex flex-wrap gap-1.5 list-none p-0 m-0"
            >
              {sources.map((src) => {
                const label = src.title || src.domain || src.url
                const domainLabel = src.domain || 'web'
                return (
                  <li
                    key={src.canonicalUrl || src.url}
                    className="inline-flex items-center rounded-[7px] bg-surface-elevated border border-border-hairline hover:border-border-strong transition-colors max-w-full"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenInAppBrowser(src.url)}
                      title={`${label} · ${src.url}`}
                      aria-label={`Open ${label} (${domainLabel}) in In-App Browser`}
                      className="min-h-6 px-2 py-1 flex items-center gap-1.5 text-left text-[11px] text-ink-primary hover:text-accent-cobalt transition-colors min-w-0 max-w-[230px]"
                    >
                      <span className="font-mono text-[10px] text-ink-muted shrink-0">
                        {domainLabel}
                      </span>
                      <span className="truncate">{label}</span>
                      {src.status === 'read' && (
                        <Badge tone="teal" size="sm" className="shrink-0 ml-0.5">
                          Read
                        </Badge>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExternal(src.url)}
                      title={`Open ${domainLabel} in external browser`}
                      aria-label={`Open ${domainLabel} in external browser`}
                      className="min-h-6 min-w-6 px-1.5 flex items-center justify-center border-l border-border-subtle text-ink-muted hover:text-ink-primary transition-colors shrink-0"
                    >
                      <ExternalLink size={10.5} aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>

          {onInsertSourcesToPage && activePageCode && (
            <button
              type="button"
              onClick={onInsertSourcesToPage}
              title={`Append source list to ${activePageCode}`}
              className="self-start min-h-6 px-2 py-0.5 rounded-[6px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-[10.5px] text-ink-secondary hover:text-ink-primary inline-flex items-center gap-1 shrink-0 transition-colors"
            >
              <FilePlus2 size={11} className="text-ink-muted" aria-hidden="true" />
              <span>Insert to {activePageCode}</span>
            </button>
          )}
        </div>
      </div>
    )
  }
)
WebSourcesStrip.displayName = 'WebSourcesStrip'
