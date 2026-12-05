import React, { useMemo, useState } from 'react'
import { Copy, FileUp, Plus, Search, Terminal, Trash2 } from 'lucide-react'
import type { ApiRequestSpec } from '@shared/api-workbench/types'

export interface CollectionExplorerTreeProps {
  requests: ApiRequestSpec[]
  activeRequestId: string
  onSelectRequest: (id: string) => void
  onAddRequest: () => void
  onDeleteRequest: (id: string) => void
  onOpenCurlImport: () => void
  onImportPostmanJson: (jsonText: string) => void
  onCopyCurl: (req: ApiRequestSpec) => void
}

export const CollectionExplorerTree: React.FC<CollectionExplorerTreeProps> = ({
  requests,
  activeRequestId,
  onSelectRequest,
  onAddRequest,
  onDeleteRequest,
  onOpenCurlImport,
  onImportPostmanJson,
  onCopyCurl
}) => {
  const [filter, setFilter] = useState('')

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return requests
    return requests.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.method.toLowerCase().includes(q)
    )
  }, [requests, filter])

  const handlePostmanFile = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    onImportPostmanJson(text)
    e.target.value = ''
  }

  return (
    <div className="flex flex-col h-full min-h-0 border-r border-border-subtle bg-surface-recessed">
      <div className="p-2 border-b border-border-subtle space-y-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAddRequest}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-elevated text-[11.5px] font-medium text-ink-primary hover:bg-surface-hover"
          >
            <Plus className="w-3 h-3 text-ink-secondary" />
            New
          </button>
          <button
            type="button"
            onClick={onOpenCurlImport}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-[5px] border border-border-hairline text-[11.5px] text-ink-primary hover:bg-surface-hover"
          >
            <Terminal className="w-3 h-3 text-ink-secondary" />
            cURL
          </button>
          <label className="inline-flex items-center gap-1 h-7 px-2 rounded-[5px] border border-border-hairline text-[11.5px] text-ink-primary hover:bg-surface-hover cursor-pointer">
            <FileUp className="w-3 h-3 text-ink-secondary" />
            Postman
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => void handlePostmanFile(e)}
            />
          </label>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-ink-secondary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Filter API requests"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter requests…"
            className="w-full h-7 pl-7 pr-2 rounded-[5px] border border-border-hairline bg-surface-elevated text-[12px] text-ink-primary"
          />
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="API collection explorer"
        className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {filtered.map((req) => {
          const active = req.id === activeRequestId
          return (
            <div
              key={req.id}
              className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-[5px] border ${
                active
                  ? 'border-border-hairline bg-surface-hover text-ink-primary'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/50'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectRequest(req.id)}
                className="flex-1 min-w-0 flex items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] rounded"
              >
                <span className="font-mono text-[10.5px] font-semibold w-11 shrink-0 text-ink-primary">
                  {req.method}
                </span>
                <span className="text-[12px] truncate">{req.name || req.url}</span>
              </button>
              <button
                type="button"
                aria-label={`Copy ${req.name} as cURL`}
                onClick={() => onCopyCurl(req)}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-ink-secondary hover:text-ink-primary"
              >
                <Copy className="w-3 h-3" />
              </button>
              {requests.length > 1 && (
                <button
                  type="button"
                  aria-label={`Delete ${req.name}`}
                  onClick={() => onDeleteRequest(req.id)}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-ink-secondary hover:text-red-500"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
