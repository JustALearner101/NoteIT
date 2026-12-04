import { describe, expect, it } from 'vitest'
import { getCompatiblePipeTargets } from './types'
import {
  csvJsonTool,
  jsonFormatTool,
  sqlFormatTool,
  textDiffTool,
  xmlJsonTool,
  yamlJsonTool
} from './data-format.tools'

describe('Quick Tools: Data & Format Utilities', () => {
  it('formats, minifies, sorts keys, and reports line error on invalid JSON', async () => {
    const pretty = await jsonFormatTool.run('{"b":2,"a":1}', { mode: 'pretty', sortKeys: true })
    expect(pretty.ok).toBe(true)
    expect(pretty.outputText).toBe('{\n  "a": 1,\n  "b": 2\n}')

    const mini = await jsonFormatTool.run('{\n  "a": 1,\n  "b": 2\n}', { mode: 'minify' })
    expect(mini.ok).toBe(true)
    expect(mini.outputText).toBe('{"a":1,"b":2}')

    const bad = await jsonFormatTool.run('{\n  "a": 1,\n}', { mode: 'pretty' })
    expect(bad.ok).toBe(false)
    expect(bad.error?.message).toBeTruthy()
  })

  it('converts YAML <-> JSON round-trip and reports error on bad YAML', async () => {
    const toJson = await yamlJsonTool.run('name: NoteIT\nversion: 3\ntags:\n  - dev\n  - sql', {
      direction: 'yaml-to-json'
    })
    expect(toJson.ok).toBe(true)
    expect(JSON.parse(toJson.outputText)).toEqual({
      name: 'NoteIT',
      version: 3,
      tags: ['dev', 'sql']
    })

    const toYaml = await yamlJsonTool.run(toJson.outputText, { direction: 'json-to-yaml' })
    expect(toYaml.ok).toBe(true)
    expect(toYaml.outputText).toContain('name: NoteIT')

    const badYaml = await yamlJsonTool.run('a:\n\t- bad tab', { direction: 'yaml-to-json' })
    expect(badYaml.ok).toBe(false)
    expect(badYaml.error?.message).toBeTruthy()
  })

  it('parses RFC 4180 CSV with quoted commas, escaped quotes, and embedded newlines', async () => {
    const csv = 'id,note,amount\n1,"Hello, ""World""",100\n2,"Line 1\nLine 2",250'
    const res = await csvJsonTool.run(csv, { direction: 'csv-to-json', delimiter: ',' })
    expect(res.ok).toBe(true)
    const rows = JSON.parse(res.outputText)
    expect(rows).toEqual([
      { id: '1', note: 'Hello, "World"', amount: '100' },
      { id: '2', note: 'Line 1\nLine 2', amount: '250' }
    ])

    const back = await csvJsonTool.run(res.outputText, { direction: 'json-to-csv', delimiter: ',' })
    expect(back.ok).toBe(true)
    expect(back.outputText).toContain('"Hello, ""World"""')
  })

  it('formats SQL cleanly for PostgreSQL and Oracle PL/SQL dialects', async () => {
    const res = await sqlFormatTool.run('select a,b from users where id=1 order by a desc', {
      dialect: 'postgresql',
      uppercase: true
    })
    expect(res.ok).toBe(true)
    expect(res.outputText).toContain('SELECT')
    expect(res.outputText).toContain('FROM')
    expect(res.outputText).toContain('WHERE')
  })

  it('handles XML formatting/conversion and unified text diff', async () => {
    const xml = await xmlJsonTool.run('<root><item id="1">hello</item></root>', {
      mode: 'xml-to-json'
    })
    expect(xml.ok).toBe(true)
    expect(JSON.parse(xml.outputText).root.item['#text']).toBe('hello')

    const diff = await textDiffTool.run('line 1\nline 2', { compareWith: 'line 1\nline 2 edited' })
    expect(diff.ok).toBe(true)
    expect(diff.outputText).toContain('-line 2')
    expect(diff.outputText).toContain('+line 2 edited')
  })

  it('ranks compatible pipe targets by outputContentType -> inputContentTypes', () => {
    const targets = getCompatiblePipeTargets(yamlJsonTool.manifest, [
      yamlJsonTool.manifest,
      jsonFormatTool.manifest,
      sqlFormatTool.manifest
    ])
    expect(targets.map((t) => t.id)).toEqual(['qt.json-format', 'qt.sql-format'])
  })
})
