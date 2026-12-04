import { describe, expect, it } from 'vitest'
import {
  compareOpenApiSpecs,
  generateCollectionFromOpenApi,
  generateTypeScriptClientFromOpenApi,
  parseAndValidateOpenApi
} from './openapi-studio'

describe('Offline OpenAPI 3.0/3.1 Validator, Diff, Collection & TS Client Generator', () => {
  it('validates recursive TreeNode $ref cleanly and generates collection, mock routes, and TypeScript client', () => {
    const yamlSpec = `
openapi: 3.1.0
info:
  title: Orders Service
  version: 1.0.0
servers:
  - url: https://api.orders.local
paths:
  /orders:
    get:
      summary: List orders
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/TreeNode'
    post:
      summary: Create order
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateOrderInput'
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/CreateOrderInput'
components:
  schemas:
    TreeNode:
      type: object
      required: [id]
      properties:
        id:
          type: string
        children:
          type: array
          items:
            $ref: '#/components/schemas/TreeNode'
    CreateOrderInput:
      type: object
      required: [sku, qty]
      properties:
        sku:
          type: string
        qty:
          type: integer
`
    const parsed = parseAndValidateOpenApi(yamlSpec)
    expect(parsed.valid).toBe(true)
    expect(parsed.endpoints).toHaveLength(2)

    const generated = generateCollectionFromOpenApi(parsed.spec!, 'baseUrl')
    expect(generated.requests).toHaveLength(2)
    expect(generated.mockRoutes).toHaveLength(2)
    expect(generated.requests[0]?.url).toContain('{{baseUrl}}/orders')

    const tsClient = generateTypeScriptClientFromOpenApi(parsed.spec!)
    expect(tsClient).toContain('export interface CreateOrderInput')
    expect(tsClient).toContain('export class OrdersServiceClient')
  })

  it('rejects external $ref URLs (SSRF guard) without making network requests', () => {
    const ssrfSpec = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Unsafe', version: '1.0.0' },
      paths: {
        '/x': {
          get: {
            responses: {
              '200': {
                description: 'OK',
                content: {
                  'application/json': {
                    schema: { $ref: 'http://169.254.169.254/latest/meta-data' }
                  }
                }
              }
            }
          }
        }
      }
    })

    const res = parseAndValidateOpenApi(ssrfSpec)
    expect(res.valid).toBe(false)
    expect(res.errors.some((e) => /external/i.test(e))).toBe(true)
  })

  it('detects breaking vs non-breaking changes between OpenAPI v1 and v2', () => {
    const v1 = `
openapi: 3.0.3
info:
  title: Users API
  version: 1.0.0
paths:
  /users/{id}:
    delete:
      responses:
        '204':
          description: Deleted
  /users:
    post:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name:
                  type: string
                email:
                  type: string
      responses:
        '201':
          description: Created
`
    const v2 = `
openapi: 3.0.3
info:
  title: Users API
  version: 2.0.0
paths:
  /health:
    get:
      responses:
        '200':
          description: OK
  /users:
    post:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [name, email]
              properties:
                name:
                  type: string
                email:
                  type: string
      responses:
        '201':
          description: Created
`
    const diff = compareOpenApiSpecs(v1, v2)
    expect(diff.breakingChanges.some((c) => c.includes('DELETE /users/{id}'))).toBe(true)
    expect(diff.breakingChanges.some((c) => c.includes('email'))).toBe(true)
    expect(diff.nonBreakingChanges.some((c) => c.includes('GET /health'))).toBe(true)
  })
})
