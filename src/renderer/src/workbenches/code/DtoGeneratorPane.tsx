import React, { useId, useMemo, useState } from 'react'
import { Check, Copy, FileCode2, Save } from 'lucide-react'
import {
  generateCodeModels,
  type DtoSourceKind,
  type DtoTargetKind
} from '@shared/code-workbench/dto-generator'
import type { ArtifactType } from '@shared/types/workbench'

export interface DtoGeneratorPaneProps {
  onSaveArtifact: (payload: {
    type: ArtifactType
    name: string
    content: string
    contentType: string
  }) => Promise<void>
}

const DEFAULT_JSON = `{
  "userId": "usr_1042",
  "email": "engineer@noteit.local",
  "active": true,
  "roles": ["admin", "editor"],
  "lastLoginAt": null
}`

export const DtoGeneratorPane: React.FC<DtoGeneratorPaneProps> = ({ onSaveArtifact }) => {
  const baseId = useId()
  const [sourceKind, setSourceKind] = useState<DtoSourceKind>('json')
  const [targetKind, setTargetKind] = useState<DtoTargetKind>('typescript-interface')
  const [rootName, setRootName] = useState('AccountModel')
  const [sourceContent, setSourceContent] = useState(DEFAULT_JSON)
  const [copied, setCopied] = useState(false)

  const generated = useMemo(
    () =>
      generateCodeModels({
        sourceKind,
        targetKind,
        rootName,
        content: sourceContent
      }),
    [sourceKind, targetKind, rootName, sourceContent]
  )

  const handleCopy = async (): Promise<void> => {
    if (!generated.ok) return
    await navigator.clipboard.writeText(generated.code)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="wb-code-dto-pane">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2 border-b border-border-subtle bg-surface-elevated">
        <div className="flex items-center gap-1.5">
          <label htmlFor={`${baseId}-src`} className="text-[11.5px] text-ink-secondary">
            Source
          </label>
          <select
            id={`${baseId}-src`}
            value={sourceKind}
            onChange={(e) => setSourceKind(e.target.value as DtoSourceKind)}
            className="px-2 py-1 rounded-[5px] text-[12px] bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
          >
            <option value="json">JSON Sample</option>
            <option value="yaml">YAML</option>
            <option value="json-schema">JSON Schema</option>
            <option value="dbml">DBML Schema</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor={`${baseId}-tgt`} className="text-[11.5px] text-ink-secondary">
            Target
          </label>
          <select
            id={`${baseId}-tgt`}
            value={targetKind}
            onChange={(e) => setTargetKind(e.target.value as DtoTargetKind)}
            className="px-2 py-1 rounded-[5px] text-[12px] bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
          >
            <option value="typescript-interface">TypeScript Interface</option>
            <option value="zod-schema">Zod Schema</option>
            <option value="java-record">Java 21 Record</option>
            <option value="csharp-record">C# Record</option>
            <option value="postgres-ddl">PostgreSQL DDL</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor={`${baseId}-root`} className="text-[11.5px] text-ink-secondary">
            Root Name
          </label>
          <input
            id={`${baseId}-root`}
            type="text"
            value={rootName}
            onChange={(e) => setRootName(e.target.value)}
            className="w-36 px-2 py-1 rounded-[5px] text-[12px] font-mono bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
          />
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            disabled={!generated.ok}
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
          >
            {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            disabled={!generated.ok}
            onClick={() => {
              if (!generated.ok) return
              void onSaveArtifact({
                type: generated.artifactType,
                name: `${rootName || 'Model'} (${targetKind})`,
                content: generated.code,
                contentType: 'text/plain'
              })
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
          >
            <Save size={12} aria-hidden="true" />
            <span>Save DTO Artifact</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle">
        <div className="flex flex-col min-h-0">
          <div className="px-3 py-1.5 border-b border-border-subtle text-[11px] font-medium uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
            <FileCode2 size={12} aria-hidden="true" />
            <label htmlFor={`${baseId}-input`}>Source Definition</label>
          </div>
          <textarea
            id={`${baseId}-input`}
            value={sourceContent}
            onChange={(e) => setSourceContent(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-3 resize-none bg-canvas-primary text-ink-primary font-mono text-[12.5px] leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--cta-bg)]"
          />
        </div>

        <div className="flex flex-col min-h-0">
          <div className="px-3 py-1.5 border-b border-border-subtle text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
            <label htmlFor={`${baseId}-output`}>Generated Model</label>
          </div>
          {!generated.ok ? (
            <div role="alert" className="p-3 text-[12px] text-red-400 bg-red-500/10">
              {generated.error}
            </div>
          ) : (
            <textarea
              id={`${baseId}-output`}
              readOnly
              value={generated.code}
              spellCheck={false}
              className="flex-1 w-full p-3 resize-none bg-canvas-primary text-ink-primary font-mono text-[12.5px] leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--cta-bg)]"
            />
          )}
        </div>
      </div>
    </div>
  )
}
