import YAML from 'yaml'
import { parseDBML } from '@shared/dbml-parser'
import type { ArtifactType } from '@shared/types/workbench'

export type DtoSourceKind = 'json' | 'yaml' | 'json-schema' | 'dbml'
export type DtoTargetKind =
  | 'typescript-interface'
  | 'zod-schema'
  | 'java-record'
  | 'csharp-record'
  | 'postgres-ddl'

export interface GenerateCodeModelsInput {
  sourceKind: DtoSourceKind
  targetKind: DtoTargetKind
  rootName: string
  content: string
}

export type GenerateCodeModelsResult =
  | { ok: true; code: string; artifactType: ArtifactType }
  | { ok: false; error: string }

interface IrField {
  rawKey: string
  type: IrNode
  nullable: boolean
  isPk?: boolean
  rawSqlType?: string
}

type IrNode =
  | { kind: 'primitive'; type: 'string' | 'number' | 'integer' | 'boolean' | 'unknown' }
  | { kind: 'array'; items: IrNode }
  | { kind: 'union'; variants: IrNode[] }
  | { kind: 'object'; name: string; fields: IrField[] }

const JAVA_RESERVED = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp',
  'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void',
  'volatile', 'while', 'record', 'var', 'true', 'false', 'null'
])

const CSHARP_RESERVED = new Set([
  'abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked', 'class',
  'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event',
  'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for', 'foreach', 'goto', 'if',
  'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new',
  'null', 'object', 'operator', 'out', 'override', 'params', 'private', 'protected', 'public',
  'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short', 'sizeof', 'stackalloc', 'static',
  'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong',
  'unchecked', 'unsafe', 'ushort', 'using', 'virtual', 'void', 'volatile', 'while', 'record'
])

function toPascalCase(raw: string, fallback = 'GeneratedModel'): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  if (!cleaned) return fallback
  return /^\d/.test(cleaned) ? `Model${cleaned}` : cleaned
}

function toCamelCase(raw: string, reserved: Set<string>): string {
  const pascal = toPascalCase(raw, 'field')
  let camel = pascal.charAt(0).toLowerCase() + pascal.slice(1)
  if (/^\d/.test(camel)) camel = `f${camel}`
  if (reserved.has(camel)) camel = `${camel}Value`
  return camel
}

function toCSharpPropertyName(raw: string): string {
  let name = toPascalCase(raw, 'Field')
  if (CSHARP_RESERVED.has(name.toLowerCase())) name = `${name}Value`
  return name
}

function formatTsKey(raw: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(raw) ? raw : `'${raw.replace(/'/g, "\\'")}'`
}

function inferIrFromValue(val: unknown, nameHint: string): { node: IrNode; nullable: boolean } {
  if (val === null || val === undefined) {
    return { node: { kind: 'primitive', type: 'unknown' }, nullable: true }
  }
  if (typeof val === 'string') {
    return { node: { kind: 'primitive', type: 'string' }, nullable: false }
  }
  if (typeof val === 'number') {
    return {
      node: { kind: 'primitive', type: Number.isInteger(val) ? 'integer' : 'number' },
      nullable: false
    }
  }
  if (typeof val === 'boolean') {
    return { node: { kind: 'primitive', type: 'boolean' }, nullable: false }
  }
  if (Array.isArray(val)) {
    if (val.length === 0) {
      return { node: { kind: 'array', items: { kind: 'primitive', type: 'unknown' } }, nullable: false }
    }
    const variants: IrNode[] = []
    const seen = new Set<string>()
    for (const item of val) {
      const inferred = inferIrFromValue(item, `${nameHint}Item`)
      const sig = JSON.stringify(inferred.node)
      if (!seen.has(sig)) {
        seen.add(sig)
        variants.push(inferred.node)
      }
    }
    return {
      node: {
        kind: 'array',
        items: variants.length === 1 ? variants[0] : { kind: 'union', variants }
      },
      nullable: false
    }
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>
    const fields: IrField[] = Object.entries(obj).map(([key, child]) => {
      const childInferred = inferIrFromValue(child, `${nameHint}${toPascalCase(key, 'Nested')}`)
      return {
        rawKey: key,
        type: childInferred.node,
        nullable: childInferred.nullable
      }
    })
    return { node: { kind: 'object', name: toPascalCase(nameHint), fields }, nullable: false }
  }
  return { node: { kind: 'primitive', type: 'unknown' }, nullable: false }
}

function inferIrFromJsonSchema(schema: Record<string, unknown>, nameHint: string): IrNode {
  const typeVal = schema.type
  if (typeVal === 'object' || schema.properties) {
    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
    const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : [])
    const fields: IrField[] = Object.entries(props).map(([key, propSchema]) => ({
      rawKey: key,
      type: inferIrFromJsonSchema(propSchema, `${nameHint}${toPascalCase(key)}`),
      nullable: !required.has(key) || (Array.isArray(propSchema.type) && propSchema.type.includes('null'))
    }))
    return { kind: 'object', name: toPascalCase(String(schema.title ?? nameHint)), fields }
  }
  if (typeVal === 'array') {
    const itemsSchema = (schema.items ?? {}) as Record<string, unknown>
    return { kind: 'array', items: inferIrFromJsonSchema(itemsSchema, `${nameHint}Item`) }
  }
  const primaryType = Array.isArray(typeVal) ? typeVal.find((t) => t !== 'null') : typeVal
  if (primaryType === 'string') return { kind: 'primitive', type: 'string' }
  if (primaryType === 'integer') return { kind: 'primitive', type: 'integer' }
  if (primaryType === 'number') return { kind: 'primitive', type: 'number' }
  if (primaryType === 'boolean') return { kind: 'primitive', type: 'boolean' }
  return { kind: 'primitive', type: 'unknown' }
}

function dbmlTypeToPrimitive(rawType: string): 'string' | 'number' | 'integer' | 'boolean' | 'unknown' {
  const t = rawType.toLowerCase().replace(/\(.*\)/, '').trim()
  if (['int', 'integer', 'bigint', 'smallint', 'serial', 'bigserial'].includes(t)) return 'integer'
  if (['numeric', 'decimal', 'float', 'double', 'real', 'money'].includes(t)) return 'number'
  if (['bool', 'boolean'].includes(t)) return 'boolean'
  if (['json', 'jsonb'].includes(t)) return 'unknown'
  return 'string'
}

function collectObjectNodes(node: IrNode, out: Map<string, Extract<IrNode, { kind: 'object' }>>): void {
  if (node.kind === 'object') {
    for (const f of node.fields) {
      collectObjectNodes(f.type, out)
    }
    if (!out.has(node.name)) out.set(node.name, node)
  } else if (node.kind === 'array') {
    collectObjectNodes(node.items, out)
  } else if (node.kind === 'union') {
    for (const v of node.variants) collectObjectNodes(v, out)
  }
}

function renderTsType(node: IrNode, nullable = false): string {
  let base = 'unknown'
  if (node.kind === 'primitive') {
    base = node.type === 'integer' ? 'number' : node.type
  } else if (node.kind === 'object') {
    base = node.name
  } else if (node.kind === 'array') {
    const inner = renderTsType(node.items, false)
    base = node.items.kind === 'union' ? `(${inner})[]` : `${inner}[]`
  } else if (node.kind === 'union') {
    base = node.variants.map((v) => renderTsType(v, false)).join(' | ')
  }
  return nullable ? `${base} | null` : base
}

function renderZodType(node: IrNode, nullable = false): string {
  let base = 'z.unknown()'
  if (node.kind === 'primitive') {
    if (node.type === 'string') base = 'z.string()'
    else if (node.type === 'integer') base = 'z.number().int()'
    else if (node.type === 'number') base = 'z.number()'
    else if (node.type === 'boolean') base = 'z.boolean()'
  } else if (node.kind === 'object') {
    base = `${node.name}Schema`
  } else if (node.kind === 'array') {
    base = `z.array(${renderZodType(node.items, false)})`
  } else if (node.kind === 'union') {
    base = `z.union([${node.variants.map((v) => renderZodType(v, false)).join(', ')}])`
  }
  return nullable ? `${base}.nullable()` : base
}

function renderJavaType(node: IrNode): string {
  if (node.kind === 'primitive') {
    if (node.type === 'string') return 'String'
    if (node.type === 'integer') return 'Long'
    if (node.type === 'number') return 'Double'
    if (node.type === 'boolean') return 'Boolean'
    return 'Object'
  }
  if (node.kind === 'object') return node.name
  if (node.kind === 'array') {
    const item = renderJavaType(node.items)
    return `List<${item}>`
  }
  return 'Object'
}

function renderCSharpType(node: IrNode, nullable = false): string {
  let base = 'object'
  if (node.kind === 'primitive') {
    if (node.type === 'string') base = 'string'
    else if (node.type === 'integer') base = 'long'
    else if (node.type === 'number') base = 'double'
    else if (node.type === 'boolean') base = 'bool'
  } else if (node.kind === 'object') {
    base = node.name
  } else if (node.kind === 'array') {
    base = `IReadOnlyList<${renderCSharpType(node.items, false)}>`
  }
  return nullable ? `${base}?` : base
}

function irToSqlType(node: IrNode, rawSqlType?: string): string {
  if (rawSqlType) return rawSqlType
  if (node.kind === 'primitive') {
    if (node.type === 'integer') return 'bigint'
    if (node.type === 'number') return 'double precision'
    if (node.type === 'boolean') return 'boolean'
    if (node.type === 'unknown') return 'jsonb'
    return 'text'
  }
  return 'jsonb'
}

export function generateCodeModels(input: GenerateCodeModelsInput): GenerateCodeModelsResult {
  const rootName = toPascalCase(input.rootName, 'GeneratedModel')
  if (!input.content.trim()) {
    return { ok: false, error: 'Source content is empty.' }
  }

  let objects: Extract<IrNode, { kind: 'object' }>[] = []

  try {
    if (input.sourceKind === 'dbml') {
      const parsed = parseDBML(input.content)
      if (parsed.errors.length > 0) {
        return { ok: false, error: `DBML line ${parsed.errors[0].line}: ${parsed.errors[0].message}` }
      }
      if (parsed.tables.length === 0) {
        return { ok: false, error: 'No tables found in DBML input.' }
      }
      objects = parsed.tables.map((t) => ({
        kind: 'object',
        name: toPascalCase(t.name),
        fields: t.columns.map((c) => ({
          rawKey: c.name,
          type: { kind: 'primitive', type: dbmlTypeToPrimitive(c.type) },
          nullable: !c.isNotNull && !c.isPk,
          isPk: c.isPk,
          rawSqlType: c.type
        }))
      }))
    } else {
      const parsedVal =
        input.sourceKind === 'yaml'
          ? YAML.parse(input.content, { strict: true })
          : JSON.parse(input.content)

      let rootNode: IrNode
      if (input.sourceKind === 'json-schema') {
        if (!parsedVal || typeof parsedVal !== 'object' || Array.isArray(parsedVal)) {
          return { ok: false, error: 'JSON Schema must be an object.' }
        }
        rootNode = inferIrFromJsonSchema(parsedVal as Record<string, unknown>, rootName)
      } else {
        const sample = Array.isArray(parsedVal) ? parsedVal[0] ?? {} : parsedVal
        if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
          return { ok: false, error: 'Source must be a JSON/YAML object or array of objects.' }
        }
        rootNode = inferIrFromValue(sample, rootName).node
      }

      const map = new Map<string, Extract<IrNode, { kind: 'object' }>>()
      collectObjectNodes(rootNode, map)
      objects = Array.from(map.values())
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to parse source input.' }
  }

  if (input.targetKind === 'typescript-interface') {
    const code = objects
      .map((obj) => {
        const body = obj.fields
          .map((f) => `  ${formatTsKey(f.rawKey)}: ${renderTsType(f.type, f.nullable)};`)
          .join('\n')
        return `export interface ${obj.name} {\n${body}\n}`
      })
      .join('\n\n')
    return { ok: true, code, artifactType: 'code.dto' }
  }

  if (input.targetKind === 'zod-schema') {
    const body = objects
      .map((obj) => {
        const fields = obj.fields
          .map((f) => `  ${formatTsKey(f.rawKey)}: ${renderZodType(f.type, f.nullable)},`)
          .join('\n')
        return `export const ${obj.name}Schema = z.object({\n${fields}\n});\nexport type ${obj.name} = z.infer<typeof ${obj.name}Schema>;`
      })
      .join('\n\n')
    return { ok: true, code: `import { z } from 'zod';\n\n${body}`, artifactType: 'code.dto' }
  }

  if (input.targetKind === 'java-record') {
    const header =
      'import com.fasterxml.jackson.annotation.JsonProperty;\nimport java.util.List;\n\n'
    const body = objects
      .map((obj) => {
        const params = obj.fields
          .map((f) => {
            const fieldName = toCamelCase(f.rawKey, JAVA_RESERVED)
            const needsAnnot = fieldName !== f.rawKey
            const annot = needsAnnot ? `@JsonProperty("${f.rawKey}") ` : ''
            return `  ${annot}${renderJavaType(f.type)} ${fieldName}`
          })
          .join(',\n')
        return `public record ${obj.name}(\n${params}\n) {}`
      })
      .join('\n\n')
    return { ok: true, code: header + body, artifactType: 'code.dto' }
  }

  if (input.targetKind === 'csharp-record') {
    const header =
      'using System.Collections.Generic;\nusing System.Text.Json.Serialization;\n\n'
    const body = objects
      .map((obj) => {
        const params = obj.fields
          .map((f) => {
            const propName = toCSharpPropertyName(f.rawKey)
            const needsAnnot = propName !== f.rawKey
            const annot = needsAnnot ? `[property: JsonPropertyName("${f.rawKey}")] ` : ''
            return `  ${annot}${renderCSharpType(f.type, f.nullable)} ${propName}`
          })
          .join(',\n')
        return `public sealed record ${obj.name}(\n${params}\n);`
      })
      .join('\n\n')
    return { ok: true, code: header + body, artifactType: 'code.dto' }
  }

  // postgres-ddl
  const ddl = objects
    .map((obj) => {
      const tableName = obj.name.toLowerCase()
      const cols = obj.fields
        .map((f) => {
          const safeCol = `"${f.rawKey.replace(/"/g, '""')}"`
          const unquoted = /^[a-z_][a-z0-9_]*$/.test(f.rawKey) ? f.rawKey : safeCol
          const pk = f.isPk ? ' PRIMARY KEY' : ''
          const nn = !f.nullable ? ' NOT NULL' : ''
          return `  ${unquoted} ${irToSqlType(f.type, f.rawSqlType)}${pk}${nn}`
        })
        .join(',\n')
      return `CREATE TABLE IF NOT EXISTS ${tableName} (\n${cols}\n);`
    })
    .join('\n\n')
  return { ok: true, code: ddl, artifactType: 'database.schema' }
}
