import { describe, expect, it } from 'vitest'
import {
  BUILTIN_REGEX_PRESETS,
  evaluateRegexWithTimeout,
  explainRegexPattern
} from './regex-lab'

describe('ReDoS-Guarded Regex & String Laboratory', () => {
  it('extracts named/numbered capture groups with indices, replacement preview, and test assertions', async () => {
    const res = await evaluateRegexWithTimeout({
      pattern: '(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})',
      flags: 'gd',
      sample: 'Released 2026-12-04 and patched 2026-12-05',
      replacement: '$<day>/$<month>/$<year>',
      testCases: [
        { id: 'c1', input: '2026-12-04', shouldMatch: true },
        { id: 'c2', input: 'not-a-date', shouldMatch: false },
        { id: 'c3', input: '12-04-2026', shouldMatch: true }
      ]
    })

    expect(res.ok).toBe(true)
    expect(res.timedOut).toBe(false)
    expect(res.matches).toHaveLength(2)
    expect(res.matches[0].groups).toEqual({ year: '2026', month: '12', day: '04' })
    expect(res.matches[0].indices?.[0]).toEqual([9, 19])
    expect(res.replacedText).toBe('Released 04/12/2026 and patched 05/12/2026')
    expect(res.testResults.map((t) => t.passed)).toEqual([true, true, false])
  })

  it('terminates catastrophic backtracking (ReDoS) within timeoutMs', async () => {
    const res = await evaluateRegexWithTimeout({
      pattern: '(a+)+$',
      flags: '',
      sample: 'a'.repeat(32) + '!',
      timeoutMs: 120
    })

    expect(res.ok).toBe(false)
    expect(res.timedOut).toBe(true)
    expect(res.error).toContain('timed out')
  })

  it('provides deterministic regex AST token explanations and curated presets', () => {
    const tokens = explainRegexPattern('^\\d+(?<year>\\d{4})$', 'm')
    expect(tokens.some((t) => t.token === '^')).toBe(true)
    expect(tokens.some((t) => t.token === '\\d')).toBe(true)
    expect(tokens.some((t) => t.token.includes('?<year>'))).toBe(true)
    expect(BUILTIN_REGEX_PRESETS.length).toBeGreaterThanOrEqual(6)
  })
})
