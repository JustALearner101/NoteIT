import React, { useMemo, useState } from 'react'
import { Columns2, Pin, Search, Wrench } from 'lucide-react'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@renderer/components/ui'

export const SidebarQuickToolsPane: React.FC = () => {
  const {
    quickTools,
    pinnedToolIds,
    recentToolIds,
    togglePinTool,
    openToolDrawer
  } = useWorkbenchStore(
    useShallow((s) => ({
      quickTools: s.quickTools,
      pinnedToolIds: s.pinnedToolIds,
      recentToolIds: s.recentToolIds,
      togglePinTool: s.togglePinTool,
      openToolDrawer: s.openToolDrawer
    }))
  )

  const openQuickToolTab = useWorkspaceStore((s) => s.openQuickToolTab)
  const [filter, setFilter] = useState('')

  const filteredTools = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return quickTools
    return quickTools.filter((t) =>
      `${t.code} ${t.name} ${t.description} ${t.keywords.join(' ')}`.toLowerCase().includes(q)
    )
  }, [quickTools, filter])

  const pinned = useMemo(
    () => filteredTools.filter((t) => pinnedToolIds.includes(t.id)),
    [filteredTools, pinnedToolIds]
  )

  const recent = useMemo(
    () =>
      recentToolIds
        .map((id) => filteredTools.find((t) => t.id === id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [filteredTools, recentToolIds]
  )

  const renderToolRow = (tool: (typeof quickTools)[number]) => {
    const isPinned = pinnedToolIds.includes(tool.id)
    return (
      <div
        key={tool.id}
        className="group flex items-center gap-1 rounded-[7px] hover:bg-surface-hover/70 pr-1 transition-colors"
      >
        <button
          type="button"
          onClick={() => openToolDrawer(tool.id)}
          title={`${tool.name}: ${tool.description}`}
          className="flex-1 min-w-0 px-2 py-[5px] text-left flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] rounded-[7px]"
        >
          <Wrench size={12.5} className="text-ink-secondary shrink-0" aria-hidden="true" />
          <span className="font-mono text-[9.5px] px-1 py-0.5 rounded bg-surface-elevated border border-border-hairline text-ink-muted shrink-0">
            {tool.code}
          </span>
          <span className="truncate text-[12px] text-ink-primary">{tool.name}</span>
        </button>
        <button
          type="button"
          onClick={() => togglePinTool(tool.id)}
          aria-label={isPinned ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
          aria-pressed={isPinned}
          title={isPinned ? 'Unpin tool' : 'Pin tool'}
          className={cn(
            'w-5 h-5 rounded-[4px] flex items-center justify-center transition-opacity',
            isPinned
              ? 'opacity-100 text-accent-cobalt'
              : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-ink-muted hover:text-ink-primary'
          )}
        >
          <Pin size={11} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => openQuickToolTab(tool.id, { inSplitPane: true })}
          aria-label={`Open ${tool.name} as tab`}
          title="Open in split tab"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 w-5 h-5 rounded-[4px] flex items-center justify-center text-ink-muted hover:text-ink-primary transition-opacity"
        >
          <Columns2 size={11} aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="relative px-1">
        <Search
          size={12}
          aria-hidden="true"
          className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
        />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter quick tools…"
          aria-label="Filter quick tools"
          className="w-full h-7 pl-7 pr-2 rounded-[6px] bg-surface-elevated border border-border-hairline text-[12px] text-ink-primary placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
        />
      </div>

      {pinned.length > 0 && (
        <div className="space-y-0.5">
          <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">Pinned</div>
          {pinned.map(renderToolRow)}
        </div>
      )}

      {recent.length > 0 && (
        <div className="space-y-0.5">
          <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">Recent</div>
          {recent.map(renderToolRow)}
        </div>
      )}

      <div className="space-y-0.5">
        <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">
          All Utilities ({filteredTools.length})
        </div>
        {filteredTools.length === 0 ? (
          <div className="px-2 py-3 rounded-[7px] border border-border-hairline bg-surface-elevated/40 text-[11.5px] text-ink-muted">
            {quickTools.length === 0
              ? 'Quick tools will appear here as utilities are loaded.'
              : 'No quick tools match that filter.'}
          </div>
        ) : (
          filteredTools.map(renderToolRow)
        )}
      </div>
    </div>
  )
}
