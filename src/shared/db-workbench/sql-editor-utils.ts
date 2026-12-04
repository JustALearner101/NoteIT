import type { DatabaseCatalogSnapshot } from './types'

interface SqlStatementSpan {
  from: number
  to: number
  sql: string
  startLine: number
}

function readDollarTag(sql: string, pos: number): string | null {
  if (sql[pos] !== '$') return null
  const rest = sql.slice(pos)
  const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest)
  return match ? match[0] : null
}

/**
 * Splits a multi-statement SQL buffer into spans while respecting:
 * - Single/double/backtick-quoted literals and identifiers
 * - Single-line (--) and block (/* *\/) comments
 * - PostgreSQL dollar-quoted strings ($$ ... $$, $body$ ... $body$)
 * - Procedural BEGIN ... END blocks (Oracle PL/SQL, MSSQL, MySQL)
 */
export function splitSqlStatements(docText: string): SqlStatementSpan[] {
  const spans: SqlStatementSpan[] = []
  const len = docText.length
  let i = 0
  let stmtStart = 0
  let beginDepth = 0

  const pushSpan = (endPos: number): void => {
    const raw = docText.slice(stmtStart, endPos)
    const trimmed = raw.trim()
    if (trimmed.length > 0) {
      const leadingWs = raw.length - raw.trimStart().length
      const startOffset = stmtStart + leadingWs
      const startLine = docText.slice(0, startOffset).split('\n').length
      spans.push({
        from: startOffset,
        to: endPos,
        sql: trimmed,
        startLine
      })
    }
    stmtStart = endPos + 1
  }

  while (i < len) {
    const ch = docText[i]
    const next = i + 1 < len ? docText[i + 1] : ''

    if (ch === '-' && next === '-') {
      i += 2
      while (i < len && docText[i] !== '\n') i++
      continue
    }

    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(docText[i] === '*' && docText[i + 1] === '/')) i++
      i += 2
      continue
    }

    if (ch === "'") {
      i++
      while (i < len) {
        if (docText[i] === "'" && docText[i + 1] === "'") {
          i += 2
          continue
        }
        if (docText[i] === "'") {
          i++
          break
        }
        i++
      }
      continue
    }

    if (ch === '"') {
      i++
      while (i < len) {
        if (docText[i] === '"' && docText[i + 1] === '"') {
          i += 2
          continue
        }
        if (docText[i] === '"') {
          i++
          break
        }
        i++
      }
      continue
    }

    if (ch === '`') {
      i++
      while (i < len && docText[i] !== '`') i++
      i++
      continue
    }

    if (ch === '$') {
      const tag = readDollarTag(docText, i)
      if (tag) {
        i += tag.length
        const closeIdx = docText.indexOf(tag, i)
        if (closeIdx === -1) {
          i = len
        } else {
          i = closeIdx + tag.length
        }
        continue
      }
    }

    // Word token check for BEGIN ... END;
    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1
      while (end < len && /[A-Za-z0-9_$]/.test(docText[end])) end++
      const word = docText.slice(i, end).toUpperCase()
      if (word === 'BEGIN') {
        beginDepth++
      } else if (word === 'END' && beginDepth > 0) {
        beginDepth--
        // If END is immediately followed by ; and depth returned to 0, keep END; together
        let look = end
        while (look < len && /\s/.test(docText[look])) look++
        if (beginDepth === 0 && docText[look] === ';') {
          pushSpan(look + 1)
          i = look + 1
          continue
        }
      }
      i = end
      continue
    }

    if (ch === ';' && beginDepth === 0) {
      pushSpan(i)
      i++
      continue
    }

    i++
  }

  if (stmtStart < len) {
    pushSpan(len)
  }

  return spans
}

export function resolveActiveSqlStatement(
  docText: string,
  cursorOffset: number,
  selection?: { from: number; to: number }
): { sql: string; startLine: number } {
  if (selection && selection.to > selection.from) {
    const selectedText = docText.slice(selection.from, selection.to).trim()
    if (selectedText.length > 0) {
      const startLine = docText.slice(0, selection.from).split('\n').length
      return { sql: selectedText.replace(/;\s*$/, ''), startLine }
    }
  }

  const spans = splitSqlStatements(docText)
  if (spans.length === 0) {
    return { sql: '', startLine: 1 }
  }

  const match =
    spans.find((s) => cursorOffset >= s.from && cursorOffset <= s.to + 1) ??
    spans.find((s) => s.from >= cursorOffset) ??
    spans[spans.length - 1]

  const sql = /\bEND\s*;\s*$/i.test(match.sql)
    ? match.sql.trim()
    : match.sql.replace(/;\s*$/, '')

  return {
    sql,
    startLine: match.startLine
  }
}

/**
 * Extracts unique `:named` and `$1` positional bind parameters outside strings,
 * quoted identifiers, comments, dollar-quoted blocks, and PostgreSQL `::type` casts.
 */
export function extractSqlBindParameters(sql: string): string[] {
  const seen = new Set<string>()
  const ordered: string[] = []
  const len = sql.length
  let i = 0

  while (i < len) {
    const ch = sql[i]
    const next = i + 1 < len ? sql[i + 1] : ''

    if (ch === '-' && next === '-') {
      i += 2
      while (i < len && sql[i] !== '\n') i++
      continue
    }

    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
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
      continue
    }

    if (ch === '"' || ch === '`') {
      const quote = ch
      i++
      while (i < len) {
        if (sql[i] === quote && sql[i + 1] === quote) {
          i += 2
          continue
        }
        if (sql[i] === quote) {
          i++
          break
        }
        i++
      }
      continue
    }

    if (ch === '$') {
      const tag = readDollarTag(sql, i)
      if (tag) {
        i += tag.length
        const closeIdx = sql.indexOf(tag, i)
        i = closeIdx === -1 ? len : closeIdx + tag.length
        continue
      }
      const posMatch = /^\$([1-9][0-9]*)\b/.exec(sql.slice(i))
      if (posMatch) {
        const token = `$${posMatch[1]}`
        if (!seen.has(token)) {
          seen.add(token)
          ordered.push(token)
        }
        i += token.length
        continue
      }
    }

    if (ch === ':') {
      // Ignore PostgreSQL ::cast
      if (next === ':') {
        i += 2
        continue
      }
      const prev = i > 0 ? sql[i - 1] : ''
      if (prev === ':') {
        i++
        continue
      }
      const namedMatch = /^:([A-Za-z_][A-Za-z0-9_]*)/.exec(sql.slice(i))
      if (namedMatch) {
        const name = namedMatch[1]
        if (!seen.has(name)) {
          seen.add(name)
          ordered.push(name)
        }
        i += namedMatch[0].length
        continue
      }
    }

    i++
  }

  return ordered
}

/**
 * Safely interpolates user-supplied parameter values into SQL literals for engines
 * or ad-hoc multi-dialect execution where named parameters are not natively bound.
 */
export function interpolateSqlParameters(sql: string, values: Record<string, string>): string {
  const quoteVal = (raw: string): string => {
    const trimmed = raw.trim()
    if (/^(null|true|false)$/i.test(trimmed)) return trimmed.toUpperCase()
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed
    return `'${raw.replace(/'/g, "''")}'`
  }

  let out = ''
  const len = sql.length
  let i = 0

  while (i < len) {
    const ch = sql[i]
    const next = i + 1 < len ? sql[i + 1] : ''

    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i)
      const sliceEnd = end === -1 ? len : end
      out += sql.slice(i, sliceEnd)
      i = sliceEnd
      continue
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2)
      const sliceEnd = end === -1 ? len : end + 2
      out += sql.slice(i, sliceEnd)
      i = sliceEnd
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const start = i
      i++
      while (i < len) {
        if (sql[i] === ch && sql[i + 1] === ch) {
          i += 2
          continue
        }
        if (sql[i] === ch) {
          i++
          break
        }
        i++
      }
      out += sql.slice(start, i)
      continue
    }
    if (ch === '$') {
      const posMatch = /^\$([1-9][0-9]*)\b/.exec(sql.slice(i))
      if (posMatch && Object.prototype.hasOwnProperty.call(values, posMatch[0])) {
        out += quoteVal(values[posMatch[0]])
        i += posMatch[0].length
        continue
      }
    }
    if (ch === ':' && next !== ':') {
      const prev = i > 0 ? sql[i - 1] : ''
      if (prev !== ':') {
        const namedMatch = /^:([A-Za-z_][A-Za-z0-9_]*)/.exec(sql.slice(i))
        if (namedMatch && Object.prototype.hasOwnProperty.call(values, namedMatch[1])) {
          out += quoteVal(values[namedMatch[1]])
          i += namedMatch[0].length
          continue
        }
      }
    }

    out += ch
    i++
  }

  return out
}

export function catalogToCodeMirrorSchema(catalog: DatabaseCatalogSnapshot | null): {
  schema: Record<string, readonly string[]>
  defaultSchema?: string
} {
  if (!catalog) {
    return { schema: {} }
  }

  const schema: Record<string, string[]> = {}
  let defaultSchema: string | undefined

  for (const sch of catalog.schemas) {
    if (!defaultSchema && (sch.name === 'public' || sch.name === 'main')) {
      defaultSchema = sch.name
    }
    for (const tbl of [...sch.tables, ...sch.views]) {
      const cols = tbl.columns.map((c) => c.name)
      schema[tbl.name] = cols
      schema[`${sch.name}.${tbl.name}`] = cols
    }
  }

  if (!defaultSchema && catalog.schemas[0]) {
    defaultSchema = catalog.schemas[0].name
  }

  return { schema, defaultSchema }
}
