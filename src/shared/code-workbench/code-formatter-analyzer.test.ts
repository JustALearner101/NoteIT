import { describe, expect, it } from 'vitest'
import {
  analyzeCodeSnippet,
  buildUnifiedCodePatch,
  formatCodeSnippet
} from './code-formatter-analyzer'

describe('Code Formatter, Analyzer & Unified Patch Builder', () => {
  it('formats TypeScript, JSON, YAML, HTML, CSS, and SQL with tabWidth and line endings', async () => {
    const tsRes = await formatCodeSnippet('const   x={a:1,b:2};', 'typescript', {
      tabWidth: 2,
      lineEnding: 'lf'
    })
    expect(tsRes.ok).toBe(true)
    expect(tsRes.formatted).toContain('const x = { a: 1, b: 2 }')
    expect(tsRes.formatted).not.toContain('\r\n')

    const crlfRes = await formatCodeSnippet('{"a":1,"b":2}', 'json', {
      tabWidth: 4,
      lineEnding: 'crlf'
    })
    expect(crlfRes.ok).toBe(true)
    expect(crlfRes.formatted).toContain('\r\n')
    expect(crlfRes.formatted).toContain('    "a": 1')

    const yamlRes = await formatCodeSnippet('a:   1\nb:\n -  x', 'yaml')
    expect(yamlRes.ok).toBe(true)
    expect(yamlRes.formatted).toContain('a: 1')

    const htmlRes = await formatCodeSnippet('<div><span>hi</span></div>', 'html')
    expect(htmlRes.ok).toBe(true)
    expect(htmlRes.formatted).toContain('<div>')

    const cssRes = await formatCodeSnippet('body{color:red;margin:0}', 'css')
    expect(cssRes.ok).toBe(true)
    expect(cssRes.formatted).toContain('color: red;')

    const sqlRes = await formatCodeSnippet('select id,name from users where active=true', 'sql', {
      sqlDialect: 'postgresql'
    })
    expect(sqlRes.ok).toBe(true)
    expect(sqlRes.formatted.toUpperCase()).toContain('SELECT')
    expect(sqlRes.formatted.toUpperCase()).toContain('FROM')
  })

  it('reports syntax diagnostics for broken JSON, broken YAML, and unbalanced brackets', () => {
    const badJson = analyzeCodeSnippet('{\n  "a": 1,\n}', 'json')
    expect(badJson.diagnostics.some((d) => d.severity === 'error')).toBe(true)

    const badYaml = analyzeCodeSnippet('a: [1, 2\nb: 3', 'yaml')
    expect(badYaml.diagnostics.some((d) => d.severity === 'error')).toBe(true)

    const unbalancedTs = analyzeCodeSnippet(
      "import fs from 'node:fs'\nfunction test(x: number) {\n  if (x > 0 && x < 10) {\n    return x;\n",
      'typescript'
    )
    expect(unbalancedTs.importCount).toBe(1)
    expect(unbalancedTs.maxNestingDepth).toBeGreaterThanOrEqual(2)
    expect(unbalancedTs.estimatedCyclomaticComplexity).toBeGreaterThanOrEqual(3)
    expect(unbalancedTs.diagnostics.some((d) => d.message.toLowerCase().includes('unclosed'))).toBe(true)
  })

  it('generates standard unified patches with accurate addition and deletion counts', () => {
    const original = 'line1\nline2\nline3\n'
    const modified = 'line1\nline2-updated\nline3\nline4\n'
    const patchRes = buildUnifiedCodePatch('sample.ts', original, modified)
    expect(patchRes.patch).toContain('--- a/sample.ts')
    expect(patchRes.patch).toContain('+++ b/sample.ts')
    expect(patchRes.additions).toBe(2)
    expect(patchRes.deletions).toBe(1)
  })
})
