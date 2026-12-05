import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  Download,
  FileText,
  FolderGit2,
  GitCompare,
  GraduationCap,
  History,
  LayoutGrid,
  ListTree,
  Loader2,
  MoreHorizontal,
  PanelRight,
  Pencil,
  RotateCcw,
  Send,
  Star,
  Trash2,
  X
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { MARKER_META } from '@renderer/lib/marker-colors'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EntityIcon,
  IconPickerPopover,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  cn
} from '@renderer/components/ui'
import { extractDocumentOutline } from '@renderer/lib/document-outline'
import { formatRelativeTime } from '@shared/date'
import { diffBlockSets } from '@shared/version-diff'
import type { BlockDiff } from '@shared/version-diff'
import type { BacklinkItem, DocumentBlock, Page, PageVersionSummary } from '@shared/types/domain'

interface SpecHeaderProps {
  page: Page
}

interface DiffView {
  diff: BlockDiff
  added: { id: string; snippet: string }[]
  removed: { id: string; snippet: string }[]
  changed: { id: string; before: string; after: string }[]
}

const SNIPPET_MAX = 80

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return 'Action failed.'
  return error.message.split('Error: ').pop() || error.message
}

function previewText(block: DocumentBlock | undefined): string {
  if (!block) return ''
  const text =
    block.content.trim() || block.calloutTitle || block.databaseTitle || `(${block.type})`
  const flat = text.replace(/\s+/g, ' ')
  return flat.length > SNIPPET_MAX ? `${flat.slice(0, SNIPPET_MAX)}…` : flat
}

function buildDiffView(
  currentBlocks: DocumentBlock[],
  currentTitle: string,
  snapshotBlocks: DocumentBlock[],
  snapshotTitle: string
): DiffView {
  const diff = diffBlockSets(currentBlocks, snapshotBlocks, {
    current: currentTitle,
    snapshot: snapshotTitle
  })
  const currentById = new Map(currentBlocks.map((block) => [block.id, block]))
  const snapshotById = new Map(snapshotBlocks.map((block) => [block.id, block]))

  return {
    diff,
    added: diff.added.map((id) => ({ id, snippet: previewText(currentById.get(id)) })),
    removed: diff.removed.map((id) => ({ id, snippet: previewText(snapshotById.get(id)) })),
    changed: diff.changed.map((id) => ({
      id,
      before: previewText(snapshotById.get(id)),
      after: previewText(currentById.get(id))
    }))
  }
}

export const SpecHeader: React.FC<SpecHeaderProps> = ({ page }) => {
  const {
    notebooks,
    activeNotebookId,
    sections,
    rightSplitMode,
    setRightSplitMode,
    toggleAiStudioSplitPane,
    missionBriefingPageId,
    openMissionBriefing,
    updatePage,
    switchPageMode,
    openPageInTab,
    startLearnFromSource,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      notebooks: s.notebooks,
      activeNotebookId: s.activeNotebookId,
      sections: s.sections,
      rightSplitMode: s.rightSplitMode,
      setRightSplitMode: s.setRightSplitMode,
      toggleAiStudioSplitPane: s.toggleAiStudioSplitPane,
      missionBriefingPageId: s.missionBriefingPageId,
      openMissionBriefing: s.openMissionBriefing,
      updatePage: s.updatePage,
      switchPageMode: s.switchPageMode,
      openPageInTab: s.openPageInTab,
      startLearnFromSource: s.startLearnFromSource,
      showToast: s.showToast
    }))
  )

  const currentNotebook = notebooks.find((nb) => nb.id === activeNotebookId) || notebooks[0]
  const currentSection = sections.find((s) => s.id === page.sectionId)
  const currentRepoPath = currentSection?.repoPathOverride || currentNotebook?.repoPath || ''
  const repoBasename = currentRepoPath ? currentRepoPath.split(/[/\\]/).pop() : null

  const isMissionDrawerOpen = missionBriefingPageId === page.id
  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([])
  const [versions, setVersions] = useState<PageVersionSummary[]>([])
  const [versionsLoading, setVersionsLoading] = useState(false)
  const [activeDrawer, setActiveDrawer] = useState<'backlinks' | 'versions' | null>(null)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [snapshotLabel, setSnapshotLabel] = useState('')
  const outlineEntries = useMemo(
    () => (page.mode === 'block' ? extractDocumentOutline(page.blocks) : []),
    [page.mode, page.blocks]
  )

  const scrollToHeading = (blockId: string): void => {
    setOutlineOpen(false)
    if (typeof document === 'undefined') return
    const target = document.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
    if (!target) return
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' })
  }
  const [pendingRestoreId, setPendingRestoreId] = useState<string | null>(null)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [diffBase, setDiffBase] = useState('')
  const [diffTarget, setDiffTarget] = useState('current')
  const [diffView, setDiffView] = useState<DiffView | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const section = sections.find((s) => s.id === page.sectionId)
  const notebook = notebooks.find((n) => n.id === section?.notebookId)
  const marker = MARKER_META[section?.color || 'cobalt']

  const refreshVersions = async (): Promise<PageVersionSummary[]> => {
    const items = await window.noteitAPI.getPageVersions(page.id)
    setVersions(items)
    setDiffBase((current) =>
      items.some((ver) => ver.id === current) ? current : (items[0]?.id ?? '')
    )
    return items
  }

  useEffect(() => {
    let mounted = true
    setVersionsLoading(true)
    Promise.all([
      window.noteitAPI.getBacklinks(page.id),
      window.noteitAPI.getPageVersions(page.id)
    ])
      .then(([items, vers]) => {
        if (!mounted) return
        setBacklinks(items)
        setVersions(vers)
        setDiffBase((current) =>
          vers.some((ver) => ver.id === current) ? current : (vers[0]?.id ?? '')
        )
      })
      .catch(() => {
        if (mounted) showToast('Failed to load snapshot history')
      })
      .finally(() => {
        if (mounted) setVersionsLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [page.id, activeDrawer])

  useEffect(
    () => () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current)
    },
    []
  )

  const armConfirm = (kind: 'restore' | 'delete', versionId: string): void => {
    if (confirmTimer.current) clearTimeout(confirmTimer.current)
    setPendingRestoreId(kind === 'restore' ? versionId : null)
    setPendingDeleteId(kind === 'delete' ? versionId : null)
    confirmTimer.current = setTimeout(() => {
      setPendingRestoreId(null)
      setPendingDeleteId(null)
      confirmTimer.current = null
    }, 4000)
  }

  const resetConfirm = (): void => {
    if (confirmTimer.current) clearTimeout(confirmTimer.current)
    confirmTimer.current = null
    setPendingRestoreId(null)
    setPendingDeleteId(null)
  }

  const handleSaveSnapshot = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    try {
      const created = await window.noteitAPI.createPageSnapshot(
        page.id,
        snapshotLabel || `Snapshot v${page.versionCount + 1}`
      )
      await refreshVersions()
      setSnapshotLabel('')
      showToast(`${created.label} saved`)
    } catch (error) {
      showToast(errorMessage(error))
    }
  }

  const performRestore = async (ver: PageVersionSummary): Promise<void> => {
    try {
      await window.noteitAPI.restorePageSnapshot(page.id, ver.id)
      await useWorkspaceStore.getState().loadWorkspace()
      await refreshVersions()
      setDiffView(null)
      showToast(`Restored to v${ver.versionNumber}: ${ver.label}`)
    } catch (error) {
      showToast(errorMessage(error))
    }
  }

  const handleRestoreClick = (ver: PageVersionSummary): void => {
    if (pendingRestoreId !== ver.id) {
      armConfirm('restore', ver.id)
      return
    }
    resetConfirm()
    void performRestore(ver)
  }

  const performDelete = async (ver: PageVersionSummary): Promise<void> => {
    try {
      await window.noteitAPI.deletePageSnapshot(page.id, ver.id)
      await refreshVersions()
      setDiffView(null)
      showToast(`Snapshot v${ver.versionNumber} deleted`)
    } catch (error) {
      showToast(errorMessage(error))
    }
  }

  const handleDeleteClick = (ver: PageVersionSummary): void => {
    if (pendingDeleteId !== ver.id) {
      armConfirm('delete', ver.id)
      return
    }
    resetConfirm()
    void performDelete(ver)
  }

  const startRename = (ver: PageVersionSummary): void => {
    setRenamingId(ver.id)
    setRenameDraft(ver.label)
  }

  const commitRename = async (ver: PageVersionSummary): Promise<void> => {
    const clean = renameDraft.trim()
    setRenamingId(null)
    if (!clean || clean === ver.label) return
    try {
      const updated = await window.noteitAPI.renamePageSnapshot(page.id, ver.id, clean)
      await refreshVersions()
      showToast(`Label for v${updated.versionNumber} updated`)
    } catch (error) {
      showToast(errorMessage(error))
    }
  }

  const handleCompare = async (): Promise<void> => {
    if (!diffBase) {
      showToast('Select a base version to compare first')
      return
    }
    if (diffTarget !== 'current' && diffTarget === diffBase) {
      showToast('Select two different versions to compare')
      return
    }

    setDiffLoading(true)
    try {
      const base = await window.noteitAPI.getPageVersion(page.id, diffBase)
      const target =
        diffTarget === 'current'
          ? null
          : await window.noteitAPI.getPageVersion(page.id, diffTarget)
      setDiffView(
        buildDiffView(
          target?.blocks ?? page.blocks,
          target?.title ?? page.title,
          base.blocks,
          base.title
        )
      )
    } catch (error) {
      showToast(errorMessage(error))
    } finally {
      setDiffLoading(false)
    }
  }

  const handleExportMarkdown = async (): Promise<void> => {
    const result = await window.noteitAPI.exportMarkdown({ scope: 'page', pageId: page.id })
    showToast(
      result.saved && result.filePath
        ? `Markdown saved: ${result.filePath}`
        : 'Page export canceled'
    )
  }

  return (
    <div className="bg-canvas-primary border-b border-border-hairline shrink-0 select-none">
      {/* Compact Single-Row Page Action Bar */}
      <div className="h-[38px] px-4 flex items-center justify-between gap-3 text-xs">
        {/* Left: Breadcrumb + Indexed Spec Stamp (+ Inline Canvas Title when in canvas mode) */}
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden text-ink-secondary">
          <span aria-hidden="true" className={cn('w-2 h-2 rounded-[3px] shrink-0', marker.dotBg)} />
          <span className="truncate hidden 2xl:inline">{notebook?.name}</span>
          <span className="text-ink-muted hidden 2xl:inline" aria-hidden="true">
            /
          </span>
          <span className="truncate font-medium text-ink-primary max-w-[120px] hidden xl:inline">
            {section?.name}
          </span>
          <span className="text-ink-muted hidden xl:inline" aria-hidden="true">
            /
          </span>
          <Badge tone={section?.color || 'cobalt'} className="font-mono text-[10px] tabular-nums shrink-0">
            {page.code}
          </Badge>

          {page.mode === 'canvas' && (
            <div className="flex items-center gap-1.5 ml-1.5 pl-2 border-l border-border-hairline min-w-0">
              <IconPickerPopover
                value={page.icon}
                kind="page"
                page={page}
                onChange={(nextIcon) => void updatePage({ id: page.id, icon: nextIcon })}
                iconSize={14}
                triggerClassName="h-6 w-6"
                ariaLabel="Change canvas icon"
              />
              <input
                type="text"
                aria-label="Page title"
                value={page.title}
                onChange={(e) => updatePage({ id: page.id, title: e.target.value })}
                placeholder="Canvas title…"
                className="bg-transparent font-display font-semibold text-[13px] text-ink-primary placeholder:text-ink-muted min-w-[110px] max-w-[260px] px-1 py-0.5 rounded-[5px] border border-transparent hover:border-border-hairline focus:border-accent-cobalt"
              />
            </div>
          )}
        </div>

        {/* Right: Mode Switcher + Calm Monochrome Utilities + Overflow Menu + One Primary CTA */}
        <div className="flex items-center gap-1.5 shrink-0">
          <SegmentedControl
            size="xs"
            ariaLabel="Page editor mode"
            value={page.mode}
            onChange={(mode) => void switchPageMode(page.id, mode)}
            options={[
              { value: 'block', label: 'Doc', icon: <FileText size={11.5} /> },
              { value: 'canvas', label: 'Canvas', icon: <LayoutGrid size={11.5} /> }
            ]}
          />

          <button
            type="button"
            onClick={() => toggleAiStudioSplitPane()}
            aria-pressed={rightSplitMode === 'ai-studio'}
            title="Toggle AI Chat split pane (Ctrl+Alt+C)"
            className={cn(
              'h-[26px] px-2 rounded-[6px] border text-[11.5px] font-medium flex items-center gap-1.5 transition-colors',
              rightSplitMode === 'ai-studio'
                ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)]'
                : 'bg-transparent hover:bg-surface-hover border-transparent hover:border-border-hairline text-ink-secondary hover:text-ink-primary'
            )}
          >
            <PanelRight size={12.5} aria-hidden="true" />
            <span className="hidden lg:inline">AI Split</span>
          </button>

          {page.mode === 'block' && (
            <Popover open={outlineOpen} onOpenChange={setOutlineOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title="Document outline"
                  aria-label="Document outline"
                  className={cn(
                    'h-[26px] px-2 rounded-[6px] border text-[11.5px] font-medium flex items-center gap-1 transition-colors',
                    outlineOpen
                      ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)]'
                      : 'bg-transparent hover:bg-surface-hover border-transparent hover:border-border-hairline text-ink-secondary hover:text-ink-primary'
                  )}
                >
                  <ListTree size={12.5} aria-hidden="true" />
                  {outlineEntries.length > 0 && (
                    <span className="font-mono text-[10.5px] tabular-nums">
                      {outlineEntries.length}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={6}
                className="w-[260px] p-2 max-h-[340px] overflow-y-auto overscroll-contain"
              >
                <div className="px-2 py-1 text-[11px] font-medium text-ink-muted border-b border-border-subtle mb-1 flex items-center justify-between">
                  <span>Document outline</span>
                  <span className="font-mono text-[10px] tabular-nums">{outlineEntries.length}</span>
                </div>
                {outlineEntries.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-ink-muted">
                    Add Heading 1–3 blocks to build an outline for this page.
                  </p>
                ) : (
                  <nav aria-label="Document outline">
                    <ul className="space-y-0.5">
                      {outlineEntries.map((entry) => (
                        <li key={entry.blockId}>
                          <button
                            type="button"
                            onClick={() => scrollToHeading(entry.blockId)}
                            className={cn(
                              'w-full text-left py-1.5 pr-2 rounded-[6px] text-xs text-ink-secondary hover:text-ink-primary hover:bg-surface-hover transition-colors truncate block',
                              entry.level === 1 && 'pl-2 font-medium text-ink-primary',
                              entry.level === 2 && 'pl-5',
                              entry.level === 3 && 'pl-8 text-[11.5px]'
                            )}
                          >
                            {entry.text}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </nav>
                )}
              </PopoverContent>
            </Popover>
          )}

          <button
            type="button"
            aria-expanded={activeDrawer === 'backlinks'}
            aria-controls="spec-backlinks-drawer"
            onClick={() => setActiveDrawer(activeDrawer === 'backlinks' ? null : 'backlinks')}
            title="Inspect bi-directional backlinks"
            aria-label={`${backlinks.length} backlinks`}
            className={cn(
              'h-[26px] px-2 rounded-[6px] border text-[11.5px] font-medium flex items-center gap-1 transition-colors',
              activeDrawer === 'backlinks'
                ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)]'
                : 'bg-transparent hover:bg-surface-hover border-transparent hover:border-border-hairline text-ink-secondary hover:text-ink-primary'
            )}
          >
            <ArrowLeftRight size={12} aria-hidden="true" />
            <span className="font-mono text-[11px] tabular-nums">{backlinks.length}</span>
          </button>

          <button
            type="button"
            aria-expanded={activeDrawer === 'versions'}
            aria-controls="spec-versions-drawer"
            onClick={() => setActiveDrawer(activeDrawer === 'versions' ? null : 'versions')}
            title="Snapshot version history"
            aria-label={`Version history (v${versions.length || page.versionCount})`}
            className={cn(
              'h-[26px] px-2 rounded-[6px] border text-[11.5px] font-medium flex items-center gap-1 transition-colors',
              activeDrawer === 'versions'
                ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)]'
                : 'bg-transparent hover:bg-surface-hover border-transparent hover:border-border-hairline text-ink-secondary hover:text-ink-primary'
            )}
          >
            <History size={12} aria-hidden="true" />
            <span className="font-mono text-[11px] tabular-nums">
              v{versions.length || page.versionCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => updatePage({ id: page.id, isFavorite: !page.isFavorite })}
            title={page.isFavorite ? 'Remove from favorites' : 'Pin to favorites'}
            aria-label={page.isFavorite ? 'Remove from favorites' : 'Pin to favorites'}
            aria-pressed={page.isFavorite}
            className={cn(
              'h-[26px] w-[26px] rounded-[6px] border flex items-center justify-center transition-colors',
              page.isFavorite
                ? 'bg-[var(--pill-amber-bg)] border-[var(--pill-amber-border)] text-accent-amber'
                : 'bg-transparent hover:bg-surface-hover border-transparent hover:border-border-hairline text-ink-secondary hover:text-ink-primary'
            )}
          >
            <Star size={12.5} fill={page.isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>

          {/* Overflow Menu: Secondary Page Actions (Learn, Repo Tree, Export) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="More page actions"
                aria-label="More page actions"
                className="h-[26px] w-[26px] rounded-[6px] border border-transparent hover:border-border-hairline hover:bg-surface-hover text-ink-secondary hover:text-ink-primary flex items-center justify-center transition-colors data-[state=open]:bg-surface-hover data-[state=open]:text-ink-primary"
              >
                <MoreHorizontal size={14} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-52">
              <DropdownMenuItem
                onSelect={() =>
                  startLearnFromSource({
                    title: page.title,
                    goal: `Understand and practice the concepts in "${page.title}"`,
                    sourceType: 'page',
                    pageId: page.id
                  })
                }
              >
                <span className="flex items-center gap-2">
                  <GraduationCap size={13} className="text-ink-muted" aria-hidden="true" />
                  <span>Study in Active Learn</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  setRightSplitMode(rightSplitMode === 'repo-explorer' ? 'page' : 'repo-explorer')
                }
              >
                <span className="flex items-center gap-2 min-w-0">
                  <FolderGit2
                    size={13}
                    className={currentRepoPath ? 'text-accent-cobalt shrink-0' : 'text-ink-muted shrink-0'}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {repoBasename ? `Repo: ${repoBasename}` : 'Bind git repository'}
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void handleExportMarkdown()}>
                <span className="flex items-center gap-2">
                  <Download size={13} className="text-ink-muted" aria-hidden="true" />
                  <span>Export Markdown (.md)</span>
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="primary"
            size="xs"
            aria-expanded={isMissionDrawerOpen}
            onClick={() => openMissionBriefing(page.id)}
            title="Compile spec and open Mission Briefing (Ctrl+Shift+D)"
            className="h-[26px] px-2.5 ml-0.5"
          >
            <Send size={11.5} aria-hidden="true" />
            <span>Dispatch Spec</span>
          </Button>
        </div>
      </div>

      {/* Expandable Drawer: Bi-directional Backlinks */}
      {activeDrawer === 'backlinks' && (
        <div
          id="spec-backlinks-drawer"
          role="region"
          aria-label={`Backlinks to ${page.code}`}
          className="px-5 py-3.5 bg-surface-chrome/70 border-t border-border-hairline animate-popover-enter"
        >
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold text-ink-primary flex items-center gap-2">
              <ArrowLeftRight size={13} className="text-accent-cobalt" aria-hidden="true" />
              <span>Backlinks to {page.code}</span>
            </span>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label="Close backlinks drawer"
              className="p-1 rounded-[6px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary transition-colors"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {backlinks.length === 0 ? (
            <p className="text-xs text-ink-secondary">
              No other pages link to{' '}
              <code className="font-mono text-accent-cobalt">[[{page.title}]]</code> yet. Type{' '}
              <code className="font-mono">[[{page.title}]]</code> on any page to create a
              bi-directional link.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {backlinks.map((bl) => (
                <button
                  key={bl.sourcePageId}
                  type="button"
                  onClick={() => openPageInTab(bl.sourcePageId)}
                  className="w-full text-left p-3 rounded-[10px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline transition-colors"
                >
                  <span className="flex items-center justify-between mb-1 gap-2">
                    <span className="text-xs font-medium text-ink-primary flex items-center gap-1.5 min-w-0">
                      <EntityIcon icon={bl.sourcePageIcon} kind="page" size={12.5} className="text-ink-muted" />
                      <span className="truncate">{bl.sourcePageTitle}</span>
                    </span>
                    <Badge tone="cobalt" className="font-mono text-[10px]">
                      {bl.sourcePageCode}
                    </Badge>
                  </span>
                  <span className="block text-[11.5px] text-ink-secondary line-clamp-2">
                    {bl.contextSnippet}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Expandable Drawer: Snapshot History */}
      {activeDrawer === 'versions' && (
        <div
          id="spec-versions-drawer"
          role="region"
          aria-label="Snapshot history"
          className="px-5 py-3.5 bg-surface-chrome/70 border-t border-border-hairline animate-popover-enter"
        >
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold text-ink-primary flex items-center gap-2">
              <History size={13} className="text-accent-amber" aria-hidden="true" />
              <span>Snapshot history</span>
            </span>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label="Close snapshot history drawer"
              className="p-1 rounded-[6px] hover:bg-surface-hover text-ink-muted hover:text-ink-primary transition-colors"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSaveSnapshot} className="flex items-center gap-2 mb-3">
            <input
              type="text"
              aria-label="Snapshot label"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="Snapshot label (e.g. Before order schema refactor)…"
              className="flex-1 h-8 px-3 rounded-[7px] bg-surface-elevated border border-border-hairline text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent-cobalt"
            />
            <Button type="submit" variant="primary" size="md">
              Save Snapshot
            </Button>
          </form>

          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {versionsLoading && versions.length === 0 ? (
              <div className="flex items-center gap-2 py-3 text-xs text-ink-muted">
                <Loader2 size={12} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Loading snapshot history…</span>
              </div>
            ) : versions.length === 0 ? (
              <p className="py-2 text-xs text-ink-secondary">
                No snapshots yet. Save your first snapshot using the field above.
              </p>
            ) : (
              versions.map((ver, index) => (
                <div
                  key={ver.id}
                  className="px-3 py-2 rounded-[8px] bg-surface-elevated border border-border-hairline flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Badge tone="amber" className="font-mono">
                      v{ver.versionNumber}
                    </Badge>

                    {renamingId === ver.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          void commitRename(ver)
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          type="text"
                          aria-label="Rename snapshot label"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setRenamingId(null)
                          }}
                          autoFocus
                          className="w-48 px-2 py-0.5 rounded-[6px] bg-surface-chrome border border-accent-cobalt text-xs text-ink-primary"
                        />
                        <button
                          type="submit"
                          title="Save label"
                          aria-label="Save snapshot label"
                          className="p-1 text-accent-cobalt hover:text-ink-primary transition-colors"
                        >
                          <Check size={12} aria-hidden="true" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startRename(ver)}
                        title="Rename snapshot label"
                        className="flex items-center gap-1.5 min-w-0 font-medium text-ink-primary hover:text-accent-cobalt transition-colors"
                      >
                        <span className="truncate max-w-[220px]">{ver.label}</span>
                        <Pencil size={10.5} className="opacity-45 shrink-0" aria-hidden="true" />
                      </button>
                    )}

                    {index === 0 && <Badge tone="cobalt">Current</Badge>}

                    {ver.tags === null && (
                      <Badge
                        tone="neutral"
                        title="Created before tags were stored with snapshots"
                      >
                        no tags
                      </Badge>
                    )}

                    <span className="text-[11px] text-ink-muted tabular-nums">
                      {formatRelativeTime(ver.createdAt)}
                    </span>
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      · {ver.blockCount} {ver.blockCount === 1 ? 'block' : 'blocks'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant={pendingRestoreId === ver.id ? 'danger' : 'secondary'}
                      size="xs"
                      onClick={() => handleRestoreClick(ver)}
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      <span>{pendingRestoreId === ver.id ? 'Confirm restore' : 'Restore'}</span>
                    </Button>

                    <Button
                      variant={pendingDeleteId === ver.id ? 'danger' : 'ghost'}
                      size="xs"
                      onClick={() => handleDeleteClick(ver)}
                      title="Delete snapshot"
                      aria-label={
                        pendingDeleteId === ver.id
                          ? `Confirm delete snapshot v${ver.versionNumber}`
                          : `Delete snapshot v${ver.versionNumber}`
                      }
                    >
                      <Trash2 size={11} aria-hidden="true" />
                      {pendingDeleteId === ver.id && <span>Confirm</span>}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Inline Diff Panel */}
          <div className="mt-3 pt-3 border-t border-border-subtle">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <GitCompare size={13} className="text-accent-amber" aria-hidden="true" />
              <span className="text-ink-secondary font-medium">Compare</span>
              <select
                aria-label="Base snapshot version"
                value={diffBase}
                onChange={(e) => setDiffBase(e.target.value)}
                className="h-7 px-2 rounded-[6px] bg-surface-elevated border border-border-hairline text-xs text-ink-primary max-w-[220px]"
              >
                <option value="">Select version…</option>
                {versions.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    v{ver.versionNumber} · {ver.label}
                  </option>
                ))}
              </select>
              <span className="text-ink-muted" aria-hidden="true">
                to
              </span>
              <select
                aria-label="Target version"
                value={diffTarget}
                onChange={(e) => setDiffTarget(e.target.value)}
                className="h-7 px-2 rounded-[6px] bg-surface-elevated border border-border-hairline text-xs text-ink-primary max-w-[220px]"
              >
                <option value="current">Current state</option>
                {versions.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    v{ver.versionNumber} · {ver.label}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleCompare()}
                disabled={diffLoading || versions.length === 0}
              >
                {diffLoading ? (
                  <Loader2 size={11} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : null}
                <span>Compare</span>
              </Button>
            </div>

            {diffView && (
              <div className="mt-2.5 p-3 rounded-[8px] bg-surface-elevated border border-border-hairline space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="teal">+{diffView.diff.added.length} added</Badge>
                  <Badge tone="red">-{diffView.diff.removed.length} removed</Badge>
                  <Badge tone="amber">~{diffView.diff.changed.length} changed</Badge>
                  <span className="text-ink-muted text-[11px]">
                    {diffView.diff.unchanged} unchanged
                  </span>
                  {diffView.diff.titleChanged && <Badge tone="cobalt">Title changed</Badge>}
                </div>

                {diffView.diff.added.length === 0 &&
                diffView.diff.removed.length === 0 &&
                diffView.diff.changed.length === 0 ? (
                  <p className="text-xs text-ink-secondary">
                    No block differences between these two versions.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5 font-mono text-[11px]">
                    {diffView.added.map((row) => (
                      <div key={`add-${row.id}`} className="flex items-start gap-1.5">
                        <span className="text-[var(--pill-teal-text)] shrink-0">+</span>
                        <span className="text-ink-secondary truncate">{row.snippet}</span>
                      </div>
                    ))}
                    {diffView.removed.map((row) => (
                      <div key={`del-${row.id}`} className="flex items-start gap-1.5">
                        <span className="text-[var(--pill-red-text)] shrink-0">-</span>
                        <span className="text-ink-muted truncate">{row.snippet}</span>
                      </div>
                    ))}
                    {diffView.changed.map((row) => (
                      <div key={`chg-${row.id}`} className="flex items-start gap-1.5">
                        <span className="text-[var(--pill-amber-text)] shrink-0">~</span>
                        <span className="min-w-0">
                          <span className="text-ink-secondary truncate block">{row.after}</span>
                          <span className="text-ink-muted truncate block">before: {row.before}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
