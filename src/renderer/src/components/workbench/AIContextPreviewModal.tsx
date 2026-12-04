import React from 'react'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui'
import type { AiProviderLocality } from '@shared/workbench-ai-context'

interface AIContextPreviewModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  redactedPayload: string
  locality: AiProviderLocality
  hadRedactions: boolean
  onConfirmSend: (payload: string) => void
}

const LOCALITY_LABEL: Record<AiProviderLocality, string> = {
  'local-endpoint': 'Local Model (loopback)',
  'cli-bridge': 'Local CLI Bridge',
  'remote-provider': 'Remote AI Provider'
}

export const AIContextPreviewModal: React.FC<AIContextPreviewModalProps> = ({
  open,
  onOpenChange,
  redactedPayload,
  locality,
  hadRedactions,
  onConfirmSend
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" aria-label="Review AI Context Payload">
        <DialogHeader>
          <DialogTitle>Review AI Context Before Sending</DialogTitle>
          <DialogDescription>
            Inspect the exact scrubbed context sent to your active assistant. No data leaves your
            machine until you confirm.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 my-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={locality === 'remote-provider' ? 'amber' : 'teal'}
              className="inline-flex items-center gap-1"
            >
              {locality === 'remote-provider' ? (
                <ShieldAlert size={11} aria-hidden="true" />
              ) : (
                <ShieldCheck size={11} aria-hidden="true" />
              )}
              <span>{LOCALITY_LABEL[locality]}</span>
            </Badge>
            {hadRedactions && (
              <Badge tone="cobalt">Secrets &amp; private keys scrubbed</Badge>
            )}
          </div>

          <pre className="max-h-[280px] overflow-auto overscroll-contain rounded-[8px] border border-border-hairline bg-surface-elevated p-3 font-mono text-[11.5px] text-ink-primary whitespace-pre-wrap break-words">
            {redactedPayload}
          </pre>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onConfirmSend(redactedPayload)
              onOpenChange(false)
            }}
          >
            Send to AI Assistant
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
