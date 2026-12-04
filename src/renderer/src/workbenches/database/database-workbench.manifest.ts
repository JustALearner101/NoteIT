import type { WorkbenchManifest } from '@shared/types/workbench'

export const DATABASE_WORKBENCH_MANIFEST: WorkbenchManifest = {
  id: 'database.studio',
  name: 'Database Workbench',
  shortName: 'Database',
  code: 'WB-SQL',
  description:
    'Connect to local PGlite, SQLite, PostgreSQL, Oracle, MySQL, and SQL Server databases with catalog inspection and read-only safety.',
  version: '3.0.0',
  category: 'database',
  icon: 'Database',
  capabilities: ['db:connect', 'db:introspect', 'db:query', 'db:explain'],
  permissions: ['database:read', 'database:write', 'artifacts:write'],
  supportedFileTypes: ['.sql', '.db', '.sqlite', '.dbml'],
  producedArtifacts: ['database.query', 'database.result', 'database.schema'],
  consumedArtifacts: ['database.query', 'database.schema', 'diagram.dbml'],
  defaultPanels: {
    explorer: true,
    inspector: true,
    console: true
  }
}
