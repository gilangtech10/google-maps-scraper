import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCheckIcon, ChevronRightIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { showError } from '@/hooks/queries'
import { api } from '@/lib/api'
import { compact, num, plural } from '@/lib/format'
import type { Region } from '@/lib/types'
import { cn } from '@/lib/utils'
import { tickOf, useSelection } from '@/store/selection'

const TITLES = ['Province', 'City or regency', 'District', 'Village']
const MAX_VILLAGES = 20_000

/** Four side-by-side lists. Tick any level to take everything beneath it. */
export function RegionBrowser() {
  const path = useSelection((s) => s.path)
  return (
    <section aria-label="Regions" className="grid min-w-0 flex-1 grid-cols-[1.2fr_1.1fr_1fr_1fr] divide-x">
      {TITLES.map((title, level) => {
        const parent = level === 0 ? '' : path[level - 1]
        return <Column key={`${level}-${parent}`} title={title} level={level} parent={parent} />
      })}
    </section>
  )
}

function Column({ title, level, parent }: { title: string; level: number; parent: string | undefined }) {
  const regions = useQuery({
    queryKey: ['regions', parent],
    queryFn: () => api.regions(parent!),
    enabled: parent !== undefined,
  })
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-xs font-medium text-muted-foreground">
        <span>{title}</span>
        {regions.data && <span className="tabular-nums">{num(regions.data.length)}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {parent === undefined ? (
          <p className="p-3 text-sm text-muted-foreground">Open a {TITLES[level - 1].toLowerCase()} to see what’s inside.</p>
        ) : regions.isError ? (
          <p className="p-3 text-sm text-destructive">{regions.error.message}</p>
        ) : regions.isPending ? (
          <div className="flex flex-col gap-2 p-2">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-6" />)}</div>
        ) : (
          <ul>{regions.data.map((r) => <Row key={r.code} region={r} />)}</ul>
        )}
      </div>
    </div>
  )
}

function Row({ region: r }: { region: Region }) {
  const client = useQueryClient()
  const tick = useSelection((s) => tickOf(r, s.counts))
  const open = useSelection((s) => s.path[r.level] === r.code)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLLIElement>(null)
  const isVillage = r.level === 3

  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [open])

  const toggle = async () => {
    const { add, removeUnder, codes } = useSelection.getState()
    if (tick === 'all') return removeUnder(r.code)
    if (codes.size + r.villages > MAX_VILLAGES) {
      toast.error(`${r.name} has ${plural(r.villages, 'village')}`, {
        description: `One job covers at most ${num(MAX_VILLAGES)} villages. Pick smaller regions and queue several jobs.`,
      })
      return
    }
    setBusy(true)
    try {
      add(isVillage ? [r.code] : await client.fetchQuery({
        queryKey: ['region-villages', r.code], queryFn: () => api.villages(r.code), staleTime: Infinity,
      }))
    } catch (e) {
      showError('Could not select this region')(e as Error)
    } finally {
      setBusy(false)
    }
  }
  const drill = () => {
    const parts = r.code.split('.')
    useSelection.getState().open(parts.map((_, i) => parts.slice(0, i + 1).join('.')))
  }
  const complete = r.villages > 0 && r.scanned === r.villages

  return (
    <li ref={ref} className={cn('flex items-center gap-2 rounded-md pl-2 hover:bg-accent/60', open && !isVillage && 'bg-accent')}>
      <Checkbox checked={tick === 'all' ? true : tick === 'some' ? 'indeterminate' : false} disabled={busy}
        onCheckedChange={() => void toggle()} aria-label={`Select ${r.name}`} />
      <button type="button" onClick={isVillage ? () => void toggle() : drill} aria-expanded={isVillage ? undefined : open}
        className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md pr-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate" title={r.name}>{r.name}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
          {r.scanned > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                {complete
                  ? <CheckCheckIcon className="size-3.5 text-success" aria-label="Fully scanned" />
                  : <span className="text-success">{Math.max(1, Math.floor((r.scanned / r.villages) * 100))}%</span>}
              </TooltipTrigger>
              <TooltipContent>
                {complete ? 'Fully scanned. Scanning again only refreshes data and adds new places.'
                  : `${num(r.scanned)} of ${plural(r.villages, 'village')} fully scanned`}
              </TooltipContent>
            </Tooltip>
          )}
          {r.places > 0 && <span className={cn(!isVillage && 'max-xl:hidden')} title={plural(r.places, 'place')}>{compact(r.places)}</span>}
          {!isVillage && <ChevronRightIcon className="size-3.5 max-xl:hidden" />}
        </span>
      </button>
    </li>
  )
}
