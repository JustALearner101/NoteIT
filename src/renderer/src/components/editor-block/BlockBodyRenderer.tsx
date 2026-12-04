import React, { Suspense } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { MARKER_META } from '@renderer/lib/marker-colors'
import { computeAutoGrowRows } from '@renderer/lib/editor-v2'
import { AssetBlock } from './AssetBlock'
import { InlineRichText } from './InlineRichText'
import { TableBlock } from './TableBlock'
import type { DocumentBlock, Page } from '@shared/types/domain'

const MathBlock = React.lazy(() =>
  import('./MathBlock').then((m) => ({
    default: m.MathBlock
  }))
)
const CodeBlockEditor = React.lazy(() =>
  import('./CodeBlockEditor').then((m) => ({
    default: m.CodeBlockEditor
  }))
)
const DBMLStudio = React.lazy(() =>
  import('@renderer/components/diagrams/dbml/DBMLStudio').then((m) => ({
    default: m.DBMLStudio
  }))
)
const MermaidStudio = React.lazy(() =>
  import('@renderer/components/diagrams/mermaid/MermaidStudio').then((m) => ({
    default: m.MermaidStudio
  }))
)
const GraphvizStudio = React.lazy(() =>
  import('@renderer/components/diagrams/graphviz/GraphvizStudio').then((m) => ({
    default: m.GraphvizStudio
  }))
)
const ProjectDatabaseBlock = React.lazy(() =>
  import('@renderer/components/charts/ProjectDatabaseBlock').then((m) => ({
    default: m.ProjectDatabaseBlock
  }))
)
const ArtifactEmbedBlock = React.lazy(() =>
  import('./ArtifactEmbedBlock').then((m) => ({
    default: m.ArtifactEmbedBlock
  }))
)

const BlockStudioFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="my-3 p-4 rounded-[12px] bg-surface-elevated border border-border-hairline font-mono text-xs text-ink-muted">
    Loading {label}…
  </div>
)

export interface BlockBodyRendererProps {
  block: DocumentBlock
  pages: Page[]
  boundRepoPath: string
  isFocused: boolean
  primaryInputRef: React.MutableRefObject<HTMLTextAreaElement | HTMLInputElement | null>
  onFocusBlock: () => void
  onBlurBlock: () => void
  onTextValueChange: (
    value: string,
    cursorPos: number,
    el: HTMLTextAreaElement | HTMLInputElement
  ) => void
  onEditorKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => void
  onTextPaste: (e: React.ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>) => void
  onSelectionChange: (el: HTMLTextAreaElement | HTMLInputElement, hasSelection: boolean) => void
  onUpdateBlock: (blockId: string, patch: Partial<DocumentBlock>) => void
  onOpenPageInTab: (pageId: string, inSplitPane?: boolean) => void
  onOpenCodeInDiffInspector: (target: {
    repoPath: string
    relPath: string
    startLine?: number
    endLine?: number
  }) => void
  onShowToast: (msg: string, tone?: 'info' | 'error') => void
  renderWikiLinkBadges: (text: string) => React.ReactNode
}

export const BlockBodyRenderer: React.FC<BlockBodyRendererProps> = ({
  block,
  pages,
  boundRepoPath,
  isFocused,
  primaryInputRef,
  onFocusBlock,
  onBlurBlock,
  onTextValueChange,
  onEditorKeyDown,
  onTextPaste,
  onSelectionChange,
  onUpdateBlock,
  onOpenPageInTab,
  onOpenCodeInDiffInspector,
  onShowToast,
  renderWikiLinkBadges
}) => {
  switch (block.type) {
    case 'h1':
      return (
        <input
          ref={(el) => {
            primaryInputRef.current = el
          }}
          type="text"
          aria-label="Heading 1 text"
          value={block.content}
          onFocus={onFocusBlock}
          onBlur={onBlurBlock}
          onChange={(e) =>
            onTextValueChange(
              e.target.value,
              e.target.selectionStart ?? e.target.value.length,
              e.target
            )
          }
          onKeyDown={onEditorKeyDown}
          onPaste={onTextPaste}
          placeholder="Heading 1…"
          className="w-full bg-transparent font-display font-bold text-[26px] tracking-[-0.02em] text-ink-primary placeholder:text-ink-muted border-b border-border-subtle pb-1.5"
        />
      )

    case 'h2':
      return (
        <input
          ref={(el) => {
            primaryInputRef.current = el
          }}
          type="text"
          aria-label="Heading 2 text"
          value={block.content}
          onFocus={onFocusBlock}
          onBlur={onBlurBlock}
          onChange={(e) =>
            onTextValueChange(
              e.target.value,
              e.target.selectionStart ?? e.target.value.length,
              e.target
            )
          }
          onKeyDown={onEditorKeyDown}
          onPaste={onTextPaste}
          placeholder="Heading 2…"
          className="w-full bg-transparent font-display font-semibold text-[20px] tracking-[-0.015em] text-ink-primary placeholder:text-ink-muted mt-2"
        />
      )

    case 'h3':
      return (
        <input
          ref={(el) => {
            primaryInputRef.current = el
          }}
          type="text"
          aria-label="Heading 3 text"
          value={block.content}
          onFocus={onFocusBlock}
          onBlur={onBlurBlock}
          onChange={(e) =>
            onTextValueChange(
              e.target.value,
              e.target.selectionStart ?? e.target.value.length,
              e.target
            )
          }
          onKeyDown={onEditorKeyDown}
          onPaste={onTextPaste}
          placeholder="Heading 3…"
          className="w-full bg-transparent font-display font-semibold text-[16px] tracking-[-0.01em] text-ink-primary placeholder:text-ink-muted mt-1"
        />
      )

    case 'paragraph':
      return (
        <div>
          {isFocused ? (
            <>
              <textarea
                ref={(el) => {
                  primaryInputRef.current = el
                }}
                aria-label="Paragraph text"
                value={block.content}
                onFocus={onFocusBlock}
                onChange={(e) =>
                  onTextValueChange(
                    e.target.value,
                    e.target.selectionStart ?? e.target.value.length,
                    e.target
                  )
                }
                onSelect={(e) => {
                  const el = e.currentTarget
                  onSelectionChange(el, el.selectionEnd > el.selectionStart)
                }}
                onBlur={onBlurBlock}
                onKeyDown={onEditorKeyDown}
                onPaste={onTextPaste}
                rows={computeAutoGrowRows(block.content, 82, 1)}
                placeholder="Write notes, type '/' for blocks, '# ' for headings, or '[[' to link pages…"
                className="w-full bg-transparent text-[14.5px] leading-[1.7] text-ink-primary placeholder:text-ink-muted resize-none selectable-text"
              />
              {renderWikiLinkBadges(block.content)}
            </>
          ) : (
            <InlineRichText
              text={block.content}
              pages={pages}
              boundRepoPath={boundRepoPath}
              placeholder="Write notes, type '/' for blocks, '# ' for headings, or '[[' to link pages…"
              className="text-[14.5px] leading-[1.7] text-ink-primary"
              onOpenPageInTab={onOpenPageInTab}
              onOpenCodeInDiffInspector={onOpenCodeInDiffInspector}
              onShowToast={onShowToast}
              onRequestEdit={onFocusBlock}
            />
          )}
        </div>
      )

    case 'checklist':
      return (
        <div className="flex items-start gap-2.5 py-1">
          <input
            type="checkbox"
            aria-label={`Complete checklist item ${block.content || 'item'}`}
            checked={Boolean(block.checked)}
            onChange={(e) => onUpdateBlock(block.id, { checked: e.target.checked })}
            className="mt-1 w-4 h-4 accent-[var(--accent-cobalt)] rounded cursor-pointer"
          />
          <div className="flex-1 min-w-0">
            {isFocused ? (
              <>
                <input
                  ref={(el) => {
                    primaryInputRef.current = el
                  }}
                  type="text"
                  aria-label="Checklist item text"
                  value={block.content}
                  onFocus={onFocusBlock}
                  onChange={(e) =>
                    onTextValueChange(
                      e.target.value,
                      e.target.selectionStart ?? e.target.value.length,
                      e.target
                    )
                  }
                  onSelect={(e) => {
                    const el = e.currentTarget
                    onSelectionChange(el, (el.selectionEnd ?? 0) > (el.selectionStart ?? 0))
                  }}
                  onBlur={onBlurBlock}
                  onKeyDown={onEditorKeyDown}
                  onPaste={onTextPaste}
                  placeholder="Checklist item…"
                  className={`w-full bg-transparent text-[14.5px] ${
                    block.checked ? 'line-through text-ink-muted' : 'text-ink-primary'
                  }`}
                />
                {renderWikiLinkBadges(block.content)}
              </>
            ) : (
              <InlineRichText
                text={block.content}
                pages={pages}
                boundRepoPath={boundRepoPath}
                placeholder="Checklist item…"
                strikethrough={Boolean(block.checked)}
                className="text-[14.5px] leading-snug text-ink-primary"
                onOpenPageInTab={onOpenPageInTab}
                onOpenCodeInDiffInspector={onOpenCodeInDiffInspector}
                onShowToast={onShowToast}
                onRequestEdit={onFocusBlock}
              />
            )}
          </div>
        </div>
      )

    case 'callout':
      return (
        <div className="p-4 rounded-[10px] bg-surface-elevated border border-border-hairline flex gap-3 shadow-[0_1px_3px_rgba(0,0,0,0.18)]">
          <div
            className={`w-1 rounded-full shrink-0 ${
              MARKER_META[block.calloutColor || 'cobalt'].dotBg
            }`}
          />
          <div className="flex-1 space-y-1.5 min-w-0">
            <input
              type="text"
              aria-label="Callout title"
              value={block.calloutTitle || 'Specification Note'}
              onChange={(e) => onUpdateBlock(block.id, { calloutTitle: e.target.value })}
              className="w-full bg-transparent text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--pill-cobalt-text)]"
            />
            {isFocused ? (
              <>
                <textarea
                  ref={(el) => {
                    primaryInputRef.current = el
                  }}
                  aria-label="Callout body"
                  value={block.content}
                  onFocus={onFocusBlock}
                  onChange={(e) =>
                    onTextValueChange(
                      e.target.value,
                      e.target.selectionStart ?? e.target.value.length,
                      e.target
                    )
                  }
                  onSelect={(e) => {
                    const el = e.currentTarget
                    onSelectionChange(el, (el.selectionEnd ?? 0) > (el.selectionStart ?? 0))
                  }}
                  onBlur={onBlurBlock}
                  onKeyDown={onEditorKeyDown}
                  onPaste={onTextPaste}
                  rows={computeAutoGrowRows(block.content, 76, 1)}
                  className="w-full bg-transparent text-[13.5px] leading-relaxed text-ink-primary resize-none selectable-text"
                />
                {renderWikiLinkBadges(block.content)}
              </>
            ) : (
              <InlineRichText
                text={block.content}
                pages={pages}
                boundRepoPath={boundRepoPath}
                placeholder="Write callout note…"
                className="text-[13.5px] leading-relaxed text-ink-primary"
                onOpenPageInTab={onOpenPageInTab}
                onOpenCodeInDiffInspector={onOpenCodeInDiffInspector}
                onShowToast={onShowToast}
                onRequestEdit={onFocusBlock}
              />
            )}
          </div>
        </div>
      )

    case 'toggle':
      return (
        <div className="rounded-[10px] bg-surface-elevated border border-border-hairline p-3 space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={block.toggleOpen ?? true}
              aria-label="Toggle collapsible section"
              onClick={() =>
                onUpdateBlock(block.id, { toggleOpen: !(block.toggleOpen ?? true) })
              }
              className="p-1 rounded-[6px] hover:bg-surface-hover text-ink-secondary hover:text-ink-primary transition-colors"
            >
              {block.toggleOpen ?? true ? (
                <ChevronDown size={14} aria-hidden="true" />
              ) : (
                <ChevronRight size={14} aria-hidden="true" />
              )}
            </button>
            <input
              type="text"
              aria-label="Toggle section title"
              value={block.toggleTitle ?? 'Technical details'}
              onChange={(e) => onUpdateBlock(block.id, { toggleTitle: e.target.value })}
              placeholder="Toggle section title…"
              className="flex-1 bg-transparent font-display font-semibold text-sm text-ink-primary"
            />
          </div>
          {(block.toggleOpen ?? true) && (
            <div className="pl-7 space-y-1.5">
              {isFocused ? (
                <>
                  <textarea
                    ref={(el) => {
                      primaryInputRef.current = el
                    }}
                    aria-label="Toggle section body"
                    value={block.content}
                    onFocus={onFocusBlock}
                    onChange={(e) =>
                      onTextValueChange(
                        e.target.value,
                        e.target.selectionStart ?? e.target.value.length,
                        e.target
                      )
                    }
                    onSelect={(e) => {
                      const el = e.currentTarget
                      onSelectionChange(el, el.selectionEnd > el.selectionStart)
                    }}
                    onBlur={onBlurBlock}
                    onKeyDown={onEditorKeyDown}
                    onPaste={onTextPaste}
                    rows={computeAutoGrowRows(block.content, 76, 1)}
                    placeholder="Write collapsible section details…"
                    className="w-full bg-transparent text-[13.5px] leading-relaxed text-ink-secondary resize-none selectable-text"
                  />
                  {renderWikiLinkBadges(block.content)}
                </>
              ) : (
                <InlineRichText
                  text={block.content}
                  pages={pages}
                  boundRepoPath={boundRepoPath}
                  placeholder="Write collapsible section details…"
                  className="text-[13.5px] leading-relaxed text-ink-secondary"
                  onOpenPageInTab={onOpenPageInTab}
                  onOpenCodeInDiffInspector={onOpenCodeInDiffInspector}
                  onShowToast={onShowToast}
                  onRequestEdit={onFocusBlock}
                />
              )}
            </div>
          )}
        </div>
      )

    case 'divider':
      return (
        <div className="py-3 flex items-center" role="separator" aria-orientation="horizontal">
          <hr className="w-full border-t border-border-hairline" />
        </div>
      )

    case 'math':
      return (
        <Suspense fallback={<BlockStudioFallback label="LaTeX Math" />}>
          <MathBlock
            content={block.content}
            viewMode={block.mathViewMode || 'preview'}
            onChange={(updates) => onUpdateBlock(block.id, updates)}
          />
        </Suspense>
      )

    case 'table':
      return (
        <TableBlock
          content={block.content}
          onChange={(nextMarkdown) => onUpdateBlock(block.id, { content: nextMarkdown })}
        />
      )

    case 'code':
      return (
        <Suspense fallback={<BlockStudioFallback label="Code Editor" />}>
          <CodeBlockEditor
            content={block.content}
            language={block.language || 'typescript'}
            onChange={(updates) => onUpdateBlock(block.id, updates)}
          />
        </Suspense>
      )

    case 'dbml':
      return (
        <Suspense fallback={<BlockStudioFallback label="DBML Studio" />}>
          <DBMLStudio
            code={block.content}
            layout={block.dbmlLayout}
            viewMode={block.dbmlViewMode || 'split'}
            wide={block.wide}
            onChange={(updates) => onUpdateBlock(block.id, updates)}
          />
        </Suspense>
      )

    case 'mermaid':
      return (
        <Suspense fallback={<BlockStudioFallback label="Mermaid Diagram Studio" />}>
          <MermaidStudio
            code={block.content}
            viewMode={block.mermaidViewMode || 'split'}
            onChange={(updates) => onUpdateBlock(block.id, updates)}
          />
        </Suspense>
      )

    case 'graphviz':
      return (
        <Suspense fallback={<BlockStudioFallback label="Graphviz DOT Studio" />}>
          <GraphvizStudio
            code={block.content}
            viewMode={block.graphvizViewMode || 'split'}
            engine={block.graphvizEngine}
            onChange={(updates) => onUpdateBlock(block.id, updates)}
          />
        </Suspense>
      )

    case 'image':
    case 'file':
      return <AssetBlock block={block} />

    case 'database':
      return (
        <Suspense fallback={<BlockStudioFallback label="Project Database" />}>
          <ProjectDatabaseBlock
            title={block.databaseTitle || 'PROJECT DATABASE'}
            activeView={block.databaseActiveView || 'gantt'}
            chartType={block.databaseChartType || 'bar'}
            items={block.databaseItems || []}
            onChange={(updates) => onUpdateBlock(block.id, updates)}
          />
        </Suspense>
      )

    case 'artifact':
      return (
        <Suspense fallback={<BlockStudioFallback label="Artifact Embed" />}>
          <ArtifactEmbedBlock block={block} onUpdateBlock={onUpdateBlock} />
        </Suspense>
      )

    default:
      return null
  }
}
