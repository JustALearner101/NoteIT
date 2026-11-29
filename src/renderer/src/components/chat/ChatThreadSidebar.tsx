import React from 'react'
import { MessageSquarePlus, Trash2 } from 'lucide-react'
import { cn } from '@renderer/components/ui'
import type { ChatSession } from './chat-types'

export interface ChatThreadSidebarProps {
  sessions: ChatSession[]
  activeSessionId: string
  onNewSession: () => void
  onSelectSession: (sessionId: string) => void
  onDeleteSession: (sessionId: string) => void
}

function formatThreadTime(updatedAt: number): string {
  const diffMins = Math.max(0, Math.floor((Date.now() - updatedAt) / 60000))
  if (diffMins < 1) return 'now'
  if (diffMins < 60) return `${diffMins}m`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h`
  return `${Math.floor(diffHours / 24)}d`
}

export const ChatThreadSidebar: React.FC<ChatThreadSidebarProps> = React.memo(
  ({ sessions, activeSessionId, onNewSession, onSelectSession, onDeleteSession }) => {
    const canDelete = sessions.length > 1

    return (
      <aside
        aria-label="Chat history"
        className="w-[228px] shrink-0 bg-surface-chrome/70 border-r border-border-hairline flex flex-col h-full select-none"
      >
        <div className="p-2.5 border-b border-border-hairline shrink-0">
          <button
            type="button"
            onClick={onNewSession}
            className="w-full h-8 px-2.5 rounded-[7px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-xs font-medium text-ink-primary flex items-center gap-2 transition-colors"
          >
            <MessageSquarePlus size={13.5} className="text-ink-muted shrink-0" aria-hidden="true" />
            <span>New chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          <div className="px-2 py-1 text-[10.5px] font-medium text-ink-muted">Threads</div>
          <ul aria-label="Chat threads" className="space-y-0.5">
            {sessions.map((sess) => {
              const active = sess.id === activeSessionId
              return (
                <li
                  key={sess.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-[7px] pr-1 transition-colors',
                    active
                      ? 'bg-surface-hover text-ink-primary'
                      : 'text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                  )}
                >
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelectSession(sess.id)}
                    className={cn(
                      'flex-1 min-w-0 text-left px-2 py-1.5 text-[12px] flex items-center justify-between gap-2 rounded-[7px]',
                      active ? 'font-medium' : 'font-normal'
                    )}
                  >
                    <span className="truncate">{sess.title}</span>
                    <span className="font-mono text-[10px] text-ink-muted tabular-nums shrink-0 group-hover:hidden">
                      {formatThreadTime(sess.updatedAt)}
                    </span>
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`Delete chat thread ${sess.title}`}
                      title={`Delete ${sess.title}`}
                      onClick={() => onDeleteSession(sess.id)}
                      className="hidden group-hover:flex group-focus-within:flex focus-visible:flex w-6 h-6 rounded-[5px] items-center justify-center text-ink-muted hover:text-accent-rose hover:bg-surface-elevated shrink-0 transition-colors"
                    >
                      <Trash2 size={11.5} aria-hidden="true" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </aside>
    )
  }
)
ChatThreadSidebar.displayName = 'ChatThreadSidebar'
