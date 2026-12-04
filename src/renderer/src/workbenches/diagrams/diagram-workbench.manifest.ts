import type { WorkbenchManifest } from '@shared/types/workbench'

export const DIAGRAM_WORKBENCH_MANIFEST: WorkbenchManifest = {
  id: 'diagrams.modeling',
  name: 'Diagram & Schema Studio',
  shortName: 'Diagrams',
  code: 'WB-DIAG',
  description: 'Model ERDs, flowcharts, and Graphviz topologies with SQL DDL export.',
  version: '3.0.0',
  category: 'diagrams',
  icon: 'Network',
  capabilities: ['diagram:dbml', 'diagram:mermaid', 'diagram:graphviz', 'sql:ddl-export'],
  permissions: ['artifacts:read', 'artifacts:write'],
  supportedFileTypes: ['.dbml', '.mmd', '.dot', '.svg'],
  producedArtifacts: ['diagram.dbml', 'diagram.mermaid', 'diagram.graphviz', 'diagram.svg'],
  consumedArtifacts: ['diagram.dbml', 'diagram.mermaid', 'diagram.graphviz', 'database.schema'],
  defaultPanels: {
    explorer: true,
    inspector: false,
    console: false
  }
}
