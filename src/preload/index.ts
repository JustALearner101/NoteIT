import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type {
  NoteItAPI,
  CreatePageInput,
  ReorderPagesInput,
  UpdatePageInput,
  AIChatStreamRequest,
  AIChatStreamEvent
} from '@shared/ipc-channels'
import type { MarkerColor } from '@shared/types/domain'

const noteitAPI: NoteItAPI = {
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  createNotebook: (input: { name: string; icon: string; color: MarkerColor }) =>
    ipcRenderer.invoke('workspace:createNotebook', input),
  createSection: (input: { notebookId: string; name: string; color: MarkerColor }) =>
    ipcRenderer.invoke('workspace:createSection', input),
  createPage: (input: CreatePageInput) => ipcRenderer.invoke('workspace:createPage', input),
  updatePage: (input: UpdatePageInput) => ipcRenderer.invoke('workspace:updatePage', input),
  reorderPages: (input: ReorderPagesInput) => ipcRenderer.invoke('workspace:reorderPages', input),
  deletePage: (pageId: string) => ipcRenderer.invoke('workspace:deletePage', pageId),

  getBacklinks: (pageId: string) => ipcRenderer.invoke('workspace:getBacklinks', pageId),
  getPageVersions: (pageId: string) => ipcRenderer.invoke('workspace:getPageVersions', pageId),
  getPageVersion: (pageId: string, versionId: string) =>
    ipcRenderer.invoke('workspace:getPageVersion', { pageId, versionId }),
  createPageSnapshot: (pageId: string, label?: string) =>
    ipcRenderer.invoke('workspace:createPageSnapshot', { pageId, label }),
  restorePageSnapshot: (pageId: string, versionId: string) =>
    ipcRenderer.invoke('workspace:restorePageSnapshot', { pageId, versionId }),
  deletePageSnapshot: (pageId: string, versionId: string) =>
    ipcRenderer.invoke('workspace:deletePageSnapshot', { pageId, versionId }),
  renamePageSnapshot: (pageId: string, versionId: string, label: string) =>
    ipcRenderer.invoke('workspace:renamePageSnapshot', { pageId, versionId, label }),

  searchWorkspace: (query: string) => ipcRenderer.invoke('workspace:search', query),

  exportContent: (input) => ipcRenderer.invoke('workspace:export', input),
  exportMarkdown: (input) => ipcRenderer.invoke('workspace:exportMarkdown', input),

  importAssets: () => ipcRenderer.invoke('assets:import'),
  importAssetBytes: (input) => ipcRenderer.invoke('assets:importBytes', input),
  saveAssetAs: (input) => ipcRenderer.invoke('assets:saveAs', input),
  openAssetExternal: (assetId: string) => ipcRenderer.invoke('assets:openExternal', assetId),

  createQuickNote: (text: string) => ipcRenderer.invoke('capture:save', text),
  openDailyNote: () => ipcRenderer.invoke('daily:open'),
  onNavigateToPage: (callback: (pageId: string) => void) => {
    const listener = (_event: IpcRendererEvent, pageId: string): void => callback(pageId)
    ipcRenderer.on('workspace:navigate', listener)
    return () => ipcRenderer.removeListener('workspace:navigate', listener)
  },

  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('window:maximizeToggle'),
  windowClose: () => ipcRenderer.invoke('window:close'),

  openHelpExternal: () => ipcRenderer.invoke('help:openExternal'),
  openExternalUrl: (url: string) => ipcRenderer.invoke('shell:openExternalUrl', url),
  runBackupNow: () => ipcRenderer.invoke('workspace:runBackup'),
  gcOrphanAssetsNow: () => ipcRenderer.invoke('workspace:gcAssets'),
  openStorageFolder: (target: 'workspace' | 'backups' | 'logs') =>
    ipcRenderer.invoke('workspace:openFolder', target),

  startAIChatStream: (input: AIChatStreamRequest) => ipcRenderer.invoke('ai:startStream', input),
  cancelAIChatStream: (requestId: string) => ipcRenderer.invoke('ai:cancelStream', requestId),
  onAIChatStreamEvent: (callback: (event: AIChatStreamEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: AIChatStreamEvent): void =>
      callback(payload)
    ipcRenderer.on('ai:streamEvent', listener)
    return () => ipcRenderer.removeListener('ai:streamEvent', listener)
  },
  executeApprovedProposal: (proposal) =>
    ipcRenderer.invoke('ai:executeApprovedProposal', proposal),

  getWebSearchConfig: () => ipcRenderer.invoke('webSearch:getConfig'),
  saveWebSearchConfig: (input) => ipcRenderer.invoke('webSearch:saveConfig', input),
  testWebSearch: (input) => ipcRenderer.invoke('webSearch:test', input),

  listCompanionProfiles: () => ipcRenderer.invoke('companion:listProfiles'),
  upsertCompanionProfile: (input) => ipcRenderer.invoke('companion:upsertProfile', input),
  deleteCompanionProfile: (id: string) => ipcRenderer.invoke('companion:deleteProfile', id),
  listCompanionMemories: (profileId?: string) =>
    ipcRenderer.invoke('companion:listMemories', profileId),
  upsertCompanionMemory: (input) => ipcRenderer.invoke('companion:upsertMemory', input),
  deleteCompanionMemory: (id: string) => ipcRenderer.invoke('companion:deleteMemory', id),
  getVoiceConfig: () => ipcRenderer.invoke('voice:getConfig'),
  saveVoiceConfig: (input) => ipcRenderer.invoke('voice:saveConfig', input),
  transcribeVoiceAudio: (input) => ipcRenderer.invoke('voice:transcribe', input),
  synthesizeVoiceAudio: (input) => ipcRenderer.invoke('voice:synthesize', input),

  // ADE Pilar 1: Repo Binding & Local File Explorer
  updateNotebookRepo: (input) => ipcRenderer.invoke('workspace:updateNotebookRepo', input),
  updateSectionRepo: (input) => ipcRenderer.invoke('workspace:updateSectionRepo', input),
  pickRepoFolder: (defaultPath?: string) => ipcRenderer.invoke('repo:pickFolder', defaultPath),
  readRepoDir: (input) => ipcRenderer.invoke('repo:readDir', input),
  readRepoFile: (input) => ipcRenderer.invoke('repo:readFile', input),
  getRepoGitStatus: (repoPath: string) => ipcRenderer.invoke('repo:getGitStatus', repoPath),
  getRepoFileDiff: (input) => ipcRenderer.invoke('repo:getFileDiff', input),
  writeRepoFile: (input) => ipcRenderer.invoke('repo:writeFile', input),
  discardRepoFileChanges: (input) => ipcRenderer.invoke('repo:discardChanges', input),

  // Universal MCP Client
  listMcpServers: () => ipcRenderer.invoke('mcp:listServers'),
  upsertMcpServer: (input) => ipcRenderer.invoke('mcp:upsertServer', input),
  deleteMcpServer: (id: string) => ipcRenderer.invoke('mcp:deleteServer', id),
  testMcpConnection: (serverIdOrConfig) =>
    ipcRenderer.invoke('mcp:testConnection', serverIdOrConfig),

  // Encrypted Secrets & Durable UI State
  setSecret: (input) => ipcRenderer.invoke('secrets:set', input),
  hasSecret: (key: string) => ipcRenderer.invoke('secrets:has', key),
  deleteSecret: (key: string) => ipcRenderer.invoke('secrets:delete', key),
  getEncryptionStatus: () => ipcRenderer.invoke('secrets:encryptionStatus'),
  resetWorkspace: (options) => ipcRenderer.invoke('workspace:reset', options),

  // v2.3 Wave 1: Unified AI Provider Registry & Headless CLI Bridges
  listProviderPresets: () => ipcRenderer.invoke('providers:presets'),
  listProviderProfiles: () => ipcRenderer.invoke('providers:list'),
  upsertProviderProfile: (input) => ipcRenderer.invoke('providers:upsert', input),
  deleteProviderProfile: (id: string) => ipcRenderer.invoke('providers:delete', id),
  testProviderProfile: (idOrConfig) => ipcRenderer.invoke('providers:test', idOrConfig),
  testBuiltinProvider: (input) => ipcRenderer.invoke('providers:testBuiltin', input),
  fetchProviderModels: (input) => ipcRenderer.invoke('providers:fetchModels', input),
  getModelSlots: () => ipcRenderer.invoke('providers:getSlots'),
  saveModelSlots: (slots) => ipcRenderer.invoke('providers:saveSlots', slots),
  detectCliBridges: () => ipcRenderer.invoke('providers:detectCliBridges'),

  getUiState: () => ipcRenderer.invoke('workspace:getUiState'),
  saveUiState: (input) => ipcRenderer.invoke('workspace:saveUiState', input),

  // v2.3 Wave 2: Web Workbench (Bookmarks & Popup-to-Tab)
  listBrowserBookmarks: (notebookId?: string) =>
    ipcRenderer.invoke('browser:listBookmarks', notebookId),
  addBrowserBookmark: (input) => ipcRenderer.invoke('browser:addBookmark', input),
  deleteBrowserBookmark: (id: string) => ipcRenderer.invoke('browser:deleteBookmark', id),
  onBrowserOpenInNewTab: (callback: (url: string) => void) => {
    const listener = (_event: IpcRendererEvent, url: string): void => callback(url)
    ipcRenderer.on('browser:openInNewTab', listener)
    return () => ipcRenderer.removeListener('browser:openInNewTab', listener)
  },

  // v2.3 Wave 3: Native Learning Workbench & Propositional Knowledge Graph
  listLearnSessions: () => ipcRenderer.invoke('learn:listSessions'),
  getLearnSession: (sessionId: string) => ipcRenderer.invoke('learn:getSession', sessionId),
  createLearnSession: (input) => ipcRenderer.invoke('learn:createSession', input),
  submitLearnResponse: (input) => ipcRenderer.invoke('learn:submitResponse', input),
  askLearnSideQuestion: (input) => ipcRenderer.invoke('learn:askSideQuestion', input),
  deleteLearnSession: (sessionId: string) => ipcRenderer.invoke('learn:deleteSession', sessionId),
  crystallizeLearnSessionToPage: (input) => ipcRenderer.invoke('learn:crystallizeToPage', input),
  getKnowledgeGraph: () => ipcRenderer.invoke('learn:getKnowledgeGraph'),
  extractKnowledgeGraph: (input) => ipcRenderer.invoke('learn:extractKnowledgeGraph', input),
  updateKgNodePosition: (input) => ipcRenderer.invoke('learn:updateKgNodePosition', input),
  deleteKgProposition: (id: string) => ipcRenderer.invoke('learn:deleteKgProposition', id),

  // v2.4: Unified AI Studio Persistence & Hybrid Vector Semantic Search
  listAiThreads: () => ipcRenderer.invoke('ai:threads:list'),
  getAiThread: (threadId: string) => ipcRenderer.invoke('ai:threads:get', threadId),
  createAiThread: (input) => ipcRenderer.invoke('ai:threads:create', input),
  updateAiThread: (input) => ipcRenderer.invoke('ai:threads:update', input),
  deleteAiThread: (threadId: string) => ipcRenderer.invoke('ai:threads:delete', threadId),
  saveAiMessage: (input) => ipcRenderer.invoke('ai:messages:save', input),
  semanticSearchWorkspace: (query: string, limit?: number) =>
    ipcRenderer.invoke('workspace:semanticSearch', { query, limit }),
  getEmbeddingConfig: () => ipcRenderer.invoke('embeddings:getConfig'),
  saveEmbeddingConfig: (input) => ipcRenderer.invoke('embeddings:saveConfig', input),
  getEmbeddingStatus: () => ipcRenderer.invoke('embeddings:getStatus'),
  rebuildEmbeddingIndex: () => ipcRenderer.invoke('embeddings:rebuild'),

  // ADE Pilar 1: Embedded PTY Terminal Multiplexer
  detectCliPresets: () => ipcRenderer.invoke('terminal:detectClis'),
  createTerminalSession: (input) => ipcRenderer.invoke('terminal:createSession', input),
  writeTerminal: (input) => ipcRenderer.invoke('terminal:write', input),
  resizeTerminal: (input) => ipcRenderer.invoke('terminal:resize', input),
  killTerminal: (sessionId: string) => ipcRenderer.invoke('terminal:kill', sessionId),
  listTerminalSessions: () => ipcRenderer.invoke('terminal:listSessions'),
  onTerminalData: (callback: (event: { sessionId: string; data: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { sessionId: string; data: string }): void =>
      callback(payload)
    ipcRenderer.on('terminal:data', listener)
    return () => ipcRenderer.removeListener('terminal:data', listener)
  },
  onTerminalExit: (callback: (event: { sessionId: string; exitCode: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { sessionId: string; exitCode: number }): void =>
      callback(payload)
    ipcRenderer.on('terminal:exit', listener)
    return () => ipcRenderer.removeListener('terminal:exit', listener)
  },
  onTerminalStateChange: (
    callback: (event: { sessionId: string; state: any }) => void
  ) => {
    const listener = (_event: IpcRendererEvent, payload: { sessionId: string; state: any }): void =>
      callback(payload)
    ipcRenderer.on('terminal:stateChange', listener)
    return () => ipcRenderer.removeListener('terminal:stateChange', listener)
  },

  // ADE Pilar 2: Spec-to-Agent Compiler & Dispatcher
  compileSpec: (input) => ipcRenderer.invoke('agent:compileSpec', input),
  dispatchMission: (input) => ipcRenderer.invoke('agent:dispatchMission', input),
  previewMissionPrompt: (input) => ipcRenderer.invoke('agent:previewPrompt', input),

  // ADE Pilar 3: Worktree & Agent Mission Control
  listAgentSessions: (notebookId?: string) => ipcRenderer.invoke('agent:listSessions', notebookId),
  mergeWorktreeSession: (sessionId: string, commitMessage?: string) =>
    ipcRenderer.invoke('agent:mergeWorktree', { sessionId, commitMessage }),
  discardWorktreeSession: (sessionId: string) =>
    ipcRenderer.invoke('agent:discardWorktree', sessionId),
  quickApproveSession: (sessionId: string) =>
    ipcRenderer.invoke('agent:quickApprove', sessionId),
  onAgentSessionUpdated: (callback: (session: any) => void) => {
    const listener = (_event: IpcRendererEvent, payload: any): void => callback(payload)
    ipcRenderer.on('agent:sessionUpdated', listener)
    return () => ipcRenderer.removeListener('agent:sessionUpdated', listener)
  },

  // v3.0: Extensible Workbench Platform
  workbench: {
    listProjects: (workbenchId) => ipcRenderer.invoke('workbench:listProjects', workbenchId),
    upsertProject: (input) => ipcRenderer.invoke('workbench:upsertProject', input),
    deleteProject: (id) => ipcRenderer.invoke('workbench:deleteProject', id),
    setProjectTrust: (id, isTrusted) =>
      ipcRenderer.invoke('workbench:setProjectTrust', { id, isTrusted }),
    linkProjectFolder: (id, folderPath) =>
      ipcRenderer.invoke('workbench:linkProjectFolder', { id, folderPath }),
    exportProject: (id, targetDir) =>
      ipcRenderer.invoke('workbench:exportProject', { id, targetDir }),
    importProject: (sourceDir) => ipcRenderer.invoke('workbench:importProject', sourceDir),

    listSessions: (filter) => ipcRenderer.invoke('workbench:listSessions', filter),
    upsertSession: (input) => ipcRenderer.invoke('workbench:upsertSession', input),
    deleteSession: (id) => ipcRenderer.invoke('workbench:deleteSession', id),

    saveArtifact: (input) => ipcRenderer.invoke('workbench:saveArtifact', input),
    readArtifact: (id) => ipcRenderer.invoke('workbench:readArtifact', id),
    listArtifacts: (filter) => ipcRenderer.invoke('workbench:listArtifacts', filter),
    searchArtifacts: (query, limit) =>
      ipcRenderer.invoke('workbench:searchArtifacts', { query, limit }),
    exportArtifact: (id, targetPath) =>
      ipcRenderer.invoke('workbench:exportArtifact', { id, targetPath }),
    deleteArtifact: (id) => ipcRenderer.invoke('workbench:deleteArtifact', id),

    runExecution: (input) => ipcRenderer.invoke('workbench:runExecution', input),
    cancelExecution: (executionId) => ipcRenderer.invoke('workbench:cancelExecution', executionId),
    listExecutions: (filter) => ipcRenderer.invoke('workbench:listExecutions', filter),
    onExecutionChunk: (callback) => {
      const listener = (
        _event: IpcRendererEvent,
        payload: { executionId: string; stream: 'stdout' | 'stderr'; text: string }
      ): void => callback(payload)
      ipcRenderer.on('workbench:executionChunk', listener)
      return () => ipcRenderer.removeListener('workbench:executionChunk', listener)
    }
  },

  codeWorkbench: {
    detectRuntimes: () => ipcRenderer.invoke('codeWorkbench:detectRuntimes'),
    previewCommand: (input) => ipcRenderer.invoke('codeWorkbench:previewCommand', input),
    runScratchScript: (input) => ipcRenderer.invoke('codeWorkbench:runScratchScript', input)
  },

  database: {
    listConnections: (projectId) => ipcRenderer.invoke('database:listConnections', projectId),
    saveConnection: (input) => ipcRenderer.invoke('database:saveConnection', input),
    deleteConnection: (connectionId) => ipcRenderer.invoke('database:deleteConnection', connectionId),
    testConnection: (inputOrId) => ipcRenderer.invoke('database:testConnection', inputOrId),
    introspectCatalog: (connectionId) => ipcRenderer.invoke('database:introspectCatalog', connectionId),
    executeQuery: (connectionId, sql, options) =>
      ipcRenderer.invoke('database:executeQuery', { connectionId, sql, options }),
    cancelQuery: (queryRunId) => ipcRenderer.invoke('database:cancelQuery', queryRunId),
    explainQuery: (connectionId, sql) => ipcRenderer.invoke('database:explainQuery', { connectionId, sql }),
    applyMutationBatch: (connectionId, input) =>
      ipcRenderer.invoke('database:applyMutationBatch', { connectionId, ...input }),
    listSnippets: () => ipcRenderer.invoke('database:listSnippets'),
    saveSnippet: (input) => ipcRenderer.invoke('database:saveSnippet', input),
    deleteSnippet: (id) => ipcRenderer.invoke('database:deleteSnippet', id)
  },

  migration: {
    pickSources: (mode) => ipcRenderer.invoke('migration:pickSources', mode),
    detectEngines: (customPaths) => ipcRenderer.invoke('migration:detectEngines', customPaths),
    importSources: (projectId, paths) =>
      ipcRenderer.invoke('migration:importSources', { projectId, paths }),
    extractFromConnection: (projectId, connectionId, schema) =>
      ipcRenderer.invoke('migration:extractFromConnection', { projectId, connectionId, schema }),
    getInventory: (projectId) => ipcRenderer.invoke('migration:getInventory', projectId),
    analyzeCompatibility: (projectId) =>
      ipcRenderer.invoke('migration:analyzeCompatibility', projectId),
    listRules: (projectId) => ipcRenderer.invoke('migration:listRules', projectId),
    saveRule: (projectId, rule) => ipcRenderer.invoke('migration:saveRule', { projectId, rule }),
    deleteRule: (ruleId) => ipcRenderer.invoke('migration:deleteRule', ruleId),
    runConversion: (input) => ipcRenderer.invoke('migration:runConversion', input),
    listTargetUnits: (projectId) => ipcRenderer.invoke('migration:listTargetUnits', projectId),
    saveReviewedTargetUnit: (input) => ipcRenderer.invoke('migration:saveReviewedTargetUnit', input),
    acknowledgeWarning: (input) => ipcRenderer.invoke('migration:acknowledgeWarning', input),
    validateProject: (input) => ipcRenderer.invoke('migration:validateProject', input),
    getAssessmentReport: (projectId) => ipcRenderer.invoke('migration:getAssessmentReport', projectId),
    exportDeliverables: (projectId, targetDir) =>
      ipcRenderer.invoke('migration:exportDeliverables', { projectId, targetDir })
  },

  apiWorkbench: {
    sendHttpRequest: (input) => ipcRenderer.invoke('apiWorkbench:sendHttpRequest', input),
    cancelHttpRequest: (requestRunId) =>
      ipcRenderer.invoke('apiWorkbench:cancelHttpRequest', requestRunId),
    listEnvironments: () => ipcRenderer.invoke('apiWorkbench:listEnvironments'),
    saveEnvironment: (env) => ipcRenderer.invoke('apiWorkbench:saveEnvironment', env),
    deleteEnvironment: (envId) => ipcRenderer.invoke('apiWorkbench:deleteEnvironment', envId),
    syncLinkedFolder: (projectId) => ipcRenderer.invoke('apiWorkbench:syncLinkedFolder', projectId),
    exchangeOAuth2ClientCredentials: (input) =>
      ipcRenderer.invoke('apiWorkbench:exchangeOAuth2ClientCredentials', input),
    startMockServer: (config) => ipcRenderer.invoke('apiWorkbench:startMockServer', config),
    stopMockServer: (serverId) => ipcRenderer.invoke('apiWorkbench:stopMockServer', serverId),
    listMockServers: () => ipcRenderer.invoke('apiWorkbench:listMockServers'),
    onMockRequestLogged: (cb) => {
      const listener = (_e: unknown, entry: Parameters<typeof cb>[0]) => cb(entry)
      ipcRenderer.on('apiWorkbench:mockRequestLogged', listener)
      return () => ipcRenderer.removeListener('apiWorkbench:mockRequestLogged', listener)
    },
    openWebSocket: (input) => ipcRenderer.invoke('apiWorkbench:openWebSocket', input),
    sendWebSocketFrame: (sessionId, payload) =>
      ipcRenderer.invoke('apiWorkbench:sendWebSocketFrame', { sessionId, payload }),
    closeWebSocket: (sessionId) => ipcRenderer.invoke('apiWorkbench:closeWebSocket', sessionId),
    startSseStream: (input) => ipcRenderer.invoke('apiWorkbench:startSseStream', input),
    stopSseStream: (sessionId) => ipcRenderer.invoke('apiWorkbench:stopSseStream', sessionId),
    onRealtimeFrame: (cb) => {
      const listener = (_e: unknown, frame: Parameters<typeof cb>[0]) => cb(frame)
      ipcRenderer.on('apiWorkbench:realtimeFrame', listener)
      return () => ipcRenderer.removeListener('apiWorkbench:realtimeFrame', listener)
    },
    runTestCollection: (input) => ipcRenderer.invoke('apiWorkbench:runTestCollection', input)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('noteitAPI', noteitAPI)
  } catch (error) {
    console.error('Failed to expose noteitAPI in preload:', error)
  }
} else {
  // @ts-ignore (Fallback when contextIsolation is disabled)
  window.noteitAPI = noteitAPI
}
