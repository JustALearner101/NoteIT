import type { AIProviderKind } from '@shared/types/domain'
import type { BrowserSearchEngine } from '@shared/web-clipper'

export interface ThemeColors {
  bgCanvasPrimary: string
  bgSurfaceChrome: string
  bgSurfaceElevated: string
  bgSurfaceHover: string
  borderHairline: string
  borderSubtle: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  accentCobalt: string
  accentAmber: string
  glowPrimary?: string
  glowSecondary?: string
}

export interface ThemeDefinition {
  id: string
  name: string
  tagline: string
  badge?: string
  colorScheme: 'dark' | 'light'
  ambientGlow: boolean
  isCustom?: boolean
  colors: ThemeColors
}

export type MotionLevel = 'full' | 'subtle' | 'off'

export interface WorkbenchPreferences {
  activeThemeId: string
  customThemes: ThemeDefinition[]
  motionLevel: MotionLevel
  fontScale: 'compact' | 'default' | 'comfortable'
  showBlueprintGrid: boolean
  autoSaveDelayMs: number
  spellcheck: boolean
  defaultPageMode: 'block' | 'canvas'
  aiProvider: AIProviderKind
  aiProfileId?: string
  aiModel: string
  aiApprovalMode: 'ask' | 'auto-edit' | 'plan-only'
  aiApiKeyMasked: string
  browserSearchEngine?: BrowserSearchEngine
  onboardingDone: string[]
}

export const PREFERENCES_STORAGE_KEY = 'noteit:preferences:v2'

export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: 'obsidian-studio',
    name: 'Obsidian Studio',
    tagline: 'Neutral matte graphite paired with Periwinkle Indigo accents',
    badge: 'Default',
    colorScheme: 'dark',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#141417',
      bgSurfaceChrome: '#0E0E11',
      bgSurfaceElevated: '#1C1C21',
      bgSurfaceHover: '#24242B',
      borderHairline: '#27272E',
      borderSubtle: '#1F1F25',
      textPrimary: '#EDEDEF',
      textSecondary: '#ACACC0',
      textMuted: '#9393A5',
      accentCobalt: '#7A86F8',
      accentAmber: '#E5A93C',
      glowPrimary: 'rgba(110, 123, 242, 0.14)',
      glowSecondary: 'rgba(45, 212, 191, 0.10)'
    }
  },
  {
    id: 'graphite-slate',
    name: 'Graphite Slate',
    tagline: 'Cool steel surfaces with Cobalt and Amber focus markers',
    badge: 'Classic',
    colorScheme: 'dark',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#111317',
      bgSurfaceChrome: '#0C0E12',
      bgSurfaceElevated: '#181B22',
      bgSurfaceHover: '#20242D',
      borderHairline: '#262A34',
      borderSubtle: '#1C2029',
      textPrimary: '#ECEEF2',
      textSecondary: '#A8AEBA',
      textMuted: '#9098A8',
      accentCobalt: '#60A5FA',
      accentAmber: '#F59E0B',
      glowPrimary: 'rgba(59, 130, 246, 0.14)',
      glowSecondary: 'rgba(245, 158, 11, 0.10)'
    }
  },
  {
    id: 'orca-carbon',
    name: 'Orca Carbon',
    tagline: 'Low-glare matte carbon with warm vermilion accents',
    badge: 'Matte',
    colorScheme: 'dark',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#0E0E10',
      bgSurfaceChrome: '#141416',
      bgSurfaceElevated: '#1C1C1F',
      bgSurfaceHover: '#242429',
      borderHairline: '#27272B',
      borderSubtle: '#1E1E22',
      textPrimary: '#F4F4F6',
      textSecondary: '#B2B2BD',
      textMuted: '#9595A2',
      accentCobalt: '#F97316',
      accentAmber: '#38BDF8',
      glowPrimary: 'rgba(249, 115, 22, 0.12)',
      glowSecondary: 'rgba(56, 189, 248, 0.08)'
    }
  },
  {
    id: 'codezone-amber',
    name: 'Code.Zone Amber',
    tagline: 'High-contrast OLED black with warm amber terminal highlights',
    badge: 'OLED',
    colorScheme: 'dark',
    ambientGlow: true,
    colors: {
      bgCanvasPrimary: '#050507',
      bgSurfaceChrome: '#0A0B0E',
      bgSurfaceElevated: '#121318',
      bgSurfaceHover: '#1A1C24',
      borderHairline: '#232631',
      borderSubtle: '#161820',
      textPrimary: '#F3F4F6',
      textSecondary: '#A6ADBB',
      textMuted: '#8D95A6',
      accentCobalt: '#F59E0B',
      accentAmber: '#FB923C',
      glowPrimary: 'rgba(245, 158, 11, 0.14)',
      glowSecondary: 'rgba(251, 146, 60, 0.09)'
    }
  },
  {
    id: 'finns-nebula',
    name: 'Finns Cosmic Nebula',
    tagline: 'Deep indigo surfaces with soft ambient top lighting',
    badge: 'Ambient',
    colorScheme: 'dark',
    ambientGlow: true,
    colors: {
      bgCanvasPrimary: '#070514',
      bgSurfaceChrome: '#0C0822',
      bgSurfaceElevated: '#140E32',
      bgSurfaceHover: '#1E1646',
      borderHairline: '#2E2363',
      borderSubtle: '#1B133D',
      textPrimary: '#F5F3FF',
      textSecondary: '#BEB7E6',
      textMuted: '#A49BD2',
      accentCobalt: '#A855F7',
      accentAmber: '#3B82F6',
      glowPrimary: 'rgba(168, 85, 247, 0.20)',
      glowSecondary: 'rgba(59, 130, 246, 0.18)'
    }
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    tagline: 'Midnight blue canvas with crisp sky and orchid accents',
    colorScheme: 'dark',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#1A1B26',
      bgSurfaceChrome: '#16161E',
      bgSurfaceElevated: '#24283B',
      bgSurfaceHover: '#2F3549',
      borderHairline: '#3B4261',
      borderSubtle: '#292E42',
      textPrimary: '#C0CAF5',
      textSecondary: '#A3AED6',
      textMuted: '#8E99C4',
      accentCobalt: '#7AA2F7',
      accentAmber: '#BB9AF7',
      glowPrimary: 'rgba(122, 162, 247, 0.14)',
      glowSecondary: 'rgba(187, 154, 247, 0.12)'
    }
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    tagline: 'Warm charcoal palette with soft lavender and peach tones',
    colorScheme: 'dark',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#1E1E2E',
      bgSurfaceChrome: '#181825',
      bgSurfaceElevated: '#313244',
      bgSurfaceHover: '#45475A',
      borderHairline: '#45475A',
      borderSubtle: '#313244',
      textPrimary: '#CDD6F4',
      textSecondary: '#BAC2DE',
      textMuted: '#9EA4C0',
      accentCobalt: '#B4BEFE',
      accentAmber: '#FAB387',
      glowPrimary: 'rgba(180, 190, 254, 0.14)',
      glowSecondary: 'rgba(250, 179, 135, 0.10)'
    }
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    tagline: 'Polar slate blue with frost cyan and sand gold accents',
    colorScheme: 'dark',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#2E3440',
      bgSurfaceChrome: '#242933',
      bgSurfaceElevated: '#3B4252',
      bgSurfaceHover: '#434C5E',
      borderHairline: '#4C566A',
      borderSubtle: '#3B4252',
      textPrimary: '#ECEFF4',
      textSecondary: '#D8DEE9',
      textMuted: '#A8B8CE',
      accentCobalt: '#88C0D0',
      accentAmber: '#EBCB8B',
      glowPrimary: 'rgba(136, 192, 208, 0.14)',
      glowSecondary: 'rgba(235, 203, 139, 0.10)'
    }
  },
  {
    id: 'archival-vellum',
    name: 'Archival Vellum',
    tagline: 'Daylight neutral paper surface with calibrated indigo accents',
    badge: 'Light',
    colorScheme: 'light',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#F8F8FA',
      bgSurfaceChrome: '#F1F1F5',
      bgSurfaceElevated: '#FFFFFF',
      bgSurfaceHover: '#E7E7EE',
      borderHairline: '#DDDDE6',
      borderSubtle: '#EAEAF2',
      textPrimary: '#141418',
      textSecondary: '#484856',
      textMuted: '#585868',
      accentCobalt: '#4A56D4',
      accentAmber: '#B4720C',
      glowPrimary: 'rgba(74, 86, 212, 0.08)',
      glowSecondary: 'rgba(14, 159, 110, 0.06)'
    }
  },
  {
    id: 'solarized-paper',
    name: 'Solarized Studio',
    tagline: 'Warm parchment light theme calibrated for WCAG AA reading contrast',
    badge: 'Light',
    colorScheme: 'light',
    ambientGlow: false,
    colors: {
      bgCanvasPrimary: '#FDF6E3',
      bgSurfaceChrome: '#EEE8D5',
      bgSurfaceElevated: '#FFFDF7',
      bgSurfaceHover: '#E4DEC8',
      borderHairline: '#D3CBB7',
      borderSubtle: '#E6DFCA',
      textPrimary: '#073642',
      textSecondary: '#425B63',
      textMuted: '#546E75',
      accentCobalt: '#1E6FA8',
      accentAmber: '#B84312',
      glowPrimary: 'rgba(30, 111, 168, 0.08)',
      glowSecondary: 'rgba(184, 67, 18, 0.06)'
    }
  }
]

export const DEFAULT_PREFERENCES: WorkbenchPreferences = {
  activeThemeId: 'obsidian-studio',
  customThemes: [],
  motionLevel: 'full',
  fontScale: 'default',
  showBlueprintGrid: true,
  autoSaveDelayMs: 350,
  spellcheck: false,
  defaultPageMode: 'block',
  aiProvider: 'gemini',
  aiModel: 'Auto (configured provider)',
  aiApprovalMode: 'ask',
  aiApiKeyMasked: '',
  onboardingDone: ['create-notebook', 'block-editor']
}

/** Parse a 6-digit hex color into linear sRGB relative luminance (0..1). */
export function hexRelativeLuminance(hex: string): number | null {
  const clean = hex.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const toLinear = (c: number): number =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/** Pick dark or white button text to maximize WCAG contrast on any theme CTA accent. */
export function pickContrastingInk(hexBg: string): string {
  const lum = hexRelativeLuminance(hexBg)
  if (lum === null) return '#FFFFFF'
  const contrastWhite = 1.05 / (lum + 0.05)
  const contrastDark = (lum + 0.05) / 0.058
  return contrastDark > contrastWhite ? '#0E0E11' : '#FFFFFF'
}

export function loadPreferences(): WorkbenchPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY)
    if (!raw) return DEFAULT_PREFERENCES
    const parsed = JSON.parse(raw) as Partial<WorkbenchPreferences>
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      customThemes: Array.isArray(parsed.customThemes) ? parsed.customThemes : [],
      onboardingDone: Array.isArray(parsed.onboardingDone)
        ? parsed.onboardingDone
        : DEFAULT_PREFERENCES.onboardingDone
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function savePreferences(prefs: WorkbenchPreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage failures in restricted environments
  }
}

export function resolveThemeById(
  themeId: string,
  customThemes: ThemeDefinition[] = []
): ThemeDefinition {
  const all = [...BUILTIN_THEMES, ...customThemes]
  return all.find((t) => t.id === themeId) || BUILTIN_THEMES[0]
}

export function applyThemeToDocument(
  theme: ThemeDefinition,
  motionLevel: MotionLevel = 'full',
  fontScale: WorkbenchPreferences['fontScale'] = 'default'
): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement

  if (theme.colorScheme === 'dark') {
    root.classList.add('dark')
  } else {
    root.classList.remove('dark')
  }

  root.style.colorScheme = theme.colorScheme
  root.setAttribute('data-theme-id', theme.id)
  root.setAttribute('data-ambient-glow', theme.ambientGlow ? 'true' : 'false')
  root.setAttribute('data-motion', motionLevel)
  root.setAttribute('data-font-scale', fontScale)

  const { colors } = theme
  root.style.setProperty('--bg-canvas-primary', colors.bgCanvasPrimary)
  root.style.setProperty('--bg-surface-chrome', colors.bgSurfaceChrome)
  root.style.setProperty('--bg-surface-recessed', colors.bgSurfaceChrome)
  root.style.setProperty('--bg-surface-elevated', colors.bgSurfaceElevated)
  root.style.setProperty('--bg-surface-hover', colors.bgSurfaceHover)
  root.style.setProperty(
    '--bg-surface-active',
    `color-mix(in oklab, ${colors.bgSurfaceHover} 82%, ${colors.textPrimary})`
  )
  root.style.setProperty('--border-hairline', colors.borderHairline)
  root.style.setProperty('--border-subtle', colors.borderSubtle)
  root.style.setProperty(
    '--border-strong',
    `color-mix(in oklab, ${colors.borderHairline} 75%, ${colors.textSecondary})`
  )
  root.style.setProperty('--text-primary', colors.textPrimary)
  root.style.setProperty('--text-secondary', colors.textSecondary)
  root.style.setProperty('--text-muted', colors.textMuted)
  root.style.setProperty('--accent-cobalt', colors.accentCobalt)
  root.style.setProperty('--accent-amber', colors.accentAmber)

  // Compute adaptive CTA fill & readable ink for every theme (fixes hardcoded indigo bug)
  const ctaBg =
    theme.id === 'obsidian-studio' ? '#4A56D4' : colors.accentCobalt
  root.style.setProperty('--cta-bg', ctaBg)
  root.style.setProperty('--cta-fg', pickContrastingInk(ctaBg))

  root.style.setProperty(
    '--scrollbar-thumb',
    theme.colorScheme === 'dark' ? '#595968' : '#8A8A9C'
  )

  root.style.setProperty(
    '--glow-primary',
    colors.glowPrimary || 'rgba(110, 123, 242, 0.14)'
  )
  root.style.setProperty(
    '--glow-secondary',
    colors.glowSecondary || 'rgba(45, 212, 191, 0.10)'
  )

  const gridDot =
    theme.colorScheme === 'dark' ? 'rgba(255, 255, 255, 0.09)' : 'rgba(20, 20, 28, 0.14)'
  root.style.setProperty('--grid-dot', gridDot)

  // Synchronize <meta name="theme-color"> with active chrome surface
  const themeColorMeta = document.querySelector('meta[name="theme-color"]')
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', colors.bgSurfaceChrome)
  }
}
