import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  CalendarDays,
  Columns2,
  Database,
  FileDown,
  FilePlus,
  FolderDown,
  GanttChart,
  Globe,
  GraduationCap,
  HelpCircle,
  Keyboard,
  LayoutGrid,
  MessageSquare,
  Moon,
  PanelRight,
  Radio,
  Search,
  Send,
  Settings,
  Sun,
  Terminal,
  Wrench,
  Layers,
  X
} from 'lucide-react'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useTerminalStore } from '@renderer/stores/useTerminalStore'
import { useShallow } from 'zustand/react/shallow'
import { filterPaletteWorkbenchesAndTools } from './palette-search'
import type { WorkbenchArtifact, WorkbenchManifest, QuickToolManifest } from '@shared/types/workbench'
import { MARKER_META } from '@renderer/lib/marker-colors'
import { SHORTCUT_BY_ID } from '@renderer/lib/shortcuts'
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EntityIcon,
  Kbd,
  cn
} from '@renderer/components/ui'
import type { SearchResultItem } from '@shared/types/domain'

interface PaletteAction {
  id: string
  label: string
  keywords: string
  shortcut?: string
  transfersFocus?: boolean
  icon: React.ReactNode
  run: () => void | Promise<void>
}

interface PaletteSearchResult extends SearchResultItem {
  score?: number
  searchSource?: 'hybrid' | 'vector' | 'fts5'
  matchedHeading?: string
  matchedBlockId?: string
}

type NavigableItem =
  | { kind: 'action'; id: string; action: PaletteAction }
  | { kind: 'workbench'; id: string; workbench: WorkbenchManifest }
  | { kind: 'quick-tool'; id: string; tool: QuickToolManifest }
  | { kind: 'artifact'; id: string; artifact: WorkbenchArtifact }
  | { kind: 'page'; id: string; result: PaletteSearchResult }

export const CommandPalette: React.FC = () => {
  const {
    isCommandPaletteOpen,
    commandPaletteInitialMode,
    setCommandPaletteOpen,
    setShortcutCheatsheetOpen,
    openMissionBriefing,
    sections,
    activeNotebookId,
    activePageId,
    openPageInTab,
    openWorkbenchTab,
    openQuickToolTab,
    requestScrollToBlock,
    createPage,
    loadWorkspace,
    toggleSplitPane,
    toggleTheme,
    theme,
    setActiveMainView,
    toggleAiStudioSplitPane,
    openHelpCenter,
    showToast
  } = useWorkspaceStore()

  const { workbenches, quickTools, openToolDrawer } = useWorkbenchStore(
    useShallow((s) => ({
      workbenches: s.workbenches,
      quickTools: s.quickTools,
      openToolDrawer: s.openToolDrawer
    }))
  )

  const toggleTerminalDrawer = useTerminalStore((s) => s.toggleDrawer)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PaletteSearchResult[]>([])
  const [artifactResults, setArtifactResults] = useState<WorkbenchArtifact[]>([])
  const [activeItemId, setActiveItemId] = useState<string | null>(null)
  const [isSemanticSearching, setIsSemanticSearching] = useState(false)

  const listboxId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const suppressRestoreFocusRef = useRef(false)
  const optionRefs = useRef<Record<string, HTMLElement | null>>({})
  const userNavigatedRef = useRef(false)
  const requestSeqRef = useRef(0)

  const trimmedQuery = query.trimStart()
  const isCommandMode = trimmedQuery.startsWith('>')
  const cleanQuery = (isCommandMode ? trimmedQuery.slice(1) : query).trim().toLowerCase()

  useEffect(() => {
    if (!isCommandPaletteOpen) return
    if (isCommandMode) {
      setResults([])
      setArtifactResults([])
      setIsSemanticSearching(false)
      return
    }
    const seq = ++requestSeqRef.current
    userNavigatedRef.current = false
    let active = true

    // Stage 1: Instant FTS5 keyword search (<10ms)
    window.noteitAPI.searchWorkspace(query).then((ftsRes) => {
      if (!active || requestSeqRef.current !== seq) return
      setResults(ftsRes)
    })

    if (window.noteitAPI?.workbench && query.trim().length > 0) {
      window.noteitAPI.workbench.searchArtifacts(query, 8).then((arts) => {
        if (!active || requestSeqRef.current !== seq) return
        setArtifactResults(arts)
      })
    } else {
      setArtifactResults([])
    }

    // Stage 2: Debounced Hybrid Semantic RRF merge (query >= 3 chars)
    const cleanText = query.trim()
    if (cleanText.length < 3 || !window.noteitAPI?.semanticSearchWorkspace) {
      setIsSemanticSearching(false)
      return () => {
        active = false
      }
    }

    setIsSemanticSearching(true)
    const timer = setTimeout(() => {
      void window.noteitAPI
        .semanticSearchWorkspace(cleanText, 8)
        .then((semHits) => {
          if (!active || requestSeqRef.current !== seq) return
          setResults((prev) => {
            const semById = new Map(semHits.map((h) => [h.pageId, h]))
            const prevById = new Map(prev.map((r) => [r.pageId, r]))

            // If user already moved selection with arrows, never reorder Stage 1 items above cursor
            if (userNavigatedRef.current) {
              const enriched = prev.map((r) => {
                const sh = semById.get(r.pageId)
                return sh
                  ? {
                      ...r,
                      searchSource: sh.source,
                      matchedHeading: sh.matchedHeading,
                      matchedBlockId: sh.matchedBlockId
                    }
                  : r
              })
              const appended: PaletteSearchResult[] = semHits
                .filter((sh) => !prevById.has(sh.pageId))
                .map((sh) => ({
                  pageId: sh.pageId,
                  pageCode: sh.pageCode,
                  title: sh.title,
                  mode: 'block' as const,
                  sectionId: '',
                  notebookName: '',
                  sectionName: sh.sectionName || '',
                  sectionColor: sh.sectionColor || 'cobalt',
                  icon: sh.icon || '📄',
                  tags: [],
                  updatedAt: 0,
                  snippet: sh.snippet,
                  score: sh.score,
                  searchSource: sh.source,
                  matchedHeading: sh.matchedHeading,
                  matchedBlockId: sh.matchedBlockId
                }))
              return [...enriched, ...appended]
            }

            // Otherwise, merge in RRF order cleanly
            const merged: PaletteSearchResult[] = []
            const seen = new Set<string>()
            for (const sh of semHits) {
              seen.add(sh.pageId)
              const existing = prevById.get(sh.pageId)
              merged.push({
                pageId: sh.pageId,
                pageCode: sh.pageCode,
                title: sh.title,
                mode: existing?.mode || 'block',
                sectionId: existing?.sectionId || '',
                notebookName: existing?.notebookName || '',
                sectionName: existing?.sectionName || sh.sectionName || '',
                sectionColor: existing?.sectionColor || sh.sectionColor || 'cobalt',
                icon: existing?.icon || sh.icon || '📄',
                tags: existing?.tags || [],
                updatedAt: existing?.updatedAt || 0,
                snippet: sh.snippet || existing?.snippet || '',
                score: sh.score,
                searchSource: sh.source,
                matchedHeading: sh.matchedHeading,
                matchedBlockId: sh.matchedBlockId
              })
            }
            for (const r of prev) {
              if (!seen.has(r.pageId)) merged.push(r)
            }
            return merged
          })
        })
        .finally(() => {
          if (active && requestSeqRef.current === seq) setIsSemanticSearching(false)
        })
    }, 220)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query, isCommandMode, isCommandPaletteOpen])

  const defaultSection =
    sections.find((s) => s.notebookId === activeNotebookId) || sections[0]

  const actions = useMemo<PaletteAction[]>(() => {
    const handleQuickCreate = async (
      template: 'blank' | 'dbml' | 'roadmap' | 'canvas'
    ): Promise<void> => {
      if (!defaultSection) return
      await createPage({
        sectionId: defaultSection.id,
        title:
          template === 'dbml'
            ? 'New DBML Schema'
            : template === 'roadmap'
              ? 'Master Gantt & Roadmap'
              : template === 'canvas'
                ? 'New Spatial Canvas'
                : 'New Specification',
        template
      })
    }

    const handleOpenDailyNote = async (): Promise<void> => {
      const page = await window.noteitAPI.openDailyNote()
      await loadWorkspace()
      openPageInTab(page.id)
    }

    const handleExportPage = async (): Promise<void> => {
      if (!activePageId) {
        showToast('No active page to export')
        return
      }
      const result = await window.noteitAPI.exportMarkdown({
        scope: 'page',
        pageId: activePageId
      })
      showToast(
        result.saved && result.filePath
          ? `Markdown saved: ${result.filePath}`
          : 'Page export canceled'
      )
    }

    const handleExportWorkspace = async (): Promise<void> => {
      const result = await window.noteitAPI.exportMarkdown({ scope: 'workspace' })
      showToast(
        result.saved && result.filePath
          ? `${result.fileCount ?? 0} pages exported to ${result.filePath}`
          : 'Workspace export canceled'
      )
    }

    return [
      {
        id: 'create-blank',
        label: 'New Block Document',
        keywords: 'create new page doc block specification',
        icon: <FilePlus size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => handleQuickCreate('blank')
      },
      {
        id: 'create-dbml',
        label: 'New DBML Schema',
        keywords: 'create database schema dbml table sql',
        icon: <Database size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => handleQuickCreate('dbml')
      },
      {
        id: 'create-roadmap',
        label: 'New Gantt Roadmap',
        keywords: 'create gantt chart roadmap timeline project',
        icon: <GanttChart size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => handleQuickCreate('roadmap')
      },
      {
        id: 'create-canvas',
        label: 'New Spatial Canvas',
        keywords: 'create spatial canvas diagram board',
        icon: <LayoutGrid size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => handleQuickCreate('canvas')
      },
      {
        id: 'daily-note',
        label: "Open Today's Daily Note",
        keywords: 'daily note today journal log',
        shortcut: SHORTCUT_BY_ID['open-daily-note'].keys,
        icon: <CalendarDays size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: handleOpenDailyNote
      },
      {
        id: 'dispatch-spec',
        label: 'Dispatch Spec to Agent',
        keywords: 'dispatch agent mission briefing cli worktree ade',
        shortcut: SHORTCUT_BY_ID['dispatch-spec'].keys,
        transfersFocus: true,
        icon: <Send size={13} className="text-accent-cobalt shrink-0" aria-hidden="true" />,
        run: () => {
          setActiveMainView('workspace')
          openMissionBriefing()
        }
      },
      {
        id: 'open-mission-control',
        label: 'Open Mission Control',
        keywords: 'agent board mission control sessions worktree',
        shortcut: SHORTCUT_BY_ID['toggle-mission-control'].keys,
        transfersFocus: true,
        icon: <Radio size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('agent-board')
      },
      {
        id: 'toggle-terminal',
        label: 'Toggle Terminal Drawer',
        keywords: 'terminal drawer shell cli ade pty',
        shortcut: SHORTCUT_BY_ID['toggle-terminal'].keys,
        transfersFocus: true,
        icon: <Terminal size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => toggleTerminalDrawer()
      },
      {
        id: 'toggle-split',
        label: 'Toggle Split-Pane',
        keywords: 'split pane dual view side by side',
        icon: <Columns2 size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => toggleSplitPane()
      },
      {
        id: 'toggle-theme',
        label: `Switch Theme (${theme === 'dark' ? 'Light' : 'Dark'})`,
        keywords: 'theme dark light appearance archival obsidian',
        icon:
          theme === 'dark' ? (
            <Sun size={13} className="text-ink-muted shrink-0" aria-hidden="true" />
          ) : (
            <Moon size={13} className="text-ink-muted shrink-0" aria-hidden="true" />
          ),
        run: () => toggleTheme()
      },
      {
        id: 'export-page',
        label: 'Export Page (.md)',
        keywords: 'export markdown file page',
        icon: <FileDown size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: handleExportPage
      },
      {
        id: 'export-workspace',
        label: 'Export Workspace (.md)',
        keywords: 'export markdown all pages workspace backup',
        icon: <FolderDown size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: handleExportWorkspace
      },
      {
        id: 'open-ai-chat',
        label: 'Open AI Chat',
        keywords: 'ai chat assistant llm prompt',
        shortcut: SHORTCUT_BY_ID['toggle-ai-chat'].keys,
        transfersFocus: true,
        icon: <MessageSquare size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('ai-chat')
      },
      {
        id: 'toggle-ai-split',
        label: 'Toggle AI Chat Split Pane',
        keywords: 'ai chat split pane copilot side by side',
        shortcut: SHORTCUT_BY_ID['toggle-ai-split'].keys,
        transfersFocus: true,
        icon: <PanelRight size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => toggleAiStudioSplitPane()
      },
      {
        id: 'open-browser',
        label: 'Open Reference Web',
        keywords: 'web browser reference docs url',
        shortcut: SHORTCUT_BY_ID['toggle-browser'].keys,
        transfersFocus: true,
        icon: <Globe size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('browser')
      },
      {
        id: 'open-learn',
        label: 'Open Learn & Knowledge Graph',
        keywords: 'learn study tutor quiz practice knowledge graph',
        transfersFocus: true,
        icon: <GraduationCap size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('learn')
      },
      {
        id: 'open-voice-companion',
        label: 'Open Companion',
        keywords: 'voice companion assistant hermes airi talk mic tts',
        transfersFocus: true,
        icon: <AudioLines size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('companion')
      },
      {
        id: 'open-ai-providers',
        label: 'AI Providers & CLI Bridges',
        keywords: 'ai provider api key custom openai anthropic claude cli gemini codex',
        transfersFocus: true,
        icon: <Settings size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('settings', 'ai-providers')
      },
      {
        id: 'open-settings',
        label: 'Settings & Theme Studio',
        keywords: 'settings preferences theme studio config',
        shortcut: SHORTCUT_BY_ID['toggle-settings'].keys,
        transfersFocus: true,
        icon: <Settings size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setActiveMainView('settings', 'appearance')
      },
      {
        id: 'keyboard-shortcuts',
        label: 'Keyboard Shortcuts',
        keywords: 'keyboard shortcuts hotkeys cheatsheet keybindings help',
        shortcut: SHORTCUT_BY_ID['shortcut-cheatsheet'].keys,
        transfersFocus: true,
        icon: <Keyboard size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => setShortcutCheatsheetOpen(true)
      },
      {
        id: 'help-center',
        label: 'Help Center',
        keywords: 'help documentation guide manual',
        icon: <HelpCircle size={13} className="text-ink-muted shrink-0" aria-hidden="true" />,
        run: () => void openHelpCenter()
      }
    ]
  }, [
    activePageId,
    createPage,
    defaultSection,
    loadWorkspace,
    openHelpCenter,
    openMissionBriefing,
    openPageInTab,
    setActiveMainView,
    setShortcutCheatsheetOpen,
    showToast,
    theme,
    toggleSplitPane,
    toggleTerminalDrawer,
    toggleTheme
  ])

  const filteredActions = useMemo(() => {
    if (!cleanQuery) return actions
    return actions.filter(
      (action) =>
        action.label.toLowerCase().includes(cleanQuery) ||
        action.keywords.toLowerCase().includes(cleanQuery)
    )
  }, [actions, cleanQuery])

  const { workbenches: matchedWorkbenches, tools: matchedTools } = useMemo(
    () => filterPaletteWorkbenchesAndTools(cleanQuery, workbenches, quickTools),
    [cleanQuery, workbenches, quickTools]
  )

  const navigableItems = useMemo<NavigableItem[]>(() => {
    const items: NavigableItem[] = []
    for (const wb of matchedWorkbenches) {
      items.push({ kind: 'workbench', id: `wb:${wb.id}`, workbench: wb })
    }
    for (const tool of matchedTools) {
      items.push({ kind: 'quick-tool', id: `tool:${tool.id}`, tool })
    }
    for (const action of filteredActions) {
      items.push({ kind: 'action', id: `action:${action.id}`, action })
    }
    if (!isCommandMode) {
      for (const art of artifactResults) {
        items.push({ kind: 'artifact', id: `artifact:${art.id}`, artifact: art })
      }
      for (const result of results) {
        items.push({
          kind: 'page',
          id: `page:${result.pageId}`,
          result
        })
      }
    }
    return items
  }, [matchedWorkbenches, matchedTools, filteredActions, isCommandMode, artifactResults, results])

  useEffect(() => {
    if (isCommandPaletteOpen && commandPaletteInitialMode === 'command') {
      setQuery((prev) => (prev.startsWith('>') ? prev : '>'))
    }
  }, [isCommandPaletteOpen, commandPaletteInitialMode])

  // Identity-pinned selection: preserve activeItemId across async Stage 2 merges
  useEffect(() => {
    if (!isCommandPaletteOpen) {
      setQuery('')
      setArtifactResults([])
      setActiveItemId(null)
      userNavigatedRef.current = false
      return
    }
    if (navigableItems.length === 0) {
      setActiveItemId(null)
      return
    }
    setActiveItemId((prev) =>
      prev && navigableItems.some((item) => item.id === prev) ? prev : navigableItems[0].id
    )
  }, [isCommandPaletteOpen, navigableItems])

  const activeIndex = useMemo(
    () => (activeItemId ? navigableItems.findIndex((item) => item.id === activeItemId) : -1),
    [activeItemId, navigableItems]
  )
  const activeItem = activeIndex >= 0 ? navigableItems[activeIndex] : undefined

  useEffect(() => {
    if (!activeItem) return
    optionRefs.current[activeItem.id]?.scrollIntoView({ block: 'nearest' })
  }, [activeItem])

  const closePalette = (transfersFocus = false): void => {
    suppressRestoreFocusRef.current = transfersFocus
    setCommandPaletteOpen(false)
  }

  const executeItem = (item: NavigableItem, altKey = false): void => {
    if (item.kind === 'action') {
      closePalette(Boolean(item.action.transfersFocus))
      void item.action.run()
      return
    }
    if (item.kind === 'workbench') {
      closePalette(false)
      void openWorkbenchTab(item.workbench.id, { inSplitPane: altKey })
      return
    }
    if (item.kind === 'quick-tool') {
      closePalette(false)
      if (altKey) {
        openQuickToolTab(item.tool.id, { inSplitPane: true })
      } else {
        openToolDrawer(item.tool.id)
      }
      return
    }
    if (item.kind === 'artifact') {
      closePalette(false)
      void openWorkbenchTab(item.artifact.workbenchId, {
        projectId: item.artifact.projectId ?? undefined,
        artifactId: item.artifact.id,
        inSplitPane: altKey
      })
      return
    }
    closePalette(false)
    setActiveMainView('workspace')
    openPageInTab(item.result.pageId, altKey)
    if (item.result.matchedBlockId) {
      requestScrollToBlock(item.result.pageId, item.result.matchedBlockId)
    }
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (navigableItems.length === 0) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      userNavigatedRef.current = true
      const next = activeIndex < 0 ? 0 : (activeIndex + 1) % navigableItems.length
      setActiveItemId(navigableItems[next].id)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      userNavigatedRef.current = true
      const next = activeIndex <= 0 ? navigableItems.length - 1 : activeIndex - 1
      setActiveItemId(navigableItems[next].id)
    } else if (e.key === 'Home') {
      e.preventDefault()
      userNavigatedRef.current = true
      setActiveItemId(navigableItems[0].id)
    } else if (e.key === 'End') {
      e.preventDefault()
      userNavigatedRef.current = true
      setActiveItemId(navigableItems[navigableItems.length - 1].id)
    } else if (e.key === 'Enter' && activeItem) {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return
      e.preventDefault()
      executeItem(activeItem, e.altKey)
    }
  }

  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    navigableItems.forEach((item, idx) => map.set(item.id, idx))
    return map
  }, [navigableItems])

  return (
    <Dialog
      open={isCommandPaletteOpen}
      onOpenChange={(open) => {
        if (!open) suppressRestoreFocusRef.current = false
        setCommandPaletteOpen(open)
      }}
    >
      <DialogContent
        data-command-palette
        showCloseButton={false}
        size="xl"
        aria-label="Command Palette"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
        onCloseAutoFocus={(e) => {
          if (suppressRestoreFocusRef.current) {
            e.preventDefault()
            suppressRestoreFocusRef.current = false
          }
        }}
        className="top-[14%] translate-y-0 p-0 overflow-hidden select-none"
      >
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search workspace pages and DBML schemas, or type &gt; to filter quick actions.
        </DialogDescription>

        {/* Top Search Combobox */}
        <div className="px-4 py-3 bg-surface-chrome/90 border-b border-border-hairline flex items-center gap-3">
          <Search size={15} className="text-accent-cobalt shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={isCommandPaletteOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `${listboxId}-${activeItem.id}` : undefined}
            aria-label="Search pages or type > for commands"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search pages, DBML tables, tags, or type > for commands…"
            className="flex-1 bg-transparent text-[13.5px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
          />
          <Kbd>Esc</Kbd>
          <button
            type="button"
            onClick={() => closePalette(false)}
            aria-label="Close command palette"
            className="p-1 rounded-[6px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary transition-colors"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Listbox: Quick Actions + FTS5 Search Results */}
        <div
          id={listboxId}
          role="listbox"
          aria-label="Commands and search results"
          className="max-h-[66vh] overflow-y-auto"
        >
          {/* Quick Workbench Commands */}
          <div className="p-3 bg-surface-chrome/40 border-b border-border-subtle">
            <div className="px-1 pb-2 text-[11px] font-medium text-ink-muted flex items-center justify-between">
              <span>
                {isCommandMode
                  ? `Commands (${filteredActions.length})`
                  : `Quick actions (${filteredActions.length})`}
              </span>
              {!isCommandMode && (
                <span className="text-[10.5px] font-mono">Tip: prefix &gt; for commands only</span>
              )}
            </div>

            {filteredActions.length === 0 ? (
              <div className="py-4 text-center text-xs text-ink-muted">
                No commands match <span className="font-mono text-accent-amber">&quot;{cleanQuery}&quot;</span>.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {filteredActions.map((action) => {
                  const itemId = `action:${action.id}`
                  const flatIdx = indexById.get(itemId) ?? -1
                  const isSelected = flatIdx === activeIndex
                  return (
                    <button
                      key={action.id}
                      id={`${listboxId}-${itemId}`}
                      ref={(el) => {
                        optionRefs.current[itemId] = el
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveItemId(itemId)}
                      onClick={() =>
                        executeItem({ kind: 'action', id: itemId, action })
                      }
                      className={cn(
                        'px-2.5 py-2 rounded-[8px] border text-xs text-ink-primary flex items-center justify-between gap-2 transition-colors text-left',
                        isSelected
                          ? 'bg-surface-hover border-accent-cobalt/60 ring-1 ring-accent-cobalt/50'
                          : 'bg-surface-elevated hover:bg-surface-hover border-border-hairline'
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {action.icon}
                        <span className="truncate">{action.label}</span>
                      </span>
                      {action.shortcut && (
                        <Kbd className="text-[9.5px] px-1 py-0">{action.shortcut}</Kbd>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Workbenches & Quick Tools */}
          {(matchedWorkbenches.length > 0 || matchedTools.length > 0) && (
            <div className="px-3 py-2 border-b border-border-hairline space-y-2">
              {matchedWorkbenches.length > 0 && (
                <div>
                  <div className="text-[10.5px] font-medium text-ink-muted mb-1 px-1">
                    Workbenches ({matchedWorkbenches.length})
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {matchedWorkbenches.map((wb) => {
                      const itemId = `wb:${wb.id}`
                      const isSelected = (indexById.get(itemId) ?? -1) === activeIndex
                      return (
                        <button
                          key={wb.id}
                          id={`${listboxId}-${itemId}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setActiveItemId(itemId)}
                          onClick={(e) => executeItem({ kind: 'workbench', id: itemId, workbench: wb }, e.altKey)}
                          className={cn(
                            'px-2.5 py-2 rounded-[7px] text-left flex items-center justify-between gap-2 text-[12px] border transition-colors',
                            isSelected
                              ? 'bg-surface-hover border-accent-cobalt/50 text-ink-primary'
                              : 'bg-surface-elevated border-border-hairline text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Layers size={13} className="text-ink-secondary shrink-0" aria-hidden="true" />
                            <span className="truncate font-medium">{wb.name}</span>
                          </span>
                          <span className="font-mono text-[10px] text-ink-muted shrink-0">{wb.code}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {matchedTools.length > 0 && (
                <div>
                  <div className="text-[10.5px] font-medium text-ink-muted mb-1 px-1">
                    Quick Tools ({matchedTools.length})
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {matchedTools.slice(0, 8).map((tool) => {
                      const itemId = `tool:${tool.id}`
                      const isSelected = (indexById.get(itemId) ?? -1) === activeIndex
                      return (
                        <button
                          key={tool.id}
                          id={`${listboxId}-${itemId}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setActiveItemId(itemId)}
                          onClick={(e) => executeItem({ kind: 'quick-tool', id: itemId, tool }, e.altKey)}
                          className={cn(
                            'px-2.5 py-2 rounded-[7px] text-left flex items-center justify-between gap-2 text-[12px] border transition-colors',
                            isSelected
                              ? 'bg-surface-hover border-accent-cobalt/50 text-ink-primary'
                              : 'bg-surface-elevated border-border-hairline text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Wrench size={12.5} className="text-ink-secondary shrink-0" aria-hidden="true" />
                            <span className="truncate">{tool.name}</span>
                          </span>
                          <span className="font-mono text-[10px] text-ink-muted shrink-0">{tool.code}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Workbench Artifacts Search Results */}
          {!isCommandMode && artifactResults.length > 0 && (
            <div className="px-2 pt-2 space-y-0.5">
              <div className="px-2.5 py-1 text-[11px] font-medium text-ink-muted">
                Workbench Artifacts ({artifactResults.length})
              </div>
              {artifactResults.map((art) => {
                const itemId = `artifact:${art.id}`
                const isSelected = (indexById.get(itemId) ?? -1) === activeIndex
                return (
                  <div
                    key={art.id}
                    id={`${listboxId}-${itemId}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveItemId(itemId)}
                    onClick={(e) => executeItem({ kind: 'artifact', id: itemId, artifact: art }, e.altKey)}
                    className={cn(
                      'px-3 py-2 rounded-[8px] cursor-pointer transition-colors flex items-center justify-between gap-3',
                      isSelected ? 'bg-surface-hover ring-1 ring-accent-cobalt/50' : 'hover:bg-surface-hover'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-ink-primary truncate">{art.name}</div>
                      <div className="text-[11px] text-ink-muted truncate">{art.description || art.plainText}</div>
                    </div>
                    <Badge tone="neutral" className="font-mono text-[10px] shrink-0">
                      {art.type}
                    </Badge>
                  </div>
                )
              })}
            </div>
          )}

          {/* FTS5 Full-Text Search Results */}
          {!isCommandMode && (
            <div className="p-2 space-y-0.5">
              <div className="px-2.5 py-1.5 text-[11px] font-medium text-ink-muted flex items-center justify-between">
                <span className="tabular-nums flex items-center gap-2">
                  <span>Search results ({results.length})</span>
                  {isSemanticSearching && (
                    <span className="font-mono text-[10px] text-accent-cobalt">
                      Searching semantically…
                    </span>
                  )}
                </span>
                <span className="text-[10.5px]">Enter / Click to open · Alt+Enter for split</span>
              </div>

              {results.length === 0 ? (
                <div className="py-8 text-center text-xs text-ink-secondary">
                  No pages or schemas match{' '}
                  <span className="font-mono text-accent-amber">&quot;{query}&quot;</span>.
                </div>
              ) : (
                results.map((item) => {
                  const marker = MARKER_META[item.sectionColor || 'cobalt']
                  const itemId = `page:${item.pageId}`
                  const flatIdx = indexById.get(itemId) ?? -1
                  const isSelected = flatIdx === activeIndex

                  return (
                    <div
                      key={item.pageId}
                      id={`${listboxId}-${itemId}`}
                      ref={(el) => {
                        optionRefs.current[itemId] = el
                      }}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveItemId(itemId)}
                      onClick={(e) =>
                        executeItem({ kind: 'page', id: itemId, result: item }, e.altKey)
                      }
                      className={cn(
                        'px-3 py-2.5 rounded-[8px] cursor-pointer transition-colors flex items-start justify-between gap-3',
                        isSelected
                          ? 'bg-surface-hover ring-1 ring-accent-cobalt/50'
                          : 'hover:bg-surface-hover'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span aria-hidden="true" className={`w-2 h-2 rounded-[3px] shrink-0 ${marker.dotBg}`} />
                          <EntityIcon icon={item.icon} kind="page" size={12.5} className="text-ink-muted" />
                          <span className="font-medium text-[13px] text-ink-primary truncate">
                            {item.title}
                          </span>
                          <Badge
                            tone={item.sectionColor || 'cobalt'}
                            className="font-mono text-[10px]"
                          >
                            {item.pageCode}
                          </Badge>
                          {item.searchSource && item.searchSource !== 'fts5' && (
                            <Badge tone="neutral" size="sm" className="font-mono text-[9.5px]">
                              {item.searchSource === 'hybrid' ? 'Hybrid' : 'Semantic'}
                            </Badge>
                          )}
                          {item.matchedHeading && (
                            <span className="font-mono text-[10.5px] text-ink-muted truncate max-w-[160px]">
                              § {item.matchedHeading}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11.5px] text-ink-secondary line-clamp-1">
                          {item.snippet}
                        </p>
                      </div>

                      <div className="text-right shrink-0 text-[11px] text-ink-muted">
                        <div>{item.notebookName}</div>
                        <div className={marker.text}>{item.sectionName}</div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
