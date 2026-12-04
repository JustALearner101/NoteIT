import type { WorkbenchManifest } from '@shared/types/workbench'

export const MIGRATION_STUDIO_MANIFEST: WorkbenchManifest = {
  id: 'database.migration',
  name: 'Database Migration Studio',
  shortName: 'Migration',
  code: 'WB-MIG',
  description:
    'Analyze, convert, review, and validate Oracle-to-PostgreSQL schemas and PL/SQL programs locally with PGlite verification.',
  version: '3.0.0',
  category: 'database',
  icon: 'ArrowRightLeft',
  capabilities: [
    'migration:inventory',
    'migration:compatibility',
    'migration:transpile',
    'migration:validate-pglite',
    'migration:export'
  ],
  permissions: [
    'filesystem:read',
    'database:read',
    'database:write',
    'process:execute',
    'artifacts:write'
  ],
  supportedFileTypes: ['.sql', '.pls', '.pks', '.pkb', '.ddl'],
  producedArtifacts: ['database.migration'],
  consumedArtifacts: ['code.source', 'database.schema'],
  defaultPanels: {
    explorer: true,
    inspector: true,
    console: true
  }
}
