import type { PlaceDetail } from './types'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const CENTRAL = /^(Bali|Nusa Tenggara|Sulawesi|Gorontalo|Kalimantan (Selatan|Timur|Utara))/
const EASTERN = /^(Maluku|Papua)/
const RANGE = /(\d{1,2})[.:](\d{2})\s*[–-]\s*(\d{1,2})[.:](\d{2})/g
const DAY = 24 * 60

/** Hours ahead of UTC in a province of Indonesia. */
const offset = (province: string | null) => (EASTERN.test(province ?? '') ? 9 : CENTRAL.test(province ?? '') ? 8 : 7)
const clock = (minutes: number) => `${String(Math.floor((minutes % DAY) / 60)).padStart(2, '0')}.${String(minutes % 60).padStart(2, '0')}`

/** "09.00–12.00, 13.00–17.00" as minutes after midnight. A place that closes after midnight ends past 1440. */
function ranges(text: string | undefined): [from: number, to: number][] {
  if (!text) return []
  if (/24 jam/i.test(text)) return [[0, DAY]]
  return [...text.matchAll(RANGE)].map(([, a, b, c, d]) => {
    const [from, to] = [+a * 60 + +b, +c * 60 + +d]
    return [from, to > from ? to : to + DAY]
  })
}

/** Whether the place is open at this moment, by the clock where it stands. Null when its hours are unknown. */
export function openNow({ hours, province }: Pick<PlaceDetail, 'hours' | 'province'>, now = new Date()): { open: boolean; text: string } | null {
  if (!hours || !Object.keys(hours).length) return null
  const there = new Date(now.getTime() + offset(province) * 3_600_000)
  const today = there.getUTCDay()
  const minute = there.getUTCHours() * 60 + there.getUTCMinutes()
  const on = (day: number) => ranges(hours[DAYS[(day + 7) % 7]])
  const current = on(today).find(([from, to]) => minute >= from && minute < to)
    ?? on(today - 1).map(([from, to]) => [from - DAY, to - DAY]).find(([, to]) => minute < to)
  if (current) return { open: true, text: current[1] - current[0] >= DAY ? 'Open 24 hours' : `Open until ${clock(current[1])}` }
  for (let ahead = 0; ahead < 7; ahead++) {
    const next = on(today + ahead).find(([from]) => ahead > 0 || from > minute)
    if (next) return { open: false, text: `Closed, opens ${ahead === 0 ? '' : ahead === 1 ? 'tomorrow ' : `${DAYS[(today + ahead) % 7]} `}${clock(next[0])}` }
  }
  return { open: false, text: 'Closed' }
}
