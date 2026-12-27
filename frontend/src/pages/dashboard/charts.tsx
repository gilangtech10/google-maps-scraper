import type { ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { compact, num, plural } from '@/lib/format'

export function Panel({ title, note, children, className = '' }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 p-5 ${className}`}>
      <header>
        <h2 className="text-sm font-semibold">{title}</h2>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </header>
      {children}
    </section>
  )
}

export interface Bar {
  key: string
  label: string
  count: number
  onClick?: () => void
}

/** Largest first, one colour: length is the only thing to compare. */
export function RankedBars({ bars, action }: { bars: Bar[]; action: string }) {
  const max = Math.max(1, ...bars.map((b) => b.count))
  return (
    <ul className="flex flex-col gap-0.5">
      {bars.map((b) => (
        <li key={b.key}>
          <button type="button" onClick={b.onClick} title={`${action} ${b.label}`}
            className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring">
            <span className="truncate">{b.label}</span>
            <span className="text-muted-foreground tabular-nums">{num(b.count)}</span>
            <span className="col-span-2 h-1.5"><span className="block h-full rounded-r-sm bg-success" style={{ width: `${Math.max(0.5, (b.count / max) * 100)}%` }} /></span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export interface Column extends Bar {
  tick?: string // shown under the axis; leave out to thin the labels
  hint: string
}

/** Vertical bars over an ordered scale such as weeks or stars. */
export function Columns({ columns, label }: { columns: Column[]; label: string }) {
  const max = Math.max(1, ...columns.map((c) => c.count))
  const peak = columns.findIndex((c) => c.count === max)
  return (
    <div role="group" aria-label={label} className="flex min-h-36 flex-1 gap-0.5">
      {columns.map((c, i) => {
        const Tag = c.onClick ? 'button' : 'div'
        return (
          <Tooltip key={c.key}>
            <TooltipTrigger asChild>
              <Tag type={c.onClick ? 'button' : undefined} onClick={c.onClick} tabIndex={0} aria-label={c.hint}
                className="group flex min-w-0 flex-1 flex-col rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex w-full flex-1 flex-col items-center justify-end border-b">
                  {i === peak && c.count > 0 && <span className="mb-1 text-xs text-muted-foreground tabular-nums">{compact(c.count)}</span>}
                  <span className="w-full max-w-6 rounded-t-sm bg-success transition-opacity group-hover:opacity-75"
                    style={{ height: c.count ? `max(2px, ${(c.count / max) * 82}%)` : 0 }} />
                </span>
                <span className="mt-1.5 h-4 w-full text-center text-xs whitespace-nowrap text-muted-foreground tabular-nums">{c.tick}</span>
              </Tag>
            </TooltipTrigger>
            <TooltipContent>{c.hint}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

/** How much of a whole: one row per kind of contact. */
export function Meter({ label, count, total, onClick }: { label: string; count: number; total: number; onClick?: () => void }) {
  const share = total ? (count / total) * 100 : 0
  return (
    <button type="button" onClick={onClick} disabled={!onClick} title={`${plural(count, 'place')} of ${num(total)}`}
      className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)_2.75rem_4.5rem] items-center gap-3 rounded-md px-1.5 py-1.5 text-left text-sm outline-none enabled:hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring">
      <span>{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-success/20"><span className="block h-full rounded-full bg-success" style={{ width: `${share}%` }} /></span>
      <span className="text-right font-medium tabular-nums">{share > 0 && share < 1 ? '<1' : Math.round(share)}%</span>
      <span className="text-right text-muted-foreground tabular-nums">{num(count)}</span>
    </button>
  )
}
