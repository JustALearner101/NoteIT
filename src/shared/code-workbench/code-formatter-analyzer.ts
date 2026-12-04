import { createTwoFilesPatch } from 'diff'
import { format as formatSql, type SqlLanguage } from 'sql-formatter'
import YAML from 'yaml'

export type SupportedCodeLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'java'
  | 'csharp'
  | 'go'
  | 'sql'
  | 'bash'
  | 'powershell'
  | 'html'
  | 'css'
  | 'json'
  | 'yaml'
  | 'xml'
  | 'markdown'
  | 'plaintext'

export interface FormatCodeOptions {
  tabWidth?: number
  useTabs?: boolean
  lineEnding?: 'lf' | 'crlf'
  sqlDialect?: 'postgresql' | 'plsql' | 'mysql' | 'sqlite' | 'transactsql'
}

export interface CodeDiagnostic {
  line: number
  severity: 'error' | 'warning'
  message: string
}

export interface CodeAnalysisResult {
  lineCount: number
  nonEmptyLines: number
  importCount: number
  maxNestingDepth: number
  estimatedCyclomaticComplexity: number
  diagnostics: CodeDiagnostic[]
}

function applyLineEnding(text: string, lineEnding: 'lf' | 'crlf'): string {
  const lf = text.replace(/\r\n/g, '\n')
  return lineEnding === 'crlf' ? lf.replace(/\n/g, '\r\n') : lf
}

function formatXmlBasic(xml: string, indentStr: string): string {
  const tokens = xml
    .replace(/>\s+</g, '><')
    .trim()
    .split(/(?=<)|(?<=>)/)
    .map((t) => t.trim())
    .filter(Boolean)
  let depth = 0
  const out: string[] = []
  for (const token of tokens) {
    if (token.startsWith('</')) {
      depth = Math.max(0, depth - 1)
      out.push(indentStr.repeat(depth) + token)
    } else if (token.startsWith('<') && !token.startsWith('<?') && !token.startsWith('<!') && !token.endsWith('/>')) {
      out.push(indentStr.repeat(depth) + token)
      depth++
    } else {
      out.push(indentStr.repeat(depth) + token)
    }
  }
  return out.join('\n')
}

export async function formatCodeSnippet(
  code: string,
  lang: SupportedCodeLanguage,
  opts: FormatCodeOptions = {}
): Promise<{ ok: boolean; formatted: string; error?: string }> {
  const tabWidth = opts.tabWidth ?? 2
  const useTabs = opts.useTabs ?? false
  const lineEnding = opts.lineEnding ?? 'lf'

  if (!code.trim()) {
    return { ok: true, formatted: '' }
  }

  try {
    if (lang === 'json') {
      const parsed = JSON.parse(code)
      const indent = useTabs ? '\t' : tabWidth
      return {
        ok: true,
        formatted: applyLineEnding(JSON.stringify(parsed, null, indent) + '\n', lineEnding)
      }
    }

    if (lang === 'sql') {
      const formatted = formatSql(code, {
        language: (opts.sqlDialect ?? 'postgresql') as SqlLanguage,
        tabWidth,
        useTabs
      })
      return { ok: true, formatted: applyLineEnding(formatted, lineEnding) }
    }

    if (lang === 'xml') {
      const indent = useTabs ? '\t' : ' '.repeat(tabWidth)
      return { ok: true, formatted: applyLineEnding(formatXmlBasic(code, indent), lineEnding) }
    }

    if (
      lang === 'typescript' ||
      lang === 'javascript' ||
      lang === 'yaml' ||
      lang === 'html' ||
      lang === 'css' ||
      lang === 'markdown'
    ) {
      const prettierMod = await import('prettier/standalone')
      const prettier = prettierMod.default ?? prettierMod
      const plugins: unknown[] = []
      let parser = 'babel'

      if (lang === 'typescript') {
        const [tsPlugin, estreePlugin] = await Promise.all([
          import('prettier/plugins/typescript'),
          import('prettier/plugins/estree')
        ])
        plugins.push(tsPlugin.default ?? tsPlugin, estreePlugin.default ?? estreePlugin)
        parser = 'typescript'
      } else if (lang === 'javascript') {
        const [babelPlugin, estreePlugin] = await Promise.all([
          import('prettier/plugins/babel'),
          import('prettier/plugins/estree')
        ])
        plugins.push(babelPlugin.default ?? babelPlugin, estreePlugin.default ?? estreePlugin)
        parser = 'babel'
      } else if (lang === 'yaml') {
        const yamlPlugin = await import('prettier/plugins/yaml')
        plugins.push(yamlPlugin.default ?? yamlPlugin)
        parser = 'yaml'
      } else if (lang === 'html') {
        const htmlPlugin = await import('prettier/plugins/html')
        plugins.push(htmlPlugin.default ?? htmlPlugin)
        parser = 'html'
      } else if (lang === 'css') {
        const cssPlugin = await import('prettier/plugins/postcss')
        plugins.push(cssPlugin.default ?? cssPlugin)
        parser = 'css'
      } else if (lang === 'markdown') {
        const mdPlugin = await import('prettier/plugins/markdown')
        plugins.push(mdPlugin.default ?? mdPlugin)
        parser = 'markdown'
      }

      const formatted = await prettier.format(code, {
        parser,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        plugins: plugins as any,
        tabWidth,
        useTabs,
        endOfLine: lineEnding
      })
      return { ok: true, formatted: applyLineEnding(formatted, lineEnding) }
    }

    // For python/java/csharp/go/bash/powershell/plaintext: normalize trailing whitespace & line endings
    const normalized = code
      .split(/\r?\n/)
      .map((l) => l.replace(/[ \t]+$/, ''))
      .join('\n')
    return { ok: true, formatted: applyLineEnding(normalized, lineEnding) }
  } catch (err) {
    return {
      ok: false,
      formatted: code,
      error: err instanceof Error ? err.message : 'Formatting failed'
    }
  }
}

export function analyzeCodeSnippet(code: string, lang: SupportedCodeLanguage): CodeAnalysisResult {
  const lines = code.split(/\r?\n/)
  const lineCount = code.length === 0 ? 0 : lines.length
  const nonEmptyLines = lines.filter((l) => l.trim().length > 0).length
  const diagnostics: CodeDiagnostic[] = []

  const importCount = lines.filter((l) =>
    /^\s*(import\s+|from\s+\S+\s+import|using\s+|package\s+|require\s*\(|#include\s+)/.test(l)
  ).length

  if (lang === 'json' && code.trim()) {
    try {
      JSON.parse(code)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON'
      const posMatch = /position\s+(\d+)/i.exec(msg)
      const line = posMatch
        ? code.slice(0, Number(posMatch[1])).split(/\r?\n/).length
        : 1
      diagnostics.push({ line, severity: 'error', message: msg })
    }
  } else if (lang === 'yaml' && code.trim()) {
    try {
      YAML.parse(code, { strict: true })
    } catch (err) {
      const yamlErr = err as { message?: string; linePos?: { line: number }[] }
      diagnostics.push({
        line: yamlErr.linePos?.[0]?.line ?? 1,
        severity: 'error',
        message: yamlErr.message ?? 'Invalid YAML syntax'
      })
    }
  }

  // Bracket nesting & balance scan (skipping simple quoted strings and // line comments)
  let depth = 0
  let maxNestingDepth = 0
  const stack: { ch: string; line: number }[] = []
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' }
  const closers: Record<string, string> = { '}': '{', ')': '(', ']': '[' }

  if (lang !== 'plaintext' && lang !== 'markdown') {
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const lineText = lines[lineIdx]
      let inQuote: string | null = null
      for (let i = 0; i < lineText.length; i++) {
        const ch = lineText[i]
        const prev = i > 0 ? lineText[i - 1] : ''
        if (inQuote) {
          if (ch === inQuote && prev !== '\\') inQuote = null
          continue
        }
        if (ch === '/' && lineText[i + 1] === '/') break
        if (ch === '"' || ch === "'" || ch === '`') {
          inQuote = ch
          continue
        }
        if (ch in pairs) {
          stack.push({ ch, line: lineIdx + 1 })
          depth++
          if (depth > maxNestingDepth) maxNestingDepth = depth
        } else if (ch in closers) {
          const top = stack[stack.length - 1]
          if (!top || top.ch !== closers[ch]) {
            diagnostics.push({
              line: lineIdx + 1,
              severity: 'error',
              message: `Unexpected closing "${ch}"`
            })
          } else {
            stack.pop()
            depth = Math.max(0, depth - 1)
          }
        }
      }
    }
    for (const unclosed of stack) {
      diagnostics.push({
        line: unclosed.line,
        severity: 'error',
        message: `Unclosed "${unclosed.ch}"`
      })
    }
  }

  // Cyclomatic complexity approximation
  const branchMatches =
    code.match(/\b(if|else\s+if|for|while|case|catch|elif|when)\b|\&\&|\|\||\?/g) ?? []
  const estimatedCyclomaticComplexity = 1 + branchMatches.length

  return {
    lineCount,
    nonEmptyLines,
    importCount,
    maxNestingDepth,
    estimatedCyclomaticComplexity,
    diagnostics
  }
}

export function buildUnifiedCodePatch(
  fileName: string,
  original: string,
  modified: string
): { patch: string; additions: number; deletions: number } {
  const safeName = fileName.trim() || 'snippet.txt'
  const patch = createTwoFilesPatch(`a/${safeName}`, `b/${safeName}`, original, modified, '', '', {
    context: 3
  })
  let additions = 0
  let deletions = 0
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('+') && !line.startsWith('+++')) additions++
    else if (line.startsWith('-') && !line.startsWith('---')) deletions++
  }
  return { patch, additions, deletions }
}
