import { describe, expect, it } from 'vitest'
import { prepareWorkbenchAiContext } from './workbench-ai-context'

describe('prepareWorkbenchAiContext', () => {
  it('classifies loopback endpoints as local-endpoint and cloud URLs as remote-provider', () => {
    const local = prepareWorkbenchAiContext({
      workbenchId: 'database.migration',
      projectName: 'Billing',
      selectedCode: 'SELECT * FROM DUAL;',
      providerKind: 'ollama',
      providerBaseUrl: 'http://127.0.0.1:11434/v1'
    })
    expect(local.locality).toBe('local-endpoint')
    expect(local.hadRedactions).toBe(false)
    expect(local.redactedPayload).toContain('SELECT * FROM DUAL;')

    const remote = prepareWorkbenchAiContext({
      workbenchId: 'code.workbench',
      selectedCode: 'const x = 1',
      providerKind: 'openai',
      providerBaseUrl: 'https://api.openai.com/v1'
    })
    expect(remote.locality).toBe('remote-provider')

    const cli = prepareWorkbenchAiContext({
      workbenchId: 'code.workbench',
      selectedCode: 'const x = 1',
      providerKind: 'cli-bridge'
    })
    expect(cli.locality).toBe('cli-bridge')
  })

  it('scrubs PEM private keys and Bearer/API tokens before returning payload', () => {
    const res = prepareWorkbenchAiContext({
      workbenchId: 'api.studio',
      selectedCode: [
        'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def',
        '-----BEGIN RSA PRIVATE KEY-----',
        'MIIEowIBAAKCAQEAtestkeymaterial',
        '-----END RSA PRIVATE KEY-----',
        'sk-ant-1234567890abcdef'
      ].join('\n'),
      providerKind: 'openai',
      providerBaseUrl: 'https://api.openai.com/v1'
    })

    expect(res.hadRedactions).toBe(true)
    expect(res.redactedPayload).not.toContain('MIIEowIBAAKCAQEAtestkeymaterial')
    expect(res.redactedPayload).not.toContain('sk-ant-1234567890abcdef')
    expect(res.redactedPayload).toContain('[REDACTED_PEM_KEY]')
    expect(res.redactedPayload).toContain('[REDACTED]')
  })
})
