import type { QuickToolManifest } from '@shared/types/workbench'

export const AUTO_RUN_MAX_BYTES = 256 * 1024

export type QuickToolOptionField =
  | {
      key: string
      label: string
      type: 'select'
      defaultValue: string
      options: readonly { value: string; label: string }[]
    }
  | {
      key: string
      label: string
      type: 'boolean'
      defaultValue: boolean
    }
  | {
      key: string
      label: string
      type: 'number'
      defaultValue: number
      min?: number
      max?: number
    }
  | {
      key: string
      label: string
      type: 'text'
      defaultValue: string
      placeholder?: string
      secret?: boolean
    }
  | {
      key: string
      label: string
      type: 'textarea'
      defaultValue: string
      placeholder?: string
    }

export interface QuickToolRunResult {
  ok: boolean
  outputText: string
  outputContentType: string
  structuredMeta?: Record<string, unknown>
  warnings?: string[]
  error?: { message: string; line?: number; column?: number }
}

export interface QuickToolDefinition {
  manifest: QuickToolManifest
  options: readonly QuickToolOptionField[]
  sampleInput: string
  run: (
    input: string,
    options: Record<string, unknown>
  ) => Promise<QuickToolRunResult> | QuickToolRunResult
}

export function getDefaultToolOptions(
  options: readonly QuickToolOptionField[]
): Record<string, unknown> {
  const defaults: Record<string, unknown> = {}
  for (const field of options) {
    defaults[field.key] = field.defaultValue
  }
  return defaults
}

export function getCompatiblePipeTargets(
  source: QuickToolManifest,
  all: readonly QuickToolManifest[],
  actualOutputType?: string
): QuickToolManifest[] {
  const sourceOut = new Set(
    actualOutputType ? [actualOutputType, ...source.outputContentTypes] : source.outputContentTypes
  )
  const candidates = all.filter((target) => target.id !== source.id)

  const exact: QuickToolManifest[] = []
  const textFallback: QuickToolManifest[] = []
  const rest: QuickToolManifest[] = []

  for (const target of candidates) {
    const hasExactMatch = target.inputContentTypes.some(
      (ct) => ct !== 'text/plain' && sourceOut.has(ct)
    )
    if (hasExactMatch) {
      exact.push(target)
    } else if (target.inputContentTypes.includes('text/plain')) {
      textFallback.push(target)
    } else {
      rest.push(target)
    }
  }

  return [...exact, ...textFallback, ...rest]
}
