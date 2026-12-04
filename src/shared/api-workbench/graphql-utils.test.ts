import { describe, expect, it } from 'vitest'
import { formatAndValidateGraphql, summarizeIntrospectionSchema } from './graphql-utils'

describe('GraphQL Utilities', () => {
  it('validates, formats, and extracts named operations, and reports line numbers on syntax errors', () => {
    const res = formatAndValidateGraphql(
      'query GetUser($id: ID!) { user(id: $id) { id name } } mutation UpdateUser { ping }'
    )
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.operations).toEqual(['GetUser', 'UpdateUser'])
      expect(res.formatted).toContain('\n')
    }

    const bad = formatAndValidateGraphql('query Broken {\n  id\n')
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.line).toBeGreaterThanOrEqual(1)
    }
  })

  it('summarizes GraphQL introspection schema types', () => {
    const summary = summarizeIntrospectionSchema({
      __schema: {
        queryType: { name: 'Query' },
        mutationType: { name: 'Mutation' },
        types: [
          {
            name: 'Query',
            kind: 'OBJECT',
            fields: [{ name: 'orders', args: [], type: { name: 'Order', kind: 'OBJECT' } }]
          },
          { name: '__Schema', kind: 'OBJECT', fields: [] }
        ]
      }
    })
    expect(summary.queryTypeName).toBe('Query')
    expect(summary.types.map((t) => t.name)).toEqual(['Query'])
  })
})
