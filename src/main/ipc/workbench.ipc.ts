import crypto from 'crypto'
import { BrowserWindow, dialog, type IpcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import {
  deleteProject,
  deleteSession,
  listArtifactRows,
  listExecutions,
  listProjects,
  listSessions,
  searchWorkbenchArtifacts,
  upsertProject,
  upsertSession
} from '../db/repository/workbench.repository'
import { ArtifactTypeSchema } from '@shared/workbench-registry'
import { deleteArtifact, exportArtifactToFile, readArtifactContent, saveArtifact } from '../services/artifact.service'
import { cancelExecution, startProcessExecution } from '../services/execution.service'
import {
  detectScriptRuntimes,
  resolveScriptCommandPreview,
  runLocalScratchScript,
  type ScriptRuntimeId
} from '../services/script-runner.service'
import {
  exportProjectToDirectory,
  importProjectFromDirectory,
  linkProjectFolder,
  setProjectTrust
} from '../services/project-bundle.service'
import {
  applyGridMutationBatch,
  cancelDatabaseQuery,
  deleteDatabaseConnection,
  deleteSqlSnippet,
  executeDatabaseQuery,
  explainDatabaseQuery,
  introspectDatabaseCatalog,
  listDatabaseConnections,
  listSqlSnippets,
  saveDatabaseConnection,
  saveSqlSnippet,
  testDatabaseConnection
} from '../services/db-workbench/connection-manager.service'
import type { GridRowMutation } from '@shared/db-workbench/grid-mutations-export'
import type { MigrationConversionRule } from '@shared/migration-studio/types'
import type {
  ApiAuthConfig,
  ApiEnvironment,
  ApiRequestSpec
} from '@shared/api-workbench/types'
import {
  cancelApiHttpRequest,
  deleteApiEnvironment,
  listApiEnvironments,
  saveApiEnvironment,
  sendApiHttpRequest,
  syncCollectionWithLinkedFolder
} from '../services/api-workbench/api-http.service'
import { exchangeOAuth2ClientCredentials } from '../services/api-workbench/oauth2-helper.service'
import type { MockRouteDefinition } from '@shared/api-workbench/openapi-studio'
import {
  closeWebSocketSession,
  listRunningMockServers,
  openWebSocketSession,
  sendWebSocketFrame,
  startLoopbackMockServer,
  startSseStream,
  stopLoopbackMockServer,
  stopSseStream
} from '../services/api-workbench/mock-and-realtime.service'
import {
  runApiTestCollection,
  type DeclarativeAssertion
} from '../services/api-workbench/api-test-runner.service'
import { detectMigrationEngines } from '../services/migration-studio/cli-adapters'
import {
  acknowledgeCompatibilityWarning,
  analyzeProjectMigrationCompatibility,
  deleteProjectConversionRule,
  exportMigrationDeliverables,
  extractMigrationSourcesFromConnection,
  getLatestTargetUnits,
  getProjectAssessmentReport,
  getProjectMigrationInventory,
  importMigrationSources,
  listProjectConversionRules,
  runMigrationConversion,
  saveProjectConversionRule,
  saveReviewedTargetUnit,
  validateMigrationProject
} from '../services/migration-studio/migration-orchestrator.service'

function assertLocalRendererFrame(event: IpcMainInvokeEvent): void {
  const frameUrl = event.senderFrame?.url ?? ''
  const isDevServer =
    Boolean(process.env['ELECTRON_RENDERER_URL']) &&
    frameUrl.startsWith(process.env['ELECTRON_RENDERER_URL']!)
  const isLocalFile = frameUrl.startsWith('file://')
  if (!isDevServer && !isLocalFile) {
    throw new Error(`Rejected untrusted IPC sender origin: ${frameUrl || 'unknown'}`)
  }
}

const IdSchema = z.string().min(1).max(200)

const UpsertProjectSchema = z.object({
  id: IdSchema.optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  workbenchId: IdSchema,
  notebookId: IdSchema.nullable().optional(),
  linkedFolderPath: z.string().max(1000).nullable().optional(),
  isTrusted: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional()
})

const UpsertSessionSchema = z.object({
  id: IdSchema.optional(),
  projectId: IdSchema.nullable().optional(),
  workbenchId: IdSchema,
  title: z.string().min(1).max(200),
  state: z.record(z.string(), z.unknown()).optional(),
  openedAt: z.number().optional(),
  lastActiveAt: z.number().optional()
})

const SaveArtifactSchema = z.object({
  id: IdSchema.optional(),
  projectId: IdSchema.nullable().optional(),
  workbenchId: IdSchema,
  type: ArtifactTypeSchema,
  name: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  contentType: z.string().min(1).max(200),
  content: z.string(),
  extension: z.string().max(16).optional(),
  plainTextSummary: z.string().max(16_384).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
})

const RunExecutionSchema = z.object({
  projectId: IdSchema.nullable().optional(),
  workbenchId: IdSchema,
  operationType: z.enum([
    'executable',
    'node-script',
    'python-script',
    'shell',
    'sql-query',
    'http-request',
    'migration-run',
    'api-test',
    'task'
  ]),
  executable: z.string().min(1).max(1000),
  args: z.array(z.string().max(8000)).max(128),
  cwd: z.string().max(1000).optional(),
  envOverrides: z.record(z.string(), z.string()).optional(),
  stdinText: z.string().max(1_000_000).optional(),
  timeoutMs: z.number().int().min(50).max(600_000).optional(),
  requireTrustedProject: z.boolean().optional()
})

export function registerWorkbenchIpcHandlers(ipcMain: IpcMain): void {
  ipcMain.handle('workbench:listProjects', (event, workbenchId?: string) => {
    assertLocalRendererFrame(event)
    const wbId = workbenchId === undefined ? undefined : IdSchema.parse(workbenchId)
    return listProjects(wbId)
  })

  ipcMain.handle('workbench:upsertProject', (event, raw) => {
    assertLocalRendererFrame(event)
    const input = UpsertProjectSchema.parse(raw)
    const now = Date.now()
    return upsertProject({
      id: input.id ?? crypto.randomUUID(),
      name: input.name,
      description: input.description ?? '',
      workbenchId: input.workbenchId,
      notebookId: input.notebookId ?? null,
      linkedFolderPath: input.linkedFolderPath ?? null,
      isTrusted: input.isTrusted ?? false,
      config: input.config ?? {},
      createdAt: input.createdAt ?? now,
      updatedAt: now
    })
  })

  ipcMain.handle('workbench:deleteProject', (event, rawId) => {
    assertLocalRendererFrame(event)
    deleteProject(IdSchema.parse(rawId))
    return { ok: true }
  })

  ipcMain.handle('workbench:setProjectTrust', (event, raw) => {
    assertLocalRendererFrame(event)
    const { id, isTrusted } = z.object({ id: IdSchema, isTrusted: z.boolean() }).parse(raw)
    return setProjectTrust(id, isTrusted)
  })

  ipcMain.handle('workbench:linkProjectFolder', (event, raw) => {
    assertLocalRendererFrame(event)
    const { id, folderPath } = z
      .object({ id: IdSchema, folderPath: z.string().max(1000).nullable() })
      .parse(raw)
    return linkProjectFolder(id, folderPath)
  })

  ipcMain.handle('workbench:exportProject', (event, raw) => {
    assertLocalRendererFrame(event)
    const { id, targetDir } = z
      .object({ id: IdSchema, targetDir: z.string().min(1).max(1000) })
      .parse(raw)
    return exportProjectToDirectory(id, targetDir)
  })

  ipcMain.handle('workbench:importProject', (event, rawSourceDir) => {
    assertLocalRendererFrame(event)
    return importProjectFromDirectory(z.string().min(1).max(1000).parse(rawSourceDir))
  })

  ipcMain.handle('workbench:listSessions', (event, rawFilter) => {
    assertLocalRendererFrame(event)
    const filter = z
      .object({ workbenchId: IdSchema.optional(), projectId: IdSchema.optional() })
      .optional()
      .parse(rawFilter)
    return listSessions(filter)
  })

  ipcMain.handle('workbench:upsertSession', (event, raw) => {
    assertLocalRendererFrame(event)
    const input = UpsertSessionSchema.parse(raw)
    const now = Date.now()
    return upsertSession({
      id: input.id ?? crypto.randomUUID(),
      projectId: input.projectId ?? null,
      workbenchId: input.workbenchId,
      title: input.title,
      state: input.state ?? {},
      openedAt: input.openedAt ?? now,
      lastActiveAt: now
    })
  })

  ipcMain.handle('workbench:deleteSession', (event, rawId) => {
    assertLocalRendererFrame(event)
    deleteSession(IdSchema.parse(rawId))
    return { ok: true }
  })

  ipcMain.handle('workbench:saveArtifact', (event, raw) => {
    assertLocalRendererFrame(event)
    const input = SaveArtifactSchema.parse(raw)
    return saveArtifact(input)
  })

  ipcMain.handle('workbench:readArtifact', (event, rawId) => {
    assertLocalRendererFrame(event)
    const { artifact, buffer, text } = readArtifactContent(IdSchema.parse(rawId))
    return { artifact, text, byteLength: buffer.length }
  })

  ipcMain.handle('workbench:listArtifacts', (event, rawFilter) => {
    assertLocalRendererFrame(event)
    const filter = z
      .object({
        projectId: IdSchema.optional(),
        workbenchId: IdSchema.optional(),
        type: ArtifactTypeSchema.optional(),
        limit: z.number().int().min(1).max(1000).optional()
      })
      .optional()
      .parse(rawFilter)
    return listArtifactRows(filter)
  })

  ipcMain.handle('workbench:searchArtifacts', (event, raw) => {
    assertLocalRendererFrame(event)
    const { query, limit } = z
      .object({ query: z.string().max(500), limit: z.number().int().min(1).max(200).optional() })
      .parse(raw)
    return searchWorkbenchArtifacts(query, limit)
  })

  ipcMain.handle('workbench:exportArtifact', (event, raw) => {
    assertLocalRendererFrame(event)
    const { id, targetPath } = z
      .object({ id: IdSchema, targetPath: z.string().min(1).max(1000) })
      .parse(raw)
    return exportArtifactToFile(id, targetPath)
  })

  ipcMain.handle('workbench:deleteArtifact', (event, rawId) => {
    assertLocalRendererFrame(event)
    return deleteArtifact(IdSchema.parse(rawId))
  })

  ipcMain.handle('workbench:runExecution', async (event, raw) => {
    assertLocalRendererFrame(event)
    const input = RunExecutionSchema.parse(raw)
    let executionIdRef = ''
    const { executionId, completion } = startProcessExecution({
      ...input,
      onChunk: (stream, text) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('workbench:executionChunk', {
            executionId: executionIdRef,
            stream,
            text
          })
        }
      }
    })
    executionIdRef = executionId
    return completion
  })

  ipcMain.handle('workbench:cancelExecution', (event, rawId) => {
    assertLocalRendererFrame(event)
    return cancelExecution(IdSchema.parse(rawId))
  })

  ipcMain.handle('workbench:listExecutions', (event, rawFilter) => {
    assertLocalRendererFrame(event)
    const filter = z
      .object({
        projectId: IdSchema.optional(),
        workbenchId: IdSchema.optional(),
        limit: z.number().int().min(1).max(500).optional()
      })
      .optional()
      .parse(rawFilter)
    return listExecutions(filter)
  })

  ipcMain.handle('codeWorkbench:detectRuntimes', (event) => {
    assertLocalRendererFrame(event)
    return detectScriptRuntimes()
  })

  ipcMain.handle('codeWorkbench:previewCommand', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        runtime: z.enum(['node', 'python', 'pwsh', 'bash']),
        executableOverride: z.string().max(500).optional(),
        args: z.array(z.string().max(1000)).max(50).optional(),
        cwd: z.string().max(1000).optional(),
        envOverrides: z.record(z.string(), z.string()).optional()
      })
      .parse(raw)
    return resolveScriptCommandPreview({
      runtime: parsed.runtime as ScriptRuntimeId,
      executableOverride: parsed.executableOverride,
      args: parsed.args,
      cwd: parsed.cwd,
      envOverrides: parsed.envOverrides
    })
  })

  ipcMain.handle('codeWorkbench:runScratchScript', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema.nullable().optional(),
        runtime: z.enum(['node', 'python', 'pwsh', 'bash']),
        code: z.string().max(512 * 1024),
        args: z.array(z.string().max(1000)).max(50).optional(),
        cwd: z.string().max(1000).optional(),
        envOverrides: z.record(z.string(), z.string()).optional(),
        timeoutMs: z.number().int().min(1000).max(300_000).optional(),
        executableOverride: z.string().max(500).optional()
      })
      .parse(raw)
    return runLocalScratchScript({
      ...parsed,
      runtime: parsed.runtime as ScriptRuntimeId
    })
  })

  const DbEngineSchema = z.enum(['pglite', 'postgres', 'oracle', 'sqlite', 'mysql', 'mariadb', 'mssql'])
  const DbConfigSchema = z.object({
    host: z.string().max(500).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    database: z.string().max(500).optional(),
    serviceName: z.string().max(500).optional(),
    username: z.string().max(500).optional(),
    filePath: z.string().max(1500).optional(),
    ssl: z.boolean().optional(),
    oracleMode: z.enum(['thin', 'thick']).optional(),
    instantClientDir: z.string().max(1000).optional(),
    defaultSchema: z.string().max(200).optional()
  })

  ipcMain.handle('database:listConnections', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    const projectId = IdSchema.nullable().optional().parse(rawProjectId)
    return listDatabaseConnections(projectId)
  })

  ipcMain.handle('database:saveConnection', (event, rawInput) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        id: IdSchema.optional(),
        projectId: IdSchema.nullable().optional(),
        name: z.string().min(1).max(200),
        engine: DbEngineSchema,
        config: DbConfigSchema,
        password: z.string().max(4000).nullable().optional(),
        readOnly: z.boolean().optional(),
        ephemeralSecret: z.boolean().optional()
      })
      .parse(rawInput)
    return saveDatabaseConnection(parsed)
  })

  ipcMain.handle('database:deleteConnection', (event, rawId) => {
    assertLocalRendererFrame(event)
    const connectionId = IdSchema.parse(rawId)
    return deleteDatabaseConnection(connectionId)
  })

  ipcMain.handle('database:testConnection', (event, rawInputOrId) => {
    assertLocalRendererFrame(event)
    if (typeof rawInputOrId === 'string') {
      return testDatabaseConnection(IdSchema.parse(rawInputOrId))
    }
    const parsed = z
      .object({
        id: IdSchema.optional(),
        projectId: IdSchema.nullable().optional(),
        name: z.string().max(200).default('Test'),
        engine: DbEngineSchema,
        config: DbConfigSchema,
        password: z.string().max(4000).nullable().optional(),
        readOnly: z.boolean().optional(),
        ephemeralSecret: z.boolean().optional()
      })
      .parse(rawInputOrId)
    return testDatabaseConnection(parsed)
  })

  ipcMain.handle('database:introspectCatalog', (event, rawId) => {
    assertLocalRendererFrame(event)
    return introspectDatabaseCatalog(IdSchema.parse(rawId))
  })

  ipcMain.handle('database:executeQuery', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        connectionId: IdSchema,
        sql: z.string().min(1).max(2_000_000),
        options: z
          .object({
            maxRows: z.number().int().min(1).max(50_000).optional(),
            queryRunId: IdSchema.optional()
          })
          .optional()
      })
      .parse(raw)
    return executeDatabaseQuery(parsed.connectionId, parsed.sql, parsed.options)
  })

  ipcMain.handle('database:cancelQuery', (event, rawRunId) => {
    assertLocalRendererFrame(event)
    return cancelDatabaseQuery(IdSchema.parse(rawRunId))
  })

  ipcMain.handle('database:explainQuery', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        connectionId: IdSchema,
        sql: z.string().min(1).max(2_000_000)
      })
      .parse(raw)
    return explainDatabaseQuery(parsed.connectionId, parsed.sql)
  })

  ipcMain.handle('database:applyMutationBatch', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        connectionId: IdSchema,
        schema: z.string().max(200).optional(),
        table: z.string().min(1).max(200),
        primaryKeyColumns: z.array(z.string().min(1).max(200)).min(1).max(20),
        edits: z.array(z.any()).min(1).max(500)
      })
      .parse(raw)
    return applyGridMutationBatch(parsed.connectionId, {
      schema: parsed.schema,
      table: parsed.table,
      primaryKeyColumns: parsed.primaryKeyColumns,
      edits: parsed.edits as GridRowMutation[]
    })
  })

  ipcMain.handle('database:listSnippets', (event) => {
    assertLocalRendererFrame(event)
    return listSqlSnippets()
  })

  ipcMain.handle('database:saveSnippet', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        id: IdSchema.optional(),
        name: z.string().min(1).max(200),
        description: z.string().max(1000).optional(),
        dialect: z.enum(['any', 'pglite', 'postgres', 'oracle', 'sqlite', 'mysql', 'mariadb', 'mssql']).optional(),
        sql: z.string().min(1).max(500_000)
      })
      .parse(raw)
    return saveSqlSnippet(parsed)
  })

  ipcMain.handle('database:deleteSnippet', (event, rawId) => {
    assertLocalRendererFrame(event)
    return deleteSqlSnippet(IdSchema.parse(rawId))
  })

  const MigEngineSchema = z.enum(['builtin-ts', 'ora2pg', 'transqlate', 'sqlglot'])

  ipcMain.handle('migration:pickSources', async (event, rawMode) => {
    assertLocalRendererFrame(event)
    const mode = z.enum(['files', 'folder']).parse(rawMode)
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow()
    const options: Electron.OpenDialogOptions =
      mode === 'folder'
        ? {
            title: 'Select Folder Containing Oracle SQL Sources',
            properties: ['openDirectory']
          }
        : {
            title: 'Select Oracle SQL Source Files',
            properties: ['openFile', 'multiSelections'],
            filters: [
              { name: 'Oracle SQL & PL/SQL', extensions: ['sql', 'pks', 'pkb', 'pls', 'ddl'] },
              { name: 'All Files', extensions: ['*'] }
            ]
          }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, paths: [] }
    }
    return { canceled: false, paths: result.filePaths }
  })

  ipcMain.handle('migration:detectEngines', (event, rawPaths) => {
    assertLocalRendererFrame(event)
    const paths = z
      .record(MigEngineSchema, z.string().max(1000))
      .optional()
      .parse(rawPaths)
    return detectMigrationEngines(paths)
  })

  ipcMain.handle('migration:importSources', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        paths: z.array(z.string().min(1).max(1500)).min(1).max(200)
      })
      .parse(raw)
    return importMigrationSources(parsed.projectId, parsed.paths)
  })

  ipcMain.handle('migration:extractFromConnection', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        connectionId: IdSchema,
        schema: z.string().max(200).optional()
      })
      .parse(raw)
    return extractMigrationSourcesFromConnection(parsed.projectId, parsed.connectionId, parsed.schema)
  })

  ipcMain.handle('migration:getInventory', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    return getProjectMigrationInventory(IdSchema.parse(rawProjectId))
  })

  ipcMain.handle('migration:analyzeCompatibility', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    return analyzeProjectMigrationCompatibility(IdSchema.parse(rawProjectId))
  })

  ipcMain.handle('migration:listRules', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    return listProjectConversionRules(IdSchema.parse(rawProjectId))
  })

  ipcMain.handle('migration:saveRule', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        rule: z.any()
      })
      .parse(raw)
    return saveProjectConversionRule(parsed.projectId, parsed.rule as MigrationConversionRule)
  })

  ipcMain.handle('migration:deleteRule', (event, rawId) => {
    assertLocalRendererFrame(event)
    return deleteProjectConversionRule(IdSchema.parse(rawId))
  })

  ipcMain.handle('migration:runConversion', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        engineId: MigEngineSchema,
        objectIds: z.array(IdSchema).max(500).optional(),
        executableOverride: z.string().max(1000).optional(),
        forceOverwriteManualEdits: z.boolean().optional()
      })
      .parse(raw)
    return runMigrationConversion(parsed)
  })

  ipcMain.handle('migration:listTargetUnits', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    return getLatestTargetUnits(IdSchema.parse(rawProjectId))
  })

  ipcMain.handle('migration:saveReviewedTargetUnit', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        objectId: IdSchema,
        editedTargetSql: z.string().max(2_000_000),
        reviewNote: z.string().max(1000).optional()
      })
      .parse(raw)
    return saveReviewedTargetUnit(parsed)
  })

  ipcMain.handle('migration:acknowledgeWarning', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        warningId: z.string().min(1).max(300),
        acknowledged: z.boolean()
      })
      .parse(raw)
    return acknowledgeCompatibilityWarning(parsed)
  })

  ipcMain.handle('migration:validateProject', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        targetMode: z.enum(['pglite', 'postgres-connection']),
        connectionId: IdSchema.optional(),
        dryRunRollback: z.boolean().optional(),
        testQueries: z
          .array(z.object({ name: z.string().max(200), sql: z.string().max(50_000) }))
          .max(50)
          .optional()
      })
      .parse(raw)
    return validateMigrationProject(parsed)
  })

  ipcMain.handle('migration:getAssessmentReport', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    return getProjectAssessmentReport(IdSchema.parse(rawProjectId))
  })

  ipcMain.handle('migration:exportDeliverables', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema,
        targetDir: z.string().min(1).max(1500)
      })
      .parse(raw)
    return exportMigrationDeliverables(parsed.projectId, parsed.targetDir)
  })

  ipcMain.handle('apiWorkbench:sendHttpRequest', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        requestRunId: IdSchema.optional(),
        projectId: IdSchema.nullable().optional(),
        request: z.any(),
        authChain: z.array(z.any()).optional(),
        environmentId: IdSchema.nullable().optional()
      })
      .parse(raw)
    return sendApiHttpRequest({
      requestRunId: parsed.requestRunId,
      projectId: parsed.projectId,
      request: parsed.request as ApiRequestSpec,
      authChain: parsed.authChain as ApiAuthConfig[] | undefined,
      environmentId: parsed.environmentId
    })
  })

  ipcMain.handle('apiWorkbench:cancelHttpRequest', (event, rawRunId) => {
    assertLocalRendererFrame(event)
    return cancelApiHttpRequest(IdSchema.parse(rawRunId))
  })

  ipcMain.handle('apiWorkbench:listEnvironments', (event) => {
    assertLocalRendererFrame(event)
    return listApiEnvironments()
  })

  ipcMain.handle('apiWorkbench:saveEnvironment', (event, rawEnv) => {
    assertLocalRendererFrame(event)
    return saveApiEnvironment(rawEnv as ApiEnvironment)
  })

  ipcMain.handle('apiWorkbench:deleteEnvironment', (event, rawId) => {
    assertLocalRendererFrame(event)
    return deleteApiEnvironment(IdSchema.parse(rawId))
  })

  ipcMain.handle('apiWorkbench:syncLinkedFolder', (event, rawProjectId) => {
    assertLocalRendererFrame(event)
    return syncCollectionWithLinkedFolder(IdSchema.parse(rawProjectId))
  })

  ipcMain.handle('apiWorkbench:exchangeOAuth2ClientCredentials', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        tokenUrl: z.string().url(),
        clientId: z.string().min(1),
        clientSecret: z.string().min(1),
        scope: z.string().optional(),
        secretRefKey: z.string().min(1)
      })
      .parse(raw)
    return exchangeOAuth2ClientCredentials(parsed)
  })

  ipcMain.handle('apiWorkbench:startMockServer', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        serverId: IdSchema,
        port: z.number().int().min(0).max(65535).optional(),
        routes: z.array(z.any()).max(200)
      })
      .parse(raw)
    return startLoopbackMockServer({
      serverId: parsed.serverId,
      port: parsed.port,
      routes: parsed.routes as MockRouteDefinition[],
      onRequestLogged: (entry) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('apiWorkbench:mockRequestLogged', {
            serverId: parsed.serverId,
            ...entry
          })
        }
      }
    })
  })

  ipcMain.handle('apiWorkbench:stopMockServer', async (event, rawId) => {
    assertLocalRendererFrame(event)
    await stopLoopbackMockServer(IdSchema.parse(rawId))
    return { ok: true }
  })

  ipcMain.handle('apiWorkbench:listMockServers', (event) => {
    assertLocalRendererFrame(event)
    return listRunningMockServers()
  })

  ipcMain.handle('apiWorkbench:openWebSocket', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        sessionId: IdSchema,
        url: z.string().min(1),
        headers: z.record(z.string(), z.string()).optional()
      })
      .parse(raw)
    return openWebSocketSession({
      ...parsed,
      onFrame: (frame) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('apiWorkbench:realtimeFrame', frame)
        }
      }
    })
  })

  ipcMain.handle('apiWorkbench:sendWebSocketFrame', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        sessionId: IdSchema,
        payload: z.string().max(1_000_000)
      })
      .parse(raw)
    return sendWebSocketFrame(parsed.sessionId, parsed.payload)
  })

  ipcMain.handle('apiWorkbench:closeWebSocket', async (event, rawId) => {
    assertLocalRendererFrame(event)
    await closeWebSocketSession(IdSchema.parse(rawId))
    return { ok: true }
  })

  ipcMain.handle('apiWorkbench:startSseStream', async (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        sessionId: IdSchema,
        url: z.string().url(),
        headers: z.record(z.string(), z.string()).optional()
      })
      .parse(raw)
    await startSseStream({
      ...parsed,
      onFrame: (frame) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('apiWorkbench:realtimeFrame', frame)
        }
      }
    })
    return { ok: true }
  })

  ipcMain.handle('apiWorkbench:stopSseStream', (event, rawId) => {
    assertLocalRendererFrame(event)
    stopSseStream(IdSchema.parse(rawId))
    return { ok: true }
  })

  ipcMain.handle('apiWorkbench:runTestCollection', (event, raw) => {
    assertLocalRendererFrame(event)
    const parsed = z
      .object({
        projectId: IdSchema.nullable(),
        requests: z.array(z.any()).min(1).max(200),
        environment: z.any().optional(),
        assertionsByRequestId: z.record(z.string(), z.array(z.any())).optional(),
        executionMode: z.enum(['sequential', 'parallel'])
      })
      .parse(raw)
    return runApiTestCollection({
      projectId: parsed.projectId,
      requests: parsed.requests as ApiRequestSpec[],
      environment: parsed.environment as ApiEnvironment | undefined,
      assertionsByRequestId: parsed.assertionsByRequestId as Record<string, DeclarativeAssertion[]> | undefined,
      executionMode: parsed.executionMode
    })
  })
}
