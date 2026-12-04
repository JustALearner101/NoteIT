import type { WorkbenchManifest } from '@shared/types/workbench'

export const API_WORKBENCH_MANIFEST: WorkbenchManifest = {
  id: 'api.studio',
  name: 'API Workbench',
  shortName: 'API',
  code: 'WB-API',
  description:
    'Send HTTP/REST/GraphQL requests, manage collections and encrypted environments, import cURL/Postman, and inspect JSONPath responses.',
  version: '3.0.0',
  category: 'development',
  icon: 'Globe',
  capabilities: ['api:http', 'api:collections', 'api:environments', 'api:jsonpath'],
  permissions: ['network:outbound', 'secrets:read', 'artifacts:write'],
  supportedFileTypes: ['.json', '.yaml', '.yml'],
  producedArtifacts: ['api.response', 'api.collection', 'api.openapi'],
  consumedArtifacts: ['api.collection', 'api.openapi'],
  defaultPanels: {
    explorer: true,
    inspector: true,
    console: true
  }
}
