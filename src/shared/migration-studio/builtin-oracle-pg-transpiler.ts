import { analyzeObjectCompatibility } from './oracle-compatibility-analyzer'
import type {
  AppliedRuleRecord,
  ConversionStatus,
  ConvertedUnitResult,
  MigrationConversionRule,
  SourceInventoryObject
} from './types'

const STATUS_RANK: Record<ConversionStatus, number> = {
  converted: 0,
  needs_semantic_review: 1,
  unsupported: 2,
  unanalyzable: 3
}

function rewriteDataTypesAndExpressions(
  sql: string,
  applied: AppliedRuleRecord[]
): string {
  let out = sql

  const record = (ruleId: string, explanation: string): void => {
    if (!applied.some((a) => a.ruleId === ruleId)) {
      applied.push({ ruleId, line: 1, explanation })
    }
  }

  // VARCHAR2 / NVARCHAR2
  out = out.replace(/\bN?VARCHAR2\s*\(\s*(\d+)\s*(?:BYTE|CHAR)?\s*\)/gi, (_, n) => {
    record('DT_VARCHAR2', `Mapped VARCHAR2(${n}) to VARCHAR(${n})`)
    return `VARCHAR(${n})`
  })

  // NUMBER(p,s)
  out = out.replace(/\bNUMBER\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/gi, (_, pStr, sStr) => {
    const p = Number(pStr)
    const s = Number(sStr)
    if (s === 0) {
      const mapped = p <= 9 ? 'INTEGER' : p <= 18 ? 'BIGINT' : `NUMERIC(${p})`
      record('DT_NUMBER_INT', `Mapped NUMBER(${p},0) to ${mapped}`)
      return mapped
    }
    record('DT_NUMBER_DEC', `Mapped NUMBER(${p},${s}) to NUMERIC(${p},${s})`)
    return `NUMERIC(${p},${s})`
  })

  // NUMBER(p)
  out = out.replace(/\bNUMBER\s*\(\s*(\d+)\s*\)/gi, (_, pStr) => {
    const p = Number(pStr)
    const mapped = p <= 9 ? 'INTEGER' : p <= 18 ? 'BIGINT' : `NUMERIC(${p})`
    record('DT_NUMBER_INT', `Mapped NUMBER(${p}) to ${mapped}`)
    return mapped
  })

  // Bare NUMBER
  out = out.replace(/\bNUMBER\b/gi, () => {
    record('DT_NUMBER_BARE', 'Mapped bare NUMBER to NUMERIC')
    return 'NUMERIC'
  })

  // CLOB / NCLOB / LONG -> TEXT
  out = out.replace(/\b(?:N?CLOB|LONG)\b/gi, () => {
    record('DT_CLOB', 'Mapped CLOB/LONG to TEXT')
    return 'TEXT'
  })

  // BLOB / RAW(n) -> BYTEA
  out = out.replace(/\b(?:BLOB\b|RAW\s*\(\s*\d+\s*\))/gi, () => {
    record('DT_BLOB_RAW', 'Mapped BLOB/RAW to BYTEA')
    return 'BYTEA'
  })

  // DATE -> TIMESTAMP(0)
  out = out.replace(/\bDATE\b/gi, () => {
    record('DT_DATE', 'Mapped Oracle DATE to TIMESTAMP(0)')
    return 'TIMESTAMP(0)'
  })

  // PLS_INTEGER / BINARY_INTEGER
  out = out.replace(/\b(?:PLS_INTEGER|BINARY_INTEGER)\b/gi, 'INTEGER')
  out = out.replace(/\bBINARY_FLOAT\b/gi, 'REAL')
  out = out.replace(/\bBINARY_DOUBLE\b/gi, 'DOUBLE PRECISION')

  // SYSDATE / SYSTIMESTAMP
  out = out.replace(/\bSYSTIMESTAMP\b/gi, () => {
    record('FN_SYSTIMESTAMP', 'Mapped SYSTIMESTAMP to CURRENT_TIMESTAMP')
    return 'CURRENT_TIMESTAMP'
  })
  out = out.replace(/\bSYSDATE\b/gi, () => {
    record('FN_SYSDATE', 'Mapped SYSDATE to CURRENT_TIMESTAMP(0)')
    return 'CURRENT_TIMESTAMP(0)'
  })

  // NVL -> COALESCE
  out = out.replace(/\bNVL\s*\(/gi, () => {
    record('FN_NVL', 'Mapped NVL(...) to COALESCE(...)')
    return 'COALESCE('
  })

  // seq.NEXTVAL / CURRVAL
  out = out.replace(/\b([A-Za-z_][A-Za-z0-9_$#]*)\.NEXTVAL\b/gi, (_, seq) => {
    record('SEQ_NEXTVAL', `Rewrote ${seq}.NEXTVAL to nextval('${seq}')`)
    return `nextval('${seq}')`
  })
  out = out.replace(/\b([A-Za-z_][A-Za-z0-9_$#]*)\.CURRVAL\b/gi, (_, seq) => {
    record('SEQ_CURRVAL', `Rewrote ${seq}.CURRVAL to currval('${seq}')`)
    return `currval('${seq}')`
  })

  // FROM DUAL
  out = out.replace(/\s+FROM\s+DUAL\b/gi, '')

  // :NEW. / :OLD.
  out = out.replace(/:NEW\./gi, 'NEW.').replace(/:OLD\./gi, 'OLD.')

  return out
}

function cleanPgParams(paramsRaw: string, applied: AppliedRuleRecord[]): string {
  const rewritten = rewriteDataTypesAndExpressions(paramsRaw, applied)
  return rewritten.replace(/\bIN\s+OUT\b/gi, 'INOUT').replace(/\bIN\b\s+/gi, '')
}

function transpileRoutine(
  sql: string,
  schemaPrefix: string | null,
  applied: AppliedRuleRecord[]
): string | null {
  const fnMatch =
    /^(?:CREATE\s+(?:OR\s+REPLACE\s+)?)?FUNCTION\s+([A-Za-z0-9_.$#"]+)\s*\(([\s\S]*?)\)\s*RETURN\s+([A-Za-z0-9_(),%]+)\s+(?:IS|AS)\s+([\s\S]*?)\bBEGIN\b([\s\S]*)\bEND(?:\s+[A-Za-z0-9_$#"]+)?\s*;?\s*$/i.exec(
      sql.trim()
    )

  if (fnMatch) {
    const [, rawName, rawParams, rawRet, rawDecl, rawBody] = fnMatch
    const qualifiedName = schemaPrefix ? `${schemaPrefix}.${rawName}` : rawName
    const params = cleanPgParams(rawParams, applied)
    const retType = rewriteDataTypesAndExpressions(rawRet, applied)
    const decl = rewriteDataTypesAndExpressions(rawDecl.trim(), applied)
    const body = rewriteDataTypesAndExpressions(rawBody.trim(), applied)
    applied.push({ ruleId: 'PLSQL_FUNCTION', line: 1, explanation: `Converted FUNCTION ${rawName} to PL/pgSQL` })

    return [
      `CREATE OR REPLACE FUNCTION ${qualifiedName}(${params})`,
      `RETURNS ${retType}`,
      'LANGUAGE plpgsql',
      'AS $$',
      ...(decl ? ['DECLARE', `  ${decl}`] : []),
      'BEGIN',
      `  ${body}`,
      'END;',
      '$$;'
    ].join('\n')
  }

  const procMatch =
    /^(?:CREATE\s+(?:OR\s+REPLACE\s+)?)?PROCEDURE\s+([A-Za-z0-9_.$#"]+)\s*(?:\(([\s\S]*?)\))?\s+(?:IS|AS)\s+([\s\S]*?)\bBEGIN\b([\s\S]*)\bEND(?:\s+[A-Za-z0-9_$#"]+)?\s*;?\s*$/i.exec(
      sql.trim()
    )

  if (procMatch) {
    const [, rawName, rawParams = '', rawDecl, rawBody] = procMatch
    const qualifiedName = schemaPrefix ? `${schemaPrefix}.${rawName}` : rawName
    const params = cleanPgParams(rawParams, applied)
    const decl = rewriteDataTypesAndExpressions(rawDecl.trim(), applied)
    const body = rewriteDataTypesAndExpressions(rawBody.trim(), applied)
    applied.push({ ruleId: 'PLSQL_PROCEDURE', line: 1, explanation: `Converted PROCEDURE ${rawName} to PL/pgSQL` })

    return [
      `CREATE OR REPLACE PROCEDURE ${qualifiedName}(${params})`,
      'LANGUAGE plpgsql',
      'AS $$',
      ...(decl ? ['DECLARE', `  ${decl}`] : []),
      'BEGIN',
      `  ${body}`,
      'END;',
      '$$;'
    ].join('\n')
  }

  return null
}

function transpilePackageBody(obj: SourceInventoryObject, applied: AppliedRuleRecord[]): string {
  const pkgName = obj.name
  const out: string[] = [`CREATE SCHEMA IF NOT EXISTS ${pkgName};`, '']

  // Extract individual FUNCTION / PROCEDURE blocks inside the package body
  const routineRe =
    /\b(?:FUNCTION|PROCEDURE)\s+[A-Za-z0-9_$#"]+\s*(?:\([\s\S]*?\))?(?:\s+RETURN\s+[A-Za-z0-9_()%]+)?\s+(?:IS|AS)\s+[\s\S]*?\bBEGIN\b[\s\S]*?\bEND(?:\s+[A-Za-z0-9_$#"]+)?\s*;/gi
  let match: RegExpExecArray | null
  let foundAny = false
  while ((match = routineRe.exec(obj.sourceSql)) !== null) {
    const converted = transpileRoutine(match[0], pkgName, applied)
    if (converted) {
      foundAny = true
      out.push(converted, '')
    }
  }

  if (!foundAny) {
    out.push(`-- Review package body ${pkgName} routines manually`)
    out.push(rewriteDataTypesAndExpressions(obj.sourceSql, applied))
  }

  applied.push({
    ruleId: 'PLSQL_PKG_DECOMPOSE',
    line: 1,
    explanation: `Decomposed package body ${pkgName} into PostgreSQL schema ${pkgName}`
  })
  return out.join('\n').trim()
}

function transpileTrigger(obj: SourceInventoryObject, applied: AppliedRuleRecord[]): string | null {
  const trigRe =
    /^CREATE\s+(?:OR\s+REPLACE\s+)?TRIGGER\s+([A-Za-z0-9_.$#"]+)\s+((?:BEFORE|AFTER|INSTEAD\s+OF)\s+(?:INSERT|UPDATE|DELETE)(?:\s+OR\s+(?:INSERT|UPDATE|DELETE))*)\s+ON\s+([A-Za-z0-9_.$#"]+)\s+(?:FOR\s+EACH\s+ROW\s+)?(?:DECLARE\s+([\s\S]*?))?\bBEGIN\b([\s\S]*)\bEND(?:\s+[A-Za-z0-9_$#"]+)?\s*;?\s*$/i
  const m = trigRe.exec(obj.sourceSql.trim())
  if (!m) return null

  const [, trigName, timingEvent, tableName, rawDecl = '', rawBody] = m
  const fnName = `${trigName}_fn`
  const decl = rewriteDataTypesAndExpressions(rawDecl.trim(), applied)
  const body = rewriteDataTypesAndExpressions(rawBody.trim(), applied)
  applied.push({
    ruleId: 'PLSQL_TRIGGER',
    line: 1,
    explanation: `Converted Oracle trigger ${trigName} into trigger function ${fnName}() + CREATE TRIGGER`
  })

  return [
    `CREATE OR REPLACE FUNCTION ${fnName}()`,
    'RETURNS TRIGGER',
    'LANGUAGE plpgsql',
    'AS $$',
    ...(decl ? ['DECLARE', `  ${decl}`] : []),
    'BEGIN',
    `  ${body}`,
    '  RETURN NEW;',
    'END;',
    '$$;',
    '',
    `CREATE TRIGGER ${trigName}`,
    `  ${timingEvent.trim()} ON ${tableName}`,
    '  FOR EACH ROW',
    `  EXECUTE FUNCTION ${fnName}();`
  ].join('\n')
}

export function applyCustomConversionRules(
  sql: string,
  objKind: SourceInventoryObject['kind'],
  customRules: MigrationConversionRule[] | undefined,
  applied: AppliedRuleRecord[]
): string {
  if (!customRules || customRules.length === 0) return sql
  let out = sql
  for (const rule of customRules) {
    if (!rule.enabled) continue
    if (rule.objectKinds && rule.objectKinds.length > 0 && !rule.objectKinds.includes(objKind)) {
      continue
    }
    if (!rule.pattern) continue
    try {
      const re = new RegExp(rule.pattern, rule.flags.includes('g') ? rule.flags : `${rule.flags}g`)
      if (re.test(out)) {
        out = out.replace(re, rule.replacement)
        applied.push({
          ruleId: rule.id,
          line: 1,
          explanation: rule.description || rule.name
        })
      }
    } catch {
      // Ignore malformed custom regex safely
    }
  }
  return out
}

export function transpileOracleObjectToPostgres(
  obj: SourceInventoryObject,
  customRules?: MigrationConversionRule[]
): ConvertedUnitResult {
  const warnings = analyzeObjectCompatibility(obj)
  const applied: AppliedRuleRecord[] = []

  let targetSql: string

  if (obj.kind === 'package_spec') {
    targetSql = `CREATE SCHEMA IF NOT EXISTS ${obj.name};\n-- Package spec ${obj.name} mapped to PostgreSQL schema ${obj.name}.`
    applied.push({
      ruleId: 'PLSQL_PKG_SCHEMA',
      line: 1,
      explanation: `Mapped package spec ${obj.name} to CREATE SCHEMA ${obj.name}`
    })
  } else if (obj.kind === 'package_body') {
    targetSql = transpilePackageBody(obj, applied)
  } else if (obj.kind === 'trigger') {
    targetSql = transpileTrigger(obj, applied) ?? rewriteDataTypesAndExpressions(obj.sourceSql, applied)
  } else if (obj.kind === 'function' || obj.kind === 'procedure') {
    targetSql =
      transpileRoutine(obj.sourceSql, null, applied) ??
      rewriteDataTypesAndExpressions(obj.sourceSql, applied)
  } else {
    targetSql = rewriteDataTypesAndExpressions(obj.sourceSql, applied)
    if (!targetSql.trim().endsWith(';')) {
      targetSql = `${targetSql.trim()};`
    }
  }

  targetSql = applyCustomConversionRules(targetSql, obj.kind, customRules, applied)

  let overallStatus: ConversionStatus = 'converted'
  for (const w of warnings) {
    if (STATUS_RANK[w.recommendedStatus] > STATUS_RANK[overallStatus]) {
      overallStatus = w.recommendedStatus
    }
  }

  return {
    objectId: obj.id,
    objectName: obj.name,
    kind: obj.kind,
    targetSql,
    overallStatus,
    appliedRules: applied,
    warnings
  }
}
