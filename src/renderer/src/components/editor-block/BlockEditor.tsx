import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Clock,
  Database,
  GanttChart,
  GitBranch,
  Minus,
  Network,
  Plus,
  Sigma,
  Table as TableIcon,
  Tag,
  Trash2,
  Type
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { Badge, IconPickerPopover, cn } from '@renderer/components/ui'
import { matchesShortcutEvent } from '@renderer/lib/shortcuts'
import {
  findBlockMatches,
  replaceAllMatches,
  replaceSingleMatch
} from '@renderer/lib/document-find'
import { DocumentFindBar } from '@renderer/components/editor-block/DocumentFindBar'
import { BulkSelectionBar } from '@renderer/components/editor-block/BulkSelectionBar'
import {
  deleteSelectedBlocks,
  duplicateSelectedBlocks,
  moveSelectedBlocks,
  resolveBlockSelectionRange,
  serializeBlocksToMarkdown,
  toggleBlockSelection
} from '@renderer/lib/multi-block'
import { createId } from '@renderer/lib/ids'
import { isImageMime } from '@shared/assets'
import { applyBlocksInsertion, parseMarkdownToBlocks } from '@shared/markdown-to-blocks'
import { DEFAULT_DOT } from '@renderer/lib/diagrams/graphviz'
import { ColumnGroup } from '@renderer/components/editor-block/ColumnGroup'
import { BlockItem } from '@renderer/components/editor-block/BlockItem'
import { addDays, todayIso } from '@renderer/lib/database/dates'
import {
  createColumnGroup,
  groupBlocks,
  removeColumn,
  resolveColumnDrop
} from '@renderer/lib/columns'
import {
  convertBlockType,
  createDefaultBlock,
  reorderTopLevelBlocks
} from '@renderer/lib/editor-v2'
import type { AssetRecord, BlockType, DocumentBlock, Page } from '@shared/types/domain'

interface BlockEditorProps {
  page: Page
}

function buildAssetBlock(asset: AssetRecord, kind: 'image' | 'file'): DocumentBlock {
  return {
    id: createId('blk'),
    type: kind,
    content: asset.name,
    wide: kind === 'image',
    assetId: asset.id,
    assetExt: asset.ext,
    assetMime: asset.mime,
    assetName: asset.name,
    assetSize: asset.size
  }
}

export const BlockEditor: React.FC<BlockEditorProps> = ({ page }) => {
  const {
    pages,
    sections,
    notebooks,
    activeNotebookId,
    updatePage,
    openPageInTab,
    openCodeInDiffInspector,
    pendingScrollBlock,
    clearPendingScrollBlock,
    showToast
  } = useWorkspaceStore(
    useShallow((s) => ({
      pages: s.pages,
      sections: s.sections,
      notebooks: s.notebooks,
      activeNotebookId: s.activeNotebookId,
      updatePage: s.updatePage,
      openPageInTab: s.openPageInTab,
      openCodeInDiffInspector: s.openCodeInDiffInspector,
      pendingScrollBlock: s.pendingScrollBlock,
      clearPendingScrollBlock: s.clearPendingScrollBlock,
      showToast: s.showToast
    }))
  )

  const pageRef = useRef(page)
  pageRef.current = page

  useEffect(() => {
    if (!pendingScrollBlock || pendingScrollBlock.pageId !== page.id) return
    const targetId = pendingScrollBlock.blockId
    let highlightTimer: ReturnType<typeof setTimeout> | null = null
    const raf = window.requestAnimationFrame(() => {
      const el = document.querySelector(`[data-block-id="${CSS.escape(targetId)}"]`) as HTMLElement | null
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('ring-2', 'ring-accent-cobalt', 'rounded-[8px]')
        highlightTimer = setTimeout(() => {
          el.classList.remove('ring-2', 'ring-accent-cobalt', 'rounded-[8px]')
        }, 1400)
      }
      clearPendingScrollBlock()
    })
    return () => {
      window.cancelAnimationFrame(raf)
      if (highlightTimer) clearTimeout(highlightTimer)
    }
  }, [pendingScrollBlock, page.id, clearPendingScrollBlock])

  const activeSection = sections.find((s) => s.id === page.sectionId)
  const activeNotebook =
    notebooks.find((n) => n.id === (activeSection?.notebookId || activeNotebookId)) ||
    notebooks[0]
  const boundRepoPath = activeSection?.repoPathOverride || activeNotebook?.repoPath || ''

  const [slashMenuForBlockId, setSlashMenuForBlockId] = useState<string | null>(null)
  const [slashInitialQuery, setSlashInitialQuery] = useState<string>('')
  const [wikiPickerForBlockId, setWikiPickerForBlockId] = useState<string | null>(null)
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<{
    blockId: string
    caret: 'start' | 'end'
    nonce: number
  } | null>(null)
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null)
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([])
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null)
  const [newTagInput, setNewTagInput] = useState('')
  const [isAddingTag, setIsAddingTag] = useState(false)

  const selectedBlockIdSet = useMemo(() => new Set(selectedBlockIds), [selectedBlockIds])
  const selectedBlockIdsRef = useRef<string[]>(selectedBlockIds)
  selectedBlockIdsRef.current = selectedBlockIds
  const selectionAnchorRef = useRef<string | null>(selectionAnchorId)
  selectionAnchorRef.current = selectionAnchorId

  useEffect(() => {
    setSelectedBlockIds([])
    setSelectionAnchorId(null)
  }, [page.id])

  // In-document Find & Replace (Ctrl+F / Ctrl+H)
  const [findOpen, setFindOpen] = useState(false)
  const [findShowReplace, setFindShowReplace] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findReplacement, setFindReplacement] = useState('')
  const [findCaseSensitive, setFindCaseSensitive] = useState(false)
  const [findActiveIndex, setFindActiveIndex] = useState(0)
  const [findFocusNonce, setFindFocusNonce] = useState(0)

  const findMatches = useMemo(
    () =>
      findOpen && findQuery
        ? findBlockMatches(page.blocks, findQuery, { caseSensitive: findCaseSensitive })
        : [],
    [findOpen, findQuery, findCaseSensitive, page.blocks]
  )

  const matchedBlockIds = useMemo(
    () => new Set(findMatches.map((m) => m.blockId)),
    [findMatches]
  )

  const safeFindIndex =
    findMatches.length === 0 ? 0 : Math.min(findActiveIndex, findMatches.length - 1)
  const activeFindMatch = findMatches[safeFindIndex] ?? null

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (document.querySelector('[role="dialog"]')) return
      if (matchesShortcutEvent(e, 'settings-search')) {
        e.preventDefault()
        setFindOpen(true)
        setFindFocusNonce((n) => n + 1)
      } else if (matchesShortcutEvent(e, 'replace-in-document')) {
        e.preventDefault()
        setFindOpen(true)
        setFindShowReplace(true)
        setFindFocusNonce((n) => n + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!findOpen || !activeFindMatch || typeof document === 'undefined') return
    const el = document.querySelector(`[data-block-id="${CSS.escape(activeFindMatch.blockId)}"]`)
    if (!el) return
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' })
  }, [findOpen, activeFindMatch])

  const handleFindNext = (): void => {
    if (findMatches.length === 0) return
    setFindActiveIndex((i) => (i + 1) % findMatches.length)
  }

  const handleFindPrev = (): void => {
    if (findMatches.length === 0) return
    setFindActiveIndex((i) => (i - 1 + findMatches.length) % findMatches.length)
  }

  const handleReplaceCurrent = (): void => {
    if (!activeFindMatch) return
    const nextBlocks = replaceSingleMatch(page.blocks, activeFindMatch, findReplacement)
    void updatePage({ id: page.id, blocks: nextBlocks })
    showToast('Replaced 1 match · Ctrl+Z to undo')
  }

  const handleReplaceAll = (): void => {
    if (!findQuery) return
    const { blocks: nextBlocks, count } = replaceAllMatches(
      page.blocks,
      findQuery,
      findReplacement,
      { caseSensitive: findCaseSensitive }
    )
    if (count === 0) return
    void updatePage({ id: page.id, blocks: nextBlocks })
    showToast(`Replaced ${count} ${count === 1 ? 'match' : 'matches'} · Ctrl+Z to undo`)
  }

  const handleAddTag = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const clean = newTagInput.trim().toLowerCase().replace(/^#/, '')
    if (!clean) return
    if (!page.tags.includes(clean)) {
      await updatePage({ id: page.id, tags: [...page.tags, clean] })
    }
    setNewTagInput('')
    setIsAddingTag(false)
  }

  const handleRemoveTag = async (tagToRemove: string): Promise<void> => {
    await updatePage({
      id: page.id,
      tags: page.tags.filter((t) => t !== tagToRemove)
    })
  }

  const draggingBlockIdRef = useRef<string | null>(null)
  draggingBlockIdRef.current = draggingBlockId

  const requestFocusBlock = useCallback((blockId: string, caret: 'start' | 'end' = 'end'): void => {
    setFocusedBlockId(blockId)
    setFocusRequest({ blockId, caret, nonce: Date.now() + Math.random() })
  }, [])
  const [dropTarget, setDropTarget] = useState<{
    blockId: string
    position: 'before' | 'after'
  } | null>(null)

  const updateBlock = useCallback(
    (blockId: string, patch: Partial<DocumentBlock>): void => {
      const cur = pageRef.current
      const nextBlocks = cur.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b))
      void updatePage({ id: cur.id, blocks: nextBlocks })
    },
    [updatePage]
  )

  const insertBlocksAfter = useCallback(
    (afterId: string | null, blocks: DocumentBlock[]): void => {
      if (blocks.length === 0) {
        setSlashMenuForBlockId(null)
        return
      }

      const cur = pageRef.current
      if (!afterId) {
        void updatePage({ id: cur.id, blocks: [...cur.blocks, ...blocks] })
        setSlashMenuForBlockId(null)
        return
      }

      const idx = cur.blocks.findIndex((b) => b.id === afterId)
      const nextBlocks = [...cur.blocks]
      nextBlocks.splice(idx < 0 ? nextBlocks.length : idx + 1, 0, ...blocks)
      void updatePage({ id: cur.id, blocks: nextBlocks })
      setSlashMenuForBlockId(null)
    },
    [updatePage]
  )

  const insertBlockAfter = useCallback(
    (afterId: string | null, type: BlockType): void => {
      const newBlock = createDefaultBlock(type, {
        baseDate: todayIso(),
        addDaysFn: addDays,
        defaultDot: DEFAULT_DOT
      })
      insertBlocksAfter(afterId, [newBlock])
      requestFocusBlock(newBlock.id, 'start')
    },
    [insertBlocksAfter, requestFocusBlock]
  )

  const splitOrInsertAfter = useCallback(
    (blockId: string, beforeContent: string, afterContent: string, nextType: BlockType): void => {
      const cur = pageRef.current
      const idx = cur.blocks.findIndex((b) => b.id === blockId)
      if (idx < 0) return
      const current = cur.blocks[idx]
      const created = createDefaultBlock(nextType, {
        baseDate: todayIso(),
        addDaysFn: addDays,
        defaultDot: DEFAULT_DOT
      })
      const nextBlock: DocumentBlock = {
        ...created,
        content: afterContent,
        ...(current.columnGroupId !== undefined && current.columnIndex !== undefined
          ? { columnGroupId: current.columnGroupId, columnIndex: current.columnIndex }
          : {})
      }
      const nextBlocks = [...cur.blocks]
      nextBlocks[idx] = { ...current, content: beforeContent }
      nextBlocks.splice(idx + 1, 0, nextBlock)
      void updatePage({ id: cur.id, blocks: nextBlocks })
      requestFocusBlock(nextBlock.id, 'start')
    },
    [requestFocusBlock, updatePage]
  )

  const mergeOrDeleteEmptyBlock = useCallback(
    (blockId: string): void => {
      const cur = pageRef.current
      if (cur.blocks.length <= 1) return
      const idx = cur.blocks.findIndex((b) => b.id === blockId)
      if (idx <= 0) return

      const current = cur.blocks[idx]
      const prev = cur.blocks[idx - 1]
      const prevIsText =
        prev.type === 'paragraph' ||
        prev.type === 'h1' ||
        prev.type === 'h2' ||
        prev.type === 'h3' ||
        prev.type === 'checklist'

      const nextBlocks = [...cur.blocks]
      if (current.content.length === 0) {
        nextBlocks.splice(idx, 1)
        void updatePage({ id: cur.id, blocks: nextBlocks })
        requestFocusBlock(prev.id, 'end')
        return
      }

      if (prevIsText && (current.type === 'paragraph' || current.type === 'checklist')) {
        nextBlocks[idx - 1] = {
          ...prev,
          content: prev.content + current.content
        }
        nextBlocks.splice(idx, 1)
        void updatePage({ id: cur.id, blocks: nextBlocks })
        requestFocusBlock(prev.id, 'end')
      }
    },
    [requestFocusBlock, updatePage]
  )

  const focusAdjacentBlock = useCallback(
    (blockId: string, dir: -1 | 1): void => {
      const cur = pageRef.current
      const idx = cur.blocks.findIndex((b) => b.id === blockId)
      const target = cur.blocks[idx + dir]
      if (!target) return
      requestFocusBlock(target.id, dir === -1 ? 'end' : 'start')
    },
    [requestFocusBlock]
  )

  const duplicateBlock = useCallback(
    (blockId: string): void => {
      const cur = pageRef.current
      const idx = cur.blocks.findIndex((b) => b.id === blockId)
      if (idx < 0) return
      const copy: DocumentBlock = {
        ...cur.blocks[idx],
        id: createId('blk')
      }
      const nextBlocks = [...cur.blocks]
      nextBlocks.splice(idx + 1, 0, copy)
      void updatePage({ id: cur.id, blocks: nextBlocks })
      requestFocusBlock(copy.id, 'end')
    },
    [requestFocusBlock, updatePage]
  )

  const convertBlock = useCallback(
    (blockId: string, targetType: BlockType): void => {
      const target = pageRef.current.blocks.find((b) => b.id === blockId)
      if (!target) return
      const patch = convertBlockType(target, targetType)
      if (Object.keys(patch).length === 0) return
      updateBlock(blockId, patch)
      requestFocusBlock(blockId, 'end')
    },
    [requestFocusBlock, updateBlock]
  )

  const smartPasteBlocks = useCallback(
    (blockId: string, pastedText: string): boolean => {
      const parsed = parseMarkdownToBlocks(pastedText, { idPrefix: 'blk-paste' })
      if (parsed.length <= 1) return false

      const cur = pageRef.current
      const target = cur.blocks.find((b) => b.id === blockId)
      const isEmptyTarget = target && target.content.trim().length === 0
      const nextBlocks = applyBlocksInsertion(cur.blocks, parsed, {
        mode: isEmptyTarget ? 'replace' : 'insert-after',
        blockId
      })
      void updatePage({ id: cur.id, blocks: nextBlocks })
      const lastInserted = parsed[parsed.length - 1]
      if (lastInserted) requestFocusBlock(lastInserted.id, 'end')
      showToast(`Pasted as ${parsed.length} blocks · Ctrl+Z to undo`)
      return true
    },
    [requestFocusBlock, showToast, updatePage]
  )

  const insertAssetBlocks = useCallback(
    async (afterId: string | null, kind: 'image' | 'file'): Promise<void> => {
      const result = await window.noteitAPI.importAssets()
      if (!result.assets.length) {
        setSlashMenuForBlockId(null)
        return
      }
      insertBlocksAfter(
        afterId,
        result.assets.map((asset) => buildAssetBlock(asset, kind))
      )
    },
    [insertBlocksAfter]
  )

  const insertFiles = async (files: File[], afterId: string | null): Promise<void> => {
    const blocks: DocumentBlock[] = []
    for (const file of files) {
      try {
        const data = new Uint8Array(await file.arrayBuffer())
        const name =
          file.name && file.name.length > 0 ? file.name : `screenshot-${Date.now()}.png`
        const asset = await window.noteitAPI.importAssetBytes({ name, data })
        blocks.push(buildAssetBlock(asset, isImageMime(asset.mime) ? 'image' : 'file'))
      } catch (error) {
        console.error('Failed to import asset:', error)
      }
    }
    insertBlocksAfter(afterId, blocks)
  }

  const insertColumnGroup = useCallback(
    (afterId: string, count: number): void => {
      const cur = pageRef.current
      void updatePage({
        id: cur.id,
        blocks: createColumnGroup(cur.blocks, afterId, count)
      })
      setSlashMenuForBlockId(null)
    },
    [updatePage]
  )

  const moveBlockToColumnAt = (
    groupId: string,
    blockId: string,
    columnIndex: number
  ): void => {
    const nextBlocks = resolveColumnDrop(page.blocks, blockId, groupId, columnIndex)
    if (!nextBlocks) return
    void updatePage({ id: page.id, blocks: nextBlocks })
  }

  const removeColumnAt = (groupId: string, columnIndex: number): void => {
    void updatePage({
      id: page.id,
      blocks: removeColumn(page.blocks, groupId, columnIndex)
    })
  }

  const handleSlashInsert = useCallback(
    (afterId: string, type: BlockType, columnCount?: number): void => {
      if (type === 'columns') {
        insertColumnGroup(afterId, columnCount ?? 2)
        return
      }
      if (type === 'image' || type === 'file') {
        void insertAssetBlocks(afterId, type)
        return
      }
      insertBlockAfter(afterId, type)
    },
    [insertAssetBlocks, insertBlockAfter, insertColumnGroup]
  )

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (files.length === 0) return
    event.preventDefault()
    void insertFiles(files, null)
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>): void => {
    const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
      file.type.startsWith('image/')
    )
    if (files.length === 0) return
    event.preventDefault()
    void insertFiles(files, null)
  }

  const moveBlock = useCallback(
    (blockId: string, dir: -1 | 1): void => {
      const cur = pageRef.current
      const idx = cur.blocks.findIndex((b) => b.id === blockId)
      const targetIdx = idx + dir
      if (idx < 0 || targetIdx < 0 || targetIdx >= cur.blocks.length) return
      const nextBlocks = [...cur.blocks]
      const [removed] = nextBlocks.splice(idx, 1)
      nextBlocks.splice(targetIdx, 0, removed)
      void updatePage({ id: cur.id, blocks: nextBlocks })
    },
    [updatePage]
  )

  const handleDragOverBlock = useCallback(
    (event: React.DragEvent<HTMLDivElement>, targetBlockId: string): void => {
      const activeDrag = draggingBlockIdRef.current
      if (!activeDrag || activeDrag === targetBlockId) return
      if (event.dataTransfer?.types?.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'

      const rect = event.currentTarget.getBoundingClientRect()
      const midY = rect.top + rect.height / 2
      const position: 'before' | 'after' = event.clientY < midY ? 'before' : 'after'
      setDropTarget((prev) =>
        prev?.blockId === targetBlockId && prev.position === position
          ? prev
          : { blockId: targetBlockId, position }
      )
    },
    []
  )

  const handleDropOnBlock = useCallback(
    (event: React.DragEvent<HTMLDivElement>, targetBlockId: string): void => {
      const fromId = draggingBlockIdRef.current || event.dataTransfer?.getData('text/plain')
      setDropTarget(null)
      setDraggingBlockId(null)
      if (!fromId || fromId === targetBlockId) return
      if (event.dataTransfer?.files?.length) return
      event.preventDefault()

      const rect = event.currentTarget.getBoundingClientRect()
      const position: 'before' | 'after' =
        event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      const cur = pageRef.current
      const reordered = reorderTopLevelBlocks(cur.blocks, fromId, targetBlockId, position)
      if (reordered) {
        void updatePage({ id: cur.id, blocks: reordered })
      }
    },
    [updatePage]
  )

  const removeBlock = useCallback(
    (blockId: string): void => {
      const cur = pageRef.current
      if (cur.blocks.length <= 1) return

      const group = groupBlocks(cur.blocks).find(
        (node) => node.kind === 'group' && node.header.id === blockId
      )
      if (group && group.kind === 'group') {
        const childIds = new Set(group.children.map((child) => child.block.id))
        void updatePage({
          id: cur.id,
          blocks: cur.blocks
            .filter((b) => b.id !== blockId)
            .map((b) => {
              if (!childIds.has(b.id)) return b
              const ejected: DocumentBlock = { ...b }
              delete ejected.columnGroupId
              delete ejected.columnIndex
              return ejected
            })
        })
        return
      }

      void updatePage({
        id: cur.id,
        blocks: cur.blocks.filter((b) => b.id !== blockId)
      })
    },
    [updatePage]
  )

  const handleFocusBlock = useCallback((blockId: string) => {
    setFocusedBlockId(blockId)
  }, [])

  const handleBlurBlock = useCallback((blockId: string) => {
    setFocusedBlockId((cur) => (cur === blockId ? null : cur))
  }, [])

  const handleSetDragging = useCallback((id: string | null) => {
    setDraggingBlockId(id)
    if (!id) setDropTarget(null)
  }, [])

  const handleOpenSlashMenu = useCallback((id: string | null, query = '') => {
    setSlashMenuForBlockId(id)
    setSlashInitialQuery(query)
  }, [])

  const handleSelectBlockHandle = useCallback(
    (blockId: string, mods: { shiftKey: boolean; ctrlKey: boolean }) => {
      const curBlocks = pageRef.current.blocks
      if (mods.shiftKey && selectionAnchorRef.current) {
        setSelectedBlockIds(
          resolveBlockSelectionRange(curBlocks, selectionAnchorRef.current, blockId)
        )
        return
      }
      if (mods.ctrlKey) {
        setSelectedBlockIds((prev) => toggleBlockSelection(prev, blockId))
        setSelectionAnchorId(blockId)
        return
      }
      setSelectedBlockIds((prev) => (prev.length === 1 && prev[0] === blockId ? [] : [blockId]))
      setSelectionAnchorId(blockId)
    },
    []
  )

  const handleExtendSelection = useCallback((blockId: string, dir: -1 | 1) => {
    const curBlocks = pageRef.current.blocks
    const idx = curBlocks.findIndex((b) => b.id === blockId)
    const target = curBlocks[idx + dir]
    if (!target) return
    const anchor = selectionAnchorRef.current ?? blockId
    if (!selectionAnchorRef.current) {
      setSelectionAnchorId(anchor)
    }
    setSelectedBlockIds(resolveBlockSelectionRange(curBlocks, anchor, target.id))
    requestFocusBlock(target.id, dir === -1 ? 'start' : 'end')
  }, [requestFocusBlock])

  const clearBlockSelection = useCallback(() => {
    setSelectedBlockIds([])
    setSelectionAnchorId(null)
  }, [])

  const handleBulkMove = useCallback(
    (direction: 'up' | 'down') => {
      const cur = pageRef.current
      const selSet = new Set(selectedBlockIdsRef.current)
      if (selSet.size === 0) return
      const nextBlocks = moveSelectedBlocks(cur.blocks, selSet, direction)
      if (nextBlocks === cur.blocks) return
      void updatePage({ id: cur.id, blocks: nextBlocks })
    },
    [updatePage]
  )

  const handleBulkDuplicate = useCallback(() => {
    const cur = pageRef.current
    const selSet = new Set(selectedBlockIdsRef.current)
    if (selSet.size === 0) return
    const { blocks: nextBlocks, insertedIds } = duplicateSelectedBlocks(cur.blocks, selSet)
    if (insertedIds.length === 0) return
    void updatePage({ id: cur.id, blocks: nextBlocks })
    setSelectedBlockIds(insertedIds)
    setSelectionAnchorId(insertedIds[0] ?? null)
    showToast(`Duplicated ${insertedIds.length} ${insertedIds.length === 1 ? 'block' : 'blocks'} · Ctrl+Z to undo`)
  }, [showToast, updatePage])

  const handleBulkCopyMarkdown = useCallback(() => {
    const cur = pageRef.current
    const selSet = new Set(selectedBlockIdsRef.current)
    const chosen = cur.blocks.filter((b) => selSet.has(b.id))
    if (chosen.length === 0) return
    const md = serializeBlocksToMarkdown(chosen)
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(md)
    }
    showToast(`Copied ${chosen.length} ${chosen.length === 1 ? 'block' : 'blocks'} as Markdown`)
  }, [showToast])

  const handleBulkDelete = useCallback(() => {
    const cur = pageRef.current
    const selSet = new Set(selectedBlockIdsRef.current)
    if (selSet.size === 0) return
    const count = selSet.size
    const nextBlocks = deleteSelectedBlocks(cur.blocks, selSet)
    void updatePage({ id: cur.id, blocks: nextBlocks })
    clearBlockSelection()
    showToast(`Deleted ${count} ${count === 1 ? 'block' : 'blocks'} · Ctrl+Z to undo`)
  }, [clearBlockSelection, showToast, updatePage])

  useEffect(() => {
    if (selectedBlockIds.length === 0) return
    const onSelectionKeyDown = (e: KeyboardEvent): void => {
      if (document.querySelector('[role="dialog"]')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        clearBlockSelection()
        return
      }

      const target = e.target as HTMLElement | null
      const isEditingInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable

      if (!isEditingInput && (e.key === 'Backspace' || e.key === 'Delete')) {
        e.preventDefault()
        handleBulkDelete()
        return
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') {
        const nativeSelection = window.getSelection()?.toString() || ''
        if (!nativeSelection) {
          e.preventDefault()
          handleBulkCopyMarkdown()
        }
      }
    }
    window.addEventListener('keydown', onSelectionKeyDown)
    return () => window.removeEventListener('keydown', onSelectionKeyDown)
  }, [selectedBlockIds.length, clearBlockSelection, handleBulkDelete, handleBulkCopyMarkdown])

  const renderBlockNode = (block: DocumentBlock): React.ReactNode => {
    const isActiveMatch = activeFindMatch?.blockId === block.id
    const isAnyMatch = !isActiveMatch && matchedBlockIds.has(block.id)

    return (
      <div
        key={block.id}
        data-block-id={block.id}
        className={cn(
          'rounded-[8px]',
          isActiveMatch && 'ring-2 ring-accent-cobalt bg-[var(--pill-cobalt-bg)]/40',
          isAnyMatch && 'ring-1 ring-[var(--pill-amber-border)] bg-[var(--pill-amber-bg)]/25'
        )}
      >
        <BlockItem
          block={block}
          pageId={page.id}
          pageCode={page.code}
          pageTitle={page.title}
          pages={pages}
          boundRepoPath={boundRepoPath}
          canDelete={page.blocks.length > 1}
          isFocused={focusedBlockId === block.id}
          isSelected={selectedBlockIdSet.has(block.id)}
          focusRequest={focusRequest?.blockId === block.id ? focusRequest : null}
          isSlashMenuOpen={slashMenuForBlockId === block.id}
          slashInitialQuery={slashMenuForBlockId === block.id ? slashInitialQuery : ''}
          isWikiPickerOpen={wikiPickerForBlockId === block.id}
          isDragging={draggingBlockId === block.id}
          dropIndicator={dropTarget?.blockId === block.id ? dropTarget.position : null}
          onFocusBlock={handleFocusBlock}
          onBlurBlock={handleBlurBlock}
          onSelectHandle={handleSelectBlockHandle}
          onExtendSelection={handleExtendSelection}
          onSplitOrInsertAfter={splitOrInsertAfter}
          onMergeOrDeleteEmpty={mergeOrDeleteEmptyBlock}
          onFocusAdjacent={focusAdjacentBlock}
          onDuplicateBlock={duplicateBlock}
          onConvertBlock={convertBlock}
          onSmartPaste={smartPasteBlocks}
          onSetDragging={handleSetDragging}
          onDragOverBlock={handleDragOverBlock}
          onDropOnBlock={handleDropOnBlock}
          onUpdateBlock={updateBlock}
          onMoveBlock={moveBlock}
          onRemoveBlock={removeBlock}
          onOpenSlashMenu={handleOpenSlashMenu}
          onOpenWikiPicker={setWikiPickerForBlockId}
          onSlashInsert={handleSlashInsert}
          onOpenPageInTab={openPageInTab}
          onOpenCodeInDiffInspector={openCodeInDiffInspector}
          onShowToast={showToast}
        />
      </div>
    )
  }

  return (
    <div
      className="flex-1 overflow-y-auto px-6 py-8 relative"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      {findOpen && (
        <DocumentFindBar
          query={findQuery}
          replacement={findReplacement}
          caseSensitive={findCaseSensitive}
          showReplace={findShowReplace}
          matchCount={findMatches.length}
          activeMatchIndex={safeFindIndex}
          focusNonce={findFocusNonce}
          onQueryChange={(q) => {
            setFindQuery(q)
            setFindActiveIndex(0)
          }}
          onReplacementChange={setFindReplacement}
          onToggleCaseSensitive={() => {
            setFindCaseSensitive((v) => !v)
            setFindActiveIndex(0)
          }}
          onToggleReplace={() => setFindShowReplace((v) => !v)}
          onNext={handleFindNext}
          onPrev={handleFindPrev}
          onReplaceCurrent={handleReplaceCurrent}
          onReplaceAll={handleReplaceAll}
          onClose={() => setFindOpen(false)}
        />
      )}
      {/* Organic In-Flow Document Header (Icon Picker, Editable Title, Tags, Timestamp) */}
      <header className="max-w-[760px] mx-auto mb-7 pb-5 border-b border-border-subtle">
        <div className="flex items-start gap-3">
          <IconPickerPopover
            value={page.icon}
            kind="page"
            page={page}
            onChange={(nextIcon) => void updatePage({ id: page.id, icon: nextIcon })}
            iconSize={20}
            triggerClassName="h-9 w-9 mt-0.5 border border-border-hairline bg-surface-elevated/60"
            ariaLabel="Change page icon"
          />
          <div className="flex-1 min-w-0">
            <input
              type="text"
              aria-label="Page title"
              value={page.title}
              onChange={(e) => updatePage({ id: page.id, title: e.target.value })}
              placeholder="Specification title…"
              className="w-full bg-transparent font-display font-bold text-[28px] leading-tight tracking-[-0.025em] text-ink-primary placeholder:text-ink-muted rounded-[6px] px-1 -ml-1 border border-transparent focus:border-accent-cobalt"
            />

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px] select-none">
              <Tag size={11.5} className="text-ink-muted mr-0.5" aria-hidden="true" />
              {page.tags.map((t) => (
                <span
                  key={t}
                  className="px-2 py-[2px] rounded-[6px] bg-surface-elevated border border-border-hairline text-ink-secondary inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>#{t}</span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveTag(t)}
                    aria-label={`Remove tag ${t}`}
                    className="hover:text-accent-rose text-ink-muted ml-0.5 transition-colors"
                  >
                    ×
                  </button>
                </span>
              ))}

              {isAddingTag ? (
                <form onSubmit={(e) => void handleAddTag(e)} className="inline-flex items-center">
                  <input
                    type="text"
                    aria-label="New tag name"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onBlur={() => setIsAddingTag(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setIsAddingTag(false)
                        setNewTagInput('')
                      }
                    }}
                    placeholder="new-tag…"
                    autoFocus
                    className="w-24 px-2 py-[2px] rounded-[6px] bg-surface-elevated border border-accent-cobalt text-[11.5px] text-ink-primary"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddingTag(true)}
                  className="px-2 py-[2px] rounded-[6px] border border-dashed border-border-hairline text-ink-muted hover:text-ink-primary hover:border-border-strong inline-flex items-center gap-0.5 transition-colors"
                >
                  <Plus size={10.5} aria-hidden="true" /> Add tag
                </button>
              )}

              <span className="text-ink-muted mx-1" aria-hidden="true">
                ·
              </span>
              <span className="text-ink-muted inline-flex items-center gap-1 tabular-nums">
                <Clock size={11.5} aria-hidden="true" />
                Updated{' '}
                {new Intl.DateTimeFormat(undefined, {
                  hour: '2-digit',
                  minute: '2-digit'
                }).format(new Date(page.updatedAt))}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="space-y-3 pb-24">
        {groupBlocks(page.blocks).map((node) =>
          node.kind === 'group' ? (
            <div key={node.header.id} className="group relative">
              <div className="reveal-actions flex items-center justify-end gap-1 mb-1 select-none">
                <Badge tone="neutral" className="font-mono text-[9.5px] uppercase">
                  columns
                </Badge>
                {page.blocks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeBlock(node.header.id)}
                    title="Delete column group"
                    aria-label="Delete column group"
                    className="p-1 rounded-[6px] bg-surface-elevated hover:bg-[var(--pill-red-bg)] border border-border-hairline text-ink-secondary hover:text-[var(--pill-red-text)] transition-colors"
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                )}
              </div>
              <ColumnGroup
                header={node.header}
                widths={node.widths}
                columns={node.columns}
                renderBlock={(block) => renderBlockNode(block)}
                onWidthsChange={(widths) =>
                  updateBlock(node.header.id, { columnWidths: widths })
                }
                onRemoveColumn={(columnIndex) => removeColumnAt(node.header.id, columnIndex)}
                onDropBlock={(blockId, columnIndex) =>
                  moveBlockToColumnAt(node.header.id, blockId, columnIndex)
                }
              />
            </div>
          ) : (
            <React.Fragment key={node.block.id}>{renderBlockNode(node.block)}</React.Fragment>
          )
        )}

        {/* Bottom Quick Insert Bar (Calm Monochrome Controls) */}
        <div className="max-w-[760px] mx-auto pt-5 mt-4 border-t border-border-subtle flex flex-wrap items-center gap-1.5 select-none">
          <span className="text-[11.5px] font-medium text-ink-muted mr-1">
            Add block:
          </span>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'paragraph')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <Type size={12} className="text-ink-muted" aria-hidden="true" /> Text
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'toggle')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <ChevronRight size={12} className="text-ink-muted" aria-hidden="true" /> Toggle
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'divider')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <Minus size={12} className="text-ink-muted" aria-hidden="true" /> Divider
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'math')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <Sigma size={12} className="text-ink-muted" aria-hidden="true" /> Math
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'table')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <TableIcon size={12} className="text-ink-muted" aria-hidden="true" /> Table
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'dbml')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <Database size={12} className="text-ink-muted" aria-hidden="true" /> DBML Studio
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'mermaid')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <GitBranch size={12} className="text-ink-muted" aria-hidden="true" /> Mermaid
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'graphviz')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <Network size={12} className="text-ink-muted" aria-hidden="true" /> Graphviz
          </button>
          <button
            type="button"
            onClick={() => insertBlockAfter(null, 'database')}
            className="h-7 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
          >
            <GanttChart size={12} className="text-ink-muted" aria-hidden="true" /> Database &amp; Board
          </button>
        </div>
      </div>

      <BulkSelectionBar
        selectedCount={selectedBlockIds.length}
        onMoveUp={() => handleBulkMove('up')}
        onMoveDown={() => handleBulkMove('down')}
        onDuplicate={handleBulkDuplicate}
        onCopyMarkdown={handleBulkCopyMarkdown}
        onDelete={handleBulkDelete}
        onClear={clearBlockSelection}
      />
    </div>
  )
}
