import React, { useEffect, useId, useMemo, useState } from 'react'
import { CheckCircle2, Play, Plus, Trash2, XCircle } from 'lucide-react'
import {
  BUILTIN_REGEX_PRESETS,
  evaluateRegexWithTimeout,
  explainRegexPattern,
  type RegexLabResult,
  type RegexTestCase
} from '@shared/code-workbench/regex-lab'

export const RegexLabPane: React.FC = () => {
  const baseId = useId()
  const [pattern, setPattern] = useState(BUILTIN_REGEX_PRESETS[0].pattern)
  const [flags, setFlags] = useState(BUILTIN_REGEX_PRESETS[0].flags)
  const [sample, setSample] = useState(BUILTIN_REGEX_PRESETS[0].sample)
  const [replacement, setReplacement] = useState('$<year>/$<month>/$<day>')
  const [testCases, setTestCases] = useState<RegexTestCase[]>([
    { id: 'tc-1', input: '2026-12-04T15:30:00Z', shouldMatch: true },
    { id: 'tc-2', input: 'invalid-timestamp', shouldMatch: false }
  ])
  const [result, setResult] = useState<RegexLabResult | null>(null)
  const [isEvaluating, setIsEvaluating] = useState(false)

  const explanation = useMemo(() => explainRegexPattern(pattern, flags), [pattern, flags])

  const runEvaluation = async (): Promise<void> => {
    setIsEvaluating(true)
    try {
      const res = await evaluateRegexWithTimeout({
        pattern,
        flags,
        sample,
        replacement,
        testCases,
        timeoutMs: 500
      })
      setResult(res)
    } finally {
      setIsEvaluating(false)
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runEvaluation()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [pattern, flags, sample, replacement, testCases])

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="wb-code-regex-pane">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border-subtle bg-surface-elevated">
        <label htmlFor={`${baseId}-preset`} className="text-[11.5px] text-ink-secondary">
          Preset
        </label>
        <select
          id={`${baseId}-preset`}
          defaultValue={BUILTIN_REGEX_PRESETS[0].id}
          onChange={(e) => {
            const found = BUILTIN_REGEX_PRESETS.find((p) => p.id === e.target.value)
            if (found) {
              setPattern(found.pattern)
              setFlags(found.flags)
              setSample(found.sample)
            }
          }}
          className="px-2 py-1 rounded-[5px] text-[12px] bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
        >
          {BUILTIN_REGEX_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <label htmlFor={`${baseId}-pattern`} className="text-[11.5px] text-ink-secondary ml-1">
          Pattern
        </label>
        <input
          id={`${baseId}-pattern`}
          type="text"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          className="flex-1 min-w-[200px] px-2 py-1 rounded-[5px] text-[12px] font-mono bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
        />

        <label htmlFor={`${baseId}-flags`} className="text-[11.5px] text-ink-secondary">
          Flags
        </label>
        <input
          id={`${baseId}-flags`}
          type="text"
          value={flags}
          onChange={(e) => setFlags(e.target.value)}
          className="w-16 px-2 py-1 rounded-[5px] text-[12px] font-mono bg-canvas-primary border border-border-subtle text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
        />

        <button
          type="button"
          onClick={() => void runEvaluation()}
          disabled={isEvaluating}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
          style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
        >
          <Play size={12} aria-hidden="true" />
          <span>{isEvaluating ? 'Running…' : 'Evaluate'}</span>
        </button>
      </div>

      {result?.error && (
        <div role="alert" className="px-3 py-1.5 text-[12px] border-b border-border-subtle text-red-400 bg-red-500/10">
          {result.error}
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle overflow-hidden">
        {/* Left: Sample + Replacement + Assertions */}
        <div
          tabIndex={0}
          role="region"
          aria-label="Regex sample input and assertions"
          className="flex flex-col min-h-0 overflow-y-auto p-3 gap-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
        >
          <div>
            <label htmlFor={`${baseId}-sample`} className="block text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1">
              Sample Input
            </label>
            <textarea
              id={`${baseId}-sample`}
              rows={4}
              value={sample}
              onChange={(e) => setSample(e.target.value)}
              spellCheck={false}
              className="w-full p-2 rounded-[5px] border border-border-subtle bg-canvas-primary font-mono text-[12px] text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-replace`} className="block text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1">
              Replacement Template
            </label>
            <input
              id={`${baseId}-replace`}
              type="text"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              className="w-full px-2 py-1 rounded-[5px] border border-border-subtle bg-canvas-primary font-mono text-[12px] text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
            />
            {result?.replacedText !== undefined && (
              <pre className="mt-1.5 p-2 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px] text-ink-secondary whitespace-pre-wrap">
                {result.replacedText}
              </pre>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                Test Assertions
              </span>
              <button
                type="button"
                onClick={() =>
                  setTestCases((prev) => [
                    ...prev,
                    { id: `tc-${Date.now()}`, input: '', shouldMatch: true }
                  ])
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border border-border-subtle bg-canvas-primary text-ink-secondary hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
              >
                <Plus size={11} aria-hidden="true" />
                <span>Add Case</span>
              </button>
            </div>
            <div className="space-y-1.5">
              {testCases.map((tc, idx) => {
                const tcRes = result?.testResults.find((r) => r.id === tc.id)
                return (
                  <div key={tc.id} className="flex items-center gap-2">
                    <span
                      role="img"
                      className="shrink-0"
                      aria-label={tcRes?.passed ? 'Passed' : 'Failed'}
                    >
                      {tcRes?.passed ? (
                        <CheckCircle2 size={14} className="text-emerald-400" />
                      ) : (
                        <XCircle size={14} className="text-red-400" />
                      )}
                    </span>
                    <input
                      type="text"
                      aria-label={`Test case ${idx + 1} input`}
                      value={tc.input}
                      onChange={(e) =>
                        setTestCases((prev) =>
                          prev.map((item) => (item.id === tc.id ? { ...item, input: e.target.value } : item))
                        )
                      }
                      className="flex-1 px-2 py-1 rounded border border-border-subtle bg-canvas-primary font-mono text-[11.5px] text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                    />
                    <select
                      aria-label={`Test case ${idx + 1} expectation`}
                      value={tc.shouldMatch ? 'match' : 'no-match'}
                      onChange={(e) =>
                        setTestCases((prev) =>
                          prev.map((item) =>
                            item.id === tc.id ? { ...item, shouldMatch: e.target.value === 'match' } : item
                          )
                        )
                      }
                      className="px-1.5 py-1 rounded border border-border-subtle bg-canvas-primary text-[11px] text-ink-secondary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                    >
                      <option value="match">Should Match</option>
                      <option value="no-match">Should Not Match</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove test case ${idx + 1}`}
                      onClick={() => setTestCases((prev) => prev.filter((item) => item.id !== tc.id))}
                      className="p-1 text-ink-muted hover:text-ink-primary focus-visible:outline-2 focus-visible:outline-[var(--cta-bg)]"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Right: Matches + Token Explanation */}
        <div
          tabIndex={0}
          role="region"
          aria-label="Regex matches and token explanation"
          className="flex flex-col min-h-0 overflow-y-auto p-3 gap-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
        >
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1">
              Matches ({result?.matches.length ?? 0})
            </div>
            <div className="space-y-1.5">
              {(result?.matches ?? []).map((m, idx) => (
                <div
                  key={`${m.index}-${idx}`}
                  className="p-2 rounded-[5px] border border-border-subtle bg-surface-elevated font-mono text-[11.5px]"
                >
                  <div className="text-ink-primary">
                    #{idx + 1} @{m.index}: {JSON.stringify(m.match)}
                  </div>
                  {m.groups && Object.keys(m.groups).length > 0 && (
                    <div className="text-ink-secondary mt-0.5">
                      groups: {JSON.stringify(m.groups)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary mb-1">
              Pattern Breakdown
            </div>
            <div className="space-y-1">
              {explanation.map((item, idx) => (
                <div
                  key={`${item.token}-${idx}`}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded border border-border-subtle bg-canvas-primary text-[11.5px]"
                >
                  <code className="font-mono text-ink-primary">{item.token}</code>
                  <span className="text-ink-secondary text-right">{item.explanation}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
