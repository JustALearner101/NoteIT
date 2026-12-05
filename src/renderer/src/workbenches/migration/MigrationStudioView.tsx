import React, { useCallback, useEffect, useState } from 'react'
import { ArrowRightLeft, FolderInput, Play } from 'lucide-react'
import { StandardWorkbenchShell } from '@renderer/components/workbench/StandardWorkbenchShell'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import {
  renderAssessmentMarkdown,
  type MigrationAssessmentReport,
  type MigrationValidationReport
} from '@shared/migration-studio/topological-order-and-report'
import type {
  CompatibilityFinding,
  ConvertedUnitResult,
  MigrationConversionRule,
  MigrationEngineId,
  MigrationEngineStatus,
  SourceInventoryObject
} from '@shared/migration-studio/types'
import { MIGRATION_STUDIO_MANIFEST } from './migration-studio.manifest'
import { CompatibilityAndRulesPane } from './CompatibilityAndRulesPane'
import { ConversionMergeReviewPane } from './ConversionMergeReviewPane'
import { InventoryExplorerPane } from './InventoryExplorerPane'
import { ValidationAndExportConsole } from './ValidationAndExportConsole'

export interface MigrationStudioViewProps {
  sessionId: string
}

type ReviewSubTab = 'diff' | 'compatibility' | 'validation'

export const MigrationStudioView: React.FC<MigrationStudioViewProps> = ({
  sessionId: _sessionId
}) => {
  const projects = useWorkbenchStore((s) => s.projects)
  const activeProjectId = useWorkbenchStore(
    (s) => s.activeProjectByWorkbench[MIGRATION_STUDIO_MANIFEST.id] ?? null
  )
  const setActiveProjectForWorkbench = useWorkbenchStore((s) => s.setActiveProjectForWorkbench)
  const createProject = useWorkbenchStore((s) => s.createProject)
  const refreshWorkbenchData = useWorkbenchStore((s) => s.refreshWorkbenchData)

  const migrationProjects = projects.filter((p) => p.workbenchId === MIGRATION_STUDIO_MANIFEST.id)
  const activeProject =
    migrationProjects.find((p) => p.id === activeProjectId) ?? migrationProjects[0] ?? null

  const [engines, setEngines] = useState<MigrationEngineStatus[]>([])
  const [selectedEngine, setSelectedEngine] = useState<MigrationEngineId>('builtin-ts')
  const [importPathsText, setImportPathsText] = useState('')
  const [inventory, setInventory] = useState<SourceInventoryObject[]>([])
  const [targetUnits, setTargetUnits] = useState<
    Record<string, { unit: ConvertedUnitResult; hasManualEdits: boolean }>
  >({})
  const [findings, setFindings] = useState<CompatibilityFinding[]>([])
  const [rules, setRules] = useState<MigrationConversionRule[]>([])
  const [acknowledgedIds, setAcknowledgedIds] = useState<Set<string>>(new Set())
  const [validation, setValidation] = useState<MigrationValidationReport | null>(null)
  const [assessment, setAssessment] = useState<MigrationAssessmentReport | null>(null)

  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null)
  const [activeSubTab, setActiveSubTab] = useState<ReviewSubTab>('diff')
  const [converting, setConverting] = useState(false)
  const [validating, setValidating] = useState(false)

  useEffect(() => {
    void refreshWorkbenchData(MIGRATION_STUDIO_MANIFEST.id)
    void window.noteitAPI.migration.detectEngines().then(setEngines).catch(() => undefined)
  }, [refreshWorkbenchData])

  const loadProjectState = useCallback(async (projectId: string) => {
    const [inv, targets, compat, ruleList, assess] = await Promise.all([
      window.noteitAPI.migration.getInventory(projectId),
      window.noteitAPI.migration.listTargetUnits(projectId),
      window.noteitAPI.migration.analyzeCompatibility(projectId),
      window.noteitAPI.migration.listRules(projectId),
      window.noteitAPI.migration.getAssessmentReport(projectId)
    ])
    setInventory(inv)
    const map: Record<string, { unit: ConvertedUnitResult; hasManualEdits: boolean }> = {}
    for (const t of targets) {
      map[t.objectId] = { unit: t.unit, hasManualEdits: t.hasManualEdits }
    }
    setTargetUnits(map)
    setFindings(compat.findings)
    setRules(ruleList)
    setAssessment(assess)
    setSelectedObjectId((prev) => (prev && inv.some((i) => i.id === prev) ? prev : inv[0]?.id ?? null))
  }, [])

  useEffect(() => {
    if (activeProject) {
      const cfg = (activeProject.config ?? {}) as {
        acknowledgedWarningIds?: string[]
        lastValidation?: MigrationValidationReport
      }
      setAcknowledgedIds(new Set(cfg.acknowledgedWarningIds ?? []))
      setValidation(cfg.lastValidation ?? null)
      void loadProjectState(activeProject.id)
    }
  }, [activeProject?.id, loadProjectState])

  const ensureProject = async (): Promise<string> => {
    if (activeProject) return activeProject.id
    const created = await createProject({
      name: 'Oracle Migration Project',
      workbenchId: MIGRATION_STUDIO_MANIFEST.id
    })
    return created.id
  }

  const handleImportPaths = async (): Promise<void> => {
    const rawPaths = importPathsText
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (rawPaths.length === 0) return
    const pid = await ensureProject()
    await window.noteitAPI.migration.importSources(pid, rawPaths)
    await loadProjectState(pid)
    setImportPathsText('')
  }

  const handleRunConversion = async (): Promise<void> => {
    const pid = await ensureProject()
    setConverting(true)
    try {
      await window.noteitAPI.migration.runConversion({
        projectId: pid,
        engineId: selectedEngine
      })
      await loadProjectState(pid)
    } finally {
      setConverting(false)
    }
  }

  const selectedSource = inventory.find((i) => i.id === selectedObjectId) ?? null
  const selectedTarget = selectedObjectId ? targetUnits[selectedObjectId] ?? null : null

  return (
    <StandardWorkbenchShell
      manifest={MIGRATION_STUDIO_MANIFEST}
      project={activeProject}
      projects={migrationProjects}
      onSelectProject={(id) => setActiveProjectForWorkbench(MIGRATION_STUDIO_MANIFEST.id, id)}
      onCreateProject={async (name) => {
        await createProject({ name, workbenchId: MIGRATION_STUDIO_MANIFEST.id })
      }}
      aiContextGetter={() => ({
        selectedCode: selectedTarget?.unit.targetSql ?? selectedSource?.sourceSql ?? ''
      })}
      toolbarActions={
        <div className="flex flex-wrap items-center gap-1.5">
          {engines.slice(0, 2).map((eng) => (
            <span
              key={eng.id}
              className="px-2 py-0.5 rounded-[4px] border border-border-subtle bg-surface-recessed text-[10.5px] text-ink-secondary"
            >
              {eng.id === 'builtin-ts' ? 'Built-in TS Engine: Ready' : `${eng.id}: ${eng.available ? 'Detected' : 'Optional'}`}
            </span>
          ))}

          <select
            aria-label="Migration conversion engine"
            value={selectedEngine}
            onChange={(e) => setSelectedEngine(e.target.value as MigrationEngineId)}
            className="h-7 px-2 rounded-[5px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
          >
            <option value="builtin-ts">Built-in TypeScript Transpiler</option>
            <option value="ora2pg">Ora2Pg (CLI)</option>
            <option value="transqlate">TransQLate (CLI)</option>
            <option value="sqlglot">SQLGlot (CLI)</option>
          </select>

          <button
            type="button"
            disabled={converting || inventory.length === 0}
            onClick={() => void handleRunConversion()}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-[5px] text-[12px] font-medium disabled:opacity-40 ${
              activeSubTab === 'validation'
                ? 'border border-border-hairline bg-surface-elevated text-ink-primary hover:bg-surface-hover'
                : 'bg-[var(--cta-bg)] text-[var(--cta-fg)] hover:opacity-90'
            }`}
          >
            <Play className="w-3.5 h-3.5" />
            {converting ? 'Converting…' : 'Convert All'}
          </button>
        </div>
      }
    >
      <div className="h-full min-h-0 flex flex-col overflow-hidden">
        {/* Source Import Strip */}
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border-subtle bg-surface-elevated">
          <ArrowRightLeft className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          <input
            type="text"
            aria-label="Oracle source file or folder paths"
            value={importPathsText}
            onChange={(e) => setImportPathsText(e.target.value)}
            placeholder="Enter Oracle .sql/.pks/.pkb file or folder path…"
            className="flex-1 h-7 px-2.5 rounded-[5px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
          />
          <button
            type="button"
            disabled={!importPathsText.trim()}
            onClick={() => void handleImportPaths()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] border border-border-hairline text-[12px] text-ink-primary hover:bg-surface-hover disabled:opacity-40"
          >
            <FolderInput className="w-3.5 h-3.5 text-ink-secondary" />
            Import Sources
          </button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[260px_1fr] overflow-hidden">
          <InventoryExplorerPane
            inventory={inventory}
            targetUnits={targetUnits}
            selectedObjectId={selectedObjectId}
            onSelectObject={setSelectedObjectId}
          />

          <div className="flex flex-col min-h-0 overflow-hidden">
            <div className="flex items-center gap-1 px-2 py-1 border-b border-border-subtle bg-surface-elevated">
              {(
                [
                  { id: 'diff', label: 'Merge Diff Review' },
                  { id: 'compatibility', label: `Compatibility & Rules (${findings.length})` },
                  { id: 'validation', label: 'PGlite Validation & Export' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`h-6 px-2.5 rounded-[4px] text-[11.5px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                    activeSubTab === tab.id
                      ? 'bg-surface-recessed text-ink-primary font-medium border border-border-hairline'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {activeSubTab === 'diff' && (
                <ConversionMergeReviewPane
                  sourceObject={selectedSource}
                  targetUnit={selectedTarget?.unit ?? null}
                  hasManualEdits={Boolean(selectedTarget?.hasManualEdits)}
                  onSaveManualRevision={async (objectId, editedSql) => {
                    if (!activeProject) return
                    await window.noteitAPI.migration.saveReviewedTargetUnit({
                      projectId: activeProject.id,
                      objectId,
                      editedTargetSql: editedSql
                    })
                    await loadProjectState(activeProject.id)
                  }}
                />
              )}
              {activeSubTab === 'compatibility' && (
                <CompatibilityAndRulesPane
                  findings={findings}
                  acknowledgedWarningIds={acknowledgedIds}
                  onAcknowledgeWarning={async (warningId, acknowledged) => {
                    if (!activeProject) return
                    const res = await window.noteitAPI.migration.acknowledgeWarning({
                      projectId: activeProject.id,
                      warningId,
                      acknowledged
                    })
                    setAcknowledgedIds(new Set(res.acknowledgedWarningIds))
                    const nextAssess = await window.noteitAPI.migration.getAssessmentReport(
                      activeProject.id
                    )
                    setAssessment(nextAssess)
                  }}
                  rules={rules}
                  inventory={inventory}
                  onSaveCustomRule={async (rule) => {
                    const pid = await ensureProject()
                    await window.noteitAPI.migration.saveRule(pid, rule)
                    await loadProjectState(pid)
                  }}
                />
              )}
              {activeSubTab === 'validation' && (
                <ValidationAndExportConsole
                  validation={validation}
                  assessment={assessment}
                  validating={validating}
                  onValidatePglite={async () => {
                    if (!activeProject) return
                    setValidating(true)
                    try {
                      const val = await window.noteitAPI.migration.validateProject({
                        projectId: activeProject.id,
                        targetMode: 'pglite'
                      })
                      setValidation(val)
                      const nextAssess = await window.noteitAPI.migration.getAssessmentReport(
                        activeProject.id
                      )
                      setAssessment(nextAssess)
                    } finally {
                      setValidating(false)
                    }
                  }}
                  onEmbedAssessmentToNote={async () => {
                    if (!activeProject) return
                    const report = await window.noteitAPI.migration.getAssessmentReport(
                      activeProject.id
                    )
                    const art = await window.noteitAPI.workbench.saveArtifact({
                      projectId: activeProject.id,
                      workbenchId: MIGRATION_STUDIO_MANIFEST.id,
                      type: 'database.migration',
                      name: `${activeProject.name}-assessment.md`,
                      content: renderAssessmentMarkdown(report),
                      contentType: 'text/markdown'
                    })
                    const ws = useWorkspaceStore.getState()
                    const page = ws.pages.find((p) => p.id === ws.activePageId)
                    if (page) {
                      await ws.updatePage({
                        id: page.id,
                        blocks: [
                          ...page.blocks,
                          {
                            id: `blk-${Date.now().toString(36)}`,
                            type: 'artifact',
                            content: art.name,
                            artifactId: art.id,
                            artifactType: art.type
                          }
                        ]
                      })
                    }
                  }}
                  onExportBundle={async (targetDir) => {
                    const pid = await ensureProject()
                    return window.noteitAPI.migration.exportDeliverables(pid, targetDir)
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </StandardWorkbenchShell>
  )
}
