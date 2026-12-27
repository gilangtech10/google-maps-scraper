import { memo } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { num, plural } from '@/lib/format'
import type { AreaStatus, JobArea } from '@/lib/types'
import { cn } from '@/lib/utils'

const COMPACT_FROM = 80

const LOOK: Record<AreaStatus, { label: string; tile: string; swatch: string }> = {
  pending: { label: 'Waiting', tile: 'border-border bg-transparent text-muted-foreground', swatch: 'border border-input' },
  running: { label: 'Scanning', tile: 'border-primary bg-primary/15', swatch: 'bg-primary' },
  saturated: { label: 'Done', tile: 'border-success/40 bg-success/15', swatch: 'bg-success' },
  completed: { label: 'Done', tile: 'border-success/40 bg-success/15', swatch: 'bg-success' },
}

export function VillageGrid({ areas }: { areas: JobArea[] | undefined }) {
  const compactView = (areas?.length ?? 0) > COMPACT_FROM
  return (
    <section aria-label="Villages" className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-4 border-b px-5 text-sm">
        <h3 className="font-medium">Villages</h3>
        <div className="ml-auto flex gap-4 text-xs text-muted-foreground">
          {(['pending', 'running', 'completed'] as const).map((s) => (
            <span key={s} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-xs', LOOK[s].swatch)} />{LOOK[s].label}</span>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {!areas ? <Skeleton className="h-32" /> : (
          <ul className={cn('grid', compactView
            ? 'grid-cols-[repeat(auto-fill,minmax(1.1rem,1fr))] gap-1' : 'grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2')}>
            {areas.map((a) => <Tile key={a.code} area={a} small={compactView} />)}
          </ul>
        )}
      </div>
    </section>
  )
}

const Tile = memo(function Tile({ area: a, small }: { area: JobArea; small: boolean }) {
  const look = LOOK[a.status]
  const summary = `${a.name}, ${a.district}: ${look.label.toLowerCase()}, ${plural(a.found, 'place')}, ${plural(a.queries, 'query', 'queries')}`
  if (small) {
    return (
      <li title={summary} aria-label={summary}
        className={cn('aspect-square rounded-xs border transition-colors duration-500', look.tile, a.status === 'running' && 'animate-pulse')} />
    )
  }
  return (
    <li title={summary} className={cn('flex flex-col gap-1 rounded-md border p-2.5 transition-colors duration-500', look.tile)}>
      <span className="truncate text-sm font-medium">{a.name}</span>
      <span className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{a.found ? plural(a.found, 'place') : a.district}</span>
        {a.queries > 0 && <span title="Queries">{num(a.queries)} q</span>}
      </span>
    </li>
  )
})
