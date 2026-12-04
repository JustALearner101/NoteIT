import { describe, expect, it } from 'vitest'
import type { QuickToolManifest, WorkbenchManifest } from '@shared/types/workbench'
import { filterPaletteWorkbenchesAndTools } from './palette-search'

const WORKBENCHES: WorkbenchManifest[] = [
  {
    id: 'diagrams.modeling',
    name: 'Diagram & Schema Studio',
    shortName: 'Diagrams',
    code: 'WB-DIAG',
    description: 'DBML, Mermaid, and Graphviz modeling studio.',
    version: '3.0.0',
    category: 'diagrams',
    icon: 'Network',
    capabilities: [],
    permissions: ['artifacts:read', 'artifacts:write']
  }
]

const TOOLS: QuickToolManifest[] = [
  {
    id: 'qt.json-format',
    name: 'JSON Formatter',
    code: 'QT-JSON',
    description: 'Format, minify, and validate JSON.',
    category: 'conversion',
    keywords: ['json', 'prettify', 'format'],
    inputContentTypes: ['application/json'],
    outputContentTypes: ['application/json']
  }
]

describe('filterPaletteWorkbenchesAndTools', () => {
  it('matches workbenches by stamp code (WB-DIAG) and name', () => {
    const hits = filterPaletteWorkbenchesAndTools('wb-diag', WORKBENCHES, TOOLS)
    expect(hits.workbenches.map((w) => w.id)).toEqual(['diagrams.modeling'])
    expect(hits.tools).toEqual([])
  })

  it('matches quick tools by keyword or code', () => {
    const hits = filterPaletteWorkbenchesAndTools('prettify', WORKBENCHES, TOOLS)
    expect(hits.tools.map((t) => t.id)).toEqual(['qt.json-format'])
  })
})
