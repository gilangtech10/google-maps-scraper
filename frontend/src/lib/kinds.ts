import type { Theme } from './types'

/** What sort of business a place is, numbered as in backend/core/kinds.py. The icon tells all eight apart. */
export const KINDS = ['Other', 'Food & drink', 'Shop', 'Service', 'Health & beauty', 'Place to stay', 'Public place', 'Office'] as const

/** Lucide icons (24 × 24, drawn as lines): house, utensils, shopping-bag, wrench, heart-pulse, bed, landmark, briefcase. */
export const KIND_ICONS = [
  'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7',
  'M16 10a4 4 0 0 1-8 0M3.103 6.034h17.794M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z',
  'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z',
  'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27',
  'M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9',
  'M10 18v-7M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949zM14 18v-7M18 18v-7M3 22h18M6 18v-7',
  'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
]

/**
 * Only three colours and a grey: with more, some pairs look the same to colour-blind people wherever
 * two dots happen to touch. These were checked against each other on the light and the dark map.
 */
export const FAMILIES = [
  { label: 'Food & drink', kinds: [1], light: '#d9600a', dark: '#ec7a30' },
  { label: 'Shops', kinds: [2], light: '#2a6fdb', dark: '#4b8ff0' },
  { label: 'Services, health and stays', kinds: [3, 4, 5], light: '#0f9d78', dark: '#22b08a' },
  { label: 'Offices, public and other', kinds: [0, 6, 7], light: '#77777c', dark: '#9c9ca2' },
]

/** One colour per kind, in the order of `KINDS`. */
export const kindColours = (theme: Exclude<Theme, 'system'>) => KINDS.map((_, kind) => FAMILIES.find((f) => f.kinds.includes(kind))![theme])
