import type { DatabaseConnectionConfig, DatabaseEngine } from './types'

export interface ParsedConnectionUri {
  engine: DatabaseEngine
  sanitizedConfig: DatabaseConnectionConfig
  extractedSecret: string | null
}

const PROTOCOL_TO_ENGINE: Record<string, DatabaseEngine> = {
  postgres: 'postgres',
  postgresql: 'postgres',
  pg: 'postgres',
  pglite: 'pglite',
  oracle: 'oracle',
  oracledb: 'oracle',
  mysql: 'mysql',
  mariadb: 'mariadb',
  mssql: 'mssql',
  sqlserver: 'mssql',
  sqlite: 'sqlite'
}

export function parseAndStripConnectionUri(rawUri: string): ParsedConnectionUri {
  const trimmed = rawUri.trim()
  if (!trimmed) {
    throw new Error('Connection URI cannot be empty')
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error('Invalid connection URI format')
  }

  const protocol = url.protocol.replace(/:$/, '').toLowerCase()
  const engine = PROTOCOL_TO_ENGINE[protocol]
  if (!engine) {
    throw new Error(`Unsupported database protocol: ${protocol}`)
  }

  const extractedSecret = url.password ? decodeURIComponent(url.password) : null
  const username = url.username ? decodeURIComponent(url.username) : undefined
  const host = url.hostname ? decodeURIComponent(url.hostname) : undefined
  const port = url.port ? Number(url.port) : undefined
  const rawPath = url.pathname ? decodeURIComponent(url.pathname) : ''

  if (engine === 'sqlite') {
    let filePath = rawPath
    if (/^\/[A-Za-z]:\//.test(filePath)) {
      filePath = filePath.slice(1)
    }
    if (!filePath && host) {
      filePath = host
    }
    return {
      engine: 'sqlite',
      sanitizedConfig: {
        filePath: filePath || ':memory:'
      },
      extractedSecret: null
    }
  }

  if (engine === 'pglite') {
    let filePath = rawPath.replace(/^\/+/, '')
    if (!filePath && host && host !== 'memory') {
      filePath = host
    }
    return {
      engine: 'pglite',
      sanitizedConfig: {
        filePath: filePath || 'memory://sandbox',
        database: 'postgres'
      },
      extractedSecret: null
    }
  }

  const databaseOrService = rawPath.replace(/^\/+/, '') || undefined
  const sslMode = url.searchParams.get('sslmode')?.toLowerCase()
  const sslParam = url.searchParams.get('ssl')?.toLowerCase()
  const encryptParam = url.searchParams.get('encrypt')?.toLowerCase()
  const ssl =
    sslMode === 'require' ||
    sslMode === 'verify-ca' ||
    sslMode === 'verify-full' ||
    sslParam === 'true' ||
    sslParam === '1' ||
    encryptParam === 'true'

  const sanitizedConfig: DatabaseConnectionConfig = {}
  if (host) sanitizedConfig.host = host
  if (port && Number.isFinite(port)) sanitizedConfig.port = port
  if (engine === 'oracle') {
    if (databaseOrService) sanitizedConfig.serviceName = databaseOrService
  } else if (databaseOrService) {
    sanitizedConfig.database = databaseOrService
  }
  if (username) sanitizedConfig.username = username
  if (ssl) sanitizedConfig.ssl = true

  return {
    engine,
    sanitizedConfig,
    extractedSecret
  }
}

export function redactDatabaseSecrets(text: string, explicitSecrets: Array<string | null | undefined> = []): string {
  if (!text) return text

  // Mask user:password@ inside any URI
  let redacted = text.replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^:\s/@]+):([^@\s]+)@/g, '$1:***@')

  for (const secret of explicitSecrets) {
    if (secret && secret.length > 0) {
      redacted = redacted.split(secret).join('***')
    }
  }

  return redacted
}

const MUTATING_KEYWORDS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'CREATE',
  'GRANT',
  'REVOKE',
  'MERGE',
  'UPSERT',
  'REPLACE',
  'CALL',
  'EXEC',
  'EXECUTE',
  'COPY',
  'VACUUM',
  'ATTACH',
  'DETACH'
])

const ALLOWED_LEADING_KEYWORDS = new Set(['SELECT', 'WITH', 'SHOW', 'EXPLAIN', 'PRAGMA', 'DESCRIBE', 'DESC', 'VALUES'])

/**
 * Strips comments and string/identifier literals so keyword scanning only sees
 * unquoted SQL tokens. Rejects multi-statement payloads and any mutating keyword
 * (including inside writable CTEs or anonymous PL/SQL blocks).
 */
export function assertReadOnlySafeSql(sql: string): { allowed: true } | { allowed: false; reason: string } {
  const stripped = stripCommentsAndLiterals(sql)
  const trimmed = stripped.trim()
  if (!trimmed) {
    return { allowed: false, reason: 'SQL statement is empty' }
  }

  // Strip a single trailing semicolon; any remaining semicolon indicates multiple statements.
  const withoutTrailingSemi = trimmed.replace(/;\s*$/, '')
  if (withoutTrailingSemi.includes(';')) {
    return { allowed: false, reason: 'Multi-statement SQL is blocked in Read-Only mode' }
  }

  const tokens = withoutTrailingSemi.match(/[A-Za-z_][A-Za-z0-9_$]*/g) ?? []
  if (tokens.length === 0) {
    return { allowed: false, reason: 'No executable SQL tokens found' }
  }

  const first = tokens[0]!.toUpperCase()
  if (first === 'BEGIN' || first === 'DECLARE') {
    return { allowed: false, reason: `Anonymous block (${first}) is blocked in Read-Only mode` }
  }

  if (!ALLOWED_LEADING_KEYWORDS.has(first)) {
    return {
      allowed: false,
      reason: `Statement starting with '${first}' is blocked in Read-Only mode`
    }
  }

  for (const token of tokens) {
    const upper = token.toUpperCase()
    if (MUTATING_KEYWORDS.has(upper)) {
      return {
        allowed: false,
        reason: `Mutating SQL keyword '${upper}' is blocked in Read-Only mode`
      }
    }
  }

  return { allowed: true }
}

function stripCommentsAndLiterals(sql: string): string {
  let out = ''
  let i = 0
  const len = sql.length

  while (i < len) {
    const ch = sql[i]
    const next = i + 1 < len ? sql[i + 1] : ''

    // Single-line comment --
    if (ch === '-' && next === '-') {
      i += 2
      while (i < len && sql[i] !== '\n') i++
      out += ' '
      continue
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }

    // Single-quoted string literal '...'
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

    // Double-quoted identifier "..."
    if (ch === '"') {
      i++
      while (i < len) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          i += 2
          continue
        }
        if (sql[i] === '"') {
          i++
          break
        }
        i++
      }
      out += ' __IDENT__ '
      continue
    }

    // Backtick-quoted identifier `...`
    if (ch === '`') {
      i++
      while (i < len && sql[i] !== '`') i++
      i++
      out += ' __IDENT__ '
      continue
    }

    out += ch
    i++
  }

  return out
}
