import YAML from 'yaml'
import { format as formatSql, type SqlLanguage } from 'sql-formatter'
import type { QuickToolDefinition } from './types'

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue)
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortJsonValue((value as Record<string, unknown>)[key])
    }
    return sorted
  }
  return value
}

function extractLineColumn(input: string, msg: string): { line?: number; column?: number } {
  const posMatch = /position\s+(\d+)/i.exec(msg)
  if (posMatch) {
    const pos = Number(posMatch[1])
    const upTo = input.slice(0, pos)
    const lines = upTo.split('\n')
    return { line: lines.length, column: lines[lines.length - 1].length + 1 }
  }
  const lineColMatch = /line\s+(\d+)(?:.*?column\s+(\d+))?/i.exec(msg)
  if (lineColMatch) {
    return {
      line: Number(lineColMatch[1]),
      column: lineColMatch[2] ? Number(lineColMatch[2]) : undefined
    }
  }
  return {}
}

export const jsonFormatTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.json-format',
    name: 'JSON Formatter & Validator',
    code: 'QT-JSON',
    description: 'Format, minify, validate, and sort keys deterministically.',
    category: 'conversion',
    keywords: ['json', 'prettify', 'minify', 'lint', 'sort'],
    inputContentTypes: ['application/json', 'text/plain'],
    outputContentTypes: ['application/json', 'text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'pretty',
      options: [
        { value: 'pretty', label: 'Pretty Print' },
        { value: 'minify', label: 'Minify' }
      ]
    },
    {
      key: 'indent',
      label: 'Indent',
      type: 'select',
      defaultValue: '2',
      options: [
        { value: '2', label: '2 spaces' },
        { value: '4', label: '4 spaces' }
      ]
    },
    {
      key: 'sortKeys',
      label: 'Sort keys',
      type: 'boolean',
      defaultValue: false
    }
  ],
  sampleInput: '{"service":"billing","active":true,"ports":[8080,8443]}',
  run: (input, options) => {
    if (!input.trim()) {
      return { ok: true, outputText: '', outputContentType: 'application/json' }
    }
    try {
      const parsed = JSON.parse(input)
      const normalized = options.sortKeys ? sortJsonValue(parsed) : parsed
      const spaces = options.mode === 'minify' ? 0 : Number(options.indent ?? 2) || 2
      return {
        ok: true,
        outputText: JSON.stringify(normalized, null, spaces),
        outputContentType: 'application/json'
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        outputText: '',
        outputContentType: 'application/json',
        error: { message, ...extractLineColumn(input, message) }
      }
    }
  }
}

export const yamlJsonTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.yaml-json',
    name: 'YAML / JSON Converter',
    code: 'QT-YAML',
    description: 'Convert between YAML and JSON with syntax diagnostics.',
    category: 'conversion',
    keywords: ['yaml', 'yml', 'json', 'convert'],
    inputContentTypes: ['application/yaml', 'application/json', 'text/plain'],
    outputContentTypes: ['application/json', 'application/yaml', 'text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'direction',
      label: 'Direction',
      type: 'select',
      defaultValue: 'yaml-to-json',
      options: [
        { value: 'yaml-to-json', label: 'YAML to JSON' },
        { value: 'json-to-yaml', label: 'JSON to YAML' }
      ]
    }
  ],
  sampleInput: 'service: billing\nreplicas: 3\nports:\n  - 8080\n  - 8443',
  run: (input, options) => {
    if (!input.trim()) {
      return { ok: true, outputText: '', outputContentType: 'application/json' }
    }
    const dir = options.direction === 'json-to-yaml' ? 'json-to-yaml' : 'yaml-to-json'
    try {
      if (dir === 'yaml-to-json') {
        const parsed = YAML.parse(input, { strict: true })
        return {
          ok: true,
          outputText: JSON.stringify(parsed, null, 2),
          outputContentType: 'application/json'
        }
      }
      const parsed = JSON.parse(input)
      return {
        ok: true,
        outputText: YAML.stringify(parsed),
        outputContentType: 'application/yaml'
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        outputText: '',
        outputContentType: dir === 'yaml-to-json' ? 'application/json' : 'application/yaml',
        error: { message, ...extractLineColumn(input, message) }
      }
    }
  }
}

interface XmlNode {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

function parseXmlNodes(input: string): XmlNode {
  const cleaned = input.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim()
  const stack: XmlNode[] = []
  let root: XmlNode | null = null
  const tokenRegex = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>|([^<]+)/g
  let match: RegExpExecArray | null

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const [, isClose, tagName, attrStr, selfClose, textChunk] = match
    if (textChunk !== undefined) {
      const trimmed = textChunk.trim()
      if (trimmed && stack.length > 0) {
        const cur = stack[stack.length - 1]
        cur.text = cur.text ? `${cur.text} ${trimmed}` : trimmed
      }
      continue
    }
    if (isClose) {
      const top = stack.pop()
      if (!top || top.tag !== tagName) {
        throw new Error(`Mismatched XML closing tag </${tagName}>`)
      }
    } else {
      const attrs: Record<string, string> = {}
      const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g
      let am: RegExpExecArray | null
      while ((am = attrRegex.exec(attrStr)) !== null) {
        attrs[am[1]] = am[2]
      }
      const node: XmlNode = { tag: tagName, attrs, children: [], text: '' }
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node)
      } else if (!root) {
        root = node
      }
      if (!selfClose) {
        stack.push(node)
      }
    }
  }

  if (stack.length > 0) {
    throw new Error(`Unclosed XML tag <${stack[stack.length - 1].tag}>`)
  }
  if (!root) {
    throw new Error('Empty or invalid XML document')
  }
  return root
}

function xmlNodeToObject(node: XmlNode): unknown {
  const obj: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node.attrs)) {
    obj[`@${k}`] = v
  }
  for (const child of node.children) {
    const val = xmlNodeToObject(child)
    if (child.tag in obj) {
      const existing = obj[child.tag]
      obj[child.tag] = Array.isArray(existing) ? [...existing, val] : [existing, val]
    } else {
      obj[child.tag] = val
    }
  }
  if (node.text) {
    if (Object.keys(obj).length === 0) return node.text
    obj['#text'] = node.text
  }
  return obj
}

function formatXmlNode(node: XmlNode, depth: number = 0): string {
  const pad = '  '.repeat(depth)
  const attrText = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('')
  if (node.children.length === 0 && !node.text) {
    return `${pad}<${node.tag}${attrText} />`
  }
  if (node.children.length === 0) {
    return `${pad}<${node.tag}${attrText}>${node.text}</${node.tag}>`
  }
  const inner = node.children.map((c) => formatXmlNode(c, depth + 1)).join('\n')
  return `${pad}<${node.tag}${attrText}>\n${inner}\n${pad}</${node.tag}>`
}

export const xmlJsonTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.xml-json',
    name: 'XML Formatter & Converter',
    code: 'QT-XML',
    description: 'Pretty-print XML or convert XML structures into JSON.',
    category: 'conversion',
    keywords: ['xml', 'json', 'format', 'markup'],
    inputContentTypes: ['application/xml', 'text/plain'],
    outputContentTypes: ['application/json', 'application/xml', 'text/plain'],
    producesArtifactType: 'code.source'
  },
  options: [
    {
      key: 'mode',
      label: 'Mode',
      type: 'select',
      defaultValue: 'format',
      options: [
        { value: 'format', label: 'Pretty-print XML' },
        { value: 'xml-to-json', label: 'XML to JSON' }
      ]
    }
  ],
  sampleInput: '<service id="1"><name>Billing</name><port>8080</port></service>',
  run: (input, options) => {
    if (!input.trim()) {
      return { ok: true, outputText: '', outputContentType: 'application/xml' }
    }
    try {
      const tree = parseXmlNodes(input)
      if (options.mode === 'xml-to-json') {
        return {
          ok: true,
          outputText: JSON.stringify({ [tree.tag]: xmlNodeToObject(tree) }, null, 2),
          outputContentType: 'application/json'
        }
      }
      return {
        ok: true,
        outputText: formatXmlNode(tree),
        outputContentType: 'application/xml'
      }
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : String(err) }
      }
    }
  }
}

function parseCsvRows(input: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  let i = 0

  while (i < input.length) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      cell += ch
      i += 1
      continue
    }

    if (ch === '"') {
      inQuotes = true
      i += 1
      continue
    }
    if (ch === delimiter) {
      row.push(cell)
      cell = ''
      i += 1
      continue
    }
    if (ch === '\r' && input[i + 1] === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i += 2
      continue
    }
    if (ch === '\n' || ch === '\r') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i += 1
      continue
    }
    cell += ch
    i += 1
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted CSV field')
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function escapeCsvCell(value: unknown, delimiter: string): string {
  const str = value === null || value === undefined ? '' : String(value)
  if (str.includes('"') || str.includes(delimiter) || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export const csvJsonTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.csv-json',
    name: 'CSV / JSON Converter',
    code: 'QT-CSV',
    description: 'Convert RFC 4180 CSV or TSV data to and from JSON arrays.',
    category: 'conversion',
    keywords: ['csv', 'tsv', 'json', 'table', 'rfc4180'],
    inputContentTypes: ['text/csv', 'application/json', 'text/plain'],
    outputContentTypes: ['application/json', 'text/csv', 'text/plain'],
    producesArtifactType: 'data.csv'
  },
  options: [
    {
      key: 'direction',
      label: 'Direction',
      type: 'select',
      defaultValue: 'csv-to-json',
      options: [
        { value: 'csv-to-json', label: 'CSV to JSON' },
        { value: 'json-to-csv', label: 'JSON to CSV' }
      ]
    },
    {
      key: 'delimiter',
      label: 'Delimiter',
      type: 'select',
      defaultValue: ',',
      options: [
        { value: ',', label: 'Comma (,)' },
        { value: ';', label: 'Semicolon (;)' },
        { value: '\t', label: 'Tab (TSV)' }
      ]
    }
  ],
  sampleInput: 'id,name,role\n1,"Alice, M.",Engineer\n2,Bob,Designer',
  run: (input, options) => {
    if (!input.trim()) {
      return { ok: true, outputText: '', outputContentType: 'application/json' }
    }
    const delimiter = typeof options.delimiter === 'string' && options.delimiter ? options.delimiter : ','
    const dir = options.direction === 'json-to-csv' ? 'json-to-csv' : 'csv-to-json'

    try {
      if (dir === 'csv-to-json') {
        const rows = parseCsvRows(input.trimEnd(), delimiter)
        if (rows.length === 0) {
          return { ok: true, outputText: '[]', outputContentType: 'application/json' }
        }
        const headers = rows[0]
        const objects = rows.slice(1).map((r) => {
          const obj: Record<string, string> = {}
          headers.forEach((h, idx) => {
            obj[h || `col_${idx + 1}`] = r[idx] ?? ''
          })
          return obj
        })
        return {
          ok: true,
          outputText: JSON.stringify(objects, null, 2),
          outputContentType: 'application/json',
          structuredMeta: { rowCount: objects.length, columnCount: headers.length }
        }
      }

      const parsed = JSON.parse(input)
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return { ok: true, outputText: '', outputContentType: 'text/csv' }
      }
      const headers = Array.from(
        new Set(
          parsed.flatMap((item) =>
            item && typeof item === 'object' ? Object.keys(item as Record<string, unknown>) : []
          )
        )
      )
      const lines = [
        headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
        ...parsed.map((item) =>
          headers
            .map((h) =>
              escapeCsvCell(
                item && typeof item === 'object' ? (item as Record<string, unknown>)[h] : '',
                delimiter
              )
            )
            .join(delimiter)
        )
      ]
      return {
        ok: true,
        outputText: lines.join('\n'),
        outputContentType: 'text/csv'
      }
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'text/plain',
        error: { message: err instanceof Error ? err.message : String(err) }
      }
    }
  }
}

export const sqlFormatTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.sql-format',
    name: 'SQL Formatter',
    code: 'QT-SQL',
    description: 'Format SQL queries for PostgreSQL, Oracle PL/SQL, MySQL, SQLite, and T-SQL.',
    category: 'conversion',
    keywords: ['sql', 'format', 'postgres', 'oracle', 'mysql', 'sqlite'],
    inputContentTypes: ['application/sql', 'text/plain'],
    outputContentTypes: ['application/sql', 'text/plain'],
    producesArtifactType: 'database.query'
  },
  options: [
    {
      key: 'dialect',
      label: 'Dialect',
      type: 'select',
      defaultValue: 'postgresql',
      options: [
        { value: 'postgresql', label: 'PostgreSQL' },
        { value: 'plsql', label: 'Oracle PL/SQL' },
        { value: 'mysql', label: 'MySQL' },
        { value: 'sqlite', label: 'SQLite' },
        { value: 'tsql', label: 'SQL Server (T-SQL)' }
      ]
    },
    {
      key: 'uppercase',
      label: 'Uppercase keywords',
      type: 'boolean',
      defaultValue: true
    }
  ],
  sampleInput: 'select u.id, u.email, count(o.id) as orders from users u left join orders o on o.user_id = u.id group by u.id, u.email order by orders desc;',
  run: (input, options) => {
    if (!input.trim()) {
      return { ok: true, outputText: '', outputContentType: 'application/sql' }
    }
    try {
      const language = (typeof options.dialect === 'string'
        ? options.dialect
        : 'postgresql') as SqlLanguage
      const formatted = formatSql(input, {
        language,
        keywordCase: options.uppercase === false ? 'preserve' : 'upper',
        tabWidth: 2
      })
      return {
        ok: true,
        outputText: formatted,
        outputContentType: 'application/sql'
      }
    } catch (err) {
      return {
        ok: false,
        outputText: '',
        outputContentType: 'application/sql',
        error: { message: err instanceof Error ? err.message : String(err) }
      }
    }
  }
}

export const textDiffTool: QuickToolDefinition = {
  manifest: {
    id: 'qt.text-diff',
    name: 'Text & JSON Diff',
    code: 'QT-DIFF',
    description: 'Compare two text or JSON blocks side-by-side with line change counts.',
    category: 'text',
    keywords: ['diff', 'compare', 'merge', 'json'],
    inputContentTypes: ['text/plain', 'application/json'],
    outputContentTypes: ['text/plain'],
    producesArtifactType: 'code.diff'
  },
  options: [
    {
      key: 'compareWith',
      label: 'Modified Text',
      type: 'textarea',
      defaultValue: '',
      placeholder: 'Paste modified text to compare against input…'
    }
  ],
  sampleInput: 'line 1\nline 2\nline 3',
  run: (input, options) => {
    const right = typeof options.compareWith === 'string' ? options.compareWith : ''
    const leftLines = input.split(/\r?\n/)
    const rightLines = right.split(/\r?\n/)
    const maxLen = Math.max(leftLines.length, rightLines.length)
    const out: string[] = []
    let added = 0
    let removed = 0

    for (let i = 0; i < maxLen; i++) {
      const l = leftLines[i]
      const r = rightLines[i]
      if (l === r) {
        if (l !== undefined) out.push(` ${l}`)
      } else {
        if (l !== undefined) {
          out.push(`-${l}`)
          removed++
        }
        if (r !== undefined) {
          out.push(`+${r}`)
          added++
        }
      }
    }

    return {
      ok: true,
      outputText: out.join('\n'),
      outputContentType: 'text/plain',
      structuredMeta: { added, removed, leftLines: leftLines.length, rightLines: rightLines.length }
    }
  }
}
