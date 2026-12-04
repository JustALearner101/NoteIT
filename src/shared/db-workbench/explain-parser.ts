import type { DatabaseEngine, NormalizedExplainNode } from './types'

export type ExplainNodeBadge =
  | 'full-scan'
  | 'expensive-join'
  | 'row-estimate-skew'
  | 'index-hit'

export interface AnalyzedExplainNode extends NormalizedExplainNode {
  badges: ExplainNodeBadge[]
  children: AnalyzedExplainNode[]
}

export interface NormalizedExplainPlan {
  engine: DatabaseEngine
  rawPlan: string
  rootNodes: AnalyzedExplainNode[]
}

function classifyBadges(
  operation: string,
  estimatedRows?: number,
  actualRows?: number,
  costEstimate?: number
): ExplainNodeBadge[] {
  const badges: ExplainNodeBadge[] = []
  const opUpper = operation.toUpperCase()

  if (
    opUpper.includes('SEQ SCAN') ||
    opUpper.includes('TABLE ACCESS FULL') ||
    /^SCAN\b/.test(opUpper) ||
    opUpper.includes('FULL TABLE SCAN')
  ) {
    badges.push('full-scan')
  }

  if (
    opUpper.includes('INDEX') ||
    opUpper.includes('USING INDEX') ||
    opUpper.includes('INDEX ONLY SCAN') ||
    opUpper.includes('BITMAP')
  ) {
    badges.push('index-hit')
  }

  if (
    (opUpper.includes('NESTED LOOP') || opUpper.includes('HASH JOIN') || opUpper.includes('MERGE JOIN')) &&
    (costEstimate ?? 0) > 1000
  ) {
    badges.push('expensive-join')
  }

  if (
    typeof estimatedRows === 'number' &&
    typeof actualRows === 'number' &&
    estimatedRows > 0 &&
    (actualRows / estimatedRows >= 10 || estimatedRows / Math.max(actualRows, 1) >= 10)
  ) {
    badges.push('row-estimate-skew')
  }

  return badges
}

function mapPgNode(plan: Record<string, unknown>, id = 'pg-0'): AnalyzedExplainNode {
  const operation = String(plan['Node Type'] ?? 'Step')
  const relation = plan['Relation Name'] ? String(plan['Relation Name']) : undefined
  const costEstimate = typeof plan['Total Cost'] === 'number' ? plan['Total Cost'] : undefined
  const actualTimeMs = typeof plan['Actual Total Time'] === 'number' ? plan['Actual Total Time'] : undefined
  const estimatedRows = typeof plan['Plan Rows'] === 'number' ? plan['Plan Rows'] : undefined
  const actualRows = typeof plan['Actual Rows'] === 'number' ? plan['Actual Rows'] : undefined
  const filter = plan.Filter ? String(plan.Filter) : undefined

  const childrenRaw = Array.isArray(plan.Plans) ? (plan.Plans as Array<Record<string, unknown>>) : []
  return {
    id,
    operation,
    relation,
    costEstimate,
    actualTimeMs,
    estimatedRows,
    actualRows,
    filter,
    badges: classifyBadges(operation, estimatedRows, actualRows, costEstimate),
    children: childrenRaw.map((child, idx) => mapPgNode(child, `${id}.${idx}`))
  }
}

export function parseExplainPlan(engine: DatabaseEngine, rawPayload: unknown): NormalizedExplainPlan {
  const rawPlan =
    typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload ?? '', null, 2)

  if (engine === 'postgres' || engine === 'pglite') {
    try {
      const parsed = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload
      if (Array.isArray(parsed)) {
        const rootNodes = parsed
          .filter((item) => item && typeof item === 'object' && 'Plan' in item)
          .map((item: { Plan: Record<string, unknown> }, i) => mapPgNode(item.Plan, `pg-${i}`))
        if (rootNodes.length > 0) {
          return { engine, rawPlan, rootNodes }
        }
      }
    } catch {
      // Fallback to text line parser below
    }
  }

  if (engine === 'sqlite') {
    const lines = rawPlan
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const rootNodes: AnalyzedExplainNode[] = lines.map((line, i) => {
      const parts = line.split('|')
      const detail = parts.length >= 3 ? parts.slice(2).join('|').trim() : line
      return {
        id: `sq-${i}`,
        operation: detail,
        badges: classifyBadges(detail),
        children: []
      }
    })
    return { engine, rawPlan, rootNodes }
  }

  if (engine === 'oracle') {
    const lines = rawPlan.split(/\r?\n/)
    const rootNodes: AnalyzedExplainNode[] = []
    for (const line of lines) {
      if (!line.trim().startsWith('|')) continue
      const cols = line
        .split('|')
        .map((c) => c.trim())
        .filter((_, idx, arr) => idx > 0 && idx < arr.length - 1)
      if (cols.length >= 3 && /^\d+$/.test(cols[0])) {
        const op = cols[1]
        const rel = cols[2] || undefined
        const rowsEst = /^\d+$/.test(cols[3] ?? '') ? Number(cols[3]) : undefined
        const costMatch = /^(\d+)/.exec(cols[5] ?? '')
        const costEst = costMatch ? Number(costMatch[1]) : undefined
        rootNodes.push({
          id: `ora-${cols[0]}`,
          operation: op,
          relation: rel,
          estimatedRows: rowsEst,
          costEstimate: costEst,
          badges: classifyBadges(op, rowsEst, undefined, costEst),
          children: []
        })
      }
    }
    if (rootNodes.length > 0) {
      return { engine, rawPlan, rootNodes }
    }
  }

  // Generic line fallback
  const fallbackLines = rawPlan
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  return {
    engine,
    rawPlan,
    rootNodes: fallbackLines.map((line, i) => ({
      id: `node-${i}`,
      operation: line,
      badges: classifyBadges(line),
      children: []
    }))
  }
}
