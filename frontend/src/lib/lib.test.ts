import { describe, expect, it } from 'vitest'
import { applyPatch, useFilters } from '@/store/filters'
import { INITIAL, reduce } from '@/store/live'
import { tally, tickOf } from '@/store/selection'
import { contourPaths } from './contours'
import { estimate, parseKeywords } from './estimate'
import { compact, duration, minutesRange, num, prettyUrl, relative, safeUrl, size, today, upcoming, whatsappUrl } from './format'
import { byStage, chatUrl, isDue } from './leads'
import { sortRows } from './market'
import { PALETTES, retint } from './palette'
import type { Lead, MarketRow } from './types'

describe('formatting', () => {
  it('uses Indonesian separators', () => {
    expect(num(1116066)).toBe('1.116.066')
    expect(compact(9999)).toBe('9.999')
    expect(compact(1116066)).toBe('1,1M')
  })
  it('describes sizes', () => {
    expect([size(0), size(900), size(1536), size(878_706_688), size(1024 ** 3 - 1), size(2.4 * 1024 ** 3)]).toEqual(['0 bytes', '900 bytes', '1,5 KB', '838 MB', '1,0 GB', '2,4 GB'])
  })
  it('describes time', () => {
    expect([duration(59), duration(61), duration(3720)]).toEqual(['59s', '1m 01s', '1h 02m'])
    expect(minutesRange(0.2, 0.5)).toBe('under 1 min')
    expect(minutesRange(30, 120)).toBe('30 min – 2,0 hours')
    expect(relative('2026-01-01T00:00:00Z', Date.parse('2026-01-02T01:00:00Z'))).toBe('1 day ago')
  })
  it('names the next days', () => {
    const now = new Date(2026, 11, 31, 23, 30)
    expect(upcoming('2026-12-31T23:45:00', now)).toBe('today, 23:45')
    expect(upcoming('2027-01-01T03:00:00', now)).toBe('tomorrow, 03:00')
    expect(upcoming('2027-01-04T03:00:00', now)).toBe('4 Jan 2027, 03:00')
  })
  it('only links to the web', () => {
    expect(safeUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeUrl('https://a.id')).toBe('https://a.id')
    expect(prettyUrl('https://www.a.id/x/')).toBe('a.id/x')
  })
})

describe('market', () => {
  it('sorts with empty values last and can show openings only', () => {
    const rows = [['b', null], ['a', 3], ['c', 9]].map(([name, rating]) => ({ name, rating, opening: name !== 'c' })) as MarketRow[]
    const names = (...a: [keyof MarketRow & ('name' | 'rating'), boolean, boolean]) => sortRows(rows, ...a).map((r) => r.name).join('')
    expect([names('rating', true, false), names('rating', false, false), names('name', false, false)]).toEqual(['cab', 'acb', 'abc'])
    expect(names('rating', true, true)).toBe('ab')
  })
})

describe('palettes', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }
  it('turns the greys of the map without changing how light they are', () => {
    expect(retint('#14201c', 0, 1)).toBe('#14201c')
    expect(retint('#51665c', 360, 1.0001)).toBe('#51665c')
    const [r, g, b] = [1, 3, 5].map((i) => retint('#51665c', 0, 0).slice(i, i + 2))
    expect([r, g]).toEqual([g, b])
    expect(contrast(retint('#51665c', 150, 1.4), '#51665c')).toBeLessThan(1.15)
  })
  it('keeps button text readable', () => {
    for (const p of Object.values(PALETTES)) {
      expect(contrast(p.light.accent, '#fdfbf8')).toBeGreaterThan(4.5)
      expect(contrast(p.dark.accent, '#1f1108')).toBeGreaterThan(4.5)
    }
  })
})

describe('leads', () => {
  const lead = (key: string, lead_follow_up: string | null, lead_score = 0) => ({ key, lead_stage: 'new', lead_follow_up, lead_score }) as Lead
  it('opens WhatsApp only for Indonesian mobile numbers', () => {
    expect(whatsappUrl('0812-3456-7890')).toBe('https://wa.me/6281234567890')
    expect(whatsappUrl('+62 812-3456-7890')).toBe('https://wa.me/6281234567890')
    expect([whatsappUrl('(021) 3456789'), whatsappUrl('0800-0000-1234'), whatsappUrl(null)]).toEqual([undefined, undefined, undefined])
  })
  it('fills in the message', () => {
    const p = { name: 'Kopi & Co', category: null, city: 'Kota Administrasi Jakarta Pusat', phone: '0812-3456-7890', whatsapp: null }
    const url = chatUrl(p, 'Halo {name} {category} di {city}?')!
    expect(url.startsWith('https://wa.me/6281234567890?text=')).toBe(true)
    expect(decodeURIComponent(url.split('text=')[1])).toBe('Halo Kopi & Co di Jakarta Pusat?')
    expect(chatUrl(p, ' ')).toBe('https://wa.me/6281234567890')
    expect(chatUrl({ ...p, whatsapp: 'https://api.whatsapp.com/send?phone=6281111111111' }, 'Hai')).toBe('https://wa.me/6281111111111?text=Hai')
    expect(chatUrl({ ...p, whatsapp: 'https://wa.me/message/ABC123' }, 'Hai')).toBe('https://wa.me/message/ABC123')
    expect(chatUrl({ ...p, phone: '(021) 555' }, 'Hai')).toBeUndefined()
  })
  it('knows when a follow-up is due', () => {
    expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    const on = (d: string | null) => isDue({ lead_stage: 'contacted', lead_follow_up: d }, '2026-01-05')
    expect([on('2026-01-04'), on('2026-01-05'), on('2026-01-06'), on(null)]).toEqual([true, true, false, false])
    expect(isDue({ lead_stage: 'won', lead_follow_up: '2026-01-01' }, '2026-01-05')).toBe(false)
  })
  it('sorts by follow-up, then by score', () => {
    const { new: sorted, won } = byStage([lead('a', null, 10), lead('b', null, 90), lead('c', '2026-02-01'), lead('d', '2026-01-01')])
    expect(sorted.map((l) => l.key)).toEqual(['d', 'c', 'b', 'a'])
    expect(won).toEqual([])
  })
})

describe('scan setup', () => {
  it('splits and dedupes keywords', () => {
    expect(parseKeywords(' Kafe, kafe;  toko   roti\n')).toEqual(['kafe', 'toko roti'])
  })
  it('estimates requests', () => {
    expect(estimate(2, 0, 700, 6).requests).toEqual([160, 2380])
    expect(estimate(2, 3, 700, 6).requests).toEqual([6, 15])
  })
  it('ticks parents from their villages', () => {
    const counts = tally(['31.71.01.1001', '31.71.01.1002'])
    expect(counts.get('31')).toBe(2)
    expect(tickOf({ code: '31.71.01', villages: 2 }, counts)).toBe('all')
    expect(tickOf({ code: '31.71', villages: 44 }, counts)).toBe('some')
    expect(tickOf({ code: '32', villages: 5 }, counts)).toBe('none')
  })
})

describe('filters', () => {
  it('clears narrower regions and empty values', () => {
    const f = applyPatch({ hide_closed: true, city: 'A', district: 'B', village: 'C', search: 'x' }, { city: 'Z', search: '' })
    expect(f).toEqual({ hide_closed: true, city: 'Z' })
    expect(applyPatch({ hide_closed: true, hide_kinds: [1] }, { hide_kinds: [] })).toEqual({ hide_closed: true })
  })
  it('keeps hide_closed when it is off', () => {
    expect(applyPatch({ hide_closed: true }, { hide_closed: false })).toEqual({ hide_closed: false })
  })
})

describe('picking many places', () => {
  it('starts over when the filter changes, not when the sorting does', () => {
    const s = useFilters.getState
    s().pick(new Set(['a', 'b']))
    s().sort('name')
    expect(s().picked.size).toBe(2)
    s().pickAll()
    expect([s().all, s().picked.size]).toEqual([true, 0])
    s().patch({ search: 'x' })
    expect([s().all, s().picked.size]).toEqual([false, 0])
  })
})

describe('live events', () => {
  it('starts clean for each job and keeps the finished one on screen', () => {
    let s = reduce({ ...INITIAL, logs: ['old'], outcome: 'completed' }, { type: 'run_reset', data: { job_id: 7 } })
    expect([s.jobId, s.logs, s.outcome]).toEqual([7, [], null])
    s = reduce(s, { type: 'job_finished', data: { job_id: 7, status: 'paused' } })
    s = reduce(s, { type: 'runner', data: { job_id: null, queue: [], stopping: false, speed: 'Fast' } })
    expect([s.jobId, s.outcome]).toEqual([7, 'paused'])
  })
})

describe('contours', () => {
  it('is deterministic per seed', () => {
    expect(contourPaths(3, 300, 100)).toEqual(contourPaths(3, 300, 100))
    expect(contourPaths(3, 300, 100)).not.toEqual(contourPaths(4, 300, 100))
    expect(contourPaths(3, 300, 100).join('')).not.toContain('NaN')
  })
})
