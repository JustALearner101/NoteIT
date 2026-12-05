import React, { useMemo, useState } from 'react'
import { AlertTriangle, Check, Plus, Sparkles, X } from 'lucide-react'
import { previewRuleImpact, validateCustomConversionRule } from '@shared/migration-studio/rule-engine'
import type {
  CompatibilityFinding,
  MigrationConversionRule,
  SourceInventoryObject
} from '@shared/migration-studio/types'

export interface CompatibilityAndRulesPaneProps {
  findings: CompatibilityFinding[]
  acknowledgedWarningIds: ReadonlySet<string>
  onAcknowledgeWarning: (warningId: string, acknowledged: boolean) => Promise<void>
  rules: MigrationConversionRule[]
  inventory: SourceInventoryObject[]
  onSaveCustomRule: (rule: MigrationConversionRule) => Promise<void>
}

export const CompatibilityAndRulesPane: React.FC<CompatibilityAndRulesPaneProps> = ({
  findings,
  acknowledgedWarningIds,
  onAcknowledgeWarning,
  rules,
  inventory,
  onSaveCustomRule
}) => {
  const [ruleName, setRuleName] = useState('')
  const [rulePattern, setRulePattern] = useState('')
  const [ruleReplacement, setRuleReplacement] = useState('')
  const [ruleError, setRuleError] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)

  const candidateRuleValidation = useMemo(() => {
    if (!ruleName.trim() && !rulePattern.trim()) return null
    return validateCustomConversionRule({
      name: ruleName.trim() || 'Preview Rule',
      pattern: rulePattern,
      flags: 'gi',
      replacement: ruleReplacement
    })
  }, [ruleName, rulePattern, ruleReplacement])

  const previewSummary = useMemo(() => {
    if (!candidateRuleValidation || !candidateRuleValidation.ok) return null
    return previewRuleImpact(candidateRuleValidation.rule, inventory)
  }, [candidateRuleValidation, inventory])

  const handleSaveRule = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const res = validateCustomConversionRule({
      name: ruleName,
      pattern: rulePattern,
      flags: 'gi',
      replacement: ruleReplacement
    })
    if (!res.ok) {
      setRuleError(res.error)
      return
    }
    setRuleError(null)
    await onSaveCustomRule(res.rule)
    setRuleName('')
    setRulePattern('')
    setRuleReplacement('')
    setPreviewOpen(false)
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Compatibility findings and custom rules"
      className="h-full overflow-y-auto p-3 space-y-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      {/* Compatibility Findings */}
      <div className="space-y-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
          Compatibility Findings ({findings.length})
        </div>
        {findings.length === 0 ? (
          <div className="text-[12px] text-ink-secondary">No compatibility warnings detected.</div>
        ) : (
          <div className="space-y-1.5">
            {findings.map((f, idx) => {
              const wId = `${f.objectId}:${f.ruleId}:${f.line}`
              const ack = acknowledgedWarningIds.has(wId)
              return (
                <div
                  key={`${wId}-${idx}`}
                  className="p-2.5 rounded-[5px] border border-border-subtle bg-surface-elevated space-y-1 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono font-medium text-ink-primary">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      {f.ruleId} (line {f.line})
                    </span>
                    {f.recommendedStatus === 'needs_semantic_review' && (
                      <button
                        type="button"
                        onClick={() => void onAcknowledgeWarning(wId, !ack)}
                        className={`inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border text-[11px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--focus-ring)] ${
                          ack
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-border-hairline text-ink-primary hover:bg-surface-hover'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                        {ack ? 'Reviewed' : 'Acknowledge Semantic Review'}
                      </button>
                    )}
                  </div>
                  <div className="text-ink-secondary">{f.message}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Custom Rule Builder */}
      <form onSubmit={(e) => void handleSaveRule(e)} className="space-y-2 pt-2 border-t border-border-subtle">
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
          Add Custom Conversion Rule ({rules.length} active)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input
            type="text"
            aria-label="Custom rule name"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="Rule name (e.g. DBMS_RANDOM)"
            className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary"
          />
          <input
            type="text"
            aria-label="Custom rule regex pattern"
            value={rulePattern}
            onChange={(e) => setRulePattern(e.target.value)}
            placeholder="Regex pattern"
            className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
          />
          <input
            type="text"
            aria-label="Custom rule replacement"
            value={ruleReplacement}
            onChange={(e) => setRuleReplacement(e.target.value)}
            placeholder="Replacement SQL"
            className="h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary"
          />
        </div>
        {ruleError && <div className="text-[11.5px] text-red-500">{ruleError}</div>}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!rulePattern}
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] border border-border-hairline text-[11.5px] text-ink-primary hover:bg-surface-hover disabled:opacity-40"
          >
            <Sparkles className="w-3 h-3 text-ink-secondary" />
            Preview Rule Impact
          </button>
          <button
            type="submit"
            disabled={!ruleName.trim() || !rulePattern}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[11.5px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            <Plus className="w-3 h-3" />
            Save Rule
          </button>
        </div>
      </form>

      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPreviewOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Rule Impact Preview"
            className="w-full max-w-lg rounded-[8px] border border-border-hairline bg-surface-elevated shadow-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-ink-primary">Rule Impact Preview</h3>
              <button
                type="button"
                aria-label="Close rule preview"
                onClick={() => setPreviewOpen(false)}
                className="p-1 text-ink-secondary hover:text-ink-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewSummary ? (
              <div className="space-y-2 text-[12px]">
                <div className="text-ink-secondary">
                  Matched {previewSummary.matchedObjects} objects ({previewSummary.totalReplacements} replacements)
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1.5">
                  {previewSummary.sampleDiffs.map((d, i) => (
                    <div key={i} className="p-2 rounded border border-border-subtle bg-surface-recessed font-mono text-[11px]">
                      <div className="text-ink-secondary">{d.objectName}</div>
                      <div className="text-red-500">- {d.beforeLine}</div>
                      <div className="text-emerald-600 dark:text-emerald-400">+ {d.afterLine}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-[12px] text-red-500">
                {candidateRuleValidation && !candidateRuleValidation.ok
                  ? candidateRuleValidation.error
                  : 'Enter a valid pattern to preview.'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
