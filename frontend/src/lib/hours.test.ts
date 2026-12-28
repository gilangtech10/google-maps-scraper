import { describe, expect, it } from 'vitest'
import { openNow } from './hours'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const every = (hours: string, other: Record<string, string> = {}) => ({ ...Object.fromEntries(DAYS.map((d) => [d, hours])), ...other })
// 28 December 2026 is a Monday
const at = (time: string, hours: Record<string, string> | null, province = 'Jawa Barat') => openNow({ hours, province }, new Date(`2026-12-28T${time}:00+07:00`))

describe('open now', () => {
  it('knows when a place closes and opens again', () => {
    const hours = every('09.00–12.00, 13.00–17.00', { Tuesday: 'Tutup' })
    expect(at('10:00', hours)).toEqual({ open: true, text: 'Open until 12.00' })
    expect(at('12:30', hours)).toEqual({ open: false, text: 'Closed, opens 13.00' })
    expect(at('17:00', hours)).toEqual({ open: false, text: 'Closed, opens Wednesday 09.00' })
    expect(at('20:00', every('09.00–17.00'))?.text).toBe('Closed, opens tomorrow 09.00')
  })
  it('follows places past midnight, also from the day before', () => {
    const hours = every('Tutup', { Sunday: '18.00–02.30', Monday: '18.00–02.30' })
    expect(at('01:00', hours)).toEqual({ open: true, text: 'Open until 02.30' })
    expect(at('02:30', hours)?.text).toBe('Closed, opens 18.00')
    expect(at('23:00', hours)?.text).toBe('Open until 02.30')
  })
  it('uses the clock where the place is', () => {
    const hours = every('09.00–17.00')
    expect(at('08:30', hours)?.open).toBe(false)
    expect(at('08:30', hours, 'Bali')?.open).toBe(true)
    expect([at('15:30', hours, 'Kalimantan Barat')?.open, at('15:30', hours, 'Papua Barat')?.open]).toEqual([true, false])
  })
  it('handles always, never and unknown', () => {
    expect(at('03:00', every('Buka 24 jam'))?.text).toBe('Open 24 hours')
    expect(at('03:00', every('Tutup'))).toEqual({ open: false, text: 'Closed' })
    expect([at('03:00', null), at('03:00', {})]).toEqual([null, null])
  })
})
