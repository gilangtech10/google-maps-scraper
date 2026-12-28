import { StarIcon } from 'lucide-react'
import { dateTime, dayOnly, dec, num, prettyUrl, regionLabel, safeUrl } from '@/lib/format'
import { STAGES } from '@/lib/leads'
import type { ColumnInfo, LeadStage } from '@/lib/types'

const CLOSED: Record<string, string> = { permanently_closed: 'Permanently closed', temporarily_closed: 'Temporarily closed' }

/** Plain text for a value: shown in the cell and as its tooltip. */
export function cellText(column: Pick<ColumnInfo, 'key' | 'kind'>, v: unknown): string {
  if (v === null || v === undefined || v === '') return ''
  if (column.key === 'status') return CLOSED[v as string] ?? 'Open'
  if (column.key === 'city' || column.key === 'province') return regionLabel(v as string)
  switch (column.kind) {
    case 'number': return num(v as number)
    case 'rating': return dec(v as number)
    case 'coord': return (v as number).toFixed(6)
    case 'date': return dateTime(v as string)
    case 'day': return dayOnly(v as string)
    case 'stage': return STAGES[v as LeadStage]
    case 'bool': return v ? 'Yes' : ''
    case 'url': return prettyUrl(v as string)
    case 'hours': return Object.entries(v as Record<string, string>).map(([d, h]) => `${d} ${h}`).join('; ')
    case 'attributes': return Object.entries(v as Record<string, string[]>).map(([g, names]) => `${g}: ${names.join(', ')}`).join('; ')
    case 'ratings': return (v as number[]).map((n, i) => `${i + 1}★ ${num(n)}`).join(' · ')
    case 'topics': return (v as [string, number][]).map(([t, n]) => `${t} (${n})`).join(', ')
    default: return String(v)
  }
}

export const isNumeric = (kind: ColumnInfo['kind']) => kind === 'number' || kind === 'rating' || kind === 'coord'

export function Cell({ column, value }: { column: ColumnInfo; value: unknown }) {
  const text = cellText(column, value)
  if (!text) return <span className="text-muted-foreground/40">–</span>
  if (column.kind === 'rating') {
    return <span className="inline-flex items-center gap-1"><StarIcon className="size-3 fill-warning stroke-warning" />{text}</span>
  }
  if (column.kind === 'url') {
    const href = safeUrl(value as string)
    if (href) {
      return (
        <a href={href} target="_blank" rel="noreferrer" tabIndex={-1} title={text} onClick={(e) => e.stopPropagation()}
          className="block truncate underline-offset-2 hover:underline">{text}</a>
      )
    }
  }
  return <span className="block truncate" title={text}>{text}</span>
}
