import { describe, expect, it } from 'vitest'
import { extractOracleObjectInventory } from './oracle-inventory-parser'
import {
  BUILTIN_CONVERSION_RULES,
  parseRuleSet,
  previewRuleImpact,
  serializeRuleSet,
  validateCustomConversionRule
} from './rule-engine'

describe('Configurable Migration Rule Engine & Impact Preview', () => {
  it('validates custom rules and rejects malformed or zero-width infinite-loop regexes', () => {
    const badSyntax = validateCustomConversionRule({
      name: 'Broken Regex',
      pattern: '[unclosed',
      replacement: 'x'
    })
    expect(badSyntax.ok).toBe(false)

    const emptyPattern = validateCustomConversionRule({
      name: 'Empty Pattern',
      pattern: '',
      replacement: 'x'
    })
    expect(emptyPattern.ok).toBe(false)

    const zeroWidth = validateCustomConversionRule({
      name: 'Zero Width Anchor',
      pattern: '^',
      replacement: '--'
    })
    expect(zeroWidth.ok).toBe(false)

    const valid = validateCustomConversionRule({
      name: 'Replace DBMS_RANDOM.VALUE',
      pattern: 'DBMS_RANDOM\\.VALUE',
      flags: 'gi',
      replacement: 'random()',
      objectKinds: ['function', 'procedure']
    })
    expect(valid.ok).toBe(true)
  })

  it('previews rule impact across matching object kinds and round-trips rule-set JSON', () => {
    const objects = extractOracleObjectInventory([
      {
        fileName: 'rand.sql',
        content: [
          'CREATE TABLE t1 (id NUMBER);',
          'CREATE OR REPLACE FUNCTION f_rand RETURN NUMBER IS BEGIN RETURN DBMS_RANDOM.VALUE; END;'
        ].join('\n')
      }
    ])

    const validated = validateCustomConversionRule({
      id: 'custom-rand',
      name: 'DBMS_RANDOM to random()',
      pattern: 'DBMS_RANDOM\\.VALUE',
      flags: 'gi',
      replacement: 'random()',
      objectKinds: ['function']
    })
    expect(validated.ok).toBe(true)
    if (!validated.ok) return

    const preview = previewRuleImpact(validated.rule, objects)
    expect(preview.matchedObjects).toBe(1)
    expect(preview.totalReplacements).toBe(1)
    expect(preview.sampleDiffs[0].objectName).toBe('f_rand')
    expect(preview.sampleDiffs[0].afterLine).toContain('random()')

    expect(BUILTIN_CONVERSION_RULES.length).toBeGreaterThanOrEqual(5)
    const roundTripped = parseRuleSet(serializeRuleSet([...BUILTIN_CONVERSION_RULES, validated.rule]))
    expect(roundTripped.some((r) => r.id === 'custom-rand')).toBe(true)
  })
})
