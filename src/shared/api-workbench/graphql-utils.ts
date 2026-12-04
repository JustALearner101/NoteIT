import { GraphQLError, parse, print } from 'graphql'

export interface GraphqlSchemaTypeSummary {
  name: string
  kind: string
  fields: Array<{ name: string; typeName: string }>
}

export interface GraphqlSchemaSummary {
  queryTypeName: string | null
  mutationTypeName: string | null
  types: GraphqlSchemaTypeSummary[]
}

export function formatAndValidateGraphql(
  query: string
): { ok: true; formatted: string; operations: string[] } | { ok: false; error: string; line?: number } {
  try {
    const ast = parse(query)
    const operations: string[] = []
    for (const def of ast.definitions) {
      if (def.kind === 'OperationDefinition') {
        operations.push(def.name?.value || def.operation)
      }
    }
    return {
      ok: true,
      formatted: print(ast),
      operations
    }
  } catch (err) {
    if (err instanceof GraphQLError) {
      return {
        ok: false,
        error: err.message,
        line: err.locations?.[0]?.line
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

function unwrapTypeName(typeObj: unknown): string {
  if (!typeObj || typeof typeObj !== 'object') return 'unknown'
  const t = typeObj as { name?: string | null; kind?: string; ofType?: unknown }
  if (t.name) return t.name
  if (t.ofType) {
    const inner = unwrapTypeName(t.ofType)
    if (t.kind === 'NON_NULL') return `${inner}!`
    if (t.kind === 'LIST') return `[${inner}]`
    return inner
  }
  return 'unknown'
}

export function summarizeIntrospectionSchema(introspectionData: unknown): GraphqlSchemaSummary {
  const root =
    introspectionData && typeof introspectionData === 'object'
      ? ((introspectionData as { data?: unknown }).data ?? introspectionData)
      : null
  const schema =
    root && typeof root === 'object'
      ? (root as {
          __schema?: {
            queryType?: { name?: string } | null
            mutationType?: { name?: string } | null
            types?: Array<{
              name: string
              kind: string
              fields?: Array<{ name: string; type?: unknown }> | null
            }>
          }
        }).__schema
      : undefined

  if (!schema) {
    return { queryTypeName: null, mutationTypeName: null, types: [] }
  }

  const types: GraphqlSchemaTypeSummary[] = (schema.types ?? [])
    .filter((t) => !t.name.startsWith('__'))
    .map((t) => ({
      name: t.name,
      kind: t.kind,
      fields: (t.fields ?? []).map((f) => ({
        name: f.name,
        typeName: unwrapTypeName(f.type)
      }))
    }))

  return {
    queryTypeName: schema.queryType?.name ?? null,
    mutationTypeName: schema.mutationType?.name ?? null,
    types
  }
}
