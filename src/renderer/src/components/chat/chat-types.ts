import type { AIApprovalProposal } from '@shared/ipc-channels'
import type {
  AIAttachment,
  AIMessageTelemetry,
  AIUiArtifact,
  AIUiMode,
  WebSourceCitation
} from '@shared/types/domain'

export interface ToolCallBadge {
  toolName: string
  argsSummary: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoningText?: string
  uiArtifact?: AIUiArtifact | null
  attachments?: AIAttachment[]
  telemetry?: AIMessageTelemetry
  isStreaming?: boolean
  isAborted?: boolean
  securityNotice?: string
  providerLabel?: string
  toolCalls?: ToolCallBadge[]
  proposals?: AIApprovalProposal[]
  sources?: WebSourceCitation[]
  mentionedPages?: { id: string; code: string; title: string }[]
  browserContext?: { url: string; title: string } | null
  blockContext?: { pageCode: string; blockType: string; preview: string } | null
  createdAt: number
}

export interface ChatSession {
  id: string
  title: string
  mode: string
  uiMode?: AIUiMode
  messages: ChatMessage[]
  messagesLoaded?: boolean
  isLoadingMessages?: boolean
  updatedAt: number
}

export const UI_MODES: Array<{ id: AIUiMode; label: string }> = [
  { id: 'auto', label: 'Auto GenUI' },
  { id: 'intelligent-ui', label: 'Interactive UI' },
  { id: 'markdown', label: 'Markdown' }
]

export const CHAT_MODES = [
  'Free chat',
  'Spec Architect',
  'DBML Schema Co-Pilot',
  'Mermaid & DOT Diagrammer'
]

export const MODEL_OPTIONS = [
  'Auto (configured provider)',
  'Gemini 2.5 Flash',
  'Claude Sonnet',
  'Ollama Local'
]

export const APPROVAL_MODES = [
  { id: 'ask', label: 'Ask for approval' },
  { id: 'auto-edit', label: 'Auto-insert to page' },
  { id: 'plan-only', label: 'Plan & discuss only' }
] as const

export const STARTER_PROMPTS = [
  {
    label: 'Review active specification',
    prompt:
      'Review the active page for architectural gaps, edge cases, and propose concrete specification blocks.'
  },
  {
    label: 'Generate DBML schema',
    prompt:
      'Design a normalized DBML schema with foreign keys and indexes for the active specification.'
  },
  {
    label: 'Draft Mermaid sequence flow',
    prompt:
      'Create a clean Mermaid sequence diagram mapping the request lifecycle and failure paths.'
  },
  {
    label: 'Break down implementation tasks',
    prompt:
      'Convert this specification into ordered engineering milestones with acceptance checks.'
  }
]
