import { useSyncExternalStore } from 'react'
import { PALETTES } from './palette'
import type { Palette, Theme } from './types'

const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
let choice: Theme = 'system'
let palette: Palette = 'survey'

const resolved = (): 'light' | 'dark' => (choice === 'system' ? (system.matches ? 'dark' : 'light') : choice)

function apply() {
  const { classList, style } = document.documentElement
  const { shift, tint, ...modes } = PALETTES[palette]
  const { accent, data } = modes[resolved()]
  classList.toggle('dark', resolved() === 'dark')
  style.setProperty('--shift', String(shift))
  style.setProperty('--tint', String(tint))
  // the original palette is the one written in the style sheet
  for (const [name, value] of [['--primary', accent], ['--ring', accent], ['--success', data]]) {
    if (palette === 'survey') style.removeProperty(name)
    else style.setProperty(name, value)
  }
  listeners.forEach((l) => l())
}

system.addEventListener('change', apply)

export function setTheme(theme: Theme) {
  choice = theme
  apply()
}

export function setPalette(name: Palette) {
  palette = name in PALETTES ? name : 'survey'
  apply()
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
export const useResolvedTheme = () => useSyncExternalStore(subscribe, resolved)
export const usePalette = () => useSyncExternalStore(subscribe, () => palette)
