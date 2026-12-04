import type { WorkbenchArtifact } from './types/workbench'

export type AiProviderLocality = 'local-endpoint' | 'remote-provider' | 'cli-bridge'

const PEM_BLOCK_PATTERN =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g
const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-ant-[A-Za-z0-9_-]{10,}\b/g,
  /\bsk-or-v1-[A-Za-z0-9_-]{10,}\b/g,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bgsk_[A-Za-z0-9_-]{12,}\b/g,
  /\bxai-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi
]

export function classifyProviderLocality(
  providerKind: string,
  providerBaseUrl?: string
): AiProviderLocality {
  const kind = providerKind.trim().toLowerCase()
  if (kind === 'cli-bridge' || kind === 'cli') return 'cli-bridge'
  if (kind === 'ollama' && !providerBaseUrl) return 'local-endpoint'
  if (providerBaseUrl) {
    try {
      const parsed = new URL(providerBaseUrl)
      const host = parsed.hostname.toLowerCase()
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return 'local-endpoint'
      }
    } catch {
      // Malformed URL falls through to remote-provider
    }
  }
  return 'remote-provider'
}

export function prepareWorkbenchAiContext(input: {
  workbenchId: string
  projectName?: string
  selectedCode?: string
  activeArtifact?: Pick<WorkbenchArtifact, 'name' | 'type' | 'plainText'>
  errorOutput?: string
  providerBaseUrl?: string
  providerKind: string
}): {
  redactedPayload: string
  locality: AiProviderLocality
  hadRedactions: boolean
} {
  const sections: string[] = [`Workbench: ${input.workbenchId}`]
  if (input.projectName) sections.push(`Project: ${input.projectName}`)
  if (input.activeArtifact) {
    sections.push(
      `Artifact: ${input.activeArtifact.name} (${input.activeArtifact.type})\n${input.activeArtifact.plainText.slice(0, 2000)}`
    )
  }
  if (input.selectedCode) {
    sections.push(`Selection:\n${input.selectedCode.slice(0, 6000)}`)
  }
  if (input.errorOutput) {
    sections.push(`Error Output:\n${input.errorOutput.slice(0, 2000)}`)
  }

  let payload = sections.join('\n\n')
  let hadRedactions = false

  if (PEM_BLOCK_PATTERN.test(payload)) {
    hadRedactions = true
    payload = payload.replace(PEM_BLOCK_PATTERN, '[REDACTED_PEM_KEY]')
  }
  PEM_BLOCK_PATTERN.lastIndex = 0

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(payload)) {
      hadRedactions = true
      pattern.lastIndex = 0
      payload = payload.replace(pattern, (match) =>
        match.toLowerCase().startsWith('bearer ') ? 'Bearer [REDACTED]' : '[REDACTED]'
      )
    }
    pattern.lastIndex = 0
  }

  return {
    redactedPayload: payload,
    locality: classifyProviderLocality(input.providerKind, input.providerBaseUrl),
    hadRedactions
  }
}
