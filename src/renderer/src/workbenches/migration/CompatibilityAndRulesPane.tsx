import React, { useEffect, useId, useMemo, useState } from 'react'
import { AlertTriangle, Check, Eye, Plus, Trash2, X } from 'lucide-react'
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
  onDeleteCustomRule: (ruleId: string) => Promise<void>
}

export const CompatibilityAndRulesPane: React.FC<CompatibilityAndRulesPaneProps> = ({
  findings,
  acknowledgedWarningIds,
  onAcknowledgeWarning,
  rules,
  inventory,
  onSaveCustomRule,
  onDeleteCustomRule
}) => {
  const [ruleName, setRuleName] = useState('')
  const [rulePattern, setRulePattern] = useState('')
  const [ruleReplacement, setRuleReplacement] = useState('')
  const [ruleError, setRuleError] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [savingRule, setSavingRule] = useState(false)

  const nameId = useId()
  const patternId = useId()
  const replacementId = useId()

  useEffect(() => {
    if (!previewOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setPreviewOpen(false)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [previewOpen])

  const customRules = useMemo(() => rules.filter((r) => !r.builtIn), [rules])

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
    setSavingRule(true)
    try {
      await onSaveCustomRule(res.rule)
      setRuleName('')
      setRulePattern('')
      setRuleReplacement('')
      setPreviewOpen(false)
    } finally {
      setSavingRule(false)
    }
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Compatibility findings and custom rules"
      className="h-full overflow-y-auto p-4 space-y-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    >
      {/* Compatibility Findings */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
            Compatibility Findings ({findings.length})
          </h2>
        </div>

        {findings.length === 0 ? (
          <div className="p-3.5 rounded-[6px] border border-border-subtle bg-surface-elevated text-[12px] text-ink-secondary">
            No compatibility warnings detected for the imported objects.
          </div>
        ) : (
          <div className="space-y-1.5">
            {findings.map((f, idx) => {
              const wId = `${f.objectId}:${f.ruleId}:${f.line}`
              const ack = acknowledgedWarningIds.has(wId)
              return (
                <div
                  key={`${wId}-${idx}`}
                  className="p-3 rounded-[6px] border border-border-subtle bg-surface-elevated space-y-1 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono font-medium text-ink-primary">
                      <AlertTriangle
                        aria-hidden="true"
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: 'var(--accent-amber)' }}
                      />
                      {f.ruleId} (line {f.line})
                    </span>
                    {f.recommendedStatus === 'needs_semantic_review' && (
                      <button
                        type="button"
                        onClick={() => void onAcknowledgeWarning(wId, !ack)}
                        style={
                          ack
                            ? {
                                backgroundColor: 'var(--pill-teal-bg)',
                                color: 'var(--pill-teal-text)',
                                borderColor: 'var(--pill-teal-border)'
                              }
                            : undefined
                        }
                        className={`inline-flex items-center gap-1 h-6 px-2 rounded-[4px] border text-[11px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                          ack
                            ? ''
                            : 'border-border-hairline text-ink-primary hover:bg-surface-hover'
                        }`}
                      >
                        <Check aria-hidden="true" className="w-3 h-3" />
                        {ack ? 'Reviewed' : 'Acknowledge Review'}
                      </button>
                    )}
                  </div>
                  <div className="text-ink-secondary">{f.message}</div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Active Custom Rules */}
      <section className="space-y-2 pt-3 border-t border-border-subtle">
        <h2 className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
          Active Custom Rules ({customRules.length})
        </h2>

        {customRules.length === 0 ? (
          <div className="p-3 rounded-[6px] border border-border-subtle bg-surface-elevated/60 text-[12px] text-ink-muted">
            No custom rules configured yet. Add a regex replacement rule below to apply it during
            conversion.
          </div>
        ) : (
          <div className="space-y-1.5">
            {customRules.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-[6px] border border-border-subtle bg-surface-elevated text-[12px]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-ink-primary truncate">{rule.name}</div>
                  <div className="font-mono text-[11px] text-ink-muted truncate">
                    /{rule.pattern}/{rule.flags} → {rule.replacement || '(empty)'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete rule ${rule.name}`}
                  onClick={() => void onDeleteCustomRule(rule.id)}
                  className="p-1.5 rounded-[4px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <Trash2 aria-hidden="true" className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Custom Rule Builder */}
      <form
        onSubmit={(e) => void handleSaveRule(e)}
        className="space-y-2.5 pt-3 border-t border-border-subtle"
      >
        <h2 className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
          Add Custom Conversion Rule
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div className="space-y-1">
            <label htmlFor={nameId} className="block text-[11px] text-ink-muted">
              Rule name
            </label>
            <input
              id={nameId}
              type="text"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="e.g. DBMS_RANDOM"
              className="w-full h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={patternId} className="block text-[11px] text-ink-muted">
              Regex pattern
            </label>
            <input
              id={patternId}
              type="text"
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              placeholder="DBMS_RANDOM\.VALUE"
              className="w-full h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={replacementId} className="block text-[11px] text-ink-muted">
              Replacement SQL
            </label>
            <input
              id={replacementId}
              type="text"
              value={ruleReplacement}
              onChange={(e) => setRuleReplacement(e.target.value)}
              placeholder="random()"
              className="w-full h-7 px-2 rounded-[4px] border border-border-hairline bg-surface-recessed font-mono text-[12px] text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            />
          </div>
        </div>
        {ruleError && (
          <div role="alert" className="text-[11.5px]" style={{ color: 'var(--pill-red-text)' }}>
            {ruleError}
          </div>
        )}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={!rulePattern}
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] border border-border-hairline bg-surface-elevated text-[11.5px] text-ink-primary hover:bg-surface-hover disabled:opacity-40 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Eye aria-hidden="true" className="w-3.5 h-3.5 text-ink-secondary" />
            Preview Impact
          </button>
          <button
            type="submit"
            disabled={savingRule || !ruleName.trim() || !rulePattern}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[4px] bg-[var(--cta-bg)] text-[var(--cta-fg)] text-[11.5px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Plus aria-hidden="true" className="w-3.5 h-3.5" />
            {savingRule ? 'Saving…' : 'Save Rule'}
          </button>
        </div>
      </form>

      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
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
                className="p-1 rounded-[4px] text-ink-secondary hover:text-ink-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <X aria-hidden="true" className="w-4 h-4" />
              </button>
            </div>
            {previewSummary ? (
              <div className="space-y-2 text-[12px]">
                <div className="text-ink-secondary tabular-nums">
                  Matched {previewSummary.matchedObjects} objects ({previewSummary.totalReplacements}{' '}
                  replacements)
                </div>
                {previewSummary.sampleDiffs.length === 0 ? (
                  <div className="p-3 rounded-[5px] border border-border-subtle bg-surface-recessed text-ink-muted">
                    No lines matched this pattern in the current inventory.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {previewSummary.sampleDiffs.map((d, i) => (
                      <div
                        key={i}
                        className="p-2 rounded-[5px] border border-border-subtle bg-surface-recessed font-mono text-[11px] space-y-0.5"
                      >
                        <div className="text-ink-secondary">{d.objectName}</div>
                        <div style={{ color: 'var(--pill-red-text)' }}>- {d.beforeLine}</div>
                        <div style={{ color: 'var(--pill-teal-text)' }}>+ {d.afterLine}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[12px]" style={{ color: 'var(--pill-red-text)' }}>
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
