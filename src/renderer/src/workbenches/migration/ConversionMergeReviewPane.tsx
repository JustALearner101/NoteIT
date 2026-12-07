import React, { useEffect, useRef, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { MergeView } from '@codemirror/merge'
import { sql as sqlLang, PostgreSQL, PLSQL } from '@codemirror/lang-sql'
import { Check, Lock, Save } from 'lucide-react'
import type { ConvertedUnitResult, SourceInventoryObject } from '@shared/migration-studio/types'

export interface ConversionMergeReviewPaneProps {
  sourceObject: SourceInventoryObject | null
  targetUnit: ConvertedUnitResult | null
  hasManualEdits: boolean
  onSaveManualRevision: (objectId: string, editedSql: string) => Promise<void>
}

const NOTEIT_MERGE_THEME = EditorView.theme({
  '&': {
    fontSize: '12px',
    fontFamily: 'var(--font-mono, "JetBrains Mono", monospace)',
    backgroundColor: 'var(--bg-canvas-primary)',
    color: 'var(--text-primary)',
    minHeight: '280px',
    height: '100%'
  },
  '.cm-scroller': {
    maxHeight: '100%',
    overflow: 'auto'
  },
  '.cm-content': {
    padding: '10px 12px',
    caretColor: 'var(--accent-cobalt)'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-surface-recessed)',
    color: 'var(--text-muted)',
    borderRight: '1px solid var(--border-subtle)'
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in oklab, var(--bg-surface-hover) 55%, transparent)'
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: 'color-mix(in oklab, var(--accent-cobalt) 26%, transparent)'
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--accent-cobalt)'
  },
  '.cm-changedLine': {
    backgroundColor: 'color-mix(in oklab, var(--accent-cobalt) 10%, transparent)'
  },
  '.cm-deletedChunk': {
    backgroundColor: 'var(--pill-red-bg)'
  },
  '.cm-insertedChunk': {
    backgroundColor: 'var(--pill-teal-bg)'
  },
  '.cm-focused': {
    outline: 'none'
  }
})

export const ConversionMergeReviewPane: React.FC<ConversionMergeReviewPaneProps> = ({
  sourceObject,
  targetUnit,
  hasManualEdits,
  onSaveManualRevision
}) => {
  const mergeHostRef = useRef<HTMLDivElement | null>(null)
  const mergeViewRef = useRef<MergeView | null>(null)
  const [draftTarget, setDraftTarget] = useState('')
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)

  const latestSaveRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    setDraftTarget(targetUnit?.targetSql ?? '')
    setJustSaved(false)
  }, [targetUnit?.objectId, targetUnit?.targetSql])

  const isDirty = Boolean(targetUnit) && draftTarget !== (targetUnit?.targetSql ?? '')

  const handleSave = async (): Promise<void> => {
    if (!sourceObject || !targetUnit || saving) return
    setSaving(true)
    setJustSaved(false)
    try {
      await onSaveManualRevision(sourceObject.id, draftTarget)
      setJustSaved(true)
    } finally {
      setSaving(false)
    }
  }

  latestSaveRef.current = () => {
    void handleSave()
  }

  useEffect(() => {
    const host = mergeHostRef.current
    if (!host || !sourceObject) return

    const saveKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          latestSaveRef.current()
          return true
        }
      }
    ])

    const view = new MergeView({
      parent: host,
      a: {
        doc: sourceObject.sourceSql,
        extensions: [
          EditorState.readOnly.of(true),
          sqlLang({ dialect: PLSQL }),
          EditorView.contentAttributes.of({ 'aria-label': 'Read-only Oracle source SQL' }),
          EditorView.lineWrapping,
          NOTEIT_MERGE_THEME
        ]
      },
      b: {
        doc: targetUnit?.targetSql ?? '-- Run Convert All to generate PostgreSQL target SQL',
        extensions: [
          sqlLang({ dialect: PostgreSQL }),
          saveKeymap,
          EditorView.contentAttributes.of({ 'aria-label': 'Editable PostgreSQL target SQL' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              setDraftTarget(update.state.doc.toString())
              setJustSaved(false)
            }
          }),
          EditorView.lineWrapping,
          NOTEIT_MERGE_THEME
        ]
      }
    })

    mergeViewRef.current = view
    return () => {
      view.destroy()
      mergeViewRef.current = null
    }
  }, [sourceObject?.id, targetUnit?.objectId, targetUnit?.targetSql])

  if (!sourceObject) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-[12.5px] text-ink-secondary">
        Select an object from the Inventory to compare Oracle source and PostgreSQL target SQL.
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-canvas-primary">
      {/* Object Action Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[12px] font-mono font-medium text-ink-primary truncate">
            {sourceObject.name}
          </span>
          <span className="text-[10.5px] font-mono uppercase text-ink-muted shrink-0">
            {sourceObject.kind}
          </span>
          {hasManualEdits && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-px rounded-[3px] border text-[10.5px]"
              style={{
                backgroundColor: 'var(--pill-cobalt-bg)',
                color: 'var(--pill-cobalt-text)',
                borderColor: 'var(--pill-cobalt-border)'
              }}
            >
              <Lock aria-hidden="true" className="w-3 h-3" />
              Manual Revision
            </span>
          )}
          {isDirty && (
            <span className="text-[11px] text-ink-muted">Unsaved edits</span>
          )}
          {justSaved && !isDirty && (
            <span
              className="inline-flex items-center gap-1 text-[11px]"
              style={{ color: 'var(--pill-teal-text)' }}
            >
              <Check aria-hidden="true" className="w-3 h-3" />
              Saved
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={saving || !targetUnit || !isDirty}
          onClick={() => void handleSave()}
          title="Save manual PostgreSQL revision (Ctrl+S)"
          className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[4px] border border-border-hairline bg-surface-recessed text-ink-primary text-[11.5px] font-medium hover:bg-surface-hover disabled:opacity-40 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Save aria-hidden="true" className="w-3 h-3 text-ink-secondary" />
          {saving ? 'Saving…' : 'Save Revision'}
        </button>
      </div>

      {/* Explicit Side-by-Side Column Headers */}
      <div className="grid grid-cols-2 border-b border-border-subtle bg-surface-recessed text-[11px] text-ink-muted">
        <div className="px-3 py-1 border-r border-border-subtle flex items-center justify-between">
          <span className="font-medium text-ink-secondary">Oracle Source</span>
          <span className="font-mono text-[10px]">Read-only</span>
        </div>
        <div className="px-3 py-1 flex items-center justify-between">
          <span className="font-medium text-ink-secondary">PostgreSQL Target</span>
          <span className="font-mono text-[10px]">Editable · Ctrl+S</span>
        </div>
      </div>

      {/* Side-by-Side Merge View */}
      <div
        ref={mergeHostRef}
        tabIndex={0}
        role="region"
        aria-label="Oracle to PostgreSQL side-by-side diff"
        className="flex-1 min-h-0 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      />
    </div>
  )
}
