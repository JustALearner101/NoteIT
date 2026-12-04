import { create } from 'zustand'
import { createWorkbenchRegistry } from '@shared/workbench-registry'
import { registerBuiltinQuickTools } from '@shared/quick-tools'
import { DIAGRAM_WORKBENCH_MANIFEST } from '@renderer/workbenches/diagrams/diagram-workbench.manifest'
import { CODE_WORKBENCH_MANIFEST } from '@renderer/workbenches/code/code-workbench.manifest'
import { DATABASE_WORKBENCH_MANIFEST } from '@renderer/workbenches/database/database-workbench.manifest'
import { MIGRATION_STUDIO_MANIFEST } from '@renderer/workbenches/migration/migration-studio.manifest'
import { API_WORKBENCH_MANIFEST } from '@renderer/workbenches/api/api-workbench.manifest'
import type {
  QuickToolManifest,
  WorkbenchArtifact,
  WorkbenchManifest,
  WorkbenchProject
} from '@shared/types/workbench'

export type SidebarSegment = 'notes' | 'workbenches' | 'tools'

const PINNED_TOOLS_KEY = 'noteit:v3:pinned-tools'
const RECENT_TOOLS_KEY = 'noteit:v3:recent-tools'
const MAX_RECENT_TOOLS = 8

function readStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeStringArray(key: string, items: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items))
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export const defaultWorkbenchRegistry = createWorkbenchRegistry()
defaultWorkbenchRegistry.registerWorkbench(DIAGRAM_WORKBENCH_MANIFEST)
defaultWorkbenchRegistry.registerWorkbench(CODE_WORKBENCH_MANIFEST)
defaultWorkbenchRegistry.registerWorkbench(DATABASE_WORKBENCH_MANIFEST)
defaultWorkbenchRegistry.registerWorkbench(MIGRATION_STUDIO_MANIFEST)
defaultWorkbenchRegistry.registerWorkbench(API_WORKBENCH_MANIFEST)
registerBuiltinQuickTools(defaultWorkbenchRegistry)

interface WorkbenchStoreState {
  sidebarSegment: SidebarSegment
  workbenches: WorkbenchManifest[]
  quickTools: QuickToolManifest[]
  pinnedToolIds: string[]
  recentToolIds: string[]
  drawerToolState: {
    isOpen: boolean
    toolId: string | null
    initialInput: string
  }
  projects: WorkbenchProject[]
  recentArtifacts: WorkbenchArtifact[]
  activeProjectByWorkbench: Record<string, string | null>

  setSidebarSegment: (segment: SidebarSegment) => void
  registerWorkbenchManifest: (manifest: WorkbenchManifest) => void
  registerQuickToolManifest: (manifest: QuickToolManifest) => void
  togglePinTool: (toolId: string) => void
  recordRecentTool: (toolId: string) => void
  openToolDrawer: (toolId: string, initialInput?: string) => void
  closeToolDrawer: () => void
  setActiveProjectForWorkbench: (workbenchId: string, projectId: string | null) => void
  refreshWorkbenchData: (workbenchId?: string) => Promise<void>
  createProject: (input: {
    name: string
    workbenchId: string
    description?: string
  }) => Promise<WorkbenchProject>
}

export const useWorkbenchStore = create<WorkbenchStoreState>((set, get) => ({
  sidebarSegment: 'notes',
  workbenches: defaultWorkbenchRegistry.listWorkbenches(),
  quickTools: defaultWorkbenchRegistry.listQuickTools(),
  pinnedToolIds: readStringArray(PINNED_TOOLS_KEY),
  recentToolIds: readStringArray(RECENT_TOOLS_KEY),
  drawerToolState: {
    isOpen: false,
    toolId: null,
    initialInput: ''
  },
  projects: [],
  recentArtifacts: [],
  activeProjectByWorkbench: {},

  setSidebarSegment: (segment) => set({ sidebarSegment: segment }),

  registerWorkbenchManifest: (manifest) => {
    const res = defaultWorkbenchRegistry.registerWorkbench(manifest)
    if (res.ok) {
      set({ workbenches: defaultWorkbenchRegistry.listWorkbenches() })
    }
  },

  registerQuickToolManifest: (manifest) => {
    const res = defaultWorkbenchRegistry.registerQuickTool(manifest)
    if (res.ok) {
      set({ quickTools: defaultWorkbenchRegistry.listQuickTools() })
    }
  },

  togglePinTool: (toolId) =>
    set((state) => {
      const exists = state.pinnedToolIds.includes(toolId)
      const next = exists
        ? state.pinnedToolIds.filter((id) => id !== toolId)
        : [...state.pinnedToolIds, toolId]
      writeStringArray(PINNED_TOOLS_KEY, next)
      return { pinnedToolIds: next }
    }),

  recordRecentTool: (toolId) =>
    set((state) => {
      const next = [toolId, ...state.recentToolIds.filter((id) => id !== toolId)].slice(
        0,
        MAX_RECENT_TOOLS
      )
      writeStringArray(RECENT_TOOLS_KEY, next)
      return { recentToolIds: next }
    }),

  openToolDrawer: (toolId, initialInput = '') => {
    get().recordRecentTool(toolId)
    set({
      drawerToolState: {
        isOpen: true,
        toolId,
        initialInput
      }
    })
  },

  closeToolDrawer: () =>
    set((state) => ({
      drawerToolState: {
        ...state.drawerToolState,
        isOpen: false
      }
    })),

  setActiveProjectForWorkbench: (workbenchId, projectId) =>
    set((state) => ({
      activeProjectByWorkbench: {
        ...state.activeProjectByWorkbench,
        [workbenchId]: projectId
      }
    })),

  refreshWorkbenchData: async (workbenchId) => {
    if (!window.noteitAPI?.workbench) return
    try {
      const [projects, recentArtifacts] = await Promise.all([
        window.noteitAPI.workbench.listProjects(workbenchId),
        window.noteitAPI.workbench.listArtifacts({ workbenchId, limit: 30 })
      ])
      set({ projects, recentArtifacts })
    } catch (err) {
      console.error('Failed to refresh workbench data:', err)
    }
  },

  createProject: async (input) => {
    const created = await window.noteitAPI.workbench.upsertProject({
      name: input.name,
      workbenchId: input.workbenchId,
      description: input.description ?? '',
      isTrusted: true
    })
    set((state) => ({
      projects: [created, ...state.projects.filter((p) => p.id !== created.id)],
      activeProjectByWorkbench: {
        ...state.activeProjectByWorkbench,
        [input.workbenchId]: created.id
      }
    }))
    return created
  }
}))
