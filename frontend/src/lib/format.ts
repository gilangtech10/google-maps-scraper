/** Numbers follow Indonesian conventions (3.230 and 4,5); coordinates keep a dot so they paste into maps. */
const LOCALE = 'id-ID'
const int = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 })
const one = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export const num = (n: number) => int.format(n)
export const dec = (n: number) => one.format(n)
export const compact = (n: number) => (n < 10_000 ? num(n) : compactFmt.format(n).replace('.', ','))
export const plural = (n: number, word: string, many = `${word}s`) => `${num(n)} ${n === 1 ? word : many}`

/** Counted like Windows does: 1 KB is 1.024 bytes. */
export function size(bytes: number): string {
  let n = bytes
  let unit = 0
  while (n >= 1023.5 && unit < 4) { n /= 1024; unit++ }
  return `${unit > 0 && n < 9.95 ? dec(n) : num(n)} ${['bytes', 'KB', 'MB', 'GB', 'TB'][unit]}`
}

export function duration(seconds: number): string {
  const s = Math.floor(seconds)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
}

export function minutesRange(low: number, high: number): string {
  const fmt = (m: number) =>
    m < 1 ? 'under 1 min' : m < 90 ? `${int.format(m)} min` : m < 60 * 48 ? `${dec(m / 60)} hours` : `${dec(m / 1440)} days`
  return fmt(low) === fmt(high) ? fmt(low) : `${fmt(low)} – ${fmt(high)}`
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

export const dateTime = (iso: string) => `${day.format(new Date(iso))}, ${time.format(new Date(iso))}`

/** A plain date ("2026-12-30") has no time zone: read it as local midnight. */
export const dayOnly = (date: string) => day.format(new Date(`${date}T00:00`))
export const today = (now = new Date()) =>
  [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')

/** "today, 22:00", "tomorrow, 03:00" or "4 Jan 2027, 03:00" */
export function upcoming(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : day.format(at)}, ${time.format(at)}`
}

export function relative(iso: string, now = Date.now()): string {
  const s = (now - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
  if (s < 7 * 86_400) return plural(Math.floor(s / 86_400), 'day') + ' ago'
  return day.format(new Date(iso))
}

/** "https://www.example.com/a/" -> "example.com/a" */
export const prettyUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

/** Links from scraped data are untrusted: only plain web links may become clickable. */
export const safeUrl = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined)

/** WhatsApp chat for an Indonesian mobile number; landlines and service numbers have none. */
export function whatsappUrl(phone: string | null | undefined): string | undefined {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^(62|0)/, '')
  return /^8[1-9]\d{7,10}$/.test(digits) ? `https://wa.me/62${digits}` : undefined
}

/** Everyday name of an official region, matching what the API uses in its lists. */
export const regionLabel = (name: string) =>
  name === 'Daerah Khusus Ibukota Jakarta' ? 'DKI Jakarta'
    : name === 'Daerah Istimewa Yogyakarta' ? 'DI Yogyakarta'
    : name.replace(/^(Kota|Kabupaten) Administrasi /, '').replace(/^Kabupaten /, 'Kab. ')
