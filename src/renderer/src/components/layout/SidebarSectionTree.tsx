import React from 'react'
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Database,
  FilePlus,
  FolderPlus,
  GanttChart,
  LayoutGrid,
  Plus,
  Trash2
} from 'lucide-react'
import { MARKER_COLORS, MARKER_META } from '@renderer/lib/marker-colors'
import { SIDEBAR_PAGE_MIME, type PageDropPosition } from '@renderer/lib/sidebar-dnd'
import { EntityIcon, cn } from '@renderer/components/ui'
import type { MarkerColor, Page, Section } from '@shared/types/domain'

export interface SidebarDropIndicator {
  sectionId: string
  targetPageId: string | null
  position: PageDropPosition
}

export interface SidebarSectionTreeProps {
  sections: Section[]
  pages: Page[]
  activePageId: string
  isWorkbenchActive: boolean
  selectedTagFilter: string | null
  collapsedSections: Record<string, boolean>
  isCreatingSection: boolean
  newSectionName: string
  newSectionColor: MarkerColor
  quickCreateSectionId: string | null
  draggingPageId: string | null
  dropIndicator: SidebarDropIndicator | null
  onToggleCreatingSection: () => void
  onNewSectionNameChange: (name: string) => void
  onNewSectionColorChange: (color: MarkerColor) => void
  onCreateSectionSubmit: (e: React.FormEvent) => void
  onToggleSectionCollapse: (sectionId: string) => void
  onSetQuickCreateSectionId: (sectionId: string | null) => void
  onQuickCreatePage: (sectionId: string, template: 'blank' | 'dbml' | 'roadmap' | 'canvas') => void
  onOpenPage: (pageId: string, inSplitPane: boolean) => void
  onCreateSubpage: (sectionId: string, parentPageId: string) => void
  onDeletePage: (pageId: string) => void
  onSetDraggingPageId: (pageId: string | null) => void
  onSetDropIndicator: React.Dispatch<React.SetStateAction<SidebarDropIndicator | null>>
  onPageDrop: (
    e: React.DragEvent,
    targetSectionId: string,
    targetPageId: string | null,
    position: PageDropPosition
  ) => void
}

export const SidebarSectionTree: React.FC<SidebarSectionTreeProps> = React.memo(
  ({
    sections,
    pages,
    activePageId,
    isWorkbenchActive,
    selectedTagFilter,
    collapsedSections,
    isCreatingSection,
    newSectionName,
    newSectionColor,
    quickCreateSectionId,
    draggingPageId,
    dropIndicator,
    onToggleCreatingSection,
    onNewSectionNameChange,
    onNewSectionColorChange,
    onCreateSectionSubmit,
    onToggleSectionCollapse,
    onSetQuickCreateSectionId,
    onQuickCreatePage,
    onOpenPage,
    onCreateSubpage,
    onDeletePage,
    onSetDraggingPageId,
    onSetDropIndicator,
    onPageDrop
  }) => {
    const renderPageItem = (page: Page, isSubpage = false): React.ReactNode => {
      const isActive = page.id === activePageId && isWorkbenchActive
      const childPages = pages.filter((p) => p.parentPageId === page.id)
      const isDropBefore =
        dropIndicator?.targetPageId === page.id && dropIndicator.position === 'before'
      const isDropAfter =
        dropIndicator?.targetPageId === page.id && dropIndicator.position === 'after'

      return (
        <li
          key={page.id}
          className="select-none relative"
          onDragOver={(e) => {
            if (isSubpage) return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = 'move'
            const rect = e.currentTarget.getBoundingClientRect()
            const pos: PageDropPosition =
              e.clientY - rect.top < rect.height / 2 ? 'before' : 'after'
            onSetDropIndicator((prev) =>
              prev?.targetPageId === page.id && prev.position === pos
                ? prev
                : { sectionId: page.sectionId, targetPageId: page.id, position: pos }
            )
          }}
          onDrop={(e) => {
            if (isSubpage) return
            const rect = e.currentTarget.getBoundingClientRect()
            const pos: PageDropPosition =
              e.clientY - rect.top < rect.height / 2 ? 'before' : 'after'
            onPageDrop(e, page.sectionId, page.id, pos)
          }}
        >
          {isDropBefore && (
            <div
              aria-hidden="true"
              className="absolute -top-[1px] left-2 right-2 h-[2px] rounded-full bg-accent-cobalt pointer-events-none z-10"
            />
          )}
          <div
            draggable={!isSubpage}
            onDragStart={(e) => {
              if (isSubpage) return
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData(SIDEBAR_PAGE_MIME, page.id)
              onSetDraggingPageId(page.id)
            }}
            onDragEnd={() => {
              onSetDraggingPageId(null)
              onSetDropIndicator(null)
            }}
            className={cn(
              'group flex items-center justify-between rounded-[7px] text-[12.5px] transition-colors',
              isSubpage && 'ml-3.5 border-l border-border-hairline pl-1 rounded-l-none',
              draggingPageId === page.id && 'opacity-45',
              isActive
                ? 'bg-surface-hover text-ink-primary font-medium'
                : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
            )}
          >
            <button
              type="button"
              onClick={(e) => onOpenPage(page.id, e.altKey)}
              aria-current={isActive ? 'page' : undefined}
              className="flex items-center gap-2 min-w-0 flex-1 text-left px-2 py-[6px] rounded-l-[7px]"
            >
              <EntityIcon
                icon={page.icon}
                kind="page"
                page={page}
                size={13}
                className={isActive ? 'text-accent-cobalt' : 'text-ink-muted'}
              />
              <span className="truncate">{page.title}</span>
            </button>

            <div className="flex items-center gap-0.5 pr-1 shrink-0">
              <span className="font-mono text-[10px] text-ink-muted tabular-nums group-hover:hidden group-focus-within:hidden pr-1">
                {page.code}
              </span>
              <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5">
                {!isSubpage && (
                  <button
                    type="button"
                    onClick={() => onCreateSubpage(page.sectionId, page.id)}
                    title="Create subpage"
                    aria-label={`Create subpage under ${page.title}`}
                    className="p-0.5 rounded-[5px] hover:bg-surface-elevated text-ink-muted hover:text-ink-primary transition-colors"
                  >
                    <Plus size={12} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenPage(page.id, true)}
                  title="Open in right split pane (Alt+Click)"
                  aria-label={`Open ${page.title} in split pane`}
                  className="p-0.5 rounded-[5px] hover:bg-surface-elevated text-ink-muted hover:text-accent-cobalt transition-colors"
                >
                  <Columns2 size={12} aria-hidden="true" />
                </button>
                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeletePage(page.id)}
                    title="Delete page"
                    aria-label={`Delete ${page.title}`}
                    className="p-0.5 rounded-[5px] hover:bg-surface-elevated text-ink-muted hover:text-accent-rose transition-colors"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {childPages.length > 0 && (
            <ul className="mt-0.5 space-y-0.5">
              {childPages.map((sub) => renderPageItem(sub, true))}
            </ul>
          )}
          {isDropAfter && (
            <div
              aria-hidden="true"
              className="absolute -bottom-[1px] left-2 right-2 h-[2px] rounded-full bg-accent-cobalt pointer-events-none z-10"
            />
          )}
        </li>
      )
    }

    return (
      <div>
        <div className="px-2 mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-ink-muted">Sections</span>
          <button
            type="button"
            onClick={onToggleCreatingSection}
            title="Create new section"
            aria-label="Create new section"
            aria-expanded={isCreatingSection}
            className="text-ink-muted hover:text-ink-primary transition-colors p-0.5 rounded-[5px] hover:bg-surface-hover"
          >
            <FolderPlus size={13} aria-hidden="true" />
          </button>
        </div>

        {isCreatingSection && (
          <form
            onSubmit={onCreateSectionSubmit}
            className="mb-2 p-2.5 rounded-[9px] bg-surface-elevated border border-border-hairline space-y-2 animate-popover-enter"
          >
            <input
              type="text"
              aria-label="New section name"
              value={newSectionName}
              onChange={(e) => onNewSectionNameChange(e.target.value)}
              placeholder="Section name…"
              autoFocus
              className="w-full h-7 px-2 text-xs rounded-[6px] bg-surface-chrome border border-border-hairline text-ink-primary placeholder:text-ink-muted focus:border-accent-cobalt"
            />
            <div className="flex items-center justify-between">
              <div
                role="group"
                aria-label="Section marker color"
                className="flex items-center gap-1.5"
              >
                {MARKER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select ${MARKER_META[c].label} color`}
                    aria-pressed={newSectionColor === c}
                    onClick={() => onNewSectionColorChange(c)}
                    className={cn(
                      'w-3.5 h-3.5 rounded-full transition-transform',
                      MARKER_META[c].dotBg,
                      newSectionColor === c
                        ? 'ring-2 ring-ink-primary scale-110'
                        : 'opacity-55 hover:opacity-100'
                    )}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="h-6 px-2.5 rounded-[6px] btn-primary-sheen text-[11px] font-medium"
              >
                Save
              </button>
            </div>
          </form>
        )}

        <div className="space-y-1.5">
          {sections.map((sec) => {
            const isCollapsed = Boolean(collapsedSections[sec.id])
            const rootPages = pages.filter(
              (p) =>
                p.sectionId === sec.id &&
                !p.parentPageId &&
                (!selectedTagFilter || p.tags.includes(selectedTagFilter))
            )
            const marker = MARKER_META[sec.color]

            return (
              <div key={sec.id}>
                <div
                  onDragOver={(e) => {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    onSetDropIndicator((prev) =>
                      prev?.sectionId === sec.id && prev.position === 'into-section'
                        ? prev
                        : { sectionId: sec.id, targetPageId: null, position: 'into-section' }
                    )
                  }}
                  onDrop={(e) => onPageDrop(e, sec.id, null, 'into-section')}
                  className={cn(
                    'group flex items-center justify-between px-1.5 py-1 rounded-[7px] hover:bg-surface-hover/50 transition-colors',
                    dropIndicator?.sectionId === sec.id &&
                      dropIndicator.position === 'into-section' &&
                      'ring-1 ring-accent-cobalt bg-[var(--pill-cobalt-bg)]'
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    aria-controls={`section-pages-${sec.id}`}
                    onClick={() => onToggleSectionCollapse(sec.id)}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                  >
                    {isCollapsed ? (
                      <ChevronRight size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
                    )}
                    <span
                      aria-hidden="true"
                      className={cn('w-2 h-2 rounded-[3px] shrink-0', marker.dotBg)}
                    />
                    <span className="font-medium text-[12px] text-ink-primary truncate">
                      {sec.name}
                    </span>
                    <span className="font-mono text-[10px] text-ink-muted shrink-0 tabular-nums">
                      {rootPages.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onSetQuickCreateSectionId(quickCreateSectionId === sec.id ? null : sec.id)
                    }
                    title={`Create page in ${sec.name}`}
                    aria-label={`Create page in ${sec.name}`}
                    aria-expanded={quickCreateSectionId === sec.id}
                    className="p-0.5 rounded-[5px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary opacity-75 group-hover:opacity-100 focus-visible:opacity-100 transition-colors"
                  >
                    <Plus size={13} aria-hidden="true" />
                  </button>
                </div>

                {quickCreateSectionId === sec.id && (
                  <div className="my-1.5 p-1.5 rounded-[8px] bg-surface-elevated border border-border-hairline grid grid-cols-2 gap-1 animate-popover-enter">
                    <button
                      type="button"
                      onClick={() => onQuickCreatePage(sec.id, 'blank')}
                      className="px-2 py-1.5 rounded-[6px] hover:bg-surface-hover text-[11px] text-ink-primary flex items-center gap-1.5 transition-colors"
                    >
                      <FilePlus size={11.5} className="text-ink-muted shrink-0" aria-hidden="true" />
                      <span className="truncate">Block Doc</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickCreatePage(sec.id, 'dbml')}
                      className="px-2 py-1.5 rounded-[6px] hover:bg-surface-hover text-[11px] text-ink-primary flex items-center gap-1.5 transition-colors"
                    >
                      <Database size={11.5} className="text-ink-muted shrink-0" aria-hidden="true" />
                      <span className="truncate">DBML Schema</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickCreatePage(sec.id, 'roadmap')}
                      className="px-2 py-1.5 rounded-[6px] hover:bg-surface-hover text-[11px] text-ink-primary flex items-center gap-1.5 transition-colors"
                    >
                      <GanttChart size={11.5} className="text-ink-muted shrink-0" aria-hidden="true" />
                      <span className="truncate">Roadmap</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickCreatePage(sec.id, 'canvas')}
                      className="px-2 py-1.5 rounded-[6px] hover:bg-surface-hover text-[11px] text-ink-primary flex items-center gap-1.5 transition-colors"
                    >
                      <LayoutGrid size={11.5} className="text-ink-muted shrink-0" aria-hidden="true" />
                      <span className="truncate">Canvas</span>
                    </button>
                  </div>
                )}

                {!isCollapsed && (
                  <ul
                    id={`section-pages-${sec.id}`}
                    aria-label={`${sec.name} pages`}
                    className="mt-0.5 pl-1.5 space-y-0.5"
                  >
                    {rootPages.length === 0 ? (
                      <li
                        onDragOver={(e) => {
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'move'
                          onSetDropIndicator((prev) =>
                            prev?.sectionId === sec.id && prev.position === 'into-section'
                              ? prev
                              : { sectionId: sec.id, targetPageId: null, position: 'into-section' }
                          )
                        }}
                        onDrop={(e) => onPageDrop(e, sec.id, null, 'into-section')}
                        className="px-2 py-1.5 text-[11px] text-ink-muted flex items-center justify-between rounded-[6px]"
                      >
                        <span>No pages yet</span>
                        <button
                          type="button"
                          onClick={() => onQuickCreatePage(sec.id, 'blank')}
                          className="text-[11px] text-accent-cobalt hover:underline font-medium"
                        >
                          + Create
                        </button>
                      </li>
                    ) : (
                      rootPages.map((pg) => renderPageItem(pg, false))
                    )}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }
)
SidebarSectionTree.displayName = 'SidebarSectionTree'
