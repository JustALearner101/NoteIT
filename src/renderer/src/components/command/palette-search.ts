import type { QuickToolManifest, WorkbenchManifest } from '@shared/types/workbench'

export function filterPaletteWorkbenchesAndTools(
  rawQuery: string,
  workbenches: readonly WorkbenchManifest[],
  tools: readonly QuickToolManifest[]
): { workbenches: WorkbenchManifest[]; tools: QuickToolManifest[] } {
  const q = rawQuery.trim().toLowerCase()
  if (!q) {
    return {
      workbenches: [...workbenches],
      tools: [...tools]
    }
  }
  return {
    workbenches: workbenches.filter((w) =>
      `${w.code} ${w.name} ${w.shortName} ${w.description} ${w.category}`
        .toLowerCase()
        .includes(q)
    ),
    tools: tools.filter((t) =>
      `${t.code} ${t.name} ${t.description} ${t.category} ${t.keywords.join(' ')}`
        .toLowerCase()
        .includes(q)
    )
  }
}
