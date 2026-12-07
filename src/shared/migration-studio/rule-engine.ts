import type { MigrationConversionRule, SourceInventoryObject } from './types'

export const BUILTIN_CONVERSION_RULES: readonly MigrationConversionRule[] = [
  {
    id: 'builtin-varchar2',
    name: 'VARCHAR2 to VARCHAR',
    description: 'Converts Oracle VARCHAR2(N BYTE|CHAR) to PostgreSQL VARCHAR(N).',
    pattern: '\\bN?VARCHAR2\\s*\\(\\s*(\\d+)\\s*(?:BYTE|CHAR)?\\s*\\)',
    flags: 'gi',
    replacement: 'VARCHAR($1)',
    enabled: true,
    builtIn: true,
    category: 'datatype'
  },
  {
    id: 'builtin-number-bare',
    name: 'Bare NUMBER to NUMERIC',
    description: 'Converts bare NUMBER columns/variables to PostgreSQL NUMERIC.',
    pattern: '\\bNUMBER\\b(?!\\s*\\()',
    flags: 'gi',
    replacement: 'NUMERIC',
    enabled: true,
    builtIn: true,
    category: 'datatype'
  },
  {
    id: 'builtin-clob-text',
    name: 'CLOB to TEXT',
    description: 'Converts Oracle CLOB/NCLOB columns to PostgreSQL TEXT.',
    pattern: '\\bN?CLOB\\b',
    flags: 'gi',
    replacement: 'TEXT',
    enabled: true,
    builtIn: true,
    category: 'datatype'
  },
  {
    id: 'builtin-nvl-coalesce',
    name: 'NVL to COALESCE',
    description: 'Rewrites Oracle NVL(a, b) calls to ANSI COALESCE(a, b).',
    pattern: '\\bNVL\\s*\\(',
    flags: 'gi',
    replacement: 'COALESCE(',
    enabled: true,
    builtIn: true,
    category: 'function'
  },
  {
    id: 'builtin-sysdate',
    name: 'SYSDATE to CURRENT_TIMESTAMP(0)',
    description: 'Maps Oracle SYSDATE to PostgreSQL CURRENT_TIMESTAMP(0).',
    pattern: '\\bSYSDATE\\b',
    flags: 'gi',
    replacement: 'CURRENT_TIMESTAMP(0)',
    enabled: true,
    builtIn: true,
    category: 'function'
  },
  {
    id: 'builtin-seq-nextval',
    name: 'Sequence .NEXTVAL to nextval()',
    description: 'Rewrites seq.NEXTVAL to PostgreSQL nextval(\'seq\').',
    pattern: '\\b([A-Za-z_][A-Za-z0-9_$#]*)\\.NEXTVAL\\b',
    flags: 'gi',
    replacement: "nextval('$1')",
    enabled: true,
    builtIn: true,
    category: 'syntax'
  }
]

export function validateCustomConversionRule(
  input: Partial<MigrationConversionRule>
): { ok: true; rule: MigrationConversionRule } | { ok: false; error: string } {
  const name = (input.name ?? '').trim()
  if (!name) {
    return { ok: false, error: 'Rule name is required.' }
  }

  const pattern = input.pattern ?? ''
  if (pattern.length === 0) {
    return { ok: false, error: 'Regex pattern cannot be empty.' }
  }

  const flags = (input.flags ?? 'gi').replace(/[^gimsuy]/g, '')
  const normalizedFlags = flags.includes('g') ? flags : `${flags}g`

  let compiled: RegExp
  try {
    compiled = new RegExp(pattern, normalizedFlags)
  } catch (err) {
    return {
      ok: false,
      error: `Invalid regex syntax: ${err instanceof Error ? err.message : String(err)}`
    }
  }

  // Guard against zero-width infinite loop matches (e.g., "^", "$", "a*")
  if (compiled.test('')) {
    return { ok: false, error: 'Pattern must not match empty strings (risk of infinite loop).' }
  }

  // Guard against obvious catastrophic backtracking (nested quantifiers like "(a+)+")
  if (/\([^()]*[+*][^()]*\)[+*{]/.test(pattern)) {
    return {
      ok: false,
      error: 'Pattern contains nested quantifiers that can cause catastrophic backtracking.'
    }
  }

  return {
    ok: true,
    rule: {
      id: input.id?.trim() || `rule-${Date.now().toString(36)}`,
      name,
      description: input.description?.trim() ?? '',
      pattern,
      flags: normalizedFlags,
      replacement: input.replacement ?? '',
      enabled: input.enabled ?? true,
      builtIn: Boolean(input.builtIn),
      objectKinds: input.objectKinds,
      category: input.category ?? 'custom'
    }
  }
}

export function previewRuleImpact(
  rule: MigrationConversionRule,
  objects: SourceInventoryObject[]
): {
  matchedObjects: number
  totalReplacements: number
  sampleDiffs: Array<{ objectName: string; beforeLine: string; afterLine: string }>
} {
  let matchedObjects = 0
  let totalReplacements = 0
  const sampleDiffs: Array<{ objectName: string; beforeLine: string; afterLine: string }> = []

  const flags = rule.flags.includes('g') ? rule.flags : `${rule.flags}g`
  let re: RegExp
  try {
    re = new RegExp(rule.pattern, flags)
  } catch {
    return { matchedObjects: 0, totalReplacements: 0, sampleDiffs: [] }
  }

  for (const obj of objects) {
    if (rule.objectKinds && rule.objectKinds.length > 0 && !rule.objectKinds.includes(obj.kind)) {
      continue
    }

    let objMatched = false
    for (const line of obj.sourceSql.split(/\r?\n/)) {
      re.lastIndex = 0
      const matches = line.match(re)
      if (matches && matches.length > 0) {
        objMatched = true
        totalReplacements += matches.length
        if (sampleDiffs.length < 20) {
          re.lastIndex = 0
          sampleDiffs.push({
            objectName: obj.name,
            beforeLine: line.trim(),
            afterLine: line.replace(re, rule.replacement).trim()
          })
        }
      }
    }
    if (objMatched) matchedObjects++
  }

  return { matchedObjects, totalReplacements, sampleDiffs }
}

export function serializeRuleSet(rules: MigrationConversionRule[]): string {
  return JSON.stringify(rules, null, 2)
}

export function parseRuleSet(jsonText: string): MigrationConversionRule[] {
  const parsed = JSON.parse(jsonText) as unknown
  if (!Array.isArray(parsed)) {
    throw new Error('Rule set JSON must be an array')
  }
  const validated: MigrationConversionRule[] = []
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue
    const res = validateCustomConversionRule(item as Partial<MigrationConversionRule>)
    if (res.ok) validated.push(res.rule)
  }
  return validated
}
