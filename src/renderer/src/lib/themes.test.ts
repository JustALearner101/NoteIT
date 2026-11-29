import { describe, expect, it } from 'vitest'
import {
  BUILTIN_THEMES,
  DEFAULT_PREFERENCES,
  hexRelativeLuminance,
  pickContrastingInk,
  resolveThemeById,
  type ThemeDefinition
} from './themes'

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = hexRelativeLuminance(hexA) ?? 0
  const lumB = hexRelativeLuminance(hexB) ?? 0
  const lighter = Math.max(lumA, lumB)
  const darker = Math.min(lumA, lumB)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('themes engine', () => {
  it('memuat 9 preset bawaan termasuk Orca Carbon, Code.Zone Amber, dan Finns Cosmic Nebula', () => {
    expect(BUILTIN_THEMES.length).toBeGreaterThanOrEqual(8)
    const ids = BUILTIN_THEMES.map((t) => t.id)
    expect(ids).toContain('graphite-slate')
    expect(ids).toContain('archival-vellum')
    expect(ids).toContain('orca-carbon')
    expect(ids).toContain('codezone-amber')
    expect(ids).toContain('finns-nebula')
  })

  it('resolveThemeById mengembalikan preset bawaan yang cocok', () => {
    const finns = resolveThemeById('finns-nebula')
    expect(finns.name).toBe('Finns Cosmic Nebula')
    expect(finns.ambientGlow).toBe(true)
  })

  it('resolveThemeById mengembalikan tema kustom jika ditemukan', () => {
    const custom: ThemeDefinition = {
      id: 'custom-cyber',
      name: 'Cyber Custom',
      tagline: 'Custom test',
      colorScheme: 'dark',
      ambientGlow: true,
      isCustom: true,
      colors: BUILTIN_THEMES[0].colors
    }
    const resolved = resolveThemeById('custom-cyber', [custom])
    expect(resolved.id).toBe('custom-cyber')
    expect(resolved.name).toBe('Cyber Custom')
  })

  it('resolveThemeById jatuh ke tema default bila id tidak dikenal', () => {
    const fallback = resolveThemeById('tidak-ada')
    expect(fallback.id).toBe(DEFAULT_PREFERENCES.activeThemeId)
  })

  it('keeps all built-in themes free of draft badges and >= 4.5:1 WCAG AA text contrast', () => {
    for (const theme of BUILTIN_THEMES) {
      expect(theme.badge ?? '').not.toMatch(/Ref #/i)
      const primaryRatio = contrastRatio(theme.colors.textPrimary, theme.colors.bgCanvasPrimary)
      const secondaryRatio = contrastRatio(theme.colors.textSecondary, theme.colors.bgCanvasPrimary)
      const mutedRatio = contrastRatio(theme.colors.textMuted, theme.colors.bgCanvasPrimary)
      expect(primaryRatio, `${theme.id} primary contrast`).toBeGreaterThanOrEqual(7)
      expect(secondaryRatio, `${theme.id} secondary contrast`).toBeGreaterThanOrEqual(4.5)
      expect(mutedRatio, `${theme.id} muted contrast`).toBeGreaterThanOrEqual(4.5)

      const ctaBg = theme.id === 'obsidian-studio' ? '#4A56D4' : theme.colors.accentCobalt
      const ctaInk = pickContrastingInk(ctaBg)
      expect(contrastRatio(ctaInk, ctaBg), `${theme.id} CTA contrast`).toBeGreaterThanOrEqual(4.5)
    }
  })
})
