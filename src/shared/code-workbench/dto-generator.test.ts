import { describe, expect, it } from 'vitest'
import { generateCodeModels } from './dto-generator'

describe('Code & DTO Generator (JSON / YAML / JSON Schema / DBML)', () => {
  const trickyJson = JSON.stringify({
    'user-id': 'usr_1',
    class: 'premium',
    score: 98.5,
    active: true,
    deleted_at: null,
    mixedTags: [1, 'alpha'],
    profile: {
      displayName: 'Budi',
      level: 3
    }
  })

  it('generates TypeScript, Zod, Java 21 Record, and C# Record with sanitized identifiers and annotations', () => {
    const ts = generateCodeModels({
      sourceKind: 'json',
      targetKind: 'typescript-interface',
      rootName: 'AccountPayload',
      content: trickyJson
    })
    expect(ts.ok).toBe(true)
    if (ts.ok) {
      expect(ts.artifactType).toBe('code.dto')
      expect(ts.code).toContain('export interface AccountPayload')
      expect(ts.code).toContain("'user-id': string;")
      expect(ts.code).toContain('deleted_at: unknown | null;')
      expect(ts.code).toContain('(number | string)[]')
      expect(ts.code).toContain('export interface AccountPayloadProfile')
    }

    const zodRes = generateCodeModels({
      sourceKind: 'json',
      targetKind: 'zod-schema',
      rootName: 'AccountPayload',
      content: trickyJson
    })
    expect(zodRes.ok).toBe(true)
    if (zodRes.ok) {
      expect(zodRes.code).toContain("import { z } from 'zod'")
      expect(zodRes.code).toContain('AccountPayloadSchema = z.object')
      expect(zodRes.code).toContain("'user-id': z.string()")
      expect(zodRes.code).toContain('deleted_at: z.unknown().nullable()')
    }

    const javaRes = generateCodeModels({
      sourceKind: 'json',
      targetKind: 'java-record',
      rootName: 'AccountPayload',
      content: trickyJson
    })
    expect(javaRes.ok).toBe(true)
    if (javaRes.ok) {
      expect(javaRes.code).toContain('public record AccountPayload(')
      expect(javaRes.code).toContain('@JsonProperty("user-id") String userId')
      expect(javaRes.code).toContain('@JsonProperty("class") String classValue')
    }

    const csharpRes = generateCodeModels({
      sourceKind: 'json',
      targetKind: 'csharp-record',
      rootName: 'AccountPayload',
      content: trickyJson
    })
    expect(csharpRes.ok).toBe(true)
    if (csharpRes.ok) {
      expect(csharpRes.code).toContain('public sealed record AccountPayload(')
      expect(csharpRes.code).toContain('[property: JsonPropertyName("user-id")] string UserId')
      expect(csharpRes.code).toContain('[property: JsonPropertyName("class")] string ClassValue')
    }
  })

  it('generates TypeScript, Zod, and PostgreSQL DDL from DBML respecting column nullability', () => {
    const dbml = `
Table invoices {
  id uuid [pk, not null]
  amount numeric [not null]
  memo text
}
`
    const ts = generateCodeModels({
      sourceKind: 'dbml',
      targetKind: 'typescript-interface',
      rootName: 'Billing',
      content: dbml
    })
    expect(ts.ok).toBe(true)
    if (ts.ok) {
      expect(ts.code).toContain('export interface Invoices')
      expect(ts.code).toContain('id: string;')
      expect(ts.code).toContain('amount: number;')
      expect(ts.code).toContain('memo: string | null;')
    }

    const ddl = generateCodeModels({
      sourceKind: 'dbml',
      targetKind: 'postgres-ddl',
      rootName: 'Billing',
      content: dbml
    })
    expect(ddl.ok).toBe(true)
    if (ddl.ok) {
      expect(ddl.code).toContain('CREATE TABLE IF NOT EXISTS invoices')
      expect(ddl.code).toContain('id uuid PRIMARY KEY NOT NULL')
    }
  })
})
