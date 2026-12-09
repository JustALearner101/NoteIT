import React, { useEffect, useId, useMemo, useState } from 'react'
import { Check, Copy, Download, FileDiff, Save, Sparkles } from 'lucide-react'
import {
  analyzeCodeSnippet,
  buildUnifiedCodePatch,
  formatCodeSnippet,
  type SupportedCodeLanguage
} from '@shared/code-workbench/code-formatter-analyzer'
import type { DocumentBlock } from '@shared/types/domain'
import type { ArtifactType } from '@shared/types/workbench'
import { StandardWorkbenchShell } from '@renderer/components/workbench/StandardWorkbenchShell'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { CODE_WORKBENCH_MANIFEST } from './code-workbench.manifest'
import { DtoGeneratorPane } from './DtoGeneratorPane'
import { RegexLabPane } from './RegexLabPane'
import { ScriptRunnerConsole } from './ScriptRunnerConsole'

type CodeWorkbenchMode = 'scratchpad' | 'compare' | 'dto' | 'regex'

const DEFAULT_SCRIPT = `// Local Node.js / TypeScript Scratchpad
const items = [10, 20, 12];
const total = items.reduce((acc, n) => acc + n, 0);
console.log(total);
`

export interface CodeWorkbenchViewProps {
  sessionId: string
}

export const CodeWorkbenchView: React.FC<CodeWorkbenchViewProps> = ({ sessionId: _sessionId }) => {
  const baseId = useId()
  const [mode, setMode] = useState<CodeWorkbenchMode>('scratchpad')
  const [language, setLanguage] = useState<SupportedCodeLanguage>('typescript')
  const [code, setCode] = useState(DEFAULT_SCRIPT)
  const [compareOriginal, setCompareOriginal] = useState('const version = 1;\nexport default version;\n')
  const [compareModified, setCompareModified] = useState('const version = 2;\nexport { version };\n')
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const projects = useWorkbenchStore((s) => s.projects)
  const activeProjectId = useWorkbenchStore((s) => s.activeProjectByWorkbench[CODE_WORKBENCH_MANIFEST.id] ?? null)
  const setActiveProjectForWorkbench = useWorkbenchStore((s) => s.setActiveProjectForWorkbench)
  const createProject = useWorkbenchStore((s) => s.createProject)
  const refreshWorkbenchData = useWorkbenchStore((s) => s.refreshWorkbenchData)

  const activePageId = useWorkspaceStore((s) => s.activePageId)
  const pages = useWorkspaceStore((s) => s.pages)
  const updatePage = useWorkspaceStore((s) => s.updatePage)
  const activePage = pages.find((p) => p.id === activePageId) ?? null

  useEffect(() => {
    void refreshWorkbenchData(CODE_WORKBENCH_MANIFEST.id)
  }, [refreshWorkbenchData])

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null
  const analysis = useMemo(() => analyzeCodeSnippet(code, language), [code, language])
  const patchResult = useMemo(
    () => buildUnifiedCodePatch('snippet.ts', compareOriginal, compareModified),
    [compareOriginal, compareModified]
  )

  const showTempStatus = (msg: string): void => {
    setStatusMessage(msg)
    window.setTimeout(() => setStatusMessage(null), 2500)
  }

  const handleFormat = async (): Promise<void> => {
    const res = await formatCodeSnippet(code, language)
    if (res.ok) {
      setCode(res.formatted)
      showTempStatus('Formatted')
    } else {
      showTempStatus(res.error ?? 'Format failed')
    }
  }

  const handleSaveArtifact = async (payload: {
    type: ArtifactType
    name: string
    content: string
    contentType: string
  }): Promise<void> => {
    if (!window.noteitAPI?.workbench?.saveArtifact) return
    const saved = await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: CODE_WORKBENCH_MANIFEST.id,
      type: payload.type,
      name: payload.name,
      content: payload.content,
      contentType: payload.contentType
    })
    await refreshWorkbenchData(CODE_WORKBENCH_MANIFEST.id)
    showTempStatus(`Saved "${saved.name}"`)
  }

  const handleEmbedInActiveNote = async (): Promise<void> => {
    if (!window.noteitAPI?.workbench?.saveArtifact || !activePage) return
    const saved = await window.noteitAPI.workbench.saveArtifact({
      projectId: activeProject?.id ?? null,
      workbenchId: CODE_WORKBENCH_MANIFEST.id,
      type: 'code.source',
      name: `Code Snippet (${language})`,
      content: code,
      contentType: 'text/plain'
    })
    const newBlock: DocumentBlock = {
      id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'artifact',
      content: code,
      artifactId: saved.id,
      artifactType: saved.type
    }
    await updatePage({ id: activePage.id, blocks: [...activePage.blocks, newBlock] })
    showTempStatus(`Embedded "${saved.name}" into active note`)
  }

  const handleGrantTrust = async (projectId: string): Promise<void> => {
    if (!window.noteitAPI?.workbench?.setProjectTrust) return
    await window.noteitAPI.workbench.setProjectTrust(projectId, true)
    await refreshWorkbenchData(CODE_WORKBENCH_MANIFEST.id)
  }

  const inspectorNode = (
    <div className="p-3 space-y-3 text-[12px]" data-testid="wb-code-inspector">
      <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
        Code Metrics
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="p-2 rounded border border-border-subtle bg-canvas-primary">
          <dt className="text-[10.5px] text-ink-muted">Lines</dt>
          <dd className="font-mono text-ink-primary">{analysis.lineCount}</dd>
        </div>
        <div className="p-2 rounded border border-border-subtle bg-canvas-primary">
          <dt className="text-[10.5px] text-ink-muted">Imports</dt>
          <dd className="font-mono text-ink-primary">{analysis.importCount}</dd>
        </div>
        <div className="p-2 rounded border border-border-subtle bg-canvas-primary">
          <dt className="text-[10.5px] text-ink-muted">Max Depth</dt>
          <dd className="font-mono text-ink-primary">{analysis.maxNestingDepth}</dd>
        </div>
        <div className="p-2 rounded border border-border-subtle bg-canvas-primary">
          <dt className="text-[10.5px] text-ink-muted">Complexity</dt>
          <dd className="font-mono text-ink-primary">{analysis.estimatedCyclomaticComplexity}</dd>
        </div>
      </dl>

      <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary pt-1">
        Diagnostics ({analysis.diagnostics.length})
      </div>
      {analysis.diagnostics.length === 0 ? (
        <div className="text-[11.5px] text-ink-muted">No syntax issues detected.</div>
      ) : (
        <ul className="space-y-1">
          {analysis.diagnostics.map((d, idx) => (
            <li
              key={`${d.line}-${idx}`}
              className="p-2 rounded border border-border-subtle bg-red-500/10 text-red-400 text-[11.5px]"
            >
              Line {d.line}: {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <StandardWorkbenchShell
      manifest={CODE_WORKBENCH_MANIFEST}
      project={activeProject}
      projects={projects}
      onSelectProject={(id) => setActiveProjectForWorkbench(CODE_WORKBENCH_MANIFEST.id, id)}
      onCreateProject={async (name) => {
        await createProject({ name, workbenchId: CODE_WORKBENCH_MANIFEST.id })
      }}
      aiContextGetter={() => ({ selectedCode: code })}
      inspector={inspectorNode}
      consolePane={
        <ScriptRunnerConsole
          project={activeProject}
          code={code}
          onTrustProject={handleGrantTrust}
        />
      }
      statusText={statusMessage ?? undefined}
      toolbarActions={
        <div className="flex items-center gap-1" role="tablist" aria-label="Code Workbench modes">
          {(
            [
              { id: 'scratchpad', label: 'Scratchpad' },
              { id: 'compare', label: 'Compare & Patch' },
              { id: 'dto', label: 'DTO Generator' },
              { id: 'regex', label: 'Regex Lab' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => setMode(tab.id)}
              className={`px-2.5 py-1 rounded-[5px] text-[11.5px] border transition-colors focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)] ${
                mode === tab.id
                  ? 'border-[var(--cta-bg)] bg-canvas-primary text-ink-primary font-medium'
                  : 'border-border-subtle bg-surface-elevated text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      }
    >
      {mode === 'scratchpad' && (
        <div className="h-full flex flex-col overflow-hidden" data-testid="wb-code-scratchpad">
          <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
            <label htmlFor={`${baseId}-lang`} className="text-[11.5px] text-ink-secondary">
              Language
            </label>
            <select
              id={`${baseId}-lang`}
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedCodeLanguage)}
              className="px-2 py-1 rounded-[5px] text-[12px] bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            >
              <option value="typescript">TypeScript</option>
              <option value="javascript">JavaScript</option>
              <option value="json">JSON</option>
              <option value="yaml">YAML</option>
              <option value="sql">SQL</option>
              <option value="html">HTML</option>
              <option value="css">CSS</option>
              <option value="xml">XML</option>
              <option value="python">Python</option>
              <option value="java">Java</option>
              <option value="go">Go</option>
              <option value="markdown">Markdown</option>
            </select>

            <button
              type="button"
              onClick={() => void handleFormat()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-primary hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            >
              <Sparkles size={12} aria-hidden="true" />
              <span>Format</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(code)
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1500)
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            >
              {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleSaveArtifact({
                  type: 'code.source',
                  name: `Scratchpad (${language})`,
                  content: code,
                  contentType: 'text/plain'
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            >
              <Save size={12} aria-hidden="true" />
              <span>Save Artifact</span>
            </button>

            <button
              type="button"
              disabled={!activePageId}
              onClick={() => void handleEmbedInActiveNote()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            >
              <span>Embed in Active Note</span>
            </button>
          </div>

          <textarea
            aria-label="Code Scratchpad Editor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-3 resize-none bg-canvas-primary text-ink-primary font-mono text-[12.5px] leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--cta-bg)]"
          />
        </div>
      )}

      {mode === 'compare' && (
        <div className="h-full flex flex-col overflow-hidden" data-testid="wb-code-compare">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
            <div className="flex items-center gap-2 text-[11.5px] text-ink-secondary">
              <FileDiff size={13} aria-hidden="true" />
              <span>
                +{patchResult.additions} / -{patchResult.deletions}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([patchResult.patch], { type: 'text/x-diff' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = 'changes.patch'
                  a.click()
                  URL.revokeObjectURL(url)
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                <Download size={12} aria-hidden="true" />
                <span>Export .patch</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleSaveArtifact({
                    type: 'code.diff',
                    name: 'Unified Diff Patch',
                    content: patchResult.patch,
                    contentType: 'text/x-diff'
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                <Save size={12} aria-hidden="true" />
                <span>Save Patch Artifact</span>
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle">
            <div className="flex flex-col min-h-0">
              <label htmlFor={`${baseId}-orig`} className="px-3 py-1 border-b border-border-subtle text-[11px] text-ink-secondary">
                Original
              </label>
              <textarea
                id={`${baseId}-orig`}
                value={compareOriginal}
                onChange={(e) => setCompareOriginal(e.target.value)}
                spellCheck={false}
                className="flex-1 p-3 resize-none bg-canvas-primary font-mono text-[12px] text-ink-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
              />
            </div>
            <div className="flex flex-col min-h-0">
              <label htmlFor={`${baseId}-mod`} className="px-3 py-1 border-b border-border-subtle text-[11px] text-ink-secondary">
                Modified
              </label>
              <textarea
                id={`${baseId}-mod`}
                value={compareModified}
                onChange={(e) => setCompareModified(e.target.value)}
                spellCheck={false}
                className="flex-1 p-3 resize-none bg-canvas-primary font-mono text-[12px] text-ink-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
              />
            </div>
            <div className="flex flex-col min-h-0">
              <label htmlFor={`${baseId}-patch`} className="px-3 py-1 border-b border-border-subtle text-[11px] text-ink-secondary">
                Unified Patch
              </label>
              <textarea
                id={`${baseId}-patch`}
                readOnly
                value={patchResult.patch}
                spellCheck={false}
                className="flex-1 p-3 resize-none bg-surface-elevated font-mono text-[12px] text-ink-secondary focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
              />
            </div>
          </div>
        </div>
      )}

      {mode === 'dto' && <DtoGeneratorPane onSaveArtifact={handleSaveArtifact} />}
      {mode === 'regex' && <RegexLabPane />}
    </StandardWorkbenchShell>
  )
}
