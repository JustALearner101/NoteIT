import React from 'react'
import { Terminal } from 'lucide-react'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { useTerminalStore } from '@renderer/stores/useTerminalStore'
import { cn } from '@renderer/components/ui'

const VIEW_LABELS: Record<string, string> = {
  'ai-chat': 'AI Chat',
  learn: 'Learn',
  companion: 'Companion',
  'agent-board': 'Mission Control',
  browser: 'Reference Web',
  settings: 'Settings'
}

export const TelemetryStatusBar: React.FC = () => {
  const { pages, activePageId, activeMainView, preferences, stats, telemetry } =
    useWorkspaceStore()
  const { isOpen, toggleDrawer, tabs, activeTabId } = useTerminalStore()
  const activeTab = tabs.find((t) => t.id === activeTabId)
  const activePage = pages.find((p) => p.id === activePageId)

  const wordCount = React.useMemo(() => {
    if (!activePage || activeMainView !== 'workbench') return 0
    const allText = activePage.blocks.map((b) => b.content).join(' ')
    const words = allText.trim().split(/\s+/).filter(Boolean)
    return words.length
  }, [activePage, activeMainView])

  return (
    <footer
      aria-label="Workspace status bar"
      className="h-[26px] bg-surface-chrome border-t border-border-hairline px-3 flex items-center justify-between text-[11px] text-ink-muted select-none shrink-0 tabular-nums"
    >
      {/* Left: Single Terminal Toggle & Active Mode */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={toggleDrawer}
          aria-expanded={isOpen}
          aria-controls="ade-terminal-drawer"
          title="Toggle terminal drawer (Ctrl+`)"
          className={cn(
            'h-5 px-2 rounded-[5px] flex items-center gap-1.5 transition-colors font-medium',
            isOpen
              ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)]'
              : 'hover:bg-surface-hover text-ink-secondary hover:text-ink-primary'
          )}
        >
          <Terminal
            size={11.5}
            aria-hidden="true"
            className={isOpen ? 'text-accent-cobalt' : 'text-ink-muted'}
          />
          <span>
            {tabs.length > 0 ? `${activeTab?.title || 'Terminal'} (${tabs.length})` : 'Terminal'}
          </span>
        </button>

        {activeMainView === 'workbench' ? (
          activePage && (
            <span className="hidden sm:inline text-ink-muted truncate">
              {activePage.mode === 'canvas' ? 'Spatial canvas' : 'Document'}
            </span>
          )
        ) : (
          <span className="hidden sm:inline text-ink-muted truncate">
            {VIEW_LABELS[activeMainView] || activeMainView}
          </span>
        )}
      </div>

      {/* Center: Quiet Contextual Metrics */}
      <div className="hidden md:flex items-center gap-2 text-ink-muted">
        {activeMainView === 'workbench' ? (
          activePage?.mode === 'canvas' ? (
            <>
              <span>Grid 20px</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[10.5px]">
                X {Math.round(telemetry.cursorX)} · Y {Math.round(telemetry.cursorY)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[10.5px]">{Math.round(telemetry.zoomPercent)}%</span>
            </>
          ) : (
            <span>
              {wordCount} words · {activePage?.blocks.length || 0} blocks
            </span>
          )
        ) : activeMainView === 'ai-chat' ? (
          <span className="font-mono text-[10.5px] truncate max-w-[220px]">
            {preferences.aiModel}
          </span>
        ) : null}
      </div>

      {/* Right: Quiet Local Persistence Indicator */}
      <div className="flex items-center gap-2 text-ink-secondary shrink-0">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full bg-accent-emerald"
          />
          <span>{stats.sqliteWalActive ? 'Saved locally' : 'Local storage ready'}</span>
        </span>
      </div>
    </footer>
  )
}
