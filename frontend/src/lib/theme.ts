import { useSyncExternalStore } from 'react'
import type { Theme } from './types'

const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
let choice: Theme = 'system'

const resolved = (): 'light' | 'dark' => (choice === 'system' ? (system.matches ? 'dark' : 'light') : choice)

function apply() {
  document.documentElement.classList.toggle('dark', resolved() === 'dark')
  listeners.forEach((l) => l())
}

system.addEventListener('change', apply)

export function setTheme(theme: Theme) {
  choice = theme
  apply()
}

export const useResolvedTheme = () =>
  useSyncExternalStore((cb) => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }, resolved)
