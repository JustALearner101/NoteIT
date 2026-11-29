import React, { Suspense, useState } from 'react'
import { Code2, FilePlus2, Layers } from 'lucide-react'
import { Button } from '@renderer/components/ui'
import type { AIUiArtifact } from '@shared/types/domain'
import { SandboxedWidgetFrame } from './SandboxedWidgetFrame'

const OpenUiArtifactRenderer = React.lazy(() =>
  import('./OpenUiArtifactRenderer').then((m) => ({
    default: m.OpenUiArtifactRenderer
  }))
)

interface IntelligentUiCardProps {
  artifact: AIUiArtifact
  isStreaming?: boolean
  onFollowUp?: (prompt: string) => void
  onSaveToPage?: (title: string, markdown: string) => void
}

/**
 * Unified Intelligent UI renderer: dispatches either lazy-loaded OpenUI Lang 1.0
 * (`@openuidev/react-lang`) or a Sandboxed HTML/CSS/JS interactive widget.
 */
export const IntelligentUiCard: React.FC<IntelligentUiCardProps> = ({
  artifact,
  isStreaming = false,
  onFollowUp,
  onSaveToPage
}) => {
  const [showOpenUiSource, setShowOpenUiSource] = useState(false)

  if (artifact.kind === 'sandbox-html' && artifact.sandbox) {
    return (
      <SandboxedWidgetFrame
        spec={{ title: artifact.title, ...artifact.sandbox }}
        onFollowUp={onFollowUp}
        onSaveToPage={onSaveToPage}
      />
    )
  }

  if (artifact.kind === 'openui' && artifact.openuiSource) {
    return (
      <div className="my-3 rounded-xl bg-surface-chrome border border-border-hairline overflow-hidden shadow-card">
        <div className="px-3 py-1.5 bg-surface-elevated/80 border-b border-border-subtle flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Layers size={12} className="text-ink-muted shrink-0" aria-hidden="true" />
            <span className="text-xs font-medium text-ink-primary truncate">
              {artifact.title || 'Interactive UI'}
            </span>
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-chrome border border-border-subtle text-ink-muted">
              OpenUI
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="xs" onClick={() => setShowOpenUiSource((v) => !v)}>
              <Code2 size={11} aria-hidden="true" />
              <span>{showOpenUiSource ? 'UI' : 'OpenUI'}</span>
            </Button>
            {onSaveToPage && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() =>
                  onSaveToPage(
                    artifact.title || 'OpenUI Artifact',
                    `\`\`\`openui\n${artifact.openuiSource}\n\`\`\``
                  )
                }
              >
                <FilePlus2 size={11} aria-hidden="true" />
                <span>Save</span>
              </Button>
            )}
          </div>
        </div>

        {showOpenUiSource ? (
          <pre className="p-3 font-mono text-[11px] text-ink-secondary overflow-x-auto whitespace-pre-wrap">
            {artifact.openuiSource}
          </pre>
        ) : (
          <div className="p-4">
            <Suspense
              fallback={
                <div className="py-4 text-center font-mono text-[11px] text-ink-muted">
                  Loading interactive UI…
                </div>
              }
            >
              <OpenUiArtifactRenderer
                source={artifact.openuiSource}
                isStreaming={isStreaming}
                onFollowUp={onFollowUp}
              />
            </Suspense>
          </div>
        )}
      </div>
    )
  }

  return null
}
