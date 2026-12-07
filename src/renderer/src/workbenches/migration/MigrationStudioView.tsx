import React, { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Play, X } from 'lucide-react'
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
import { MigrationEnginePopover } from './MigrationEnginePopover'
import { SourceIntakePanel } from './SourceIntakePanel'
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
  const [importModalOpen, setImportModalOpen] = useState(false)

  const [loadingProject, setLoadingProject] = useState(false)
  const [importing, setImporting] = useState(false)
  const [converting, setConverting] = useState(false)
  const [validating, setValidating] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const skipNextProjectReloadRef = React.useRef(false)

  useEffect(() => {
    void refreshWorkbenchData(MIGRATION_STUDIO_MANIFEST.id)
    void window.noteitAPI.migration.detectEngines().then(setEngines).catch(() => undefined)
  }, [refreshWorkbenchData])

  const loadProjectState = useCallback(async (projectId: string) => {
    setLoadingProject(true)
    try {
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
      setSelectedObjectId((prev) =>
        prev && inv.some((i) => i.id === prev) ? prev : inv[0]?.id ?? null
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load migration project state.')
    } finally {
      setLoadingProject(false)
    }
  }, [])

  useEffect(() => {
    if (skipNextProjectReloadRef.current) {
      skipNextProjectReloadRef.current = false
      return
    }
    if (activeProject) {
      const cfg = (activeProject.config ?? {}) as {
        acknowledgedWarningIds?: string[]
        lastValidation?: MigrationValidationReport
      }
      setAcknowledgedIds(new Set(cfg.acknowledgedWarningIds ?? []))
      setValidation(cfg.lastValidation ?? null)
      setActionError(null)
      void loadProjectState(activeProject.id)
    } else {
      setInventory([])
      setTargetUnits({})
      setFindings([])
      setRules([])
      setAssessment(null)
      setValidation(null)
      setSelectedObjectId(null)
    }
  }, [activeProject?.id, loadProjectState])

  const ensureProject = async (): Promise<string> => {
    if (activeProject) return activeProject.id
    skipNextProjectReloadRef.current = true
    const created = await createProject({
      name: 'Oracle Migration Project',
      workbenchId: MIGRATION_STUDIO_MANIFEST.id
    })
    return created.id
  }

  const handleImportPaths = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) return
    setActionError(null)
    setImporting(true)
    try {
      const pid = await ensureProject()
      await window.noteitAPI.migration.importSources(pid, paths)
      await loadProjectState(pid)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to import Oracle source files.')
      throw err
    } finally {
      setImporting(false)
    }
  }

  const handleExtractFromConnection = async (
    connectionId: string,
    schema?: string
  ): Promise<void> => {
    setActionError(null)
    setImporting(true)
    try {
      const pid = await ensureProject()
      await window.noteitAPI.migration.extractFromConnection(pid, connectionId, schema)
      await loadProjectState(pid)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to extract objects from database connection.'
      )
      throw err
    } finally {
      setImporting(false)
    }
  }

  const handleRunConversion = async (): Promise<void> => {
    setActionError(null)
    setConverting(true)
    try {
      const pid = await ensureProject()
      await window.noteitAPI.migration.runConversion({
        projectId: pid,
        engineId: selectedEngine
      })
      await loadProjectState(pid)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Conversion failed.')
    } finally {
      setConverting(false)
    }
  }

  const selectedSource = inventory.find((i) => i.id === selectedObjectId) ?? null
  const selectedTarget = selectedObjectId ? targetUnits[selectedObjectId] ?? null : null
  const hasInventory = inventory.length > 0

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
        <div className="flex items-center gap-1.5">
          <MigrationEnginePopover
            engines={engines}
            selectedEngine={selectedEngine}
            onSelectEngine={setSelectedEngine}
          />

          <button
            type="button"
            disabled={converting || !hasInventory}
            onClick={() => void handleRunConversion()}
            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] text-[12px] font-medium disabled:opacity-40 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
              hasInventory && activeSubTab !== 'validation'
                ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] hover:opacity-90'
                : 'border border-border-hairline bg-surface-elevated text-ink-primary hover:bg-surface-hover'
            }`}
          >
            <Play aria-hidden="true" className="w-3.5 h-3.5" />
            {converting ? 'Converting…' : 'Convert All'}
          </button>
        </div>
      }
    >
      <div className="h-full min-h-0 flex flex-col overflow-hidden">
        {actionError && hasInventory && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 px-3 py-1.5 border-b text-[12px]"
            style={{
              backgroundColor: 'var(--pill-red-bg)',
              borderColor: 'var(--pill-red-border)',
              color: 'var(--pill-red-text)'
            }}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <AlertCircle aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{actionError}</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setActionError(null)}
              className="p-0.5 rounded hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <X aria-hidden="true" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loadingProject && !hasInventory && !importing ? (
          <div className="flex-1 flex items-center justify-center p-6 text-[12.5px] text-ink-secondary">
            Loading migration workspace…
          </div>
        ) : !hasInventory ? (
          <SourceIntakePanel
            variant="canvas"
            busy={importing}
            error={actionError}
            onImportPaths={handleImportPaths}
            onExtractFromConnection={handleExtractFromConnection}
          />
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-[272px_1fr] overflow-hidden">
            <InventoryExplorerPane
              inventory={inventory}
              targetUnits={targetUnits}
              selectedObjectId={selectedObjectId}
              onSelectObject={setSelectedObjectId}
              onOpenImport={() => {
                setActionError(null)
                setImportModalOpen(true)
              }}
            />

            <div className="flex flex-col min-h-0 overflow-hidden bg-canvas-primary">
              <div
                role="tablist"
                aria-label="Migration workspace views"
                className="flex items-center gap-1 px-2.5 py-1.5 border-b border-border-subtle bg-surface-elevated"
              >
                {(
                  [
                    { id: 'diff', label: 'Diff Review', count: 0 },
                    { id: 'compatibility', label: 'Compatibility & Rules', count: findings.length },
                    { id: 'validation', label: 'Validate & Export', count: 0 }
                  ] as const
                ).map((tab) => {
                  const selected = activeSubTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveSubTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[4px] text-[12px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                        selected
                          ? 'bg-surface-hover text-ink-primary font-medium border border-border-hairline'
                          : 'text-ink-secondary hover:text-ink-primary border border-transparent'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span
                          className="px-1.5 py-px rounded-[3px] font-mono text-[10px] tabular-nums border"
                          style={{
                            backgroundColor: 'var(--pill-amber-bg)',
                            color: 'var(--pill-amber-text)',
                            borderColor: 'var(--pill-amber-border)'
                          }}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {activeSubTab === 'diff' && (
                  <ConversionMergeReviewPane
                    sourceObject={selectedSource}
                    targetUnit={selectedTarget?.unit ?? null}
                    hasManualEdits={Boolean(selectedTarget?.hasManualEdits)}
                    onSaveManualRevision={async (objectId, editedSql) => {
                      if (!activeProject) return
                      setActionError(null)
                      try {
                        await window.noteitAPI.migration.saveReviewedTargetUnit({
                          projectId: activeProject.id,
                          objectId,
                          editedTargetSql: editedSql
                        })
                        await loadProjectState(activeProject.id)
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Failed to save manual revision.'
                        )
                        throw err
                      }
                    }}
                  />
                )}
                {activeSubTab === 'compatibility' && (
                  <CompatibilityAndRulesPane
                    findings={findings}
                    acknowledgedWarningIds={acknowledgedIds}
                    onAcknowledgeWarning={async (warningId, acknowledged) => {
                      if (!activeProject) return
                      setActionError(null)
                      try {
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
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Failed to update warning review state.'
                        )
                      }
                    }}
                    rules={rules}
                    inventory={inventory}
                    onSaveCustomRule={async (rule) => {
                      setActionError(null)
                      try {
                        const pid = await ensureProject()
                        await window.noteitAPI.migration.saveRule(pid, rule)
                        await loadProjectState(pid)
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Failed to save custom rule.'
                        )
                        throw err
                      }
                    }}
                    onDeleteCustomRule={async (ruleId) => {
                      if (!activeProject) return
                      setActionError(null)
                      try {
                        await window.noteitAPI.migration.deleteRule(ruleId)
                        await loadProjectState(activeProject.id)
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Failed to delete custom rule.'
                        )
                      }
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
                      setActionError(null)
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
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Local validation failed.'
                        )
                      } finally {
                        setValidating(false)
                      }
                    }}
                    onEmbedAssessmentToNote={async () => {
                      if (!activeProject) return
                      setActionError(null)
                      try {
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
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Failed to embed assessment in active note.'
                        )
                        throw err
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
        )}
      </div>

      {importModalOpen && (
        <SourceIntakePanel
          variant="modal"
          busy={importing}
          error={actionError}
          onImportPaths={handleImportPaths}
          onExtractFromConnection={handleExtractFromConnection}
          onClose={() => setImportModalOpen(false)}
        />
      )}
    </StandardWorkbenchShell>
  )
}
