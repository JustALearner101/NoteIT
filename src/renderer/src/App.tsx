import React, { Suspense, useEffect, useRef, useState } from 'react'
import { Columns2, Plus, X } from 'lucide-react'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { MARKER_META } from '@renderer/lib/marker-colors'
import { matchesShortcutEvent } from '@renderer/lib/shortcuts'
import { Titlebar } from '@renderer/components/layout/Titlebar'
import { IndexRailSidebar } from '@renderer/components/layout/IndexRailSidebar'
import { SpecHeader } from '@renderer/components/layout/SpecHeader'
import { TabContextMenu } from '@renderer/components/layout/TabContextMenu'
import { TabOverflowMenu } from '@renderer/components/layout/TabOverflowMenu'
import { TelemetryStatusBar } from '@renderer/components/layout/TelemetryStatusBar'
import { CommandPalette } from '@renderer/components/command/CommandPalette'
import { ShortcutCheatsheetModal } from '@renderer/components/command/ShortcutCheatsheetModal'
import { useTerminalStore } from '@renderer/stores/useTerminalStore'
import { resolveUndoTarget } from '@renderer/lib/undo-target'
import { SPLIT_RATIO_DEFAULT, nextTabId, parseTabUri, toPageTabUri } from '@renderer/lib/tabs'
import { WorkbenchTabRouter } from '@renderer/components/workbench/WorkbenchTabRouter'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { Button } from '@renderer/components/ui'
import type { Page } from '@shared/types/domain'

import { MissionBriefingDrawer } from '@renderer/components/agents/MissionBriefingDrawer'

const LazyViewFallback: React.FC<{ label?: string }> = ({ label = 'Loading view…' }) => (
  <div
    role="status"
    aria-live="polite"
    className="flex-1 flex items-center justify-center bg-canvas-primary text-ink-muted font-mono text-xs"
  >
    {label}
  </div>
)

function createLazyView<C extends React.ComponentType<any>>(
  loader: () => Promise<{ default: C }>,
  loadingLabel: string
): React.FC<React.ComponentProps<C>> {
  let cached: C | null = null
  return function LazyViewWrapper(props: React.ComponentProps<C>) {
    const [Comp, setComp] = useState<C | null>(() => cached)
    useEffect(() => {
      if (Comp) return
      let active = true
      void loader().then((mod) => {
        cached = mod.default
        if (active) setComp(() => mod.default)
      })
      return () => {
        active = false
      }
    }, [Comp])
    return Comp ? <Comp {...props} /> : <LazyViewFallback label={loadingLabel} />
  }
}

const BlockEditor = createLazyView(
  () =>
    import('@renderer/components/editor-block/BlockEditor').then((m) => ({
      default: m.BlockEditor
    })),
  'Loading Editor…'
)
const QuickToolDrawer = createLazyView(
  () =>
    import('@renderer/components/quick-tools/QuickToolDrawer').then((m) => ({
      default: m.QuickToolDrawer
    })),
  'Loading Quick Tool…'
)
const SpatialCanvas = createLazyView(
  () =>
    import('@renderer/components/editor-canvas/SpatialCanvas').then((m) => ({
      default: m.SpatialCanvas
    })),
  'Loading Spatial Canvas…'
)
const SettingsView = createLazyView(
  () =>
    import('@renderer/components/settings/SettingsView').then((m) => ({
      default: m.SettingsView
    })),
  'Loading Settings…'
)
const AIChatView = createLazyView(
  () =>
    import('@renderer/components/chat/AIChatView').then((m) => ({
      default: m.AIChatView
    })),
  'Loading AI Chat…'
)
const LearnWorkbenchView = createLazyView(
  () =>
    import('@renderer/components/learn/LearnWorkbenchView').then((m) => ({
      default: m.LearnWorkbenchView
    })),
  'Loading Learn…'
)
const CompanionView = createLazyView(
  () =>
    import('@renderer/components/companion/CompanionView').then((m) => ({
      default: m.CompanionView
    })),
  'Loading Companion…'
)
const InAppBrowserView = createLazyView(
  () =>
    import('@renderer/components/browser/InAppBrowserView').then((m) => ({
      default: m.InAppBrowserView
    })),
  'Loading Browser…'
)
const AgentMissionControlView = createLazyView(
  () =>
    import('@renderer/components/agents/AgentMissionControlView').then((m) => ({
      default: m.AgentMissionControlView
    })),
  'Loading Mission Control…'
)
const BottomTerminalDrawer = createLazyView(
  () =>
    import('@renderer/components/terminal/BottomTerminalDrawer').then((m) => ({
      default: m.BottomTerminalDrawer
    })),
  'Loading Terminal…'
)
const RepoExplorerTree = createLazyView(
  () =>
    import('@renderer/components/repo/RepoExplorerTree').then((m) => ({
      default: m.RepoExplorerTree
    })),
  'Loading Repo Explorer…'
)
const RepoDiffInspectorPane = createLazyView(
  () =>
    import('@renderer/components/repo/RepoDiffInspectorPane').then((m) => ({
      default: m.RepoDiffInspectorPane
    })),
  'Loading Diff Inspector…'
)

const WorkbenchPane: React.FC<{
  page: Page
  isSplitPane?: boolean
  onActivate: () => void
}> = ({ page, isSplitPane = false, onActivate }) => {
  return (
    <div
      onMouseDown={onActivate}
      onFocusCapture={onActivate}
      className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-canvas-primary"
    >
      <SpecHeader page={page} />
      {page.mode === 'canvas' ? (
        <Suspense fallback={<LazyViewFallback label="Loading Spatial Canvas…" />}>
          <SpatialCanvas key={`canvas-${page.id}-${isSplitPane}`} page={page} />
        </Suspense>
      ) : (
        <Suspense fallback={<LazyViewFallback label="Loading Editor…" />}>
          <BlockEditor key={`block-${page.id}-${isSplitPane}`} page={page} />
        </Suspense>
      )}
    </div>
  )
}

const isInsideCommandPalette = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-command-palette]') !== null

export const App: React.FC = () => {
  const {
    loadWorkspace,
    isLoading,
    notebooks,
    pages,
    sections,
    openTabIds,
    activeTabUri,
    splitTabUri,
    activePageId,
    splitPageId,
    splitRatio,
    dirtyPageIds,
    focusedPane,
    isSidebarCollapsed,
    activeMainView,
    setActiveMainView,
    isBrowserSplitOpen,
    rightSplitMode,
    toggleAiStudioSplitPane,
    openPageInTab,
    activateTabUri,
    closeTab,
    reorderTabs,
    reopenLastClosed,
    setSplitRatio,
    toggleSidebar,
    setCommandPaletteOpen,
    setShortcutCheatsheetOpen,
    missionBriefingPageId,
    closeMissionBriefing,
    toggleMissionBriefing,
    switchPageMode,
    toggleSplitPane,
    setFocusedPane,
    createPage,
    toastMessage,
    toastTone,
    isCommandPaletteOpen,
    isShortcutCheatsheetOpen,
    flushSaves,
    undo,
    redo
  } = useWorkspaceStore()

  const workbenchList = useWorkbenchStore((s) => s.workbenches)
  const isQuickToolDrawerOpen = useWorkbenchStore((s) => s.drawerToolState.isOpen)
  const quickToolList = useWorkbenchStore((s) => s.quickTools)

  // --- Multi-tab UI state ---
  const tabStripRef = useRef<HTMLDivElement>(null)
  const workAreaRef = useRef<HTMLDivElement>(null)
  const [hasTabOverflow, setHasTabOverflow] = useState(false)
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null)
  const [tabMenu, setTabMenu] = useState<{ pageId: string; x: number; y: number } | null>(null)
  const [isDividerDragging, setIsDividerDragging] = useState(false)
  const toggleTerminalDrawer = useTerminalStore((s) => s.toggleDrawer)

  useEffect(() => {
    loadWorkspace()
  }, [loadWorkspace])

  // Warm up BlockEditor chunk during idle so creating the first note on a clean slate is instant.
  useEffect(() => {
    if (isLoading) return
    const warmUp = (): void => {
      void import('@renderer/components/editor-block/BlockEditor')
    }
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(warmUp, { timeout: 800 })
      return () => win.cancelIdleCallback?.(id)
    }
    const timer = window.setTimeout(warmUp, 150)
    return () => window.clearTimeout(timer)
  }, [isLoading])

  // Chevron appears only when the tab strip overflows horizontally.
  useEffect(() => {
    const strip = tabStripRef.current
    if (!strip) return
    const update = (): void => setHasTabOverflow(strip.scrollWidth > strip.clientWidth + 1)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [openTabIds, isSidebarCollapsed])

  // Global Daily Note IPC navigation
  useEffect(() => {
    return window.noteitAPI.onNavigateToPage((pageId) => {
      void (async () => {
        await loadWorkspace()
        openPageInTab(pageId)
      })()
    })
  }, [loadWorkspace, openPageInTab])

  // Centralized Keyboard Shortcuts via src/renderer/src/lib/shortcuts.ts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.isComposing || e.defaultPrevented) return

      const hasDialogOpen =
        isCommandPaletteOpen ||
        isShortcutCheatsheetOpen ||
        Boolean(missionBriefingPageId) ||
        Boolean(document.querySelector('[role="dialog"]'))

      const hasBlockingDialogOpen =
        Boolean(missionBriefingPageId) ||
        (!isCommandPaletteOpen &&
          !isShortcutCheatsheetOpen &&
          Boolean(document.querySelector('[role="dialog"]')))

      if (!hasDialogOpen && !isInsideCommandPalette(e.target)) {
        const undoTarget = resolveUndoTarget({ focusedPane, activePageId, splitPageId })

        if (matchesShortcutEvent(e, 'undo')) {
          e.preventDefault()
          undo(undoTarget)
          return
        }
        if (matchesShortcutEvent(e, 'redo')) {
          e.preventDefault()
          redo(undoTarget)
          return
        }
      }

      if (matchesShortcutEvent(e, 'command-palette')) {
        if (hasBlockingDialogOpen) return
        e.preventDefault()
        setShortcutCheatsheetOpen(false)
        setCommandPaletteOpen(!isCommandPaletteOpen, 'search')
        return
      }

      if (matchesShortcutEvent(e, 'command-palette-actions')) {
        if (hasBlockingDialogOpen) return
        e.preventDefault()
        setShortcutCheatsheetOpen(false)
        setCommandPaletteOpen(true, 'command')
        return
      }

      if (matchesShortcutEvent(e, 'shortcut-cheatsheet')) {
        if (hasBlockingDialogOpen) return
        e.preventDefault()
        setCommandPaletteOpen(false)
        setShortcutCheatsheetOpen(!isShortcutCheatsheetOpen)
        return
      }

      if (hasDialogOpen) {
        return
      }

      if (matchesShortcutEvent(e, 'dispatch-spec')) {
        if (activeMainView === 'workspace') {
          e.preventDefault()
          const targetId = resolveUndoTarget({ focusedPane, activePageId, splitPageId })
          toggleMissionBriefing(targetId)
        }
        return
      }

      if (matchesShortcutEvent(e, 'open-daily-note')) {
        e.preventDefault()
        void (async () => {
          const page = await window.noteitAPI.openDailyNote()
          await loadWorkspace()
          openPageInTab(page.id)
        })()
        return
      }

      if (matchesShortcutEvent(e, 'close-tab')) {
        e.preventDefault()
        closeTab(activePageId)
        return
      }

      if (matchesShortcutEvent(e, 'reopen-tab')) {
        e.preventDefault()
        reopenLastClosed()
        return
      }

      if (matchesShortcutEvent(e, 'next-tab')) {
        e.preventDefault()
        const targetId = nextTabId(openTabIds, activePageId, 1)
        if (targetId) openPageInTab(targetId)
        return
      }

      if (matchesShortcutEvent(e, 'prev-tab')) {
        e.preventDefault()
        const targetId = nextTabId(openTabIds, activePageId, -1)
        if (targetId) openPageInTab(targetId)
        return
      }

      if (matchesShortcutEvent(e, 'toggle-settings')) {
        e.preventDefault()
        setActiveMainView(activeMainView === 'settings' ? 'workspace' : 'settings')
      } else if (matchesShortcutEvent(e, 'toggle-ai-chat')) {
        e.preventDefault()
        setActiveMainView(activeMainView === 'ai-chat' ? 'workspace' : 'ai-chat')
      } else if (matchesShortcutEvent(e, 'toggle-ai-split')) {
        e.preventDefault()
        toggleAiStudioSplitPane()
      } else if (matchesShortcutEvent(e, 'toggle-browser')) {
        e.preventDefault()
        setActiveMainView(activeMainView === 'browser' ? 'workspace' : 'browser')
      } else if (matchesShortcutEvent(e, 'toggle-mission-control')) {
        e.preventDefault()
        setActiveMainView(activeMainView === 'agent-board' ? 'workspace' : 'agent-board')
      } else if (matchesShortcutEvent(e, 'toggle-terminal')) {
        e.preventDefault()
        toggleTerminalDrawer()
      } else if (matchesShortcutEvent(e, 'toggle-sidebar')) {
        e.preventDefault()
        toggleSidebar()
      } else if (matchesShortcutEvent(e, 'switch-page-mode')) {
        e.preventDefault()
        const current = pages.find((p) => p.id === activePageId)
        if (current) {
          switchPageMode(current.id, current.mode === 'block' ? 'canvas' : 'block')
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    activePageId,
    splitPageId,
    focusedPane,
    pages,
    activeMainView,
    setActiveMainView,
    setCommandPaletteOpen,
    setShortcutCheatsheetOpen,
    toggleMissionBriefing,
    missionBriefingPageId,
    switchPageMode,
    toggleSidebar,
    toggleAiStudioSplitPane,
    toggleTerminalDrawer,
    isCommandPaletteOpen,
    isShortcutCheatsheetOpen,
    undo,
    redo,
    closeTab,
    openTabIds,
    reopenLastClosed,
    openPageInTab,
    loadWorkspace
  ])

  // Flush pending edits on unload / hide
  useEffect(() => {
    const flush = (): void => {
      flushSaves()
    }
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') flushSaves()
    }

    window.addEventListener('beforeunload', flush)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('beforeunload', flush)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [flushSaves])

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="h-screen w-screen bg-canvas-primary text-ink-primary flex items-center justify-center font-mono text-xs"
      >
        Opening workspace…
      </div>
    )
  }

  const activePage = pages.find((p) => p.id === activePageId) || pages[0]
  const splitPage = splitPageId ? pages.find((p) => p.id === splitPageId) : null
  const resolvedActiveTabUri =
    activeTabUri || (activePage ? toPageTabUri(activePage.id) : '')
  const activeTarget = parseTabUri(resolvedActiveTabUri)
  const resolvedSplitTabUri =
    splitTabUri ?? (splitPage ? toPageTabUri(splitPage.id) : null)
  const splitTarget = resolvedSplitTabUri ? parseTabUri(resolvedSplitTabUri) : null
  const missionBriefingPage = missionBriefingPageId
    ? pages.find((p) => p.id === missionBriefingPageId) || null
    : null

  const focusTabByIndex = (idx: number): void => {
    const tabs = tabStripRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    tabs?.[idx]?.focus()
  }

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    tabId: string,
    index: number
  ): void => {
    const count = openTabIds.length
    if (count === 0) return

    if (e.key === 'ArrowRight') {
      e.preventDefault()
      const nextIdx = (index + 1) % count
      openPageInTab(openTabIds[nextIdx])
      focusTabByIndex(nextIdx)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      const prevIdx = (index - 1 + count) % count
      openPageInTab(openTabIds[prevIdx])
      focusTabByIndex(prevIdx)
    } else if (e.key === 'Home') {
      e.preventDefault()
      openPageInTab(openTabIds[0])
      focusTabByIndex(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      const lastIdx = count - 1
      openPageInTab(openTabIds[lastIdx])
      focusTabByIndex(lastIdx)
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && count > 1) {
      e.preventDefault()
      closeTab(tabId)
      const fallbackIdx = Math.min(index, count - 2)
      window.requestAnimationFrame(() => focusTabByIndex(fallbackIdx))
    }
  }

  return (
      <div className="h-screen w-screen flex flex-col bg-canvas-primary text-ink-primary overflow-hidden ambient-aurora-host">
        {/* Skip Link for Keyboard Accessibility (WCAG 2.4.1 / antislop R-39) */}
        <a
          href="#main-workspace"
          className="visually-hidden fixed top-2 left-2 z-50 px-3 py-1.5 rounded-[7px] btn-primary-sheen text-xs font-medium shadow-popover"
        >
          Skip to workspace
        </a>

        {/* Custom Precision Titlebar */}
        <Titlebar />

        {/* Main Desktop Body: Full-View Settings OR (Index Rail Sidebar + Main View) */}
        {activeMainView === 'settings' ? (
          <Suspense fallback={<LazyViewFallback label="Loading Settings…" />}>
            <SettingsView />
          </Suspense>
        ) : (
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <IndexRailSidebar collapsed={isSidebarCollapsed} />

            {activeMainView === 'ai-chat' ? (
              <Suspense fallback={<LazyViewFallback label="Loading AI Chat…" />}>
                <AIChatView />
              </Suspense>
            ) : activeMainView === 'learn' ? (
              <Suspense fallback={<LazyViewFallback label="Loading Learn…" />}>
                <LearnWorkbenchView />
              </Suspense>
            ) : activeMainView === 'companion' ? (
              <Suspense fallback={<LazyViewFallback label="Loading Companion…" />}>
                <CompanionView />
              </Suspense>
            ) : activeMainView === 'browser' ? (
              <Suspense fallback={<LazyViewFallback label="Loading Browser…" />}>
                <InAppBrowserView />
              </Suspense>
            ) : activeMainView === 'agent-board' ? (
              <Suspense fallback={<LazyViewFallback label="Loading Mission Control…" />}>
                <AgentMissionControlView />
              </Suspense>
            ) : (
              <main
                id="main-workspace"
                tabIndex={-1}
                aria-label="Workspace"
                className="flex-1 flex flex-col min-w-0 h-full overflow-hidden animate-view-enter focus:outline-none"
              >
                {/* Calm Multi-Tab Strip */}
                <div className="h-[36px] bg-surface-chrome/90 border-b border-border-hairline flex items-center justify-between px-2.5 select-none shrink-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <div
                      ref={tabStripRef}
                      className="flex items-center overflow-x-auto no-scrollbar py-1 min-w-0"
                    >
                      {/* display: contents keeps role="tablist" owning only role="tab" children while close buttons align cleanly */}
                      <div role="tablist" aria-label="Open tabs" className="contents">
                        {openTabIds.map((tabUri, idx) => {
                          const parsed = parseTabUri(tabUri)
                          const tabPage =
                            parsed.kind === 'page' ? pages.find((p) => p.id === parsed.pageId) : undefined
                          const wbManifest =
                            parsed.kind === 'workbench'
                              ? workbenchList.find((w) => w.id === parsed.workbenchId)
                              : undefined
                          const toolManifest =
                            parsed.kind === 'quick-tool'
                              ? quickToolList.find((t) => t.id === parsed.toolId)
                              : undefined
                          if (parsed.kind === 'page' && !tabPage) return null

                          const sec = tabPage
                            ? sections.find((s) => s.id === tabPage.sectionId)
                            : undefined
                          const marker = MARKER_META[sec?.color || 'cobalt']
                          const isActive = tabUri === resolvedActiveTabUri
                          const isDirty = tabPage ? dirtyPageIds.includes(tabPage.id) : false
                          const hasClose = openTabIds.length > 1
                          const tabTitle =
                            tabPage?.title ??
                            wbManifest?.shortName ??
                            toolManifest?.name ??
                            (parsed.kind === 'workbench' ? parsed.workbenchId : parsed.kind === 'quick-tool' ? parsed.toolId : tabUri)
                          const tabCode =
                            tabPage?.code ?? wbManifest?.code ?? toolManifest?.code ?? 'TAB'

                          return (
                            <button
                              key={tabUri}
                              type="button"
                              role="tab"
                              id={`workspace-tab-${tabUri}`}
                              aria-selected={isActive}
                              aria-controls="workbench-tabpanel"
                              tabIndex={isActive ? 0 : -1}
                              draggable
                              style={{ order: idx * 2 }}
                              onDragStart={(e) => {
                                setDraggingTabId(tabUri)
                                e.dataTransfer.effectAllowed = 'move'
                                e.dataTransfer.setData('text/plain', tabUri)
                              }}
                              onDragEnd={() => setDraggingTabId(null)}
                              onDragOver={(e) => {
                                e.preventDefault()
                                e.dataTransfer.dropEffect = 'move'
                              }}
                              onDrop={(e) => {
                                e.preventDefault()
                                const fromId =
                                  draggingTabId || e.dataTransfer.getData('text/plain')
                                if (fromId && fromId !== tabUri) reorderTabs(fromId, tabUri)
                                setDraggingTabId(null)
                              }}
                              onClick={() => activateTabUri(tabUri)}
                              onKeyDown={(e) => handleTabKeyDown(e, tabUri, idx)}
                              onAuxClick={(e) => {
                                if (e.button !== 1) return
                                e.preventDefault()
                                closeTab(tabUri)
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault()
                                setTabMenu({ pageId: tabUri, x: e.clientX, y: e.clientY })
                              }}
                              className={`h-[28px] pl-2.5 border-y border-l flex items-center gap-2 text-[12px] cursor-pointer transition-colors shrink-0 ${
                                hasClose ? 'pr-1.5 rounded-l-[7px]' : 'pr-2.5 rounded-[7px] border-r mr-1'
                              } ${draggingTabId === tabUri ? 'opacity-40' : ''} ${
                                isActive
                                  ? 'bg-surface-elevated border-border-hairline text-ink-primary font-medium shadow-[0_1px_2px_rgba(0,0,0,0.25)]'
                                  : 'bg-transparent border-transparent text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${marker.dotBg} ${
                                  isActive ? 'opacity-100' : 'opacity-45'
                                }`}
                              />
                              <span className="truncate max-w-[168px]">{tabTitle}</span>
                              {isDirty && (
                                <span
                                  role="img"
                                  title="Unsaved changes"
                                  aria-label="Unsaved changes"
                                  className="w-1.5 h-1.5 rounded-full bg-accent-amber shrink-0"
                                />
                              )}
                              <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                                {tabCode}
                              </span>
                            </button>
                          )
                        })}
                      </div>

                      {openTabIds.length > 1 &&
                        openTabIds.map((tabUri, idx) => {
                          const parsed = parseTabUri(tabUri)
                          const tabPage =
                            parsed.kind === 'page' ? pages.find((p) => p.id === parsed.pageId) : undefined
                          if (parsed.kind === 'page' && !tabPage) return null
                          const isActive = tabUri === resolvedActiveTabUri
                          const closeLabel =
                            tabPage?.title ??
                            (parsed.kind === 'workbench'
                              ? parsed.workbenchId
                              : parsed.kind === 'quick-tool'
                                ? parsed.toolId
                                : tabUri)
                          return (
                            <button
                              key={`${tabUri}-close`}
                              type="button"
                              style={{ order: idx * 2 + 1 }}
                              onClick={() => closeTab(tabUri)}
                              aria-label={`Close ${closeLabel}`}
                              title={`Close ${closeLabel}`}
                              className={`h-[28px] pr-2 pl-0.5 mr-1 rounded-r-[7px] border-y border-r flex items-center justify-center text-ink-muted hover:text-ink-primary transition-colors shrink-0 ${
                                draggingTabId === tabUri ? 'opacity-40' : ''
                              } ${
                                isActive
                                  ? 'bg-surface-elevated border-border-hairline shadow-[0_1px_2px_rgba(0,0,0,0.25)]'
                                  : 'bg-transparent border-transparent hover:bg-surface-hover/60'
                              }`}
                            >
                              <X size={11} aria-hidden="true" />
                            </button>
                          )
                        })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const secId = activePage?.sectionId || sections[0]?.id
                        if (secId) {
                          createPage({
                            sectionId: secId,
                            title: 'New Specification',
                            template: 'blank'
                          })
                        }
                      }}
                      title="Open new page"
                      aria-label="New page"
                      className="h-7 w-7 rounded-[7px] hover:bg-surface-hover flex items-center justify-center text-ink-muted hover:text-ink-primary transition-colors shrink-0"
                    >
                      <Plus size={13} aria-hidden="true" />
                    </button>

                    {/* Chevron appears only when tab strip overflows */}
                    {hasTabOverflow && <TabOverflowMenu />}
                  </div>

                  {/* Right Pane Indicator when Split-Pane is active */}
                  {splitPage && rightSplitMode === 'page' && !isBrowserSplitOpen && (
                    <div className="flex items-center gap-2 text-xs pl-3 border-l border-border-hairline shrink-0">
                      <Columns2 size={12.5} className="text-accent-cobalt" aria-hidden="true" />
                      <span className="text-ink-muted">Split:</span>
                      <select
                        aria-label="Split pane page"
                        value={splitPage.id}
                        onChange={(e) => openPageInTab(e.target.value, true)}
                        className="h-6 bg-surface-elevated border border-border-hairline rounded-[6px] px-2 text-xs text-ink-primary focus:border-accent-cobalt"
                      >
                        {pages.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} · {p.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => toggleSplitPane()}
                        title="Close split pane"
                        aria-label="Close split pane"
                        className="p-1 rounded-[5px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Primary & Optional Split-Pane Work Area */}
                <div
                  ref={workAreaRef}
                  id="workbench-tabpanel"
                  role="tabpanel"
                  aria-labelledby={resolvedActiveTabUri ? `workspace-tab-${resolvedActiveTabUri}` : undefined}
                  className="flex-1 flex min-h-0 overflow-hidden"
                >
                  {activeTarget.kind === 'workbench' ? (
                    <div
                      className="flex flex-col min-w-0 h-full overflow-hidden"
                      style={
                        splitTarget ||
                        isBrowserSplitOpen ||
                        rightSplitMode === 'repo-explorer' ||
                        rightSplitMode === 'diff' ||
                        rightSplitMode === 'ai-studio'
                          ? {
                              flexBasis: `${splitRatio * 100}%`,
                              flexGrow: 0,
                              flexShrink: 0
                            }
                          : { flex: '1 1 0%' }
                      }
                    >
                      <WorkbenchTabRouter
                        kind="workbench"
                        targetId={activeTarget.workbenchId}
                        instanceId={activeTarget.sessionId}
                        tabUri={activeTarget.uri}
                      />
                    </div>
                  ) : activeTarget.kind === 'quick-tool' ? (
                    <div
                      className="flex flex-col min-w-0 h-full overflow-hidden"
                      style={
                        splitTarget ||
                        isBrowserSplitOpen ||
                        rightSplitMode === 'repo-explorer' ||
                        rightSplitMode === 'diff' ||
                        rightSplitMode === 'ai-studio'
                          ? {
                              flexBasis: `${splitRatio * 100}%`,
                              flexGrow: 0,
                              flexShrink: 0
                            }
                          : { flex: '1 1 0%' }
                      }
                    >
                      <WorkbenchTabRouter
                        kind="quick-tool"
                        targetId={activeTarget.toolId}
                        instanceId={activeTarget.instanceId}
                        tabUri={activeTarget.uri}
                      />
                    </div>
                  ) : activePage ? (
                    <div
                      className="flex flex-col min-w-0 h-full overflow-hidden"
                      style={
                        splitTarget ||
                        isBrowserSplitOpen ||
                        rightSplitMode === 'repo-explorer' ||
                        rightSplitMode === 'diff' ||
                        rightSplitMode === 'ai-studio'
                          ? {
                              flexBasis: `${splitRatio * 100}%`,
                              flexGrow: 0,
                              flexShrink: 0
                            }
                          : { flex: '1 1 0%' }
                      }
                    >
                      <WorkbenchPane page={activePage} onActivate={() => setFocusedPane('primary')} />
                    </div>
                  ) : (
                    <div className="flex-1 flex items-center justify-center p-8 bg-canvas-primary">
                      <div className="max-w-md w-full p-6 rounded-[12px] bg-surface-elevated border border-border-hairline text-center space-y-4 shadow-card">
                        <h1 className="font-display text-lg font-bold text-ink-primary">
                          {notebooks.length === 0 ? 'Start a workspace' : 'No page open'}
                        </h1>
                        <p className="text-xs text-ink-secondary leading-relaxed pretty-text">
                          {notebooks.length === 0
                            ? 'Create a notebook to write technical specs, draw offline diagrams, or plan project milestones.'
                            : 'Select a page from the sidebar or create a new specification page.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          {notebooks.length === 0 ? (
                            <Button
                              variant="primary"
                              size="md"
                              onClick={() => {
                                void (async () => {
                                  const nb = await window.noteitAPI.createNotebook({
                                    name: 'Engineering Workspace',
                                    icon: 'svg:compass',
                                    color: 'cobalt'
                                  })
                                  const snap = await window.noteitAPI.getWorkspace()
                                  const defaultSec =
                                    snap.sections.find((s) => s.notebookId === nb.id) ??
                                    (await window.noteitAPI.createSection({
                                      notebookId: nb.id,
                                      name: 'General Specs',
                                      color: 'cobalt'
                                    }))
                                  await createPage({
                                    sectionId: defaultSec.id,
                                    title: 'Untitled Page',
                                    icon: 'svg:doc',
                                    mode: 'block'
                                  })
                                })()
                              }}
                            >
                              Create First Notebook
                            </Button>
                          ) : (
                            sections[0] && (
                              <Button
                                variant="primary"
                                size="md"
                                onClick={() =>
                                  void createPage({
                                    sectionId: sections[0].id,
                                    title: 'Untitled Page',
                                    icon: 'svg:doc',
                                    mode: 'block'
                                  })
                                }
                              >
                                Create Page
                              </Button>
                            )
                          )}
                          <Button
                            variant="secondary"
                            size="md"
                            onClick={() => setActiveMainView('settings', 'ai-providers')}
                          >
                            Configure AI Providers
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                  {(splitTarget ||
                    isBrowserSplitOpen ||
                    rightSplitMode === 'repo-explorer' ||
                    rightSplitMode === 'diff' ||
                    rightSplitMode === 'ai-studio') && (
                    <>
                      <div
                        role="separator"
                        aria-orientation="vertical"
                        aria-label="Resize split pane"
                        tabIndex={0}
                        aria-valuenow={Math.round(splitRatio * 100)}
                        aria-valuemin={20}
                        aria-valuemax={80}
                        title="Drag to resize split pane, double-click to reset"
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft') {
                            e.preventDefault()
                            setSplitRatio(splitRatio - 0.02)
                          } else if (e.key === 'ArrowRight') {
                            e.preventDefault()
                            setSplitRatio(splitRatio + 0.02)
                          } else if (e.key === 'Home') {
                            e.preventDefault()
                            setSplitRatio(0.2)
                          } else if (e.key === 'End') {
                            e.preventDefault()
                            setSplitRatio(0.8)
                          } else if (e.key === 'Enter') {
                            e.preventDefault()
                            setSplitRatio(SPLIT_RATIO_DEFAULT)
                          }
                        }}
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId)
                          setIsDividerDragging(true)
                        }}
                        onPointerMove={(e) => {
                          if (!isDividerDragging) return
                          const rect = workAreaRef.current?.getBoundingClientRect()
                          if (!rect || rect.width === 0) return
                          setSplitRatio((e.clientX - rect.left) / rect.width)
                        }}
                        onPointerUp={(e) => {
                          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                            e.currentTarget.releasePointerCapture(e.pointerId)
                          }
                          setIsDividerDragging(false)
                        }}
                        onPointerCancel={() => setIsDividerDragging(false)}
                        onDoubleClick={() => setSplitRatio(SPLIT_RATIO_DEFAULT)}
                        className={`w-1 shrink-0 cursor-col-resize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cobalt ${
                          isDividerDragging
                            ? 'bg-accent-cobalt'
                            : 'bg-border-hairline hover:bg-accent-cobalt/60'
                        }`}
                      />
                      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
                        <Suspense fallback={<LazyViewFallback label="Loading Split Pane…" />}>
                          {isBrowserSplitOpen ? (
                            <InAppBrowserView isSplitMode />
                          ) : rightSplitMode === 'ai-studio' ? (
                            <AIChatView isSplitMode />
                          ) : rightSplitMode === 'repo-explorer' ? (
                            <RepoExplorerTree isSplitMode />
                          ) : rightSplitMode === 'diff' ? (
                            <RepoDiffInspectorPane />
                          ) : splitTarget?.kind === 'workbench' ? (
                            <WorkbenchTabRouter
                              kind="workbench"
                              targetId={splitTarget.workbenchId}
                              instanceId={splitTarget.sessionId}
                              tabUri={splitTarget.uri}
                            />
                          ) : splitTarget?.kind === 'quick-tool' ? (
                            <WorkbenchTabRouter
                              kind="quick-tool"
                              targetId={splitTarget.toolId}
                              instanceId={splitTarget.instanceId}
                              tabUri={splitTarget.uri}
                            />
                          ) : splitPage ? (
                            <WorkbenchPane
                              page={splitPage}
                              isSplitPane
                              onActivate={() => setFocusedPane('split')}
                            />
                          ) : null}
                        </Suspense>
                      </div>
                    </>
                  )}
                </div>
              </main>
            )}
          </div>
        )}

        {/* Embedded ConPTY / Subprocess Terminal Drawer (Ctrl+`) */}
        <Suspense fallback={null}>
          <BottomTerminalDrawer />
        </Suspense>

        {/* Bottom Monospace Telemetry Status Bar */}
        <TelemetryStatusBar />

        {/* Command Palette & FTS5 Instant Search Modal (Ctrl+K) */}
        <CommandPalette />

        {/* Keyboard Shortcuts Cheatsheet Modal (Ctrl+/) */}
        <ShortcutCheatsheetModal />
        {isQuickToolDrawerOpen && <QuickToolDrawer />}

        {/* Slide-over Mission Briefing Command Deck (Ctrl+Shift+D) */}
        {missionBriefingPage && (
          <Suspense fallback={null}>
            <MissionBriefingDrawer
              page={missionBriefingPage}
              isOpen={Boolean(missionBriefingPage)}
              onClose={closeMissionBriefing}
            />
          </Suspense>
        )}

        {/* Tab Context Menu */}
        {tabMenu && (
          <TabContextMenu
            pageId={tabMenu.pageId}
            x={tabMenu.x}
            y={tabMenu.y}
            onClose={() => setTabMenu(null)}
          />
        )}

        {/* Always-Mounted Live-Region Toast Notification */}
        <div
          role={toastTone === 'error' ? 'alert' : 'status'}
          aria-live={toastTone === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className="fixed bottom-10 right-4 z-50 pointer-events-none"
        >
          {toastMessage && (
            <div className="px-3.5 py-2.5 rounded-[10px] bg-surface-elevated border border-border-hairline shadow-popover text-xs font-medium text-ink-primary flex items-center gap-2.5 animate-toast-enter">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  toastTone === 'error' ? 'bg-accent-rose' : 'bg-accent-emerald'
                }`}
                aria-hidden="true"
              />
              <span>{toastMessage}</span>
            </div>
          )}
        </div>
      </div>
  )
}
