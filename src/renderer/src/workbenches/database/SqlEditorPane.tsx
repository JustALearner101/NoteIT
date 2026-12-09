import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { sql as sqlLang, PostgreSQL, MySQL, SQLite, PLSQL, MSSQL } from '@codemirror/lang-sql'
import { format as formatSql } from 'sql-formatter'
import { BookmarkPlus, Play, Plus, Sparkles, Square, Wand2, X } from 'lucide-react'
import {
  catalogToCodeMirrorSchema,
  extractSqlBindParameters,
  interpolateSqlParameters,
  resolveActiveSqlStatement
} from '@shared/db-workbench/sql-editor-utils'
import type { DatabaseCatalogSnapshot, DatabaseEngine } from '@shared/db-workbench/types'

export interface SqlWorksheetTab {
  id: string
  title: string
  sql: string
}

export interface SqlEditorPaneProps {
  engine: DatabaseEngine
  catalog: DatabaseCatalogSnapshot | null
  running: boolean
  tabs: SqlWorksheetTab[]
  activeTabId: string
  onSelectTab: (tabId: string) => void
  onAddTab: () => void
  onCloseTab: (tabId: string) => void
  onChangeSql: (tabId: string, sql: string) => void
  onExecute: (sql: string) => void
  onExplain: (sql: string) => void
  onCancel: () => void
  onSaveSnippet: (sql: string) => void
}

function getSqlDialect(engine: DatabaseEngine) {
  switch (engine) {
    case 'mysql':
    case 'mariadb':
      return MySQL
    case 'sqlite':
      return SQLite
    case 'oracle':
      return PLSQL
    case 'mssql':
      return MSSQL
    default:
      return PostgreSQL
  }
}

export const SqlEditorPane: React.FC<SqlEditorPaneProps> = ({
  engine,
  catalog,
  running,
  tabs,
  activeTabId,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onChangeSql,
  onExecute,
  onExplain,
  onCancel,
  onSaveSnippet
}) => {
  const baseId = useId()
  const editorHostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const sqlCompartmentRef = useRef<Compartment>(new Compartment())
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0]
  const [cursorOffset, setCursorOffset] = useState(0)
  const [selectionRange, setSelectionRange] = useState<{ from: number; to: number }>({
    from: 0,
    to: 0
  })
  const [paramValues, setParamValues] = useState<Record<string, string>>({})

  const latestCallbacks = useRef({ onChangeSql, onExecute, activeTabId })
  latestCallbacks.current = { onChangeSql, onExecute, activeTabId }

  const schemaSpec = useMemo(() => catalogToCodeMirrorSchema(catalog), [catalog])

  const activeSql = useMemo(() => {
    const doc = activeTab?.sql ?? ''
    return resolveActiveSqlStatement(
      doc,
      cursorOffset,
      selectionRange.from !== selectionRange.to ? selectionRange : undefined
    ).sql
  }, [activeTab?.sql, cursorOffset, selectionRange])

  const detectedParams = useMemo(() => extractSqlBindParameters(activeSql), [activeSql])

  useEffect(() => {
    const host = editorHostRef.current
    if (!host) return

    const runShortcut = keymap.of([
      {
        key: 'Mod-Enter',
        run: (view) => {
          const sel = view.state.selection.main
          const stmt = resolveActiveSqlStatement(
            view.state.doc.toString(),
            sel.head,
            sel.from !== sel.to ? { from: sel.from, to: sel.to } : undefined
          )
          if (stmt.sql) {
            latestCallbacks.current.onExecute(stmt.sql)
          }
          return true
        }
      }
    ])

    const state = EditorState.create({
      doc: activeTab?.sql ?? '',
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        runShortcut,
        sqlCompartmentRef.current.of(
          sqlLang({
            dialect: getSqlDialect(engine),
            schema: schemaSpec.schema,
            defaultSchema: schemaSpec.defaultSchema,
            upperCaseKeywords: true
          })
        ),
        EditorView.contentAttributes.of({ 'aria-label': 'SQL Query Editor' }),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            latestCallbacks.current.onChangeSql(
              latestCallbacks.current.activeTabId,
              update.state.doc.toString()
            )
          }
          if (update.selectionSet || update.docChanged) {
            const main = update.state.selection.main
            setCursorOffset(main.head)
            setSelectionRange({ from: main.from, to: main.to })
          }
        }),
        EditorView.theme({
          '&': {
            height: '100%',
            fontSize: '12.5px',
            fontFamily: 'var(--font-mono, "JetBrains Mono", monospace)',
            backgroundColor: 'var(--surface-base)',
            color: 'var(--ink-primary)'
          },
          '.cm-scroller': { overflow: 'auto' },
          '.cm-content': { padding: '8px 10px', minHeight: '110px' },
          '.cm-focused': { outline: 'none' }
        })
      ]
    })

    const view = new EditorView({ state, parent: host })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId])

  // Reconfigure SQL dialect & schema autocomplete in-place without destroying editor focus/history
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: sqlCompartmentRef.current.reconfigure(
        sqlLang({
          dialect: getSqlDialect(engine),
          schema: schemaSpec.schema,
          defaultSchema: schemaSpec.defaultSchema,
          upperCaseKeywords: true
        })
      )
    })
  }, [engine, schemaSpec])

  // Sync external sql changes (e.g. clicking "Query Top 50" or inserting a snippet)
  useEffect(() => {
    const view = viewRef.current
    if (!view || !activeTab) return
    const currentDoc = view.state.doc.toString()
    if (currentDoc !== activeTab.sql) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: activeTab.sql }
      })
    }
  }, [activeTab?.sql, activeTabId])

  const triggerRun = (): void => {
    if (!activeSql.trim()) return
    const resolved =
      detectedParams.length > 0 ? interpolateSqlParameters(activeSql, paramValues) : activeSql
    onExecute(resolved)
  }

  const triggerExplain = (): void => {
    if (!activeSql.trim()) return
    const resolved =
      detectedParams.length > 0 ? interpolateSqlParameters(activeSql, paramValues) : activeSql
    onExplain(resolved)
  }

  const handleFormat = (): void => {
    if (!activeTab) return
    try {
      const formatted = formatSql(activeTab.sql, {
        language:
          engine === 'mysql' || engine === 'mariadb'
            ? 'mysql'
            : engine === 'oracle'
              ? 'plsql'
              : engine === 'mssql'
                ? 'tsql'
                : engine === 'sqlite'
                  ? 'sqlite'
                  : 'postgresql'
      })
      onChangeSql(activeTab.id, formatted)
    } catch {
      // Keep original SQL on syntax error
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-surface-recessed">
      {/* Worksheet Tabs & Actions */}
      <div className="flex items-center justify-between gap-2 px-2 py-1 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {tabs.map((tab) => {
            const active = tab.id === activeTab?.id
            return (
              <div
                key={tab.id}
                className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-[4px] text-[11.5px] border ${
                  active
                    ? 'border-border-hairline bg-surface-recessed text-ink-primary font-medium'
                    : 'border-transparent text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className="focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] rounded"
                >
                  {tab.title}
                </button>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={() => onCloseTab(tab.id)}
                    className="text-ink-secondary hover:text-ink-primary"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )
          })}
          <button
            type="button"
            aria-label="New SQL worksheet"
            onClick={onAddTab}
            className="h-6 w-6 flex items-center justify-center rounded-[4px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleFormat}
            title="Format SQL"
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <Wand2 className="w-3 h-3" />
            Format
          </button>
          <button
            type="button"
            onClick={() => activeTab && onSaveSnippet(activeTab.sql)}
            title="Save as SQL Snippet"
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <BookmarkPlus className="w-3 h-3" />
            Save Snippet
          </button>
          <button
            type="button"
            onClick={triggerExplain}
            disabled={running || !activeSql.trim()}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-primary hover:bg-surface-hover disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
          >
            <Sparkles className="w-3 h-3 text-ink-secondary" />
            Explain Plan
          </button>
          {running ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 h-6 px-2.5 rounded-[4px] border border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400 text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              <Square className="w-3 h-3" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={triggerRun}
              disabled={!activeSql.trim()}
              className="inline-flex items-center gap-1 h-6 px-2.5 rounded-[4px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[11.5px] font-medium hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
            >
              <Play className="w-3 h-3" />
              Run SQL
            </button>
          )}
        </div>
      </div>

      {/* Bind Parameters Bar */}
      {detectedParams.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated/60">
          <span className="text-[11px] font-medium text-ink-secondary">Parameters:</span>
          {detectedParams.map((param) => (
            <div key={param} className="inline-flex items-center gap-1">
              <label
                htmlFor={`${baseId}-param-${param}`}
                className="text-[11px] font-mono text-ink-secondary"
              >
                {param.startsWith('$') ? param : `:${param}`}
              </label>
              <input
                id={`${baseId}-param-${param}`}
                type="text"
                aria-label={`Parameter ${param}`}
                value={paramValues[param] ?? ''}
                onChange={(e) => setParamValues((prev) => ({ ...prev, [param]: e.target.value }))}
                placeholder="value"
                className="w-24 h-6 px-1.5 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[11.5px] text-ink-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)]"
              />
            </div>
          ))}
        </div>
      )}

      {/* CodeMirror SQL Surface */}
      <div
        ref={editorHostRef}
        className="flex-1 min-h-[110px] overflow-hidden focus-within:ring-1 focus-within:ring-inset focus-within:ring-[var(--focus-ring)]"
      />
    </div>
  )
}
