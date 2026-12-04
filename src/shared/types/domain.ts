import type { ArtifactType } from './workbench'

export type MarkerColor = 'cobalt' | 'amber' | 'teal' | 'red' | 'violet' | 'slate'
export type PageMode = 'block' | 'canvas'
export type TaskStatus = 'backlog' | 'in_progress' | 'review' | 'done'

export interface Notebook {
  id: string
  name: string
  icon: string
  color: MarkerColor
  repoPath?: string
  defaultBranch?: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface Section {
  id: string
  notebookId: string
  name: string
  code: string // e.g. "SEC-01"
  color: MarkerColor
  repoPathOverride?: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface ProjectTaskItem {
  id: string
  code: string // e.g. "TSK-01"
  title: string
  category: string
  color: MarkerColor
  status: TaskStatus
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD
  progress: number // 0 - 100
  isMilestone: boolean
  dependsOn: string[] // array of ProjectTaskItem.id
  assignee: string
  estimateHours: number
}

export type BlockType =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'paragraph'
  | 'checklist'
  | 'callout'
  | 'code'
  | 'dbml'
  | 'mermaid'
  | 'graphviz'
  | 'database'
  | 'image'
  | 'file'
  | 'columns'
  | 'toggle'
  | 'divider'
  | 'math'
  | 'table'
  | 'artifact'

export interface DBMLTableLayout {
  [tableName: string]: { x: number; y: number; color?: MarkerColor }
}

export interface DocumentBlock {
  id: string
  type: BlockType
  content: string
  checked?: boolean
  language?: string
  calloutColor?: MarkerColor
  calloutTitle?: string
  toggleTitle?: string
  toggleOpen?: boolean
  wide?: boolean
  // For 'dbml' block
  dbmlViewMode?: 'code' | 'split' | 'diagram'
  dbmlLayout?: DBMLTableLayout
  // For 'mermaid' block
  mermaidViewMode?: 'code' | 'split' | 'diagram'
  // For 'graphviz' block (DOT language)
  graphvizViewMode?: 'code' | 'split' | 'diagram'
  graphvizEngine?: 'dot' | 'neato' | 'fdp' | 'circo' | 'twopi'
  // For 'math' block (KaTeX / LaTeX)
  mathViewMode?: 'code' | 'split' | 'preview'
  // For 'database' block (Gantt / Kanban / Table / Chart / Calendar)
  databaseTitle?: string
  databaseActiveView?: 'gantt' | 'kanban' | 'table' | 'chart' | 'calendar'
  databaseChartType?: 'bar' | 'line' | 'area' | 'donut' | 'radar' | 'scatter'
  databaseItems?: ProjectTaskItem[]
  // For 'columns' group: header bertipe 'columns' (content selalu ''), anak-anaknya
  // menunjuk balik lewat columnGroupId + columnIndex; columnWidths hanya di header.
  columnGroupId?: string
  columnIndex?: number
  columnWidths?: number[]
  // For 'image' | 'file' blocks (aset content-addressed di workspace/assets)
  assetId?: string
  assetExt?: string
  assetMime?: string
  assetName?: string
  assetSize?: number
  // For 'artifact' block (referensi ke workbench_artifacts)
  artifactId?: string
  artifactType?: ArtifactType
}

export interface SpatialCanvasNodeData {
  title: string
  content: string
  color: MarkerColor
  cardType: 'note' | 'sticky' | 'dbml' | 'mermaid' | 'metric'
  code?: string
  metricValue?: string
  metricDelta?: string
}

export interface SpatialCanvasNode {
  id: string
  type: 'workCard'
  position: { x: number; y: number }
  data: SpatialCanvasNodeData
}

export interface SpatialCanvasEdge {
  id: string
  source: string
  target: string
  label?: string
  animated?: boolean
  color?: MarkerColor
}

export interface CanvasState {
  nodes: SpatialCanvasNode[]
  edges: SpatialCanvasEdge[]
  viewport: { x: number; y: number; zoom: number }
}

export interface Page {
  id: string
  code: string // e.g. "PG-101"
  sectionId: string
  parentPageId: string | null
  title: string
  icon: string
  mode: PageMode
  blocks: DocumentBlock[]
  canvasData: CanvasState
  tags: string[]
  isFavorite: boolean
  isPinned: boolean
  sortOrder: number
  versionCount: number
  createdAt: number
  updatedAt: number
}

/** Baris tabel assets: satu baris per isi berkas unik (id = sha256 isi berkas). */
export interface AssetRecord {
  id: string
  ext: string
  mime: string
  name: string
  size: number
  createdAt: number
}

export interface PageVersion {
  id: string
  pageId: string
  versionNumber: number
  title: string
  label: string
  blocks: DocumentBlock[]
  canvasData: CanvasState
  /** null = snapshot legacy (dibuat sebelum kolom tags_json ada), bukan "tanpa tag". */
  tags: string[] | null
  createdAt: number
}

/** Baris daftar riwayat: metadata saja, tanpa blocks/canvas. */
export interface PageVersionSummary {
  id: string
  pageId: string
  versionNumber: number
  title: string
  label: string
  /** null = snapshot legacy (dibuat sebelum kolom tags_json ada). */
  tags: string[] | null
  blockCount: number
  createdAt: number
}

export interface BacklinkItem {
  sourcePageId: string
  sourcePageCode: string
  sourcePageTitle: string
  sourcePageIcon: string
  sectionName: string
  sectionColor: MarkerColor
  contextSnippet: string
}

export interface SearchResultItem {
  pageId: string
  pageCode: string
  title: string
  icon: string
  mode: PageMode
  sectionId: string
  sectionName: string
  sectionColor: MarkerColor
  notebookName: string
  snippet: string
  tags: string[]
  updatedAt: number
}

export interface WorkspaceSnapshot {
  notebooks: Notebook[]
  sections: Section[]
  pages: Page[]
  tags: { name: string; color: MarkerColor; count: number }[]
  stats: {
    sqliteWalActive: boolean
    ftsIndexedPages: number
    dbPath: string
  }
}

export type GitFileStatus = 'modified' | 'added' | 'untracked' | 'deleted' | 'renamed'

export interface RepoEntry {
  name: string
  relPath: string
  isDirectory: boolean
  size?: number
  gitStatus?: GitFileStatus
}

export interface RepoGitStatusSummary {
  branch: string
  isClean: boolean
  changedFiles: {
    relPath: string
    status: GitFileStatus
  }[]
  linesAdded: number
  linesRemoved: number
}

export interface RepoFileDiffResult {
  relPath: string
  headContent: string
  workingContent: string
  language: string
  isBinary: boolean
  status: GitFileStatus | 'clean'
  additions: number
  deletions: number
}

export type McpTransportType = 'stdio' | 'streamable-http' | 'sse'

export interface McpServerConfig {
  id: string
  name: string
  transport: McpTransportType
  command: string
  args: string[]
  url: string
  envVars: Record<string, string>
  enabled: boolean
  requireApproval: boolean
  createdAt: number
  updatedAt: number
}

export interface McpDiscoveredTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export interface McpConnectionTestResult {
  ok: boolean
  latencyMs: number
  serverVersion?: string
  tools: McpDiscoveredTool[]
  error?: string
}

export interface RepoSearchMatch {
  relPath: string
  line: number
  column: number
  preview: string
}

export interface DetectedCliPreset {
  id: 'claude' | 'codex' | 'gemini' | 'aider' | 'agy' | 'pwsh' | 'cmd' | 'bash'
  name: string
  command: string
  available: boolean
  path?: string
  description?: string
}

export interface TerminalSessionInfo {
  id: string
  title: string
  cwd: string
  cliPresetId?: string
  shellType: 'conpty' | 'subprocess'
  isActive: boolean
  detectedState?: 'idle' | 'thinking' | 'waiting_approval' | 'running_tests' | 'completed' | 'failed'
}

// ADE Pilar 1 & 2: Spec-to-Agent Compiler & Dispatcher
export interface SpecBundleFile {
  filename: string
  relPath: string
  size: number
  description: string
}

export interface SpecBundleSummary {
  pageId: string
  pageCode: string
  pageTitle: string
  targetDir: string
  files: SpecBundleFile[]
  taskCount: number
  dbmlTableCount: number
  diagramCount: number
}

export interface DispatchMissionInput {
  pageId: string
  presetId: 'claude' | 'codex' | 'gemini' | 'aider' | 'agy' | 'in-app' | 'pwsh' | 'cmd' | 'bash'
  isolationMode: 'direct' | 'worktree'
  approvalMode: 'plan-only' | 'ask-edit' | 'auto-edit'
  customDirective?: string
  worktreeBranch?: string
}

export interface DispatchMissionResult {
  ok: boolean
  sessionId: string
  cwd: string
  branchName?: string
  commandExecuted: string
  error?: string
}

export type AgentSessionStatus =
  | 'idle'
  | 'thinking'
  | 'waiting_approval'
  | 'running_tests'
  | 'completed'
  | 'failed'
  | 'merged'

export interface AgentSessionRecord {
  id: string
  notebookId: string
  sectionId?: string | null
  pageId?: string | null
  taskCode?: string | null
  title: string
  agentPreset: string
  command: string
  approvalMode: 'plan-only' | 'ask-edit' | 'auto-edit'
  isolationMode: 'direct' | 'worktree'
  repoPath: string
  worktreePath?: string | null
  branchName?: string | null
  status: AgentSessionStatus
  filesChanged: number
  linesAdded: number
  linesRemoved: number
  lastOutputTail: string
  createdAt: number
  updatedAt: number
}

// v2.3 Wave 1: Unified AI Provider Registry & Headless CLI Bridges
export type AIProviderKind =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'ollama'
  | 'openai-compat'
  | 'anthropic-compat'
  | 'cli-claude'
  | 'cli-gemini'
  | 'cli-codex'
  | 'cli-custom'

export interface AIProviderProfile {
  id: string
  name: string
  kind: AIProviderKind
  baseUrl: string
  defaultModel: string
  extraHeaders: Record<string, string>
  cliCommand: string
  cliArgsTemplate: string[]
  enabled: boolean
  hasApiKey: boolean
  createdAt: number
  updatedAt: number
}

export interface AIProviderProfileInput {
  id?: string
  name: string
  kind: AIProviderKind
  baseUrl?: string
  defaultModel?: string
  apiKey?: string
  extraHeaders?: Record<string, string>
  cliCommand?: string
  cliArgsTemplate?: string[]
  enabled?: boolean
}

export interface AIProviderTestResult {
  ok: boolean
  latencyMs: number
  message: string
  models?: string[]
}

export interface AIProviderPreset {
  id: string
  name: string
  kind: 'openai-compat' | 'anthropic-compat'
  baseUrl: string
  defaultModel: string
  extraHeaders?: Record<string, string>
  description: string
}

export interface AIModelSlots {
  primaryProfileId: string
  primaryModelId: string
  backgroundProfileId: string
  backgroundModelId: string
}

export interface CliBridgeStatus {
  id: 'claude' | 'gemini' | 'codex' | 'agy'
  name: string
  command: string
  available: boolean
  path?: string
  version?: string
  supportsMcpBridge: boolean
}

// v2.3 Wave 2: Web Workbench (Bookmarks & Persistent Browser Tabs)
export interface BrowserBookmark {
  id: string
  title: string
  url: string
  notebookId: string | null
  sortOrder: number
  createdAt: number
}

export interface PersistedBrowserTab {
  id: string
  title: string
  url: string
}

export interface LearnSeedSource {
  title: string
  goal?: string
  sourceType: 'page' | 'web' | 'asset' | 'custom'
  pageId?: string
  url?: string
  contentExcerpt?: string
}

// v2.3 Wave 3: Native Learning Workbench & Propositional Knowledge Graph
export type LearnPhase = 'probe' | 'plan' | 'teach' | 'practice'
export type LearnCardKind = 'probe' | 'plan' | 'quiz' | 'explain' | 'problem' | 'conclude' | 'message'

export interface LearnSession {
  id: string
  title: string
  goal: string
  kind: 'teach' | 'practice'
  phase: LearnPhase
  sourcePageIds: string[]
  sourceUrl: string
  sourceExcerpt: string
  planMermaid: string
  activeNodeId: string
  visitedNodes: string[]
  createdAt: number
  updatedAt: number
}

export interface LearnTurn {
  id: string
  sessionId: string
  role: 'user' | 'assistant'
  phase: LearnPhase
  cardKind: LearnCardKind
  content: string
  thinkingText: string
  confidence: number | null
  metadata: Record<string, unknown>
  createdAt: number
}

export interface LearnSideMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
}

export interface LearnSideThread {
  id: string
  sessionId: string
  anchorTurnId: string
  selectedQuote: string
  messages: LearnSideMessage[]
  createdAt: number
  updatedAt: number
}

export interface KgProposition {
  id: string
  statement: string
  domainTag: string
  sourceSessionId: string | null
  sourcePageId: string | null
  posX: number
  posY: number
  createdAt: number
}

export interface KgChain {
  id: string
  premiseIds: string[]
  conclusionId: string
  relationLabel: string
  sourceSessionId: string | null
  createdAt: number
}

export interface KgSnapshot {
  propositions: KgProposition[]
  chains: KgChain[]
}

// v2.4: Unified AI Studio, Hybrid Intelligent UI & Vercel AI SDK v7 Max
export type AIStudioSubMode = 'chat' | 'learn' | 'graph' | 'companion'
export type AIUiMode = 'auto' | 'intelligent-ui' | 'markdown'

export interface AIAttachment {
  id: string
  kind: 'image' | 'pdf' | 'file'
  name: string
  mime: string
  assetId?: string
  dataUrl?: string
}

export interface AIUiArtifact {
  kind: 'openui' | 'sandbox-html'
  title?: string
  /** For OpenUI Lang 1.0 declarative UI */
  openuiSource?: string
  /** For CopilotKit-style Sandboxed HTML/CSS/JS interactive widget */
  sandbox?: {
    initialHeight?: number
    css?: string
    html: string
    js?: string
  }
}

export interface AIMessageTelemetry {
  providerLabel?: string
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  totalTokens?: number
  latencyMs?: number
  steps?: number
  usedFallback?: boolean
  fallbackReason?: string
  routedUiMode?: 'markdown' | 'openui' | 'sandbox-html'
  aborted?: boolean
  webTaintDowngraded?: boolean
}

export type WebSearchProviderKind = 'duckduckgo' | 'tavily' | 'brave' | 'searxng'

export interface WebSearchConfig {
  enabled: boolean
  provider: WebSearchProviderKind
  searxngBaseUrl: string
  maxResults: number
  hasTavilyKey: boolean
  hasBraveKey: boolean
}

export interface WebSearchConfigInput {
  enabled?: boolean
  provider?: WebSearchProviderKind
  searxngBaseUrl?: string
  maxResults?: number
  tavilyApiKey?: string
  braveApiKey?: string
  clearTavilyKey?: boolean
  clearBraveKey?: boolean
}

export interface WebSearchTestResult {
  ok: boolean
  provider: WebSearchProviderKind
  latencyMs: number
  resultCount: number
  sampleTitle?: string
  error?: string
}

export interface WebSourceCitation {
  url: string
  canonicalUrl: string
  title: string
  domain: string
  snippet: string
  status: 'searched' | 'read'
  publishedTime?: string
}

export interface AIThreadRecord {
  id: string
  title: string
  studioMode: 'chat' | 'learn'
  chatMode: string
  uiMode: AIUiMode
  providerId: string
  modelId: string
  createdAt: number
  updatedAt: number
}

export interface AIMessageRecord {
  id: string
  threadId: string
  role: 'user' | 'assistant'
  content: string
  reasoningText: string
  uiArtifact: AIUiArtifact | null
  attachments: AIAttachment[]
  toolCalls: { toolName: string; argsSummary: string }[]
  proposals: unknown[]
  sources: WebSourceCitation[]
  telemetry: AIMessageTelemetry
  createdAt: number
}

export interface SemanticSearchHit {
  pageId: string
  pageCode: string
  title: string
  score: number
  source: 'hybrid' | 'vector' | 'fts5'
  snippet: string
  matchedHeading?: string
  matchedBlockId?: string
  sectionName?: string
  sectionColor?: MarkerColor
  icon?: string
}

export type EmbeddingProviderKind =
  | 'auto'
  | 'openai'
  | 'gemini'
  | 'ollama'
  | 'openai-compat'
  | 'local'

export interface EmbeddingConfig {
  provider: EmbeddingProviderKind
  baseUrl: string
  model: string
  hasOpenAiKey: boolean
  hasGeminiKey: boolean
  hasCustomKey: boolean
}

export interface EmbeddingConfigInput {
  provider?: EmbeddingProviderKind
  baseUrl?: string
  model?: string
  customApiKey?: string
  clearCustomKey?: boolean
}

export interface EmbeddingIndexStatus {
  indexedChunks: number
  indexedPages: number
  totalPages: number
  activeModelId: string
  isIndexing: boolean
}

// Voice Companion (Hermes-Lite + AIRI-Style Voice)
export type VoiceSttProvider = 'gemini' | 'openai' | 'groq' | 'openai-compat'
export type VoiceTtsProvider = 'browser' | 'openai' | 'openai-compat'

export interface VoiceConfig {
  sttProvider: VoiceSttProvider
  sttBaseUrl: string
  sttModel: string
  sttLanguage: string
  ttsProvider: VoiceTtsProvider
  ttsBaseUrl: string
  ttsModel: string
  ttsVoice: string
  ttsRate: number
  browserVoiceName: string
  hasGeminiKey: boolean
  hasOpenAiKey: boolean
  hasGroqKey: boolean
  hasSttCustomKey: boolean
  hasTtsCustomKey: boolean
}

export interface VoiceConfigInput {
  sttProvider?: VoiceSttProvider
  sttBaseUrl?: string
  sttModel?: string
  sttLanguage?: string
  ttsProvider?: VoiceTtsProvider
  ttsBaseUrl?: string
  ttsModel?: string
  ttsVoice?: string
  ttsRate?: number
  browserVoiceName?: string
  groqApiKey?: string
  sttCustomApiKey?: string
  ttsCustomApiKey?: string
  clearGroqKey?: boolean
  clearSttCustomKey?: boolean
  clearTtsCustomKey?: boolean
}

export interface CompanionProfile {
  id: string
  name: string
  roleLabel: string
  systemPrompt: string
  language: 'auto' | 'en' | 'id'
  voiceName: string
  isDefault: boolean
  createdAt: number
  updatedAt: number
}

export interface CompanionProfileInput {
  id?: string
  name: string
  roleLabel?: string
  systemPrompt: string
  language?: 'auto' | 'en' | 'id'
  voiceName?: string
  isDefault?: boolean
}

export type CompanionMemoryCategory = 'user' | 'preference' | 'project' | 'fact'

export interface CompanionMemory {
  id: string
  profileId: string
  category: CompanionMemoryCategory
  content: string
  createdAt: number
  updatedAt: number
}

export interface VoiceTranscribeInput {
  audioBase64: string
  mimeType: string
  language?: string
}

export interface VoiceTranscribeResult {
  ok: boolean
  text: string
  providerLabel: string
  latencyMs: number
  error?: string
}

export interface VoiceSynthesizeInput {
  text: string
  voice?: string
  rate?: number
}

export interface VoiceSynthesizeResult {
  ok: boolean
  audioBase64?: string
  mimeType?: string
  error?: string
}

export * from './workbench'
