import React, { useCallback, useMemo, useState } from 'react'
import {
  AudioLines,
  FileText,
  Globe,
  GraduationCap,
  Hash,
  HelpCircle,
  MessageSquare,
  PanelLeftOpen,
  Radio,
  Settings,
  Star
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { useWorkbenchStore, type SidebarSegment } from '@renderer/stores/useWorkbenchStore'
import { useAgentStore } from '@renderer/stores/useAgentStore'
import {
  SIDEBAR_PAGE_MIME,
  computePageDropTarget,
  type PageDropPosition
} from '@renderer/lib/sidebar-dnd'
import { EntityIcon, Kbd, SegmentedControl, cn } from '@renderer/components/ui'
import type { MarkerColor } from '@shared/types/domain'
import { SidebarNotebookHeader } from './SidebarNotebookHeader'
import { SidebarSectionTree, type SidebarDropIndicator } from './SidebarSectionTree'
import { SidebarWorkbenchesPane } from './SidebarWorkbenchesPane'
import { SidebarQuickToolsPane } from './SidebarQuickToolsPane'

interface IndexRailSidebarProps {
  collapsed?: boolean
}

export const IndexRailSidebar: React.FC<IndexRailSidebarProps> = React.memo(
  ({ collapsed = false }) => {
    const {
      notebooks,
      sections,
      pages,
      tags,
      activeNotebookId,
      activePageId,
      activeMainView,
      selectedTagFilter,
      setActiveNotebook,
      openPageInTab,
      setSelectedTagFilter,
      setActiveMainView,
      toggleSidebar,
      openHelpCenter,
      createNotebook,
      createSection,
      createPage,
      reorderPages,
      deletePage
    } = useWorkspaceStore(
      useShallow((s) => ({
        notebooks: s.notebooks,
        sections: s.sections,
        pages: s.pages,
        tags: s.tags,
        activeNotebookId: s.activeNotebookId,
        activePageId: s.activePageId,
        activeMainView: s.activeMainView,
        selectedTagFilter: s.selectedTagFilter,
        setActiveNotebook: s.setActiveNotebook,
        openPageInTab: s.openPageInTab,
        setSelectedTagFilter: s.setSelectedTagFilter,
        setActiveMainView: s.setActiveMainView,
        toggleSidebar: s.toggleSidebar,
        openHelpCenter: s.openHelpCenter,
        createNotebook: s.createNotebook,
        createSection: s.createSection,
        createPage: s.createPage,
        reorderPages: s.reorderPages,
        deletePage: s.deletePage
      }))
    )

    const sessions = useAgentStore((s) => s.sessions)
    const sidebarSegment = useWorkbenchStore((s) => s.sidebarSegment)
    const setSidebarSegment = useWorkbenchStore((s) => s.setSidebarSegment)
    const activeMissionCount = useMemo(
      () =>
        sessions.filter((s) =>
          ['thinking', 'running_tests', 'waiting_approval', 'idle'].includes(s.status)
        ).length,
      [sessions]
    )
    const waitingApprovalCount = useMemo(
      () => sessions.filter((s) => s.status === 'waiting_approval').length,
      [sessions]
    )

    const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})
    const [isCreatingNotebook, setIsCreatingNotebook] = useState(false)
    const [newNotebookName, setNewNotebookName] = useState('')
    const [newNotebookColor, setNewNotebookColor] = useState<MarkerColor>('cobalt')

    const [isCreatingSection, setIsCreatingSection] = useState(false)
    const [newSectionName, setNewSectionName] = useState('')
    const [newSectionColor, setNewSectionColor] = useState<MarkerColor>('teal')

    const [quickCreateSectionId, setQuickCreateSectionId] = useState<string | null>(null)
    const [draggingPageId, setDraggingPageId] = useState<string | null>(null)
    const [dropIndicator, setDropIndicator] = useState<SidebarDropIndicator | null>(null)

    const activeNotebook = useMemo(
      () => notebooks.find((n) => n.id === activeNotebookId) || notebooks[0],
      [notebooks, activeNotebookId]
    )
    const currentSections = useMemo(
      () => sections.filter((s) => s.notebookId === activeNotebook?.id),
      [sections, activeNotebook?.id]
    )
    const favoritePages = useMemo(() => pages.filter((p) => p.isFavorite), [pages])
    const notebookPageCount = useMemo(() => {
      const secIds = new Set(currentSections.map((s) => s.id))
      return pages.filter((p) => secIds.has(p.sectionId)).length
    }, [pages, currentSections])

    const toggleSectionCollapse = useCallback((secId: string): void => {
      setCollapsedSections((prev) => ({ ...prev, [secId]: !prev[secId] }))
    }, [])

    const handleCreateNotebookSubmit = useCallback(
      async (e: React.FormEvent): Promise<void> => {
        e.preventDefault()
        if (!newNotebookName.trim()) return
        await createNotebook({
          name: newNotebookName.trim(),
          icon: 'svg:compass',
          color: newNotebookColor
        })
        setNewNotebookName('')
        setIsCreatingNotebook(false)
      },
      [createNotebook, newNotebookColor, newNotebookName]
    )

    const handleCreateSectionSubmit = useCallback(
      async (e: React.FormEvent): Promise<void> => {
        e.preventDefault()
        if (!newSectionName.trim() || !activeNotebook) return
        await createSection({
          notebookId: activeNotebook.id,
          name: newSectionName.trim(),
          color: newSectionColor
        })
        setNewSectionName('')
        setIsCreatingSection(false)
      },
      [activeNotebook, createSection, newSectionColor, newSectionName]
    )

    const handleQuickCreatePage = useCallback(
      async (
        sectionId: string,
        template: 'blank' | 'dbml' | 'roadmap' | 'canvas',
        parentPageId: string | null = null
      ): Promise<void> => {
        const defaultTitles: Record<typeof template, string> = {
          blank: 'New Specification',
          dbml: 'New DBML Schema',
          roadmap: 'New Roadmap & Gantt',
          canvas: 'New Spatial Canvas'
        }
        const defaultIcons: Record<typeof template, string> = {
          blank: 'svg:doc',
          dbml: 'svg:database',
          roadmap: 'svg:roadmap',
          canvas: 'svg:canvas'
        }
        await createPage({
          sectionId,
          parentPageId,
          title: defaultTitles[template],
          icon: defaultIcons[template],
          template
        })
        setQuickCreateSectionId(null)
      },
      [createPage]
    )

    const handleOpenPage = useCallback(
      (pageId: string, inSplitPane: boolean): void => {
        setActiveMainView('workspace')
        openPageInTab(pageId, inSplitPane)
      },
      [openPageInTab, setActiveMainView]
    )

    const handlePageDrop = useCallback(
      (
        e: React.DragEvent,
        targetSectionId: string,
        targetPageId: string | null,
        position: PageDropPosition
      ): void => {
        e.preventDefault()
        e.stopPropagation()
        const draggedId = e.dataTransfer.getData(SIDEBAR_PAGE_MIME) || draggingPageId
        setDraggingPageId(null)
        setDropIndicator(null)
        if (!draggedId) return
        const plan = computePageDropTarget(pages, draggedId, targetSectionId, targetPageId, position)
        if (plan) {
          void reorderPages(plan)
        }
      },
      [draggingPageId, pages, reorderPages]
    )

    if (collapsed) {
      return (
        <aside
          aria-label="Collapsed workspace sidebar"
          className="w-[48px] shrink-0 bg-surface-chrome border-r border-border-hairline flex flex-col items-center justify-between py-2.5 select-none"
        >
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={toggleSidebar}
              title={`${activeNotebook?.name || 'Workspace'}: Expand sidebar (Ctrl+\\)`}
              aria-label="Expand sidebar"
              aria-expanded={!collapsed}
              className="w-8 h-8 rounded-[8px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-ink-primary flex items-center justify-center mb-1 transition-colors"
            >
              <EntityIcon icon={activeNotebook?.icon} kind="notebook" size={14} />
            </button>

            <button
              type="button"
              onClick={() => setActiveMainView('workspace')}
              title="Notes & Specs"
              aria-label="Notes and specs"
              aria-current={activeMainView === 'workspace' ? 'page' : undefined}
              className={cn(
                'w-8 h-8 rounded-[7px] flex items-center justify-center border transition-colors',
                activeMainView === 'workspace'
                  ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)]'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              )}
            >
              <FileText size={15} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveMainView(activeMainView === 'agent-board' ? 'workspace' : 'agent-board')
              }
              title="Agent Mission Control (Ctrl+Shift+A)"
              aria-label="Agent Mission Control"
              aria-current={activeMainView === 'agent-board' ? 'page' : undefined}
              className={cn(
                'relative w-8 h-8 rounded-[7px] flex items-center justify-center border transition-colors',
                activeMainView === 'agent-board'
                  ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)]'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              )}
            >
              <Radio size={15} aria-hidden="true" />
              {activeMissionCount > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full',
                    waitingApprovalCount > 0
                      ? 'bg-accent-amber animate-pulse motion-reduce:animate-none'
                      : 'bg-accent-emerald'
                  )}
                />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveMainView(activeMainView === 'browser' ? 'workspace' : 'browser')
              }
              title="Reference Web (Ctrl+Shift+B)"
              aria-label="Reference Web"
              aria-current={activeMainView === 'browser' ? 'page' : undefined}
              className={cn(
                'w-8 h-8 rounded-[7px] flex items-center justify-center border transition-colors',
                activeMainView === 'browser'
                  ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)]'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              )}
            >
              <Globe size={15} aria-hidden="true" />
            </button>

            <div className="w-5 h-[1px] bg-border-hairline my-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() =>
                setActiveMainView(activeMainView === 'ai-chat' ? 'workspace' : 'ai-chat')
              }
              title="AI Chat (Ctrl+Shift+C)"
              aria-label="AI Chat"
              aria-current={activeMainView === 'ai-chat' ? 'page' : undefined}
              className={cn(
                'w-8 h-8 rounded-[7px] flex items-center justify-center border transition-colors',
                activeMainView === 'ai-chat'
                  ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)]'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              )}
            >
              <MessageSquare size={15} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveMainView(activeMainView === 'learn' ? 'workspace' : 'learn')
              }
              title="Learn & Knowledge Graph"
              aria-label="Learn and Knowledge Graph"
              aria-current={activeMainView === 'learn' ? 'page' : undefined}
              className={cn(
                'w-8 h-8 rounded-[7px] flex items-center justify-center border transition-colors',
                activeMainView === 'learn'
                  ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)]'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              )}
            >
              <GraduationCap size={15} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveMainView(activeMainView === 'companion' ? 'workspace' : 'companion')
              }
              title="Companion"
              aria-label="Companion"
              aria-current={activeMainView === 'companion' ? 'page' : undefined}
              className={cn(
                'w-8 h-8 rounded-[7px] flex items-center justify-center border transition-colors',
                activeMainView === 'companion'
                  ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)]'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              )}
            >
              <AudioLines size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveMainView('settings')}
              title="Settings (Ctrl+,)"
              aria-label="Settings"
              className="w-8 h-8 rounded-[7px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover flex items-center justify-center transition-colors"
            >
              <Settings size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void openHelpCenter()}
              title="Help Center"
              aria-label="Help Center"
              className="w-8 h-8 rounded-[7px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover flex items-center justify-center transition-colors"
            >
              <HelpCircle size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleSidebar}
              title="Expand sidebar (Ctrl+\)"
              aria-label="Expand sidebar"
              aria-expanded={!collapsed}
              className="w-8 h-8 rounded-[7px] text-ink-muted hover:text-ink-primary hover:bg-surface-hover flex items-center justify-center transition-colors"
            >
              <PanelLeftOpen size={14} aria-hidden="true" />
            </button>
          </div>
        </aside>
      )
    }

    return (
      <aside
        aria-label="Workspace sidebar"
        className="w-[240px] shrink-0 bg-surface-chrome border-r border-border-hairline flex flex-col h-full select-none"
      >
        <SidebarNotebookHeader
          notebooks={notebooks}
          activeNotebook={activeNotebook}
          sectionCount={currentSections.length}
          notebookPageCount={notebookPageCount}
          isCreatingNotebook={isCreatingNotebook}
          newNotebookName={newNotebookName}
          newNotebookColor={newNotebookColor}
          onSelectNotebook={setActiveNotebook}
          onToggleCreatingNotebook={() => setIsCreatingNotebook((v) => !v)}
          onNewNotebookNameChange={setNewNotebookName}
          onNewNotebookColorChange={setNewNotebookColor}
          onCreateNotebookSubmit={(e) => void handleCreateNotebookSubmit(e)}
        />

        <div className="px-2 py-1.5 border-b border-border-hairline">
          <SegmentedControl<SidebarSegment>
            value={sidebarSegment}
            onChange={setSidebarSegment}
            size="xs"
            ariaLabel="Sidebar mode"
            options={[
              { value: 'notes', label: 'Notes' },
              { value: 'workbenches', label: 'Workbenches' },
              { value: 'tools', label: 'Tools' }
            ]}
          />
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
          {sidebarSegment === 'workbenches' ? (
            <SidebarWorkbenchesPane />
          ) : sidebarSegment === 'tools' ? (
            <SidebarQuickToolsPane />
          ) : (
            <>
              <nav aria-label="Primary views" className="space-y-3">
            <div className="space-y-0.5">
              <div className="px-2 pb-0.5 text-[10.5px] font-medium text-ink-muted">
                Workspace
              </div>
              <button
                type="button"
                onClick={() => setActiveMainView('workspace')}
                aria-current={activeMainView === 'workspace' ? 'page' : undefined}
                className={cn(
                  'w-full px-2 py-[6px] rounded-[7px] text-[12.5px] flex items-center justify-between transition-colors',
                  activeMainView === 'workspace'
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <FileText
                    size={14}
                    aria-hidden="true"
                    className={
                      activeMainView === 'workspace' ? 'text-accent-cobalt' : 'text-ink-muted'
                    }
                  />
                  <span>Notes &amp; Specs</span>
                </span>
                <span className="px-1.5 py-[1px] rounded-[5px] bg-surface-elevated border border-border-subtle font-mono text-[10px] text-ink-muted tabular-nums">
                  {pages.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveMainView(activeMainView === 'agent-board' ? 'workspace' : 'agent-board')
                }
                aria-current={activeMainView === 'agent-board' ? 'page' : undefined}
                className={cn(
                  'w-full px-2 py-[6px] rounded-[7px] text-[12.5px] flex items-center justify-between transition-colors',
                  activeMainView === 'agent-board'
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Radio
                    size={14}
                    aria-hidden="true"
                    className={
                      activeMissionCount > 0
                        ? 'text-accent-emerald'
                        : activeMainView === 'agent-board'
                          ? 'text-accent-cobalt'
                          : 'text-ink-muted'
                    }
                  />
                  <span>Mission Control</span>
                </span>
                {activeMissionCount > 0 ? (
                  <span
                    className={cn(
                      'px-1.5 py-[1px] rounded-[5px] font-mono text-[10px] tabular-nums border',
                      waitingApprovalCount > 0
                        ? 'bg-[var(--pill-amber-bg)] text-[var(--pill-amber-text)] border-[var(--pill-amber-border)]'
                        : 'bg-[var(--pill-teal-bg)] text-[var(--pill-teal-text)] border-[var(--pill-teal-border)]'
                    )}
                  >
                    {activeMissionCount}
                  </span>
                ) : (
                  <span className="px-1.5 py-[1px] rounded-[5px] bg-surface-elevated border border-border-subtle font-mono text-[10px] text-ink-muted tabular-nums">
                    {sessions.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveMainView(activeMainView === 'browser' ? 'workspace' : 'browser')
                }
                aria-current={activeMainView === 'browser' ? 'page' : undefined}
                className={cn(
                  'w-full px-2 py-[6px] rounded-[7px] text-[12.5px] flex items-center justify-between transition-colors',
                  activeMainView === 'browser'
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Globe
                    size={14}
                    aria-hidden="true"
                    className={activeMainView === 'browser' ? 'text-accent-cobalt' : 'text-ink-muted'}
                  />
                  <span>Reference Web</span>
                </span>
              </button>
            </div>

            <div className="space-y-0.5 pt-1 border-t border-border-subtle">
              <div className="px-2 pt-1 pb-0.5 text-[10.5px] font-medium text-ink-muted">
                AI &amp; Study
              </div>
              <button
                type="button"
                onClick={() =>
                  setActiveMainView(activeMainView === 'ai-chat' ? 'workspace' : 'ai-chat')
                }
                aria-current={activeMainView === 'ai-chat' ? 'page' : undefined}
                className={cn(
                  'w-full px-2 py-[6px] rounded-[7px] text-[12.5px] flex items-center justify-between transition-colors',
                  activeMainView === 'ai-chat'
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <MessageSquare
                    size={14}
                    aria-hidden="true"
                    className={activeMainView === 'ai-chat' ? 'text-accent-cobalt' : 'text-ink-muted'}
                  />
                  <span>AI Chat</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveMainView(activeMainView === 'learn' ? 'workspace' : 'learn')
                }
                aria-current={activeMainView === 'learn' ? 'page' : undefined}
                className={cn(
                  'w-full px-2 py-[6px] rounded-[7px] text-[12.5px] flex items-center justify-between transition-colors',
                  activeMainView === 'learn'
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <GraduationCap
                    size={14}
                    aria-hidden="true"
                    className={activeMainView === 'learn' ? 'text-accent-cobalt' : 'text-ink-muted'}
                  />
                  <span>Learn</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveMainView(activeMainView === 'companion' ? 'workspace' : 'companion')
                }
                aria-current={activeMainView === 'companion' ? 'page' : undefined}
                className={cn(
                  'w-full px-2 py-[6px] rounded-[7px] text-[12.5px] flex items-center justify-between transition-colors',
                  activeMainView === 'companion'
                    ? 'bg-surface-hover text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <AudioLines
                    size={14}
                    aria-hidden="true"
                    className={activeMainView === 'companion' ? 'text-accent-cobalt' : 'text-ink-muted'}
                  />
                  <span>Companion</span>
                </span>
              </button>
            </div>
          </nav>

          {favoritePages.length > 0 && (
            <div>
              <div className="px-2 mb-1 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
                <Star size={11} className="text-accent-amber" aria-hidden="true" />
                <span>Favorites</span>
              </div>
              <ul aria-label="Favorite pages" className="space-y-0.5">
                {favoritePages.map((fav) => {
                  const isActive = fav.id === activePageId && activeMainView === 'workspace'
                  return (
                    <li key={`fav-${fav.id}`}>
                      <button
                        type="button"
                        onClick={(e) => handleOpenPage(fav.id, e.altKey)}
                        aria-current={isActive ? 'page' : undefined}
                        className={cn(
                          'w-full text-left flex items-center justify-between px-2 py-[5px] rounded-[7px] text-[12.5px] transition-colors',
                          isActive
                            ? 'bg-surface-hover text-ink-primary font-medium'
                            : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                        )}
                      >
                        <span className="flex items-center gap-2 min-w-0 flex-1">
                          <EntityIcon
                            icon={fav.icon}
                            kind="page"
                            page={fav}
                            size={12.5}
                            className={isActive ? 'text-accent-cobalt' : 'text-ink-muted'}
                          />
                          <span className="truncate">{fav.title}</span>
                        </span>
                        <span className="font-mono text-[10px] text-ink-muted tabular-nums whitespace-nowrap shrink-0 ml-1.5">
                          {fav.code}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <SidebarSectionTree
            sections={currentSections}
            pages={pages}
            activePageId={activePageId}
            isWorkbenchActive={activeMainView === 'workspace'}
            selectedTagFilter={selectedTagFilter}
            collapsedSections={collapsedSections}
            isCreatingSection={isCreatingSection}
            newSectionName={newSectionName}
            newSectionColor={newSectionColor}
            quickCreateSectionId={quickCreateSectionId}
            draggingPageId={draggingPageId}
            dropIndicator={dropIndicator}
            onToggleCreatingSection={() => setIsCreatingSection((v) => !v)}
            onNewSectionNameChange={setNewSectionName}
            onNewSectionColorChange={setNewSectionColor}
            onCreateSectionSubmit={(e) => void handleCreateSectionSubmit(e)}
            onToggleSectionCollapse={toggleSectionCollapse}
            onSetQuickCreateSectionId={setQuickCreateSectionId}
            onQuickCreatePage={(secId, tpl) => void handleQuickCreatePage(secId, tpl)}
            onOpenPage={handleOpenPage}
            onCreateSubpage={(secId, parentId) =>
              void handleQuickCreatePage(secId, 'blank', parentId)
            }
            onDeletePage={(id) => void deletePage(id)}
            onSetDraggingPageId={setDraggingPageId}
            onSetDropIndicator={setDropIndicator}
            onPageDrop={handlePageDrop}
          />

          {tags.length > 0 && (
            <div>
              <div className="px-2 mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-muted flex items-center gap-1">
                  <Hash size={11} aria-hidden="true" />
                  <span>Tags</span>
                </span>
                {selectedTagFilter && (
                  <button
                    type="button"
                    onClick={() => setSelectedTagFilter(null)}
                    className="text-[11px] text-accent-cobalt hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="px-1.5 flex flex-wrap gap-1">
                {tags.map((t) => {
                  const active = selectedTagFilter === t.name
                  return (
                    <button
                      key={t.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedTagFilter(t.name)}
                      className={cn(
                        'px-2 py-[3px] rounded-[6px] text-[11px] border transition-colors inline-flex items-center gap-1 whitespace-nowrap',
                        active
                          ? 'bg-[var(--pill-cobalt-bg)] text-[var(--pill-cobalt-text)] border-[var(--pill-cobalt-border)] font-medium'
                          : 'bg-surface-elevated/80 text-ink-secondary border-border-hairline hover:bg-surface-hover hover:text-ink-primary'
                      )}
                    >
                      <span>#{t.name}</span>
                      <span className="font-mono text-[9.5px] opacity-75 tabular-nums">
                        {t.count}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
            </>
          )}
        </div>

        <div className="p-2 border-t border-border-hairline space-y-0.5">
          <button
            type="button"
            onClick={() => setActiveMainView('settings')}
            title="Workspace settings (Ctrl+,)"
            className="w-full px-2 py-1.5 rounded-[7px] text-[12px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/70 flex items-center justify-between transition-colors group"
          >
            <span className="flex items-center gap-2">
              <Settings
                size={13.5}
                aria-hidden="true"
                className="text-ink-muted group-hover:text-ink-primary transition-transform duration-200 group-hover:rotate-45 motion-reduce:group-hover:rotate-0"
              />
              <span>Settings</span>
            </span>
            <Kbd>Ctrl ,</Kbd>
          </button>

          <button
            type="button"
            onClick={() => void openHelpCenter()}
            title="Open Help Center"
            className="w-full px-2 py-1.5 rounded-[7px] text-[12px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover/70 flex items-center justify-between transition-colors"
          >
            <span className="flex items-center gap-2">
              <HelpCircle size={13.5} className="text-ink-muted" aria-hidden="true" />
              <span>Help &amp; docs</span>
            </span>
          </button>
        </div>
      </aside>
    )
  }
)
IndexRailSidebar.displayName = 'IndexRailSidebar'
