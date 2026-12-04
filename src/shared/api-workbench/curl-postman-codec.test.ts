import { describe, expect, it } from 'vitest'
import {
  exportPostmanV21Collection,
  importPostmanV21Collection,
  parseCurlCommand,
  parseOpenCollectionYaml,
  serializeOpenCollectionYaml,
  toCurlCommand
} from './curl-postman-codec'

describe('cURL, Postman v2.1 & Git-Friendly YAML Collection Codecs', () => {
  it('parses multiline bash/pwsh cURL commands with quotes, query params, -H, -u, and --data-raw', () => {
    const cmd = `curl -X POST 'https://api.example.com/v1/items?limit=10' \\
      -H 'Authorization: Bearer secret-tok' \\
      -H "Content-Type: application/json" \\
      --data-raw '{"name":"A & B"}'`

    const parsed = parseCurlCommand(cmd)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.request.method).toBe('POST')
    expect(parsed.request.url).toBe('https://api.example.com/v1/items')
    expect(parsed.request.queryParams).toEqual([
      { key: 'limit', value: '10', enabled: true }
    ])
    expect(parsed.request.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'Authorization', value: 'Bearer secret-tok' }),
        expect.objectContaining({ key: 'Content-Type', value: 'application/json' })
      ])
    )
    expect(parsed.request.body.raw).toBe('{"name":"A & B"}')

    // toCurlCommand masks secrets by default
    const maskedCurl = toCurlCommand(
      {
        ...parsed.request,
        auth: { mode: 'bearer', token: 'top-secret-token' }
      },
      { maskSecrets: true }
    )
    expect(maskedCurl).not.toContain('top-secret-token')
    expect(maskedCurl).not.toContain('secret-tok')
    expect(maskedCurl).toContain('<REDACTED>')
  })

  it('round-trips Postman v2.1 collections with folders & Bearer auth and YAML requests without leaking secrets', () => {
    const postmanJson = JSON.stringify({
      info: {
        name: 'HR API',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
      },
      auth: {
        type: 'bearer',
        bearer: [{ key: 'token', value: 'raw-secret-jwt' }]
      },
      item: [
        {
          name: 'Employees',
          item: [
            {
              name: 'List Employees',
              request: {
                method: 'GET',
                url: { raw: 'https://hr.local/api/employees?active=true' },
                header: [{ key: 'Accept', value: 'application/json' }]
              }
            }
          ]
        }
      ]
    })

    const imported = importPostmanV21Collection(postmanJson)
    expect(imported.collectionName).toBe('HR API')
    expect(imported.folders).toHaveLength(1)
    expect(imported.requests).toHaveLength(1)
    expect(imported.requests[0]?.name).toBe('List Employees')

    const exportedJson = exportPostmanV21Collection({
      name: imported.collectionName,
      folders: imported.folders,
      requests: imported.requests
    })
    const reparsed = JSON.parse(exportedJson)
    expect(reparsed.info.name).toBe('HR API')
    expect(reparsed.item[0].item[0].name).toBe('List Employees')

    // YAML round-trip strips raw secrets
    const yamlText = serializeOpenCollectionYaml({
      ...imported.requests[0]!,
      auth: { mode: 'bearer', token: 'super-secret-value' }
    })
    expect(yamlText).not.toContain('super-secret-value')
    const back = parseOpenCollectionYaml(yamlText)
    expect(back.name).toBe('List Employees')
    expect(back.method).toBe('GET')
  })
})
