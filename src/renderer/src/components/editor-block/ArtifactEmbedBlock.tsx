import React, { useEffect, useState } from 'react'
import { AlertCircle, ArrowUpRight, CopyCheck, Layers } from 'lucide-react'
import { Badge, Button } from '@renderer/components/ui'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import type { BlockType, DocumentBlock } from '@shared/types/domain'
import type { WorkbenchArtifact } from '@shared/types/workbench'

interface ArtifactEmbedBlockProps {
  block: DocumentBlock
  onUpdateBlock: (blockId: string, patch: Partial<DocumentBlock>) => void
}

function mapArtifactTypeToStaticBlock(
  artifactType?: DocumentBlock['artifactType']
): { type: BlockType; language?: string } {
  switch (artifactType) {
    case 'diagram.dbml':
      return { type: 'dbml' }
    case 'diagram.mermaid':
      return { type: 'mermaid' }
    case 'diagram.graphviz':
      return { type: 'graphviz' }
    case 'database.query':
    case 'database.migration':
    case 'database.schema':
      return { type: 'code', language: 'sql' }
    case 'api.openapi':
    case 'api.collection':
    case 'api.response':
      return { type: 'code', language: 'json' }
    default:
      return { type: 'code', language: 'text' }
  }
}

export const ArtifactEmbedBlock: React.FC<ArtifactEmbedBlockProps> = ({
  block,
  onUpdateBlock
}) => {
  const openWorkbenchTab = useWorkspaceStore((s) => s.openWorkbenchTab)
  const [artifact, setArtifact] = useState<WorkbenchArtifact | null>(null)
  const [liveText, setLiveText] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'loaded' | 'missing'>('loading')

  useEffect(() => {
    let active = true
    if (!block.artifactId || !window.noteitAPI?.workbench) {
      setStatus('missing')
      return
    }
    setStatus('loading')
    window.noteitAPI.workbench
      .readArtifact(block.artifactId)
      .then((res) => {
        if (!active) return
        setArtifact(res.artifact)
        setLiveText(res.text)
        setStatus('loaded')
      })
      .catch(() => {
        if (!active) return
        setArtifact(null)
        setLiveText(null)
        setStatus('missing')
      })
    return () => {
      active = false
    }
  }, [block.artifactId])

  const displayText = liveText ?? block.content
  const staticTarget = mapArtifactTypeToStaticBlock(artifact?.type ?? block.artifactType)

  return (
    <div className="my-2 rounded-[10px] border border-border-hairline bg-surface-elevated overflow-hidden">
      <div className="px-3 py-2 border-b border-border-hairline bg-surface-chrome/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers size={13.5} className="text-ink-secondary shrink-0" aria-hidden="true" />
          <span className="text-[12.5px] font-medium text-ink-primary truncate">
            {artifact?.name ?? 'Embedded Artifact'}
          </span>
          {(artifact?.type ?? block.artifactType) && (
            <Badge tone="neutral" className="font-mono text-[10px] shrink-0">
              {artifact?.type ?? block.artifactType}
            </Badge>
          )}
          {status === 'missing' && (
            <Badge tone="amber" className="inline-flex items-center gap-1 text-[10px] shrink-0">
              <AlertCircle size={10} aria-hidden="true" />
              <span>Artifact unavailable</span>
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              onUpdateBlock(block.id, {
                type: staticTarget.type,
                language: staticTarget.language,
                content: displayText,
                artifactId: undefined,
                artifactType: undefined
              })
            }}
          >
            <CopyCheck size={12} aria-hidden="true" />
            <span>Convert to Static Block</span>
          </Button>
          {artifact && (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                void openWorkbenchTab(artifact.workbenchId, {
                  projectId: artifact.projectId ?? undefined,
                  artifactId: artifact.id
                })
              }}
            >
              <span>Open in Workbench</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {status === 'loading' ? (
        <div className="p-3 text-[12px] font-mono text-ink-muted">Loading artifact…</div>
      ) : (
        <pre className="max-h-72 overflow-auto overscroll-contain p-3 font-mono text-[12px] text-ink-primary whitespace-pre-wrap break-words">
          {displayText || 'No preview content available.'}
        </pre>
      )}
    </div>
  )
}
