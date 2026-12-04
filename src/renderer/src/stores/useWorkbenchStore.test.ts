import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkbenchStore } from './useWorkbenchStore'

const memoryStorage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => memoryStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memoryStorage.set(k, v)
    },
    removeItem: (k: string) => {
      memoryStorage.delete(k)
    },
    clear: () => {
      memoryStorage.clear()
    }
  }
})

describe('useWorkbenchStore', () => {
  beforeEach(() => {
    memoryStorage.clear()
    useWorkbenchStore.setState({
      sidebarSegment: 'notes',
      pinnedToolIds: [],
      recentToolIds: [],
      drawerToolState: { isOpen: false, toolId: null, initialInput: '' },
      projects: [],
      recentArtifacts: []
    })
  })

  it('tracks pinned tools and caps recentToolIds at 8 unique entries', () => {
    const store = useWorkbenchStore.getState()
    store.togglePinTool('qt.json-format')
    expect(useWorkbenchStore.getState().pinnedToolIds).toEqual(['qt.json-format'])
    store.togglePinTool('qt.json-format')
    expect(useWorkbenchStore.getState().pinnedToolIds).toEqual([])

    for (let i = 1; i <= 10; i++) {
      useWorkbenchStore.getState().recordRecentTool(`qt.tool-${i}`)
    }
    const recent = useWorkbenchStore.getState().recentToolIds
    expect(recent).toHaveLength(8)
    expect(recent[0]).toBe('qt.tool-10')
    expect(recent[7]).toBe('qt.tool-3')
  })

  it('opens and closes Quick-Tool Drawer state and switches sidebar segment', () => {
    const store = useWorkbenchStore.getState()
    store.setSidebarSegment('workbenches')
    expect(useWorkbenchStore.getState().sidebarSegment).toBe('workbenches')

    store.openToolDrawer('qt.json-format', '{"a":1}')
    expect(useWorkbenchStore.getState().drawerToolState).toEqual({
      isOpen: true,
      toolId: 'qt.json-format',
      initialInput: '{"a":1}'
    })

    store.closeToolDrawer()
    expect(useWorkbenchStore.getState().drawerToolState.isOpen).toBe(false)
  })
})
