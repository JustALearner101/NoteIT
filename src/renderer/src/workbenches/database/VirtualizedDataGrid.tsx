import React, { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Download, FileText, Pencil, Search, ShieldAlert, X } from 'lucide-react'
import {
  buildGridMutationBatch,
  serializeQueryResult,
  truncateLargeCellPreview,
  type GridRowMutation
} from '@shared/db-workbench/grid-mutations-export'
import type {
  DatabaseCellValue,
  DatabaseEngine,
  DatabaseQueryResult
} from '@shared/db-workbench/types'

export interface VirtualizedDataGridProps {
  result: DatabaseQueryResult | null
  error: string | null
  engine: DatabaseEngine
  readOnly: boolean
  editableTarget?: {
    schema?: string
    table: string
    primaryKeyColumns: string[]
  } | null
  onApplyMutations: (input: {
    schema?: string
    table: string
    primaryKeyColumns: string[]
    edits: GridRowMutation[]
  }) => Promise<void>
  onSaveArtifact: (name: string, content: string, contentType: string) => Promise<void>
}

const ROW_HEIGHT = 30
const OVERSCAN = 12

function cellSortString(cell: DatabaseCellValue): string {
  switch (cell.kind) {
    case 'null':
      return ''
    case 'empty-string':
      return ''
    case 'number':
      return String(cell.value)
    case 'bigint':
      return cell.text
    case 'boolean':
      return cell.value ? '1' : '0'
    case 'string':
    case 'json':
      return cell.text
    case 'date':
      return cell.iso
    case 'bytes':
      return cell.hexPreview
  }
}

export const VirtualizedDataGrid: React.FC<VirtualizedDataGridProps> = ({
  result,
  error,
  engine,
  readOnly,
  editableTarget,
  onApplyMutations,
  onSaveArtifact
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(260)
  const [filterText, setFilterText] = useState('')
  const [sortColIdx, setSortColIdx] = useState<number | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  // Inline staged edits keyed by `${rowIdx}:${colName}`
  const [stagedCells, setStagedCells] = useState<
    Record<string, { rowIdx: number; colName: string; value: DatabaseCellValue }>
  >({})
  const [editingCell, setEditingCell] = useState<{
    rowIdx: number
    colName: string
    draftText: string
    isNull: boolean
  } | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)

  const canEdit =
    !readOnly &&
    Boolean(editableTarget?.table) &&
    (editableTarget?.primaryKeyColumns.length ?? 0) > 0

  const indexedRows = useMemo(() => {
    if (!result) return []
    const q = filterText.trim().toLowerCase()
    const mapped = result.rows.map((cells, idx) => ({ idx, cells }))
    const filtered = q
      ? mapped.filter((r) =>
          r.cells.some((c) => cellSortString(c).toLowerCase().includes(q))
        )
      : mapped

    if (sortColIdx === null) return filtered
    return [...filtered].sort((a, b) => {
      const av = a.cells[sortColIdx]
      const bv = b.cells[sortColIdx]
      if (av?.kind === 'number' && bv?.kind === 'number') {
        return sortDir === 'asc' ? av.value - bv.value : bv.value - av.value
      }
      const sa = av ? cellSortString(av) : ''
      const sb = bv ? cellSortString(bv) : ''
      return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa)
    })
  }, [result, filterText, sortColIdx, sortDir])

  const totalHeight = indexedRows.length * ROW_HEIGHT
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2
  const endIndex = Math.min(indexedRows.length, startIndex + visibleCount)
  const visibleRows = indexedRows.slice(startIndex, endIndex)

  const stagedEditsList: GridRowMutation[] = useMemo(() => {
    if (!result || !editableTarget || editableTarget.primaryKeyColumns.length === 0) return []
    const byRow = new Map<number, Record<string, DatabaseCellValue>>()
    for (const item of Object.values(stagedCells)) {
      const map = byRow.get(item.rowIdx) ?? {}
      map[item.colName] = item.value
      byRow.set(item.rowIdx, map)
    }

    const mutations: GridRowMutation[] = []
    for (const [rowIdx, changes] of byRow.entries()) {
      const row = result.rows[rowIdx]
      if (!row) continue
      const pkValues: Record<string, DatabaseCellValue> = {}
      for (const pkCol of editableTarget.primaryKeyColumns) {
        const colIndex = result.columns.findIndex((c) => c.name === pkCol)
        if (colIndex >= 0 && row[colIndex]) {
          pkValues[pkCol] = row[colIndex]
        }
      }
      mutations.push({ kind: 'update', primaryKeyValues: pkValues, changes })
    }
    return mutations
  }, [stagedCells, result, editableTarget])

  const previewBatch = useMemo(() => {
    if (!editableTarget || stagedEditsList.length === 0) return null
    return buildGridMutationBatch({
      engine,
      schema: editableTarget.schema,
      table: editableTarget.table,
      primaryKeyColumns: editableTarget.primaryKeyColumns,
      edits: stagedEditsList
    })
  }, [editableTarget, stagedEditsList, engine])

  const commitInlineDraft = (): void => {
    if (!editingCell) return
    const val: DatabaseCellValue = editingCell.isNull
      ? { kind: 'null' }
      : editingCell.draftText.length === 0
        ? { kind: 'empty-string' }
        : { kind: 'string', text: editingCell.draftText }

    setStagedCells((prev) => ({
      ...prev,
      [`${editingCell.rowIdx}:${editingCell.colName}`]: {
        rowIdx: editingCell.rowIdx,
        colName: editingCell.colName,
        value: val
      }
    }))
    setEditingCell(null)
  }

  const handleConfirmApply = async (): Promise<void> => {
    if (!editableTarget || stagedEditsList.length === 0) return
    setApplying(true)
    setApplyError(null)
    try {
      await onApplyMutations({
        schema: editableTarget.schema,
        table: editableTarget.table,
        primaryKeyColumns: editableTarget.primaryKeyColumns,
        edits: stagedEditsList
      })
      setStagedCells({})
      setReviewOpen(false)
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Failed to apply mutations')
    } finally {
      setApplying(false)
    }
  }

  const triggerExport = (format: 'csv' | 'json' | 'sql-insert'): void => {
    if (!result) return
    const text = serializeQueryResult(result, format, editableTarget?.table || 'query_result')
    const ext = format === 'csv' ? 'csv' : format === 'json' ? 'json' : 'sql'
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `result.${ext}`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (error) {
    return (
      <div className="p-3 text-[12px] font-mono text-red-500 break-words">{error}</div>
    )
  }

  if (!result) {
    return (
      <div className="h-full flex items-center justify-center p-4 text-[12px] text-ink-secondary">
        Run a SQL statement (Ctrl+Enter) to view results.
      </div>
    )
  }

  const stagedCount = stagedEditsList.length

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-recessed">
      {/* Grid Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-2">
          <span className="text-[11.5px] font-mono tabular-nums text-ink-secondary">
            {indexedRows.length} rows ({result.durationMs} ms)
          </span>

          <div className="relative">
            <Search className="w-3 h-3 text-ink-secondary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter grid rows"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter results…"
              className="h-6 pl-6 pr-2 w-40 rounded-[4px] border border-border-hairline bg-surface-recessed text-[11.5px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            />
          </div>

          {!canEdit && (
            <span
              title="Primary key required and connection must not be Read-Only"
              className="inline-flex items-center gap-1 text-[11px] text-ink-secondary"
            >
              <ShieldAlert className="w-3 h-3" />
              Grid Read-Only
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {stagedCount > 0 && (
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              className="inline-flex items-center gap-1 h-6 px-2.5 rounded-[4px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[11.5px] font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              Review &amp; Apply Changes ({stagedCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => triggerExport('csv')}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <Download className="w-3 h-3" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => triggerExport('json')}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            JSON
          </button>
          <button
            type="button"
            onClick={() =>
              void onSaveArtifact(
                `${editableTarget?.table || 'query'}-result.json`,
                serializeQueryResult(result, 'json'),
                'application/json'
              )
            }
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <FileText className="w-3 h-3" />
            Save Result Artifact
          </button>
        </div>
      </div>

      {/* Virtualized Table Viewport */}
      <div
        ref={(el) => {
          scrollRef.current = el
          if (el && el.clientHeight > 0 && el.clientHeight !== viewportHeight) {
            setViewportHeight(el.clientHeight)
          }
        }}
        tabIndex={0}
        role="region"
        aria-label="Query results data grid"
        onScroll={(e) => {
          setScrollTop(e.currentTarget.scrollTop)
          if (e.currentTarget.clientHeight > 0) {
            setViewportHeight(e.currentTarget.clientHeight)
          }
        }}
        className="flex-1 min-h-0 overflow-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {result.columns.length === 0 ? (
          <div className="p-3 text-[12px] text-ink-secondary font-mono">
            Statement completed ({result.statementKind}, {result.rowCount} affected).
          </div>
        ) : (
          <table className="w-full text-left border-collapse font-mono text-[12px]">
            <thead className="sticky top-0 z-10 bg-surface-elevated border-b border-border-subtle">
              <tr>
                <th className="w-10 py-1.5 px-2 text-[10.5px] text-ink-secondary tabular-nums font-medium border-r border-border-subtle">
                  #
                </th>
                {result.columns.map((col, idx) => (
                  <th
                    key={col.name}
                    className="py-1.5 px-2.5 text-[11px] font-medium text-ink-secondary border-r border-border-subtle whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (sortColIdx === idx) {
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                        } else {
                          setSortColIdx(idx)
                          setSortDir('asc')
                        }
                      }}
                      className="inline-flex items-center gap-1 hover:text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] rounded"
                    >
                      <span>{col.name}</span>
                      {sortColIdx === idx &&
                        (sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3" />
                        ) : (
                          <ArrowDown className="w-3 h-3" />
                        ))}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {startIndex > 0 && (
                <tr style={{ height: startIndex * ROW_HEIGHT }}>
                  <td colSpan={result.columns.length + 1} />
                </tr>
              )}
              {visibleRows.map(({ idx: origIdx, cells }) => (
                <tr
                  key={origIdx}
                  style={{ height: ROW_HEIGHT }}
                  className="border-b border-border-subtle/60 hover:bg-surface-hover/40"
                >
                  <td className="py-1 px-2 text-[10.5px] text-ink-secondary tabular-nums border-r border-border-subtle">
                    {origIdx + 1}
                  </td>
                  {result.columns.map((col, cIdx) => {
                    const staged = stagedCells[`${origIdx}:${col.name}`]
                    const cell = staged?.value ?? cells[cIdx] ?? { kind: 'null' as const }
                    const isEditing =
                      editingCell?.rowIdx === origIdx && editingCell?.colName === col.name

                    return (
                      <td
                        key={col.name}
                        className={`py-1 px-2.5 border-r border-border-subtle/50 whitespace-nowrap max-w-[260px] truncate ${
                          staged ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              aria-label={`Edit ${col.name} row ${origIdx + 1}`}
                              value={editingCell.draftText}
                              onChange={(e) =>
                                setEditingCell((prev) =>
                                  prev ? { ...prev, draftText: e.target.value, isNull: false } : null
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitInlineDraft()
                                if (e.key === 'Escape') setEditingCell(null)
                              }}
                              className="h-5 px-1 w-32 rounded border border-border-hairline bg-surface-recessed text-[11.5px] text-ink-primary"
                            />
                            <button
                              type="button"
                              aria-label="Apply cell edit"
                              onClick={commitInlineDraft}
                              className="text-emerald-600 hover:opacity-80"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel cell edit"
                              onClick={() => setEditingCell(null)}
                              className="text-ink-secondary hover:text-ink-primary"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1.5 group">
                            {cell.kind === 'null' ? (
                              <span className="italic text-[11px] px-1 rounded bg-surface-hover text-ink-secondary">
                                NULL
                              </span>
                            ) : cell.kind === 'empty-string' ? (
                              <span className="italic text-[11px] text-ink-secondary" title="Empty string">
                                &quot;&quot;
                              </span>
                            ) : cell.kind === 'number' ? (
                              <span className="tabular-nums text-ink-primary">{cell.value}</span>
                            ) : cell.kind === 'bigint' ? (
                              <span className="tabular-nums text-ink-primary">{cell.text}</span>
                            ) : cell.kind === 'boolean' ? (
                              <span className="text-ink-primary">{cell.value ? 'true' : 'false'}</span>
                            ) : cell.kind === 'bytes' ? (
                              <span className="text-ink-secondary">
                                0x{cell.hexPreview} ({cell.byteLength} B)
                              </span>
                            ) : cell.kind === 'date' ? (
                              <span className="tabular-nums text-ink-primary">{cell.iso}</span>
                            ) : (
                              <span className="text-ink-primary">
                                {truncateLargeCellPreview(cell.text, 120)}
                              </span>
                            )}

                            {canEdit && (
                              <button
                                type="button"
                                aria-label={`Edit ${col.name} row ${origIdx + 1}`}
                                onClick={() =>
                                  setEditingCell({
                                    rowIdx: origIdx,
                                    colName: col.name,
                                    draftText:
                                      cell.kind === 'null' || cell.kind === 'empty-string'
                                        ? ''
                                        : cellSortString(cell),
                                    isNull: cell.kind === 'null'
                                  })
                                }
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-secondary hover:text-ink-primary"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
              {endIndex < indexedRows.length && (
                <tr style={{ height: Math.max(0, totalHeight - endIndex * ROW_HEIGHT) }}>
                  <td colSpan={result.columns.length + 1} />
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Staged Mutations Review Modal */}
      {reviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setReviewOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Review & Apply Grid Changes"
            className="w-full max-w-xl rounded-[8px] border border-border-hairline bg-surface-elevated shadow-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-ink-primary">
                Review &amp; Apply Changes ({stagedCount})
              </h3>
              <button
                type="button"
                aria-label="Close review dialog"
                onClick={() => setReviewOpen(false)}
                className="p-1 text-ink-secondary hover:text-ink-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <pre className="max-h-60 overflow-auto p-3 rounded-[5px] border border-border-subtle bg-surface-recessed font-mono text-[11.5px] text-ink-primary whitespace-pre-wrap">
              {previewBatch?.ok
                ? previewBatch.statements.map((s) => s.previewSql).join('\n')
                : previewBatch?.error}
            </pre>

            {applyError && <p className="text-[12px] text-red-500">{applyError}</p>}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="h-8 px-3 rounded-[5px] border border-border-hairline text-[12px] text-ink-secondary hover:text-ink-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applying || !previewBatch?.ok}
                onClick={() => void handleConfirmApply()}
                className="h-8 px-3.5 rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
              >
                {applying ? 'Applying…' : 'Commit Transaction'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
