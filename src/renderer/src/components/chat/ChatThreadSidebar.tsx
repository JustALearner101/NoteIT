import React from 'react'
import { Clock, MessageSquarePlus, Trash2 } from 'lucide-react'
import { Button, cn } from '@renderer/components/ui'
import type { Page } from '@shared/types/domain'
import type { ChatSession } from './chat-types'

export interface ChatThreadSidebarProps {
  sessions: ChatSession[]
  activeSessionId: string
  activePage?: Page
  onNewSession: () => void
  onSelectSession: (sessionId: string) => void
  onDeleteSession: (sessionId: string) => void
  onToggleMentionPage: (pageId: string) => void
}

export const ChatThreadSidebar: React.FC<ChatThreadSidebarProps> = React.memo(
  ({
    sessions,
    activeSessionId,
    activePage,
    onNewSession,
    onSelectSession,
    onDeleteSession,
    onToggleMentionPage
  }) => {
    return (
      <div className="h-[34px] px-3.5 bg-surface-chrome/60 border-b border-border-hairline flex items-center justify-between shrink-0 select-none gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
          <button
            type="button"
            onClick={onNewSession}
            className="h-6 px-2 rounded-[6px] bg-surface-elevated hover:bg-surface-hover border border-border-hairline text-[11.5px] text-ink-primary flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <MessageSquarePlus size={12} className="text-ink-muted" aria-hidden="true" />
            <span>New chat</span>
          </button>

          <div className="h-3.5 w-[1px] bg-border-hairline mx-0.5 shrink-0" aria-hidden="true" />

          <div role="tablist" aria-label="Chat sessions" className="contents">
            {sessions.map((sess, idx) => {
              const active = sess.id === activeSessionId
              const hasDelete = sessions.length > 1
              return (
                <button
                  key={sess.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  style={{ order: idx * 2 }}
                  onClick={() => onSelectSession(sess.id)}
                  className={cn(
                    'h-6 pl-2 border-y border-l text-[11.5px] flex items-center gap-1.5 transition-colors shrink-0',
                    hasDelete ? 'pr-1.5 rounded-l-[6px]' : 'pr-2 rounded-[6px] border-r mr-1',
                    active
                      ? 'bg-surface-elevated border-border-hairline text-ink-primary font-medium'
                      : 'border-transparent text-ink-secondary hover:bg-surface-hover/60 hover:text-ink-primary'
                  )}
                >
                  <Clock size={10.5} className="text-ink-muted shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-[140px]">{sess.title}</span>
                </button>
              )
            })}
          </div>
          {sessions.length > 1 &&
            sessions.map((sess, idx) => {
              const active = sess.id === activeSessionId
              return (
                <button
                  key={`${sess.id}-del`}
                  type="button"
                  style={{ order: idx * 2 + 1 }}
                  aria-label={`Delete chat session ${sess.title}`}
                  title={`Delete ${sess.title}`}
                  onClick={() => onDeleteSession(sess.id)}
                  className={cn(
                    'h-6 pr-1.5 pl-0.5 mr-1 rounded-r-[6px] border-y border-r flex items-center justify-center text-ink-muted hover:text-accent-rose transition-colors shrink-0',
                    active
                      ? 'bg-surface-elevated border-border-hairline'
                      : 'border-transparent hover:bg-surface-hover/60'
                  )}
                >
                  <Trash2 size={10.5} aria-hidden="true" />
                </button>
              )
            })}
        </div>

        {activePage && (
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onToggleMentionPage(activePage.id)}
              className="font-mono text-[10.5px] h-6"
            >
              + @{activePage.code}
            </Button>
          </div>
        )}
      </div>
    )
  }
)
ChatThreadSidebar.displayName = 'ChatThreadSidebar'
