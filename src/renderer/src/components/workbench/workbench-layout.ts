export const DEFAULT_WORKBENCH_LAYOUT = {
  explorerWidth: 240,
  inspectorWidth: 260,
  consoleHeight: 180
}

export function clampDimension(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export function stepSplitterDimension(
  current: number,
  key: string,
  orientation: 'horizontal' | 'vertical',
  min: number,
  max: number,
  step: number = 16
): number {
  if (orientation === 'horizontal') {
    if (key === 'ArrowRight') return clampDimension(current + step, min, max)
    if (key === 'ArrowLeft') return clampDimension(current - step, min, max)
  } else {
    if (key === 'ArrowUp') return clampDimension(current + step, min, max)
    if (key === 'ArrowDown') return clampDimension(current - step, min, max)
  }
  return current
}
