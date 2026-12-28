import type { Palette } from './types'

/** `accent` marks buttons and whatever is happening now; `data` marks places and finished work. */
interface Colours {
  accent: string
  data: string
}

interface PaletteInfo {
  label: string
  shift: number // degrees the greys are turned away from the original green
  tint: number // how colourful the greys are, 0 = pure grey
  light: Colours
  dark: Colours
}

export const PALETTES: Record<Palette, PaletteInfo> = {
  survey: { label: 'Survey', shift: 0, tint: 1, light: { accent: '#c2501c', data: '#1f8a62' }, dark: { accent: '#fb8c4c', data: '#4fc596' } },
  ocean: { label: 'Ocean', shift: 85, tint: 1.5, light: { accent: '#2563c9', data: '#0f8577' }, dark: { accent: '#6cb0ff', data: '#4cc9b4' } },
  plum: { label: 'Plum', shift: 150, tint: 1.4, light: { accent: '#8b3fc4', data: '#1f8a62' }, dark: { accent: '#cf9bff', data: '#4fc596' } },
  sand: { label: 'Sand', shift: -90, tint: 1.3, light: { accent: '#b0402f', data: '#64791c' }, dark: { accent: '#ff8d78', data: '#b3c95a' } },
  graphite: { label: 'Graphite', shift: 0, tint: 0, light: { accent: '#2b2b2b', data: '#1f8a62' }, dark: { accent: '#ececec', data: '#4fc596' } },
}
export const PALETTE_KEYS = Object.keys(PALETTES) as Palette[]

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** Turns and scales the colour of a hex value in OKLab, the way the style sheet does with oklch(). The map only takes hex. */
export function retint(hex: string, shift: number, tint: number): string {
  if (shift === 0 && tint === 1) return hex
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a0 = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const b0 = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const turn = (shift * Math.PI) / 180
  const a = tint * (a0 * Math.cos(turn) - b0 * Math.sin(turn))
  const c = tint * (a0 * Math.sin(turn) + b0 * Math.cos(turn))
  const l2 = (light + 0.3963377774 * a + 0.2158037573 * c) ** 3
  const m2 = (light - 0.1055613458 * a - 0.0638541728 * c) ** 3
  const s2 = (light - 0.0894841775 * a - 1.291485548 * c) ** 3
  const rgb = [
    4.0767416621 * l2 - 3.3077115913 * m2 + 0.2309699292 * s2,
    -1.2684380046 * l2 + 2.6097574011 * m2 - 0.3413193965 * s2,
    -0.0041960863 * l2 - 0.7034186147 * m2 + 1.707614701 * s2,
  ]
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, gamma(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('')}`
}
