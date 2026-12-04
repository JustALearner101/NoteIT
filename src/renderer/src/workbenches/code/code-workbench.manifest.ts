import type { WorkbenchManifest } from '@shared/types/workbench'

export const CODE_WORKBENCH_MANIFEST: WorkbenchManifest = {
  id: 'code.workbench',
  name: 'Code & Script Workbench',
  shortName: 'Code',
  code: 'WB-CODE',
  description: 'Format code, compare diffs, generate typed DTOs, test regexes, and run local scripts.',
  version: '3.0.0',
  category: 'development',
  icon: 'Code2',
  capabilities: [
    'code:format',
    'code:analyze',
    'code:diff',
    'code:dto-gen',
    'code:regex-lab',
    'script:execute'
  ],
  permissions: ['artifacts:read', 'artifacts:write', 'process:execute'],
  supportedFileTypes: ['.ts', '.js', '.json', '.yaml', '.sql', '.py', '.java', '.go', '.xml'],
  producedArtifacts: ['code.source', 'code.diff', 'code.dto', 'database.schema'],
  consumedArtifacts: ['code.source', 'code.diff', 'code.dto', 'diagram.dbml', 'database.schema'],
  defaultPanels: {
    explorer: false,
    inspector: true,
    console: true
  }
}
