import React from 'react'
import { Renderer } from '@openuidev/react-lang'
import { noteitOpenUiLibrary } from './noteit-openui-library'

export interface OpenUiArtifactRendererProps {
  source: string
  isStreaming?: boolean
  onFollowUp?: (prompt: string) => void
}

/**
 * Lazy-loaded boundary owning `@openuidev/react-lang` + `noteitOpenUiLibrary` so
 * opening AI Studio Chat does not parse or retain the OpenUI runtime until an
 * actual OpenUI artifact card is rendered.
 */
export const OpenUiArtifactRenderer: React.FC<OpenUiArtifactRendererProps> = ({
  source,
  isStreaming = false,
  onFollowUp
}) => {
  return (
    <Renderer
      response={source}
      library={noteitOpenUiLibrary}
      isStreaming={isStreaming}
      onAction={(event: unknown) => {
        const typed = event as { type?: string; humanFriendlyMessage?: unknown } | null
        if (typed?.type === 'continue_conversation' && typed.humanFriendlyMessage) {
          onFollowUp?.(String(typed.humanFriendlyMessage))
        }
      }}
    />
  )
}
