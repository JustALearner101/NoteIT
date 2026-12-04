import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WORKBENCH_LAYOUT,
  stepSplitterDimension
} from './workbench-layout'

describe('workbench-layout', () => {
  it('steps explorer/inspector/console dimensions cleanly within bounds on arrow keys', () => {
    expect(stepSplitterDimension(240, 'ArrowRight', 'horizontal', 180, 420)).toBe(256)
    expect(stepSplitterDimension(184, 'ArrowLeft', 'horizontal', 180, 420)).toBe(180)
    expect(stepSplitterDimension(180, 'ArrowUp', 'vertical', 120, 400)).toBe(196)
    expect(stepSplitterDimension(180, 'ArrowDown', 'vertical', 120, 400)).toBe(164)
    expect(DEFAULT_WORKBENCH_LAYOUT.explorerWidth).toBe(240)
  })
})
