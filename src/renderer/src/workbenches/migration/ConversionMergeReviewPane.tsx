import React, { useEffect, useRef, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { MergeView } from '@codemirror/merge'
import { sql as sqlLang, PostgreSQL, PLSQL } from '@codemirror/lang-sql'
import { Lock, Save } from 'lucide-react'
import type { ConvertedUnitResult, SourceInventoryObject } from '@shared/migration-studio/types'

export interface ConversionMergeReviewPaneProps {
  sourceObject: SourceInventoryObject | null
  targetUnit: ConvertedUnitResult | null
  hasManualEdits: boolean
  onSaveManualRevision: (objectId: string, editedSql: string) => Promise<void>
}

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

  useEffect(() => {
    setDraftTarget(targetUnit?.targetSql ?? '')
  }, [targetUnit?.objectId, targetUnit?.targetSql])

  useEffect(() => {
    const host = mergeHostRef.current
    if (!host || !sourceObject) return

    const view = new MergeView({
      parent: host,
      a: {
        doc: sourceObject.sourceSql,
        extensions: [
          EditorState.readOnly.of(true),
          sqlLang({ dialect: PLSQL }),
          EditorView.contentAttributes.of({ 'aria-label': 'Immutable Oracle source SQL' }),
          EditorView.lineWrapping,
          EditorView.theme({
            '&': { fontSize: '12px', fontFamily: 'var(--font-mono, "JetBrains Mono", monospace)', minHeight: '240px' },
            '.cm-scroller': { maxHeight: '100%' }
          })
        ]
      },
      b: {
        doc: targetUnit?.targetSql ?? '-- Run Convert to generate PostgreSQL target SQL',
        extensions: [
          sqlLang({ dialect: PostgreSQL }),
          EditorView.contentAttributes.of({ 'aria-label': 'Editable PostgreSQL target SQL' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              setDraftTarget(update.state.doc.toString())
            }
          }),
          EditorView.lineWrapping,
          EditorView.theme({
            '&': { fontSize: '12px', fontFamily: 'var(--font-mono, "JetBrains Mono", monospace)', minHeight: '240px' },
            '.cm-scroller': { maxHeight: '100%' }
          })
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
        Select an object from the Inventory Explorer to inspect side-by-side Oracle vs PostgreSQL conversion.
      </div>
    )
  }

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    try {
      await onSaveManualRevision(sourceObject.id, draftTarget)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-recessed">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[12px] font-mono font-medium text-ink-primary truncate">
            {sourceObject.name}
          </span>
          <span className="text-[11px] text-ink-secondary">
            (Oracle Left / PostgreSQL Right)
          </span>
          {hasManualEdits && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-hover text-[10.5px] text-ink-primary">
              <Lock className="w-3 h-3 text-ink-secondary" />
              Manual Revision Locked
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={saving || !targetUnit}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[4px] border border-border-hairline bg-surface-recessed text-ink-primary text-[11.5px] font-medium hover:bg-surface-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
        >
          <Save className="w-3 h-3 text-ink-secondary" />
          {saving ? 'Saving…' : 'Save Revision'}
        </button>
      </div>

      <div
        ref={mergeHostRef}
        tabIndex={0}
        role="region"
        aria-label="Oracle to PostgreSQL side-by-side merge diff"
        className="flex-1 min-h-0 overflow-auto p-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      />
    </div>
  )
}
