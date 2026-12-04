import { describe, expect, it } from 'vitest'
import {
  buildMigrationAssessmentReport,
  orderMigrationUnitsForExecution,
  renderAssessmentMarkdown
} from './topological-order-and-report'
import type { ConvertedUnitResult, SourceInventoryObject } from './types'

describe('Topological Migration DDL Sorter & Honest Readiness Assessment', () => {
  it('orders units topologically: schemas/types -> sequences -> tables -> constraints -> views -> routines -> triggers', () => {
    const units: ConvertedUnitResult[] = [
      { objectId: 'u-trig', objectName: 'trg_emp', kind: 'trigger', targetSql: '', overallStatus: 'converted', appliedRules: [], warnings: [] },
      { objectId: 'u-view', objectName: 'v_emp', kind: 'view', targetSql: '', overallStatus: 'converted', appliedRules: [], warnings: [] },
      {
        objectId: 'u-child',
        objectName: 'employees',
        kind: 'table',
        targetSql: 'CREATE TABLE employees (id INT PRIMARY KEY, dept_id INT REFERENCES departments(dept_id));',
        overallStatus: 'converted',
        appliedRules: [],
        warnings: []
      },
      {
        objectId: 'u-parent',
        objectName: 'departments',
        kind: 'table',
        targetSql: 'CREATE TABLE departments (dept_id INT PRIMARY KEY);',
        overallStatus: 'converted',
        appliedRules: [],
        warnings: []
      },
      { objectId: 'u-seq', objectName: 'emp_seq', kind: 'sequence', targetSql: '', overallStatus: 'converted', appliedRules: [], warnings: [] }
    ]

    const ordered = orderMigrationUnitsForExecution(units)
    expect(ordered.map((u) => u.objectName)).toEqual([
      'emp_seq',
      'departments',
      'employees',
      'v_emp',
      'trg_emp'
    ])
  })

  it('enforces honest readinessVerdict: review_required until semantic warnings are acknowledged, blocked_unresolved if unsupported/failed', () => {
    const inventory: SourceInventoryObject[] = [
      { id: 'o1', fileName: 'a.sql', schema: null, name: 'events', kind: 'table', startLine: 1, endLine: 3, sourceSql: 'CREATE TABLE events (dt DATE);', dependencies: [] }
    ]
    const units: ConvertedUnitResult[] = [
      {
        objectId: 'o1',
        objectName: 'events',
        kind: 'table',
        targetSql: 'CREATE TABLE events (dt TIMESTAMP(0));',
        overallStatus: 'needs_semantic_review',
        appliedRules: [],
        warnings: [
          {
            ruleId: 'ORA_DATE_TIME',
            objectId: 'o1',
            objectName: 'events',
            fileName: 'a.sql',
            line: 1,
            severity: 'warning',
            recommendedStatus: 'needs_semantic_review',
            complexity: 'low',
            message: 'Oracle DATE includes time',
            snippet: 'dt DATE'
          }
        ]
      }
    ]

    const passingValidation = {
      projectId: 'p1',
      targetMode: 'pglite' as const,
      validatedAt: Date.now(),
      passedObjects: 1,
      failedObjects: 0,
      objectResults: [{ objectId: 'o1', objectName: 'events', kind: 'table' as const, ok: true }],
      targetCatalogSummary: { tables: 1, views: 0, routines: 0 },
      testQueryResults: []
    }

    const unackReport = buildMigrationAssessmentReport({
      projectName: 'Demo Migration',
      inventory,
      units,
      validation: passingValidation,
      acknowledgedWarningIds: new Set()
    })
    expect(unackReport.readinessVerdict).toBe('review_required')
    expect(unackReport.unacknowledgedSemanticWarnings).toBe(1)

    const ackReport = buildMigrationAssessmentReport({
      projectName: 'Demo Migration',
      inventory,
      units,
      validation: passingValidation,
      acknowledgedWarningIds: new Set(['o1:ORA_DATE_TIME:1'])
    })
    expect(ackReport.readinessVerdict).toBe('validated_and_reviewed')
    expect(renderAssessmentMarkdown(ackReport)).toContain('validated_and_reviewed')

    // Unsupported object forces blocked_unresolved even if acknowledged
    const blockedReport = buildMigrationAssessmentReport({
      projectName: 'Demo Migration',
      inventory,
      units: [{ ...units[0], overallStatus: 'unsupported' }],
      validation: passingValidation,
      acknowledgedWarningIds: new Set(['o1:ORA_DATE_TIME:1'])
    })
    expect(blockedReport.readinessVerdict).toBe('blocked_unresolved')
  })
})
