import type { WorkbenchRegistry } from '@shared/workbench-registry'
import {
  csvJsonTool,
  jsonFormatTool,
  sqlFormatTool,
  textDiffTool,
  xmlJsonTool,
  yamlJsonTool
} from './data-format.tools'
import {
  base64Tool,
  htmlEntitiesTool,
  numberBaseTool,
  textTransformTool,
  urlCodecTool
} from './encoding-web.tools'
import {
  colorQrTool,
  cronParserTool,
  hashHmacTool,
  idGeneratorTool,
  jwtInspectTool,
  regexQuickTool,
  timestampTool
} from './crypto-id-time.tools'
import type { QuickToolDefinition } from './types'

export * from './types'
export * from './data-format.tools'
export * from './encoding-web.tools'
export * from './crypto-id-time.tools'

export const QUICK_TOOL_DEFINITIONS: readonly QuickToolDefinition[] = [
  jsonFormatTool,
  yamlJsonTool,
  xmlJsonTool,
  csvJsonTool,
  sqlFormatTool,
  textDiffTool,
  base64Tool,
  urlCodecTool,
  htmlEntitiesTool,
  numberBaseTool,
  textTransformTool,
  jwtInspectTool,
  hashHmacTool,
  idGeneratorTool,
  timestampTool,
  cronParserTool,
  regexQuickTool,
  colorQrTool
]

const TOOL_MAP = new Map<string, QuickToolDefinition>(
  QUICK_TOOL_DEFINITIONS.map((tool) => [tool.manifest.id, tool])
)

export function getQuickToolDefinition(id: string): QuickToolDefinition | undefined {
  return TOOL_MAP.get(id)
}

export function registerBuiltinQuickTools(
  registry: Pick<WorkbenchRegistry, 'getQuickTool' | 'registerQuickTool'>
): void {
  for (const tool of QUICK_TOOL_DEFINITIONS) {
    if (!registry.getQuickTool(tool.manifest.id)) {
      registry.registerQuickTool(tool.manifest)
    }
  }
}
