import { z } from 'zod'
import type {
  ArtifactType,
  QuickToolCategory,
  QuickToolManifest,
  WorkbenchCategory,
  WorkbenchManifest
} from './types/workbench'

const ID_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/
const STAMP_CODE_PATTERN = /^[A-Z]{2,4}-[A-Z0-9]{2,8}$/

export const WorkbenchCategorySchema = z.enum([
  'development',
  'database',
  'data',
  'diagrams',
  'infrastructure',
  'automation',
  'security',
  'documents',
  'ai',
  'learning'
])

export const WorkbenchPermissionSchema = z.enum([
  'filesystem:read',
  'filesystem:write',
  'network:outbound',
  'database:read',
  'database:write',
  'process:execute',
  'secrets:read',
  'artifacts:read',
  'artifacts:write',
  'ai:invoke',
  'mcp:connect'
])

export const ArtifactTypeSchema = z.enum([
  'database.schema',
  'database.query',
  'database.result',
  'database.migration',
  'api.openapi',
  'api.collection',
  'api.response',
  'api.test-report',
  'data.csv',
  'data.profile',
  'code.source',
  'code.diff',
  'code.dto',
  'diagram.dbml',
  'diagram.mermaid',
  'diagram.graphviz',
  'diagram.svg',
  'document.pdf',
  'security.report',
  'automation.workflow',
  'testing.report'
])

export const QuickToolCategorySchema = z.enum([
  'text',
  'conversion',
  'datetime',
  'identifiers',
  'web',
  'security',
  'math',
  'design'
])

export const WorkbenchManifestSchema = z.object({
  id: z.string().regex(ID_PATTERN, 'Workbench ID must match <namespace>.<slug>'),
  name: z.string().min(1),
  shortName: z.string().min(1),
  code: z.string().regex(STAMP_CODE_PATTERN, 'Workbench code must match e.g. WB-DIAG'),
  description: z.string().min(1),
  version: z.string().min(1),
  category: WorkbenchCategorySchema,
  icon: z.string().min(1),
  capabilities: z.array(z.string()).readonly(),
  permissions: z.array(WorkbenchPermissionSchema).readonly(),
  supportedFileTypes: z.array(z.string()).readonly().optional(),
  producedArtifacts: z.array(ArtifactTypeSchema).readonly().optional(),
  consumedArtifacts: z.array(ArtifactTypeSchema).readonly().optional(),
  defaultPanels: z
    .object({
      explorer: z.boolean().optional(),
      inspector: z.boolean().optional(),
      console: z.boolean().optional()
    })
    .optional()
})

export const QuickToolManifestSchema = z.object({
  id: z.string().regex(ID_PATTERN, 'QuickTool ID must match <namespace>.<slug>'),
  name: z.string().min(1),
  code: z.string().regex(STAMP_CODE_PATTERN, 'QuickTool code must match e.g. QT-JSON'),
  description: z.string().min(1),
  category: QuickToolCategorySchema,
  keywords: z.array(z.string()).readonly(),
  inputContentTypes: z.array(z.string()).readonly(),
  outputContentTypes: z.array(z.string()).readonly(),
  producesArtifactType: ArtifactTypeSchema.optional()
})

export interface WorkbenchRegistry {
  registerWorkbench(manifest: WorkbenchManifest): { ok: true } | { ok: false; error: string }
  registerQuickTool(manifest: QuickToolManifest): { ok: true } | { ok: false; error: string }
  getWorkbench(id: string): WorkbenchManifest | undefined
  listWorkbenches(filter?: {
    category?: WorkbenchCategory
    consumesArtifact?: ArtifactType
  }): WorkbenchManifest[]
  getQuickTool(id: string): QuickToolManifest | undefined
  listQuickTools(filter?: { category?: QuickToolCategory }): QuickToolManifest[]
}

export function createWorkbenchRegistry(): WorkbenchRegistry {
  const workbenches = new Map<string, WorkbenchManifest>()
  const quickTools = new Map<string, QuickToolManifest>()

  return {
    registerWorkbench(manifest: WorkbenchManifest) {
      const parsed = WorkbenchManifestSchema.safeParse(manifest)
      if (!parsed.success) {
        return {
          ok: false as const,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        }
      }
      if (workbenches.has(parsed.data.id)) {
        return {
          ok: false as const,
          error: `Duplicate workbench ID: ${parsed.data.id}`
        }
      }
      workbenches.set(parsed.data.id, manifest)
      return { ok: true as const }
    },

    registerQuickTool(manifest: QuickToolManifest) {
      const parsed = QuickToolManifestSchema.safeParse(manifest)
      if (!parsed.success) {
        return {
          ok: false as const,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        }
      }
      if (quickTools.has(parsed.data.id)) {
        return {
          ok: false as const,
          error: `Duplicate quick tool ID: ${parsed.data.id}`
        }
      }
      quickTools.set(parsed.data.id, manifest)
      return { ok: true as const }
    },

    getWorkbench(id: string) {
      return workbenches.get(id)
    },

    listWorkbenches(filter) {
      let items = Array.from(workbenches.values())
      if (filter?.category) {
        items = items.filter((w) => w.category === filter.category)
      }
      if (filter?.consumesArtifact) {
        const target = filter.consumesArtifact
        items = items.filter((w) => w.consumedArtifacts?.includes(target) ?? false)
      }
      return items
    },

    getQuickTool(id: string) {
      return quickTools.get(id)
    },

    listQuickTools(filter) {
      let items = Array.from(quickTools.values())
      if (filter?.category) {
        items = items.filter((t) => t.category === filter.category)
      }
      return items
    }
  }
}
