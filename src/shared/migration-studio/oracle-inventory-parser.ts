import type { MigrationObjectKind, SourceInventoryObject } from './types'

const Q_PAIR_END: Record<string, string> = {
  '[': ']',
  '(': ')',
  '{': '}',
  '<': '>'
}

function skipQQuote(sql: string, pos: number): number | null {
  if (
    (sql[pos] === 'q' || sql[pos] === 'Q') &&
    sql[pos + 1] === "'" &&
    pos + 2 < sql.length
  ) {
    const opener = sql[pos + 2]
    const closer = Q_PAIR_END[opener] ?? opener
    const endToken = `${closer}'`
    const closeIdx = sql.indexOf(endToken, pos + 3)
    return closeIdx === -1 ? sql.length : closeIdx + 2
  }
  return null
}

/**
 * Splits Oracle SQL / PL/SQL scripts cleanly while respecting:
 * - q'[...]' / q'(...)' / q'{...}' / q'<...>' / q'X...X' quote literals
 * - Single/double quotes, -- comments, /* *\/ comments
 * - PL/SQL CREATE PACKAGE / PROCEDURE / FUNCTION / TRIGGER / TYPE & BEGIN..END; blocks
 * - Standalone SQL*Plus `/` line terminators
 */
export function splitOracleStatements(content: string): Array<{
  sql: string
  startLine: number
  endLine: number
}> {
  const results: Array<{ sql: string; startLine: number; endLine: number }> = []
  const len = content.length
  let i = 0
  let stmtStart = 0
  let beginDepth = 0
  let inPlsqlHeader = false

  const emit = (endPos: number): void => {
    const raw = content.slice(stmtStart, endPos)
    const trimmed = raw.trim()
    if (trimmed.length > 0 && trimmed !== '/') {
      const lead = raw.length - raw.trimStart().length
      const startOffset = stmtStart + lead
      const startLine = content.slice(0, startOffset).split('\n').length
      const endLine = content.slice(0, endPos).split('\n').length
      results.push({ sql: trimmed, startLine, endLine })
    }
    stmtStart = endPos + 1
    beginDepth = 0
    inPlsqlHeader = false
  }

  while (i < len) {
    const ch = content[i]
    const next = i + 1 < len ? content[i + 1] : ''

    // Standalone `/` on its own line
    if (ch === '/' && (i === 0 || content[i - 1] === '\n')) {
      let k = i + 1
      while (k < len && (content[k] === ' ' || content[k] === '\t' || content[k] === '\r')) k++
      if (k === len || content[k] === '\n') {
        emit(i)
        i = k + 1
        stmtStart = i
        continue
      }
    }

    if (ch === '-' && next === '-') {
      i += 2
      while (i < len && content[i] !== '\n') i++
      continue
    }

    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(content[i] === '*' && content[i + 1] === '/')) i++
      i += 2
      continue
    }

    const qEnd = skipQQuote(content, i)
    if (qEnd !== null) {
      i = qEnd
      continue
    }

    if (ch === "'") {
      i++
      while (i < len) {
        if (content[i] === "'" && content[i + 1] === "'") {
          i += 2
          continue
        }
        if (content[i] === "'") {
          i++
          break
        }
        i++
      }
      continue
    }

    if (ch === '"') {
      i++
      while (i < len && content[i] !== '"') i++
      i++
      continue
    }

    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1
      while (end < len && /[A-Za-z0-9_$#]/.test(content[end])) end++
      const word = content.slice(i, end).toUpperCase()

      if (word === 'PACKAGE' || word === 'PROCEDURE' || word === 'FUNCTION' || word === 'TRIGGER') {
        const prefix = content.slice(stmtStart, end).toUpperCase()
        if (/CREATE\s+(OR\s+REPLACE\s+)?(EDITIONABLE\s+|NONEDITIONABLE\s+)?/.test(prefix)) {
          inPlsqlHeader = true
        }
      }

      if (word === 'BEGIN' || word === 'CASE') {
        beginDepth++
      } else if (word === 'END') {
        if (beginDepth > 0) {
          beginDepth--
        } else if (inPlsqlHeader) {
          inPlsqlHeader = false
        }
      }

      i = end
      continue
    }

    if (ch === ';' && beginDepth === 0 && !inPlsqlHeader) {
      emit(i)
      i++
      continue
    }

    i++
  }

  if (stmtStart < len) {
    emit(len)
  }

  return results
}

function stripQuotedAndComments(sql: string): string {
  let out = ''
  let i = 0
  const len = sql.length
  while (i < len) {
    const ch = sql[i]
    const next = i + 1 < len ? sql[i + 1] : ''
    if (ch === '-' && next === '-') {
      while (i < len && sql[i] !== '\n') i++
      out += ' '
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }
    const qEnd = skipQQuote(sql, i)
    if (qEnd !== null) {
      i = qEnd
      out += ' __STR__ '
      continue
    }
    if (ch === "'") {
      i++
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2
          continue
        }
        if (sql[i] === "'") {
          i++
          break
        }
        i++
      }
      out += ' __STR__ '
      continue
    }
    out += ch
    i++
  }
  return out
}

function parseQualifiedName(token: string): { schema: string | null; name: string } {
  const cleaned = token.replace(/"/g, '').trim()
  const parts = cleaned.split('.')
  if (parts.length >= 2) {
    return { schema: parts[0], name: parts[1] }
  }
  return { schema: null, name: cleaned }
}

function countTableColumns(sql: string): number {
  const open = sql.indexOf('(')
  const close = sql.lastIndexOf(')')
  if (open === -1 || close <= open) return 0
  const body = sql.slice(open + 1, close)
  let depth = 0
  let count = 0
  let cur = ''
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      if (cur.trim() && !/^(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(cur.trim())) {
        count++
      }
      cur = ''
      continue
    }
    cur += ch
  }
  if (cur.trim() && !/^(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(cur.trim())) {
    count++
  }
  return count
}

function extractDependencies(cleanedSql: string, selfName: string): string[] {
  const deps = new Set<string>()
  const re = /\b(?:FROM|JOIN|REFERENCES|INTO|ON)\s+([A-Za-z_][A-Za-z0-9_$#."]*)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(cleanedSql)) !== null) {
    const target = parseQualifiedName(m[1]).name
    if (
      target &&
      target.toLowerCase() !== selfName.toLowerCase() &&
      !/^(DUAL|VALUES|SELECT|SET)$/i.test(target)
    ) {
      deps.add(target)
    }
  }
  return Array.from(deps)
}

function classifyStatement(
  stmtSql: string
): { kind: MigrationObjectKind; schema: string | null; name: string; columnCount?: number } | null {
  const cleaned = stripQuotedAndComments(stmtSql).trim()

  const checks: Array<[RegExp, MigrationObjectKind]> = [
    [/^CREATE\s+(?:GLOBAL\s+TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_.$#"]+)/i, 'table'],
    [/^CREATE\s+SEQUENCE\s+([A-Za-z0-9_.$#"]+)/i, 'sequence'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?MATERIALIZED\s+VIEW\s+([A-Za-z0-9_.$#"]+)/i, 'materialized_view'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:FORCE\s+)?VIEW\s+([A-Za-z0-9_.$#"]+)/i, 'view'],
    [/^CREATE\s+(?:UNIQUE\s+|BITMAP\s+)?INDEX\s+([A-Za-z0-9_.$#"]+)/i, 'index'],
    [/^ALTER\s+TABLE\s+[A-Za-z0-9_.$#"]+\s+ADD\s+CONSTRAINT\s+([A-Za-z0-9_.$#"]+)/i, 'constraint'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?PACKAGE\s+BODY\s+([A-Za-z0-9_.$#"]+)/i, 'package_body'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?PACKAGE\s+([A-Za-z0-9_.$#"]+)/i, 'package_spec'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([A-Za-z0-9_.$#"]+)/i, 'function'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?PROCEDURE\s+([A-Za-z0-9_.$#"]+)/i, 'procedure'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?TRIGGER\s+([A-Za-z0-9_.$#"]+)/i, 'trigger'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?TYPE\s+(?:BODY\s+)?([A-Za-z0-9_.$#"]+)/i, 'type'],
    [/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:PUBLIC\s+)?SYNONYM\s+([A-Za-z0-9_.$#"]+)/i, 'synonym'],
    [/^CREATE\s+(?:SHARED\s+)?(?:PUBLIC\s+)?DATABASE\s+LINK\s+([A-Za-z0-9_.$#"]+)/i, 'db_link']
  ]

  for (const [re, kind] of checks) {
    const m = re.exec(cleaned)
    if (m) {
      const { schema, name } = parseQualifiedName(m[1])
      return {
        kind,
        schema,
        name,
        columnCount: kind === 'table' ? countTableColumns(stmtSql) : undefined
      }
    }
  }

  // DBMS_SCHEDULER.CREATE_JOB
  const jobMatch = /DBMS_SCHEDULER\.CREATE_JOB\s*\([^)]*job_name\s*=>\s*'([^']+)'/i.exec(stmtSql)
  if (jobMatch) {
    return { kind: 'job', schema: null, name: jobMatch[1] }
  }

  return null
}

export function extractOracleObjectInventory(
  files: Array<{ fileName: string; content: string }>
): SourceInventoryObject[] {
  const inventory: SourceInventoryObject[] = []
  let seqIdx = 0

  for (const file of files) {
    const stmts = splitOracleStatements(file.content)
    for (const stmt of stmts) {
      const classified = classifyStatement(stmt.sql)
      if (!classified) continue
      seqIdx++
      const cleaned = stripQuotedAndComments(stmt.sql)
      inventory.push({
        id: `mig-obj-${seqIdx}-${classified.kind}-${classified.name}`,
        fileName: file.fileName,
        schema: classified.schema,
        name: classified.name,
        kind: classified.kind,
        startLine: stmt.startLine,
        endLine: stmt.endLine,
        sourceSql: stmt.sql,
        columnCount: classified.columnCount,
        dependencies: extractDependencies(cleaned, classified.name)
      })
    }
  }

  return inventory
}
