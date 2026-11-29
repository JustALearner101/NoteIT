import React, { useCallback, useEffect, useRef, useState } from 'react'
import { FileCode, Link2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore, type BlockAIContextPreset } from '@renderer/stores/useWorkspaceStore'
import { cn } from '@renderer/components/ui'
import { parseCodeWikiLink } from '@shared/code-wikilink'
import {
  applyInlineMarkdownShortcut,
  matchMarkdownBlockShortcut,
  matchSlashTrigger,
  matchWikiAutocompleteTrigger,
  shouldSmartPasteMarkdown,
  type InlineMarkdownFormat
} from '@renderer/lib/editor-v2'
import { SlashCommandMenu } from './SlashCommandMenu'
import { WikiAutocompletePopover } from './WikiAutocompletePopover'
import { BlockToolbar } from './BlockToolbar'
import { BlockBodyRenderer } from './BlockBodyRenderer'
import type { BlockType, DocumentBlock, Page } from '@shared/types/domain'

const HEAVY_BLOCK_TYPES: ReadonlySet<BlockType> = new Set([
  'dbml',
  'mermaid',
  'graphviz',
  'database',
  'code',
  'table'
])

export interface BlockItemProps {
  block: DocumentBlock
  pageId: string
  pageCode: string
  pageTitle: string
  pages: Page[]
  boundRepoPath: string
  canDelete: boolean
  isFocused: boolean
  isSelected?: boolean
  focusRequest: { blockId: string; caret: 'start' | 'end'; nonce: number } | null
  isSlashMenuOpen: boolean
  slashInitialQuery: string
  isWikiPickerOpen: boolean
  isDragging: boolean
  dropIndicator: 'before' | 'after' | null
  onFocusBlock: (blockId: string) => void
  onBlurBlock: (blockId: string) => void
  onSelectHandle?: (blockId: string, mods: { shiftKey: boolean; ctrlKey: boolean }) => void
  onExtendSelection?: (blockId: string, dir: -1 | 1) => void
  onSplitOrInsertAfter: (
    blockId: string,
    beforeContent: string,
    afterContent: string,
    nextType: BlockType
  ) => void
  onMergeOrDeleteEmpty: (blockId: string) => void
  onFocusAdjacent: (blockId: string, dir: -1 | 1) => void
  onDuplicateBlock: (blockId: string) => void
  onConvertBlock: (blockId: string, targetType: BlockType) => void
  onSmartPaste: (blockId: string, pastedText: string) => boolean
  onSetDragging: (blockId: string | null) => void
  onDragOverBlock: (e: React.DragEvent<HTMLDivElement>, blockId: string) => void
  onDropOnBlock: (e: React.DragEvent<HTMLDivElement>, targetBlockId: string) => void
  onUpdateBlock: (blockId: string, patch: Partial<DocumentBlock>) => void
  onMoveBlock: (blockId: string, dir: -1 | 1) => void
  onRemoveBlock: (blockId: string) => void
  onOpenSlashMenu: (blockId: string | null, query?: string) => void
  onOpenWikiPicker: (blockId: string | null) => void
  onSlashInsert: (afterId: string, type: BlockType, columnCount?: number) => void
  onOpenPageInTab: (pageId: string, inSplitPane?: boolean) => void
  onOpenCodeInDiffInspector: (target: {
    repoPath: string
    relPath: string
    startLine?: number
    endLine?: number
  }) => void
  onShowToast: (msg: string, tone?: 'info' | 'error') => void
}

export const BlockItem: React.FC<BlockItemProps> = React.memo(
  ({
    block,
    pageId,
    pageCode,
    pageTitle,
    pages,
    boundRepoPath,
    canDelete,
    isFocused,
    isSelected = false,
    focusRequest,
    isSlashMenuOpen,
    slashInitialQuery,
    isWikiPickerOpen,
    isDragging,
    dropIndicator,
    onFocusBlock,
    onBlurBlock,
    onSelectHandle,
    onExtendSelection,
    onSplitOrInsertAfter,
    onMergeOrDeleteEmpty,
    onFocusAdjacent,
    onDuplicateBlock,
    onConvertBlock,
    onSmartPaste,
    onSetDragging,
    onDragOverBlock,
    onDropOnBlock,
    onUpdateBlock,
    onMoveBlock,
    onRemoveBlock,
    onOpenSlashMenu,
    onOpenWikiPicker,
    onSlashInsert,
    onOpenPageInTab,
    onOpenCodeInDiffInspector,
    onShowToast
  }) => {
    const { sendBlockToAI, startLearnFromSource } = useWorkspaceStore(
      useShallow((s) => ({
        sendBlockToAI: s.sendBlockToAI,
        startLearnFromSource: s.startLearnFromSource
      }))
    )

    const [wikiAutocomplete, setWikiAutocomplete] = useState<{
      query: string
      triggerStart: number
      cursorEnd: number
    } | null>(null)
    const [hasSelection, setHasSelection] = useState(false)
    const [isAiMenuOpen, setIsAiMenuOpen] = useState(false)
    const [isTurnIntoOpen, setIsTurnIntoOpen] = useState(false)
    const [activeInputEl, setActiveInputEl] = useState<
      HTMLTextAreaElement | HTMLInputElement | null
    >(null)
    const primaryInputRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
    const plainPasteNextRef = useRef(false)

    useEffect(() => {
      if (!isFocused) return
      window.requestAnimationFrame(() => {
        const el = primaryInputRef.current
        if (!el) return
        if (document.activeElement !== el) {
          el.focus()
        }
        if (focusRequest) {
          const pos = focusRequest.caret === 'start' ? 0 : el.value.length
          try {
            el.setSelectionRange(pos, pos)
          } catch {
            // ignore on non-selectable input
          }
        }
      })
    }, [isFocused, focusRequest?.nonce, focusRequest?.caret])

    const getSelectedExcerpt = useCallback((): string | undefined => {
      if (!activeInputEl) return undefined
      const start = activeInputEl.selectionStart ?? 0
      const end = activeInputEl.selectionEnd ?? 0
      if (end <= start) return undefined
      return activeInputEl.value.slice(start, end).trim() || undefined
    }, [activeInputEl])

    const triggerBlockAI = useCallback(
      (preset: BlockAIContextPreset, promptDraft?: string): void => {
        setIsAiMenuOpen(false)
        sendBlockToAI({
          pageId,
          pageCode,
          pageTitle,
          blockId: block.id,
          blockType: block.type,
          content: block.content,
          selectedText: getSelectedExcerpt(),
          preset,
          promptDraft
        })
      },
      [block.content, block.id, block.type, getSelectedExcerpt, pageCode, pageId, pageTitle, sendBlockToAI]
    )

    const triggerLearnBlock = useCallback((): void => {
      setIsAiMenuOpen(false)
      const excerpt = (getSelectedExcerpt() || block.content || pageTitle).trim().slice(0, 140)
      startLearnFromSource({
        title: `${pageTitle} · Block`,
        goal: `Understand and practice this concept from "${pageTitle}": ${excerpt}`,
        sourceType: 'page',
        pageId
      })
    }, [block.content, getSelectedExcerpt, pageId, pageTitle, startLearnFromSource])

    const isWide =
      block.wide ||
      block.type === 'dbml' ||
      block.type === 'mermaid' ||
      block.type === 'graphviz' ||
      block.type === 'database' ||
      block.type === 'table' ||
      block.type === 'image'

    const useContentVisibility = !isFocused && !isSelected && HEAVY_BLOCK_TYPES.has(block.type)

    const handleTextValueChange = (
      val: string,
      cursorIdx: number,
      el: HTMLTextAreaElement | HTMLInputElement
    ): void => {
      setActiveInputEl(el)

      if (block.type === 'paragraph') {
        const shortcut = matchMarkdownBlockShortcut(val)
        if (shortcut) {
          onUpdateBlock(block.id, {
            type: shortcut.type,
            content: shortcut.content,
            ...(shortcut.checked !== undefined ? { checked: shortcut.checked } : {}),
            ...(shortcut.language ? { language: shortcut.language } : {}),
            ...(shortcut.type === 'callout'
              ? { calloutTitle: 'SPECIFICATION NOTE', calloutColor: 'cobalt' }
              : {}),
            ...(shortcut.type === 'math' ? { mathViewMode: 'split' } : {})
          })
          return
        }
      }

      onUpdateBlock(block.id, { content: val })

      const wikiTrigger = matchWikiAutocompleteTrigger(val, cursorIdx)
      if (wikiTrigger) {
        setWikiAutocomplete(wikiTrigger)
      } else {
        setWikiAutocomplete(null)
      }

      const slashTrigger = matchSlashTrigger(val)
      if (slashTrigger) {
        onOpenSlashMenu(block.id, slashTrigger.query)
      } else if (isSlashMenuOpen && !val.includes('/')) {
        onOpenSlashMenu(null)
      }
    }

    const handleApplyInlineFormat = useCallback(
      (format: InlineMarkdownFormat, el?: HTMLTextAreaElement | HTMLInputElement | null): void => {
        const targetEl = el || activeInputEl
        const start = targetEl?.selectionStart ?? block.content.length
        const end = targetEl?.selectionEnd ?? block.content.length
        const res = applyInlineMarkdownShortcut(block.content, start, end, format)
        onUpdateBlock(block.id, { content: res.text })
        if (targetEl) {
          window.requestAnimationFrame(() => {
            targetEl.focus()
            targetEl.setSelectionRange(res.selectionStart, res.selectionEnd)
          })
        }
      },
      [activeInputEl, block.content, block.id, onUpdateBlock]
    )

    const handleEditorKeyDown = (
      e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>
    ): void => {
      const mod = e.ctrlKey || e.metaKey
      const el = e.currentTarget
      const selStart = el.selectionStart ?? 0
      const selEnd = el.selectionEnd ?? 0

      if (mod && e.shiftKey && e.key.toLowerCase() === 'v') {
        plainPasteNextRef.current = true
        return
      }

      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        onDuplicateBlock(block.id)
        return
      }

      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        onMoveBlock(block.id, e.key === 'ArrowUp' ? -1 : 1)
        return
      }

      // Shift+ArrowUp at start / Shift+ArrowDown at end extends multi-block selection
      if (
        e.shiftKey &&
        !mod &&
        !e.altKey &&
        !isSlashMenuOpen &&
        wikiAutocomplete === null &&
        onExtendSelection
      ) {
        if (e.key === 'ArrowUp' && selStart === 0) {
          e.preventDefault()
          onExtendSelection(block.id, -1)
          return
        }
        if (e.key === 'ArrowDown' && selEnd === el.value.length) {
          e.preventDefault()
          onExtendSelection(block.id, 1)
          return
        }
      }

      if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        !mod &&
        !e.altKey &&
        !isSlashMenuOpen &&
        wikiAutocomplete === null
      ) {
        if (
          block.type === 'paragraph' ||
          block.type === 'h1' ||
          block.type === 'h2' ||
          block.type === 'h3'
        ) {
          e.preventDefault()
          const before = block.content.slice(0, selStart)
          const after = block.content.slice(selEnd)
          onSplitOrInsertAfter(block.id, before, after, 'paragraph')
          return
        }
        if (block.type === 'checklist') {
          e.preventDefault()
          if (block.content.trim().length === 0) {
            onConvertBlock(block.id, 'paragraph')
          } else {
            const before = block.content.slice(0, selStart)
            const after = block.content.slice(selEnd)
            onSplitOrInsertAfter(block.id, before, after, 'checklist')
          }
          return
        }
      }

      if (
        e.key === 'Backspace' &&
        !mod &&
        !e.shiftKey &&
        !e.altKey &&
        selStart === 0 &&
        selEnd === 0 &&
        (block.type === 'paragraph' ||
          block.type === 'h1' ||
          block.type === 'h2' ||
          block.type === 'h3' ||
          block.type === 'checklist')
      ) {
        e.preventDefault()
        if (block.type !== 'paragraph' && block.content.length > 0) {
          onConvertBlock(block.id, 'paragraph')
        } else {
          onMergeOrDeleteEmpty(block.id)
        }
        return
      }

      if (!mod && !e.shiftKey && !e.altKey && !isSlashMenuOpen && wikiAutocomplete === null) {
        if (e.key === 'ArrowUp' && selStart === 0 && selEnd === 0) {
          e.preventDefault()
          onFocusAdjacent(block.id, -1)
          return
        }
        if (e.key === 'ArrowDown' && selStart === el.value.length && selEnd === el.value.length) {
          e.preventDefault()
          onFocusAdjacent(block.id, 1)
          return
        }
      }

      if (mod && !e.altKey) {
        const lower = e.key.toLowerCase()
        if (!e.shiftKey && lower === 'b') {
          e.preventDefault()
          handleApplyInlineFormat('bold', e.currentTarget)
          return
        }
        if (!e.shiftKey && lower === 'i') {
          e.preventDefault()
          handleApplyInlineFormat('italic', e.currentTarget)
          return
        }
        if (!e.shiftKey && lower === 'e') {
          e.preventDefault()
          handleApplyInlineFormat('code', e.currentTarget)
          return
        }
        if (e.shiftKey && lower === 's') {
          e.preventDefault()
          handleApplyInlineFormat('strike', e.currentTarget)
          return
        }
      }
    }

    const handleTextPaste = (
      e: React.ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>
    ): void => {
      if (plainPasteNextRef.current) {
        plainPasteNextRef.current = false
        return
      }
      if (e.clipboardData?.files && e.clipboardData.files.length > 0) return
      const text = e.clipboardData?.getData('text/plain') || ''
      if (!shouldSmartPasteMarkdown(text)) return
      const handled = onSmartPaste(block.id, text)
      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const handleSelectWikiCandidate = (targetText: string): void => {
      if (wikiAutocomplete) {
        const before = block.content.slice(0, wikiAutocomplete.triggerStart)
        const after = block.content.slice(wikiAutocomplete.cursorEnd)
        onUpdateBlock(block.id, {
          content: `${before}[[${targetText}]]${after}`
        })
        setWikiAutocomplete(null)
        return
      }
      onUpdateBlock(block.id, {
        content: `${block.content}${block.content.endsWith(' ') || !block.content ? '' : ' '}[[${targetText}]]`
      })
      onOpenWikiPicker(null)
    }

    const handleSlashSelect = (type: BlockType, columnCount?: number): void => {
      const slashTrigger = matchSlashTrigger(block.content)
      if (slashTrigger) {
        const cleaned = block.content.slice(0, slashTrigger.triggerStart).trimEnd()
        onUpdateBlock(block.id, { content: cleaned })
      }
      onSlashInsert(block.id, type, columnCount)
    }

    const handleFocusSelf = useCallback(() => onFocusBlock(block.id), [block.id, onFocusBlock])
    const handleBlurSelf = useCallback(() => {
      setHasSelection(false)
      onBlurBlock(block.id)
    }, [block.id, onBlurBlock])

    const renderWikiLinkBadges = (text: string): React.ReactNode => {
      const matches = Array.from(text.matchAll(/\[\[([^\]]+)\]\]/g))
      if (matches.length === 0) return null

      return (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-ink-muted flex items-center gap-1">
            <Link2 size={11} aria-hidden="true" /> Linked references:
          </span>
          {matches.map((m, i) => {
            const targetTitle = m[1].trim()
            const codeTarget = parseCodeWikiLink(targetTitle)
            if (codeTarget) {
              return (
                <button
                  key={`code-${codeTarget.displayLabel}-${i}`}
                  type="button"
                  onClick={() => {
                    if (!boundRepoPath) {
                      onShowToast(
                        'Bind a Git repository to this notebook to open code references.',
                        'error'
                      )
                      return
                    }
                    onOpenCodeInDiffInspector({
                      repoPath: boundRepoPath,
                      relPath: codeTarget.relPath,
                      startLine: codeTarget.startLine,
                      endLine: codeTarget.endLine
                    })
                  }}
                  title={`Open ${codeTarget.displayLabel} in Code & Diff Inspector`}
                  className="px-2 py-0.5 rounded-[6px] text-[11.5px] font-mono font-medium border bg-[var(--pill-teal-bg)] border-[var(--pill-teal-border)] text-[var(--pill-teal-text)] hover:brightness-110 flex items-center gap-1.5 transition-colors"
                >
                  <FileCode size={11.5} aria-hidden="true" />
                  <span>{codeTarget.displayLabel}</span>
                </button>
              )
            }

            const targetPage = pages.find(
              (p) => p.title.toLowerCase() === targetTitle.toLowerCase()
            )
            return (
              <button
                key={`${targetTitle}-${i}`}
                type="button"
                onClick={(e) => {
                  if (targetPage) onOpenPageInTab(targetPage.id, e.altKey)
                }}
                title={
                  targetPage
                    ? `Open ${targetPage.code}: ${targetPage.title} (Alt+Click for Split Pane)`
                    : `Page '${targetTitle}' has not been created yet`
                }
                className={cn(
                  'px-2 py-0.5 rounded-[6px] text-[11.5px] font-medium border flex items-center gap-1.5 transition-colors',
                  targetPage
                    ? 'bg-[var(--pill-cobalt-bg)] border-[var(--pill-cobalt-border)] text-[var(--pill-cobalt-text)] hover:brightness-110'
                    : 'bg-surface-elevated border-border-hairline text-ink-muted'
                )}
              >
                <span>{targetTitle}</span>
                {targetPage && <span className="font-mono text-[10px]">{targetPage.code}</span>}
              </button>
            )
          })}
        </div>
      )
    }

    return (
      <div
        draggable={isDragging}
        aria-selected={isSelected || undefined}
        onDragStart={(event) => {
          if (!isDragging) return
          event.dataTransfer.setData('text/plain', block.id)
          event.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => onSetDragging(null)}
        onDragOver={(e) => onDragOverBlock(e, block.id)}
        onDrop={(e) => onDropOnBlock(e, block.id)}
        className={cn(
          'group relative transition-opacity rounded-[8px]',
          isWide ? 'max-w-full' : 'max-w-[760px] mx-auto',
          isDragging && 'opacity-45',
          isSelected && 'ring-2 ring-accent-cobalt bg-[var(--pill-cobalt-bg)]/35 px-2 -mx-2 py-1',
          useContentVisibility && 'block-cv-auto'
        )}
      >
        {dropIndicator === 'before' && (
          <div
            aria-hidden="true"
            className="h-0.5 w-full bg-accent-cobalt rounded-full mb-1 shadow-[0_0_6px_var(--accent-cobalt)]"
          />
        )}

        <BlockToolbar
          block={block}
          canDelete={canDelete}
          hasSelection={hasSelection}
          isSelected={isSelected}
          isAiMenuOpen={isAiMenuOpen}
          isTurnIntoOpen={isTurnIntoOpen}
          isWikiPickerOpen={isWikiPickerOpen}
          isSlashMenuOpen={isSlashMenuOpen}
          onSetAiMenuOpen={setIsAiMenuOpen}
          onSetTurnIntoOpen={setIsTurnIntoOpen}
          onApplyInlineFormat={handleApplyInlineFormat}
          onTriggerBlockAI={triggerBlockAI}
          onTriggerLearnBlock={triggerLearnBlock}
          onConvertBlock={onConvertBlock}
          onSetDragging={onSetDragging}
          onSelectHandle={onSelectHandle}
          onOpenWikiPicker={onOpenWikiPicker}
          onOpenSlashMenu={onOpenSlashMenu}
          onDuplicateBlock={onDuplicateBlock}
          onMoveBlock={onMoveBlock}
          onRemoveBlock={onRemoveBlock}
        />

        {(isWikiPickerOpen || wikiAutocomplete !== null) && (
          <WikiAutocompletePopover
            query={wikiAutocomplete?.query || ''}
            currentPageId={pageId}
            pages={pages}
            boundRepoPath={boundRepoPath}
            onSelectTarget={handleSelectWikiCandidate}
            onClose={() => {
              setWikiAutocomplete(null)
              onOpenWikiPicker(null)
            }}
          />
        )}

        <BlockBodyRenderer
          block={block}
          pages={pages}
          boundRepoPath={boundRepoPath}
          isFocused={isFocused}
          primaryInputRef={primaryInputRef}
          onFocusBlock={handleFocusSelf}
          onBlurBlock={handleBlurSelf}
          onTextValueChange={handleTextValueChange}
          onEditorKeyDown={handleEditorKeyDown}
          onTextPaste={handleTextPaste}
          onSelectionChange={(el, nextHasSelection) => {
            setActiveInputEl(el)
            setHasSelection(nextHasSelection)
          }}
          onUpdateBlock={onUpdateBlock}
          onOpenPageInTab={onOpenPageInTab}
          onOpenCodeInDiffInspector={onOpenCodeInDiffInspector}
          onShowToast={onShowToast}
          renderWikiLinkBadges={renderWikiLinkBadges}
        />

        {isSlashMenuOpen && (
          <SlashCommandMenu
            initialQuery={slashInitialQuery}
            onSelect={handleSlashSelect}
            onAskAI={() => {
              const slashTrigger = matchSlashTrigger(block.content)
              const cleaned = slashTrigger
                ? block.content.slice(0, slashTrigger.triggerStart).trimEnd()
                : block.content
              if (slashTrigger) {
                onUpdateBlock(block.id, { content: cleaned })
              }
              onOpenSlashMenu(null)
              sendBlockToAI({
                pageId,
                pageCode,
                pageTitle,
                blockId: block.id,
                blockType: block.type,
                content: cleaned,
                preset: 'ask'
              })
            }}
            onClose={() => onOpenSlashMenu(null)}
          />
        )}

        {dropIndicator === 'after' && (
          <div
            aria-hidden="true"
            className="h-0.5 w-full bg-accent-cobalt rounded-full mt-1 shadow-[0_0_6px_var(--accent-cobalt)]"
          />
        )}
      </div>
    )
  }
)
BlockItem.displayName = 'BlockItem'
