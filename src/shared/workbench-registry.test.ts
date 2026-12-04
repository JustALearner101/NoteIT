import { describe, expect, it } from 'vitest'
import { createWorkbenchRegistry } from './workbench-registry'

describe('WorkbenchRegistry', () => {
  it('registers valid workbench and filters compatible consumers by artifact type', () => {
    const reg = createWorkbenchRegistry()
    const res = reg.registerWorkbench({
      id: 'diagrams.modeling',
      name: 'Diagram & Schema Studio',
      shortName: 'Diagrams',
      code: 'WB-DIAG',
      description: 'DBML, Mermaid, and Graphviz modeling studio.',
      version: '3.0.0',
      category: 'diagrams',
      icon: 'Network',
      capabilities: ['diagram:edit'],
      permissions: ['artifacts:read', 'artifacts:write'],
      producedArtifacts: ['diagram.dbml', 'diagram.svg'],
      consumedArtifacts: ['diagram.dbml', 'database.schema']
    })
    expect(res).toEqual({ ok: true })
    expect(reg.listWorkbenches({ consumesArtifact: 'database.schema' }).map((w) => w.id)).toEqual([
      'diagrams.modeling'
    ])
  })

  it('rejects duplicate IDs and malformed ID tokens safely without corrupting registry', () => {
    const reg = createWorkbenchRegistry()
    reg.registerQuickTool({
      id: 'qt.json-format',
      name: 'JSON Formatter',
      code: 'QT-JSON',
      description: 'Format and validate JSON.',
      category: 'conversion',
      keywords: ['json', 'prettify'],
      inputContentTypes: ['application/json', 'text/plain'],
      outputContentTypes: ['application/json']
    })
    const dup = reg.registerQuickTool({
      id: 'qt.json-format',
      name: 'Duplicate',
      code: 'QT-DUP',
      description: 'Duplicate ID.',
      category: 'conversion',
      keywords: [],
      inputContentTypes: ['text/plain'],
      outputContentTypes: ['text/plain']
    })
    const badId = reg.registerQuickTool({
      id: 'INVALID ID!',
      name: 'Bad',
      code: 'QT-BAD',
      description: 'Invalid slug.',
      category: 'text',
      keywords: [],
      inputContentTypes: ['text/plain'],
      outputContentTypes: ['text/plain']
    })
    expect(dup.ok).toBe(false)
    expect(badId.ok).toBe(false)
    expect(reg.listQuickTools()).toHaveLength(1)
  })
})
