import { describe, expect, it } from 'vitest'
import { evaluateSafeJsonPath } from './safe-jsonpath'

describe('Zero-Eval Deterministic JSONPath Engine', () => {
  const sample = {
    store: {
      books: [
        { id: 1, title: 'Clean Code', price: 32, status: 'active' },
        { id: 2, title: 'DDIA', price: 48, status: 'active' },
        { id: 3, title: 'Legacy Systems', price: 75, status: 'archived' }
      ]
    },
    meta: { count: 3 }
  }

  it('evaluates root, dot/bracket access, wildcard, slice, recursive descent, and comparison filters', () => {
    expect(evaluateSafeJsonPath(sample, '$.meta.count')).toEqual({ ok: true, matches: [3] })
    expect(evaluateSafeJsonPath(sample, '$.store.books[0:2].title')).toEqual({
      ok: true,
      matches: ['Clean Code', 'DDIA']
    })
    expect(evaluateSafeJsonPath(sample, '$.store.books[*].id')).toEqual({
      ok: true,
      matches: [1, 2, 3]
    })
    expect(evaluateSafeJsonPath(sample, '$..price')).toEqual({
      ok: true,
      matches: [32, 48, 75]
    })
    expect(evaluateSafeJsonPath(sample, '$.store.books[?(@.price < 50)].id')).toEqual({
      ok: true,
      matches: [1, 2]
    })
    expect(evaluateSafeJsonPath(sample, '$.store.books[?(@.status == "active")].title')).toEqual({
      ok: true,
      matches: ['Clean Code', 'DDIA']
    })
  })

  it('rejects prototype pollution keys and arbitrary JS/function calls cleanly', () => {
    expect(evaluateSafeJsonPath(sample, "$..['__proto__']").ok).toBe(false)
    expect(evaluateSafeJsonPath(sample, '$.store.constructor').ok).toBe(false)
    expect(evaluateSafeJsonPath(sample, '$.store.books[?(@.constructor())]').ok).toBe(false)
    expect(evaluateSafeJsonPath(sample, 'invalid').ok).toBe(false)
  })
})
