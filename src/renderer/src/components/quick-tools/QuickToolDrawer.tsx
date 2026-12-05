import React, { useEffect } from 'react'
import { X } from 'lucide-react'
import { useWorkbenchStore } from '@renderer/stores/useWorkbenchStore'
import { useWorkspaceStore } from '@renderer/stores/useWorkspaceStore'
import { QuickToolSurface } from './QuickToolSurface'

export const QuickToolDrawer: React.FC = () => {
  const drawerToolState = useWorkbenchStore((s) => s.drawerToolState)
  const quickTools = useWorkbenchStore((s) => s.quickTools)
  const closeToolDrawer = useWorkbenchStore((s) => s.closeToolDrawer)
  const activateTabUri = useWorkspaceStore((s) => s.activateTabUri)

  const { isOpen, toolId, initialInput } = drawerToolState
  const toolManifest = quickTools.find((t) => t.id === toolId)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeToolDrawer()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, closeToolDrawer])

  if (!isOpen || !toolId) return null

  const handleOpenInTab = () => {
    const instanceId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}`
    activateTabUri(`tool:${toolId}:${instanceId}`)
    closeToolDrawer()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeToolDrawer()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={toolManifest?.name ?? 'Quick Tool'}
        data-testid="quick-tool-drawer"
        className="w-full max-w-[680px] h-full bg-canvas-primary border-l border-border-subtle shadow-2xl flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-2 border-b border-border-subtle bg-surface-elevated">
          <span className="text-[11.5px] font-medium uppercase tracking-wider text-ink-secondary">
            Quick Tool Drawer
          </span>
          <button
            type="button"
            onClick={closeToolDrawer}
            aria-label="Close quick tool drawer"
            className="p-1 rounded-[5px] text-ink-secondary hover:text-ink-primary hover:bg-canvas-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0">
          <QuickToolSurface
            toolId={toolId}
            initialInput={initialInput}
            compact
            onOpenInTab={handleOpenInTab}
          />
        </div>
      </div>
    </div>
  )
}
