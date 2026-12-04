import type {
  CompatibilityComplexity,
  CompatibilityFinding,
  ConversionStatus,
  SourceInventoryObject
} from './types'

interface CompatibilityRuleDef {
  ruleId: string
  pattern: RegExp
  severity: 'info' | 'warning' | 'error'
  recommendedStatus: ConversionStatus
  complexity: CompatibilityComplexity
  message: string
  objectKinds?: SourceInventoryObject['kind'][]
}

const RULES: CompatibilityRuleDef[] = [
  {
    ruleId: 'ORA_VARCHAR2_BYTE',
    pattern: /\bVARCHAR2\s*\(\s*\d+\s+(?:BYTE|CHAR)\s*\)/i,
    severity: 'info',
    recommendedStatus: 'converted',
    complexity: 'low',
    message: 'Oracle BYTE/CHAR length semantics map to PostgreSQL character-length VARCHAR(n).'
  },
  {
    ruleId: 'ORA_BARE_NUMBER',
    pattern: /\bNUMBER\b(?!\s*\()/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'low',
    message: 'Bare Oracle NUMBER has unbounded precision; mapped to NUMERIC (review integer vs decimal intent).'
  },
  {
    ruleId: 'ORA_DATE_TIME',
    pattern: /\bDATE\b(?!\s*\()/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'low',
    message: 'Oracle DATE includes hours/minutes/seconds; PostgreSQL DATE does not. Mapped to TIMESTAMP(0).'
  },
  {
    ruleId: 'ORA_LOB_TYPE',
    pattern: /\b(?:CLOB|NCLOB|BLOB|RAW\s*\(\d+\)|LONG\s+RAW|LONG)\b/i,
    severity: 'info',
    recommendedStatus: 'converted',
    complexity: 'low',
    message: 'Oracle LOB/RAW column type maps to PostgreSQL TEXT or BYTEA.'
  },
  {
    ruleId: 'ORA_EMPTY_STRING_NULL',
    pattern: /(?:=\s*''|!=\s*''|<>\s*''|\bNVL\s*\([^,]+,\s*''\s*\))/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'medium',
    message: "Oracle treats empty string '' as NULL, whereas PostgreSQL treats '' as a non-NULL zero-length string."
  },
  {
    ruleId: 'ORA_SEQUENCE_DOT_NEXT',
    pattern: /\b[A-Za-z_][A-Za-z0-9_$#]*\.(?:NEXTVAL|CURRVAL)\b/i,
    severity: 'info',
    recommendedStatus: 'converted',
    complexity: 'low',
    message: 'Oracle seq.NEXTVAL/CURRVAL rewrites to PostgreSQL nextval(\'seq\') / currval(\'seq\').'
  },
  {
    ruleId: 'ORA_ROWNUM',
    pattern: /\bROWNUM\b/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'medium',
    message: 'Oracle ROWNUM filters pre-ORDER BY unless wrapped; verify LIMIT vs ROW_NUMBER() OVER ().'
  },
  {
    ruleId: 'ORA_CONNECT_BY',
    pattern: /\bCONNECT\s+BY\b/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'high',
    message: 'Oracle hierarchical CONNECT BY / START WITH must be rewritten as PostgreSQL WITH RECURSIVE CTE.'
  },
  {
    ruleId: 'ORA_NVL_DECODE',
    pattern: /\b(?:NVL2?|DECODE)\s*\(/i,
    severity: 'info',
    recommendedStatus: 'converted',
    complexity: 'low',
    message: 'Oracle NVL/DECODE rewrites to PostgreSQL COALESCE / CASE WHEN.'
  },
  {
    ruleId: 'ORA_SYSDATE',
    pattern: /\b(?:SYSDATE|SYSTIMESTAMP)\b/i,
    severity: 'info',
    recommendedStatus: 'converted',
    complexity: 'low',
    message: 'Oracle SYSDATE/SYSTIMESTAMP maps to CURRENT_TIMESTAMP(0) / CURRENT_TIMESTAMP.'
  },
  {
    ruleId: 'ORA_PLUS_OUTER_JOIN',
    pattern: /\(\+\)/,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'medium',
    message: 'Legacy Oracle (+) outer join operator should be rewritten to ANSI LEFT/RIGHT OUTER JOIN.'
  },
  {
    ruleId: 'ORA_DBMS_BUILTIN',
    pattern: /\b(?:DBMS_OUTPUT|DBMS_LOCK|UTL_FILE|DBMS_SCHEDULER|DBMS_SQL)\b/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'high',
    message: 'Oracle DBMS_*/UTL_* package call requires PostgreSQL equivalent (RAISE NOTICE, pg_sleep, or external worker).'
  },
  {
    ruleId: 'ORA_AUTONOMOUS_TX',
    pattern: /\bPRAGMA\s+AUTONOMOUS_TRANSACTION\b/i,
    severity: 'error',
    recommendedStatus: 'unsupported',
    complexity: 'manual-redesign',
    message: 'PostgreSQL PL/pgSQL has no native PRAGMA AUTONOMOUS_TRANSACTION; redesign using dblink or background queue.'
  },
  {
    ruleId: 'ORA_PKG_GLOBAL_VAR',
    pattern: /^\s*(?:g_|v_)[A-Za-z0-9_$#]*\s+(?:NUMBER|VARCHAR2|BOOLEAN|PLS_INTEGER|INTEGER)\b/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'high',
    objectKinds: ['package_spec', 'package_body'],
    message: 'Package-level mutable variable has session state in Oracle; PostgreSQL schemas have no package variables (use current_setting/temp table).'
  },
  {
    ruleId: 'ORA_EXCEPTION_BUILTIN',
    pattern: /\b(?:SQLCODE|SQLERRM|DUP_VAL_ON_INDEX|NO_DATA_FOUND|TOO_MANY_ROWS)\b/i,
    severity: 'warning',
    recommendedStatus: 'needs_semantic_review',
    complexity: 'medium',
    message: 'Oracle exception constant/SQLCODE maps to PostgreSQL SQLSTATE / UNIQUE_VIOLATION.'
  },
  {
    ruleId: 'ORA_EXECUTE_IMMEDIATE',
    pattern: /\bEXECUTE\s+IMMEDIATE\b/i,
    severity: 'error',
    recommendedStatus: 'unanalyzable',
    complexity: 'manual-redesign',
    message: 'Dynamic SQL via EXECUTE IMMEDIATE cannot be statically verified; rewrite as EXECUTE ... USING and review.'
  },
  {
    ruleId: 'ORA_DB_LINK',
    pattern: /\bDATABASE\s+LINK\b/i,
    severity: 'error',
    recommendedStatus: 'unsupported',
    complexity: 'manual-redesign',
    objectKinds: ['db_link'],
    message: 'Oracle DATABASE LINK requires postgres_fdw / oracle_fdw configuration on target PostgreSQL.'
  },
  {
    ruleId: 'ORA_SYNONYM',
    pattern: /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:PUBLIC\s+)?SYNONYM\b/i,
    severity: 'warning',
    recommendedStatus: 'unsupported',
    complexity: 'medium',
    objectKinds: ['synonym'],
    message: 'PostgreSQL has no SYNONYM object; use search_path or schema-qualified views.'
  }
]

const STATUS_RANK: Record<ConversionStatus, number> = {
  converted: 0,
  needs_semantic_review: 1,
  unsupported: 2,
  unanalyzable: 3
}

export function analyzeObjectCompatibility(obj: SourceInventoryObject): CompatibilityFinding[] {
  const findings: CompatibilityFinding[] = []
  const lines = obj.sourceSql.split(/\r?\n/)

  lines.forEach((lineText, idx) => {
    const trimmed = lineText.trim()
    if (!trimmed || trimmed.startsWith('--')) return

    for (const rule of RULES) {
      if (rule.objectKinds && !rule.objectKinds.includes(obj.kind)) continue
      if (rule.pattern.test(lineText)) {
        findings.push({
          ruleId: rule.ruleId,
          objectId: obj.id,
          objectName: obj.name,
          fileName: obj.fileName,
          line: obj.startLine + idx,
          severity: rule.severity,
          recommendedStatus: rule.recommendedStatus,
          complexity: rule.complexity,
          message: rule.message,
          snippet: trimmed.slice(0, 140)
        })
      }
    }
  })

  return findings
}

export function analyzeOracleCompatibility(objects: SourceInventoryObject[]): {
  findings: CompatibilityFinding[]
  summaryByRule: Record<string, number>
  statusBreakdown: Record<ConversionStatus, number>
} {
  const findings: CompatibilityFinding[] = []
  const summaryByRule: Record<string, number> = {}
  const statusBreakdown: Record<ConversionStatus, number> = {
    converted: 0,
    needs_semantic_review: 0,
    unsupported: 0,
    unanalyzable: 0
  }

  for (const obj of objects) {
    const objFindings = analyzeObjectCompatibility(obj)
    findings.push(...objFindings)

    let worst: ConversionStatus = 'converted'
    for (const f of objFindings) {
      summaryByRule[f.ruleId] = (summaryByRule[f.ruleId] ?? 0) + 1
      if (STATUS_RANK[f.recommendedStatus] > STATUS_RANK[worst]) {
        worst = f.recommendedStatus
      }
    }
    statusBreakdown[worst]++
  }

  return { findings, summaryByRule, statusBreakdown }
}
