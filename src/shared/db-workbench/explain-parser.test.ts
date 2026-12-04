import { describe, expect, it } from 'vitest'
import { parseExplainPlan } from './explain-parser'

describe('Multi-Dialect Explain Plan Parser', () => {
  it('parses PostgreSQL EXPLAIN (ANALYZE, FORMAT JSON) and flags Seq Scan + 20x row skew', () => {
    const pgJson = JSON.stringify([
      {
        Plan: {
          'Node Type': 'Nested Loop',
          'Total Cost': 412.5,
          'Plan Rows': 10,
          'Actual Rows': 250,
          'Actual Total Time': 8.4,
          Plans: [
            {
              'Node Type': 'Seq Scan',
              'Relation Name': 'customers',
              'Total Cost': 25.0,
              'Plan Rows': 100,
              'Actual Rows': 100,
              'Actual Total Time': 1.2,
              Filter: '(active = true)'
            },
            {
              'Node Type': 'Index Scan',
              'Relation Name': 'orders',
              'Total Cost': 12.0,
              'Plan Rows': 5,
              'Actual Rows': 5,
              'Actual Total Time': 0.5
            }
          ]
        }
      }
    ])

    const parsed = parseExplainPlan('postgres', pgJson)
    expect(parsed.engine).toBe('postgres')
    expect(parsed.rootNodes).toHaveLength(1)
    const root = parsed.rootNodes[0]
    expect(root.operation).toBe('Nested Loop')
    expect(root.badges).toContain('row-estimate-skew')
    expect(root.children[0].operation).toBe('Seq Scan')
    expect(root.children[0].badges).toContain('full-scan')
    expect(root.children[1].badges).toContain('index-hit')
  })

  it('parses SQLite EXPLAIN QUERY PLAN and Oracle DBMS_XPLAN text output', () => {
    const sqliteRaw = ['0|0|SCAN orders', '1|0|SEARCH customers USING INDEX idx_cust_id (id=?)'].join('\n')
    const sqlitePlan = parseExplainPlan('sqlite', sqliteRaw)
    expect(sqlitePlan.rootNodes[0].badges).toContain('full-scan')
    expect(sqlitePlan.rootNodes[1].badges).toContain('index-hit')

    const oraRaw = [
      '--------------------------------------------------------------------------',
      '| Id  | Operation          | Name      | Rows  | Bytes | Cost (%CPU)|',
      '--------------------------------------------------------------------------',
      '|   0 | SELECT STATEMENT   |           |   100 |  4200 |    15   (0)|',
      '|   1 |  TABLE ACCESS FULL | EMPLOYEES |   100 |  4200 |    15   (0)|',
      '--------------------------------------------------------------------------'
    ].join('\n')
    const oraPlan = parseExplainPlan('oracle', oraRaw)
    expect(oraPlan.rootNodes.some((n) => n.operation.includes('TABLE ACCESS FULL') && n.badges.includes('full-scan'))).toBe(true)
  })
})
