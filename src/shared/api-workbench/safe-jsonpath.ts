const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

type JsonPathStep =
  | { kind: 'child'; key: string }
  | { kind: 'recursive'; key: string }
  | { kind: 'wildcard' }
  | { kind: 'index'; index: number }
  | { kind: 'slice'; start?: number; end?: number }
  | { kind: 'filter'; field: string; op: string; literal: string | number | boolean | null }

function parseLiteral(raw: string): string | number | boolean | null {
  const t = raw.trim()
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1)
  }
  if (t === 'true') return true
  if (t === 'false') return false
  if (t === 'null') return null
  const num = Number(t)
  if (Number.isFinite(num) && t.length > 0) return num
  return t
}

function parseJsonPath(expr: string): { ok: true; steps: JsonPathStep[] } | { ok: false; error: string } {
  const trimmed = expr.trim()
  if (!trimmed.startsWith('$')) {
    return { ok: false, error: 'JSONPath expression must start with $' }
  }

  const steps: JsonPathStep[] = []
  let i = 1
  const len = trimmed.length

  while (i < len) {
    if (trimmed[i] === '.' && trimmed[i + 1] === '.') {
      i += 2
      if (trimmed[i] === '[') {
        const close = trimmed.indexOf(']', i)
        if (close === -1) return { ok: false, error: 'Unclosed bracket in recursive descent' }
        const inner = trimmed.slice(i + 1, close).trim().replace(/^['"]|['"]$/g, '')
        if (!inner || FORBIDDEN_KEYS.has(inner)) {
          return { ok: false, error: `Forbidden or invalid JSONPath key: ${inner}` }
        }
        steps.push({ kind: 'recursive', key: inner })
        i = close + 1
        continue
      }
      const m = /^([A-Za-z0-9_$-]+)/.exec(trimmed.slice(i))
      if (!m) return { ok: false, error: `Invalid recursive descent segment near index ${i}` }
      if (FORBIDDEN_KEYS.has(m[1])) return { ok: false, error: `Forbidden key: ${m[1]}` }
      steps.push({ kind: 'recursive', key: m[1] })
      i += m[0].length
      continue
    }

    if (trimmed[i] === '.') {
      i++
      if (trimmed[i] === '*') {
        steps.push({ kind: 'wildcard' })
        i++
        continue
      }
      const m = /^([A-Za-z0-9_$-]+)/.exec(trimmed.slice(i))
      if (!m) return { ok: false, error: `Invalid property access near index ${i}` }
      if (FORBIDDEN_KEYS.has(m[1])) return { ok: false, error: `Forbidden key: ${m[1]}` }
      steps.push({ kind: 'child', key: m[1] })
      i += m[0].length
      continue
    }

    if (trimmed[i] === '[') {
      const close = trimmed.indexOf(']', i)
      if (close === -1) return { ok: false, error: 'Unclosed bracket [' }
      const inner = trimmed.slice(i + 1, close).trim()
      i = close + 1

      if (inner === '*') {
        steps.push({ kind: 'wildcard' })
        continue
      }

      if (inner.startsWith('?(') && inner.endsWith(')')) {
        const body = inner.slice(2, -1).trim()
        const filterRe = /^@\.([A-Za-z0-9_-]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/
        const fm = filterRe.exec(body)
        if (!fm) {
          return { ok: false, error: `Unsupported or unsafe filter expression: ${body}` }
        }
        if (FORBIDDEN_KEYS.has(fm[1])) {
          return { ok: false, error: `Forbidden key in filter: ${fm[1]}` }
        }
        steps.push({
          kind: 'filter',
          field: fm[1],
          op: fm[2],
          literal: parseLiteral(fm[3])
        })
        continue
      }

      if (inner.includes(':')) {
        const [sPart, ePart] = inner.split(':')
        const start = sPart.trim() ? Number(sPart) : undefined
        const end = ePart.trim() ? Number(ePart) : undefined
        if ((start !== undefined && !Number.isInteger(start)) || (end !== undefined && !Number.isInteger(end))) {
          return { ok: false, error: `Invalid slice bounds: ${inner}` }
        }
        steps.push({ kind: 'slice', start, end })
        continue
      }

      if (/^-?\d+$/.test(inner)) {
        steps.push({ kind: 'index', index: Number(inner) })
        continue
      }

      if ((inner.startsWith("'") && inner.endsWith("'")) || (inner.startsWith('"') && inner.endsWith('"'))) {
        const key = inner.slice(1, -1)
        if (FORBIDDEN_KEYS.has(key)) return { ok: false, error: `Forbidden key: ${key}` }
        steps.push({ kind: 'child', key })
        continue
      }

      return { ok: false, error: `Invalid bracket expression: ${inner}` }
    }

    return { ok: false, error: `Unexpected token '${trimmed[i]}' at index ${i}` }
  }

  return { ok: true, steps }
}

function ownProp(obj: Record<string, unknown>, key: string): unknown {
  if (FORBIDDEN_KEYS.has(key)) return undefined
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined
}

function collectRecursive(node: unknown, key: string, acc: unknown[]): void {
  if (node === null || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) {
      collectRecursive(item, key, acc)
    }
    return
  }
  const rec = node as Record<string, unknown>
  if (Object.prototype.hasOwnProperty.call(rec, key) && !FORBIDDEN_KEYS.has(key)) {
    acc.push(rec[key])
  }
  for (const val of Object.values(rec)) {
    collectRecursive(val, key, acc)
  }
}

function matchesFilter(
  item: unknown,
  field: string,
  op: string,
  literal: string | number | boolean | null
): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false
  const val = ownProp(item as Record<string, unknown>, field)
  switch (op) {
    case '==':
      return val === literal
    case '!=':
      return val !== literal
    case '<':
      return typeof val === 'number' && typeof literal === 'number' && val < literal
    case '<=':
      return typeof val === 'number' && typeof literal === 'number' && val <= literal
    case '>':
      return typeof val === 'number' && typeof literal === 'number' && val > literal
    case '>=':
      return typeof val === 'number' && typeof literal === 'number' && val >= literal
    default:
      return false
  }
}

export function evaluateSafeJsonPath(
  root: unknown,
  expression: string
): { ok: true; matches: unknown[] } | { ok: false; error: string } {
  const parsed = parseJsonPath(expression)
  if (!parsed.ok) return parsed

  let current: unknown[] = [root]

  for (const step of parsed.steps) {
    const next: unknown[] = []

    for (const node of current) {
      if (step.kind === 'child') {
        if (node && typeof node === 'object' && !Array.isArray(node)) {
          const val = ownProp(node as Record<string, unknown>, step.key)
          if (val !== undefined) next.push(val)
        }
      } else if (step.kind === 'recursive') {
        collectRecursive(node, step.key, next)
      } else if (step.kind === 'wildcard') {
        if (Array.isArray(node)) {
          next.push(...node)
        } else if (node && typeof node === 'object') {
          next.push(...Object.values(node))
        }
      } else if (step.kind === 'index') {
        if (Array.isArray(node)) {
          const idx = step.index < 0 ? node.length + step.index : step.index
          if (idx >= 0 && idx < node.length) next.push(node[idx])
        }
      } else if (step.kind === 'slice') {
        if (Array.isArray(node)) {
          next.push(...node.slice(step.start, step.end))
        }
      } else if (step.kind === 'filter') {
        const candidates = Array.isArray(node) ? node : [node]
        for (const cand of candidates) {
          if (matchesFilter(cand, step.field, step.op, step.literal)) {
            next.push(cand)
          }
        }
      }
    }

    current = next
  }

  return { ok: true, matches: current }
}
