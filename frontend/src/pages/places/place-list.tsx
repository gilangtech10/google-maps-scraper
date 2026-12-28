import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { StarIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { PlaceDots } from '@/components/map/place-dots'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { BANDS, type DotStyle } from '@/lib/dots'
import { dec, num, plural } from '@/lib/format'
import type { Bounds } from '@/lib/geo'
import { FAMILIES } from '@/lib/kinds'
import { STAGES } from '@/lib/leads'
import { useResolvedTheme } from '@/lib/theme'
import type { PlaceCard } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useFilters } from '@/store/filters'

const MOST = 100

/** The places in view, or in the chosen area. Pointing at one rings its dot, and the other way round. */
export function PlaceList({ dots, by, box, hovered }: { dots: PlaceDots; by: DotStyle['by']; box: Bounds | undefined; hovered: string | null }) {
  const theme = useResolvedTheme()
  const selected = useFilters((s) => s.selected)
  const [view, setView] = useState(() => dots.top(MOST, box))
  useEffect(() => {
    const look = () => setView(dots.top(MOST, box))
    look()
    return dots.onChange(look)
  }, [dots, box])
  useEffect(() => () => dots.highlight(null), [dots])
  const keys = view?.places.map((p) => p.key) ?? []
  const cards = useQuery({
    queryKey: ['places', 'cards', keys], queryFn: ({ signal }) => api.cards(keys, signal), enabled: keys.length > 0, placeholderData: keepPreviousData,
  })
  const known = new Map(cards.data?.map((c) => [c.key, c]))
  const colours = by === 'kind' ? FAMILIES : BANDS
  return (
    <aside aria-label="Places on the map" className="flex w-72 shrink-0 flex-col border-r bg-card">
      <header className="flex flex-col gap-0.5 border-b px-4 py-2.5">
        <h2 className="text-sm font-medium tabular-nums" aria-live="polite">{view ? `${plural(view.total, 'place')} ${box ? 'in this area' : 'in view'}` : 'Loading places…'}</h2>
        {view && view.total > MOST && <p className="text-xs text-muted-foreground">{by === 'score' ? `The ${num(MOST)} best leads` : `The ${num(MOST)} with the most reviews`}</p>}
      </header>
      {view?.total === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing here. Move the map, or zoom out.</p>}
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5" onPointerLeave={() => dots.highlight(null)}>
        {view?.places.map((p) => {
          const card = known.get(p.key)
          return (
            <li key={p.key}>
              <button type="button" aria-pressed={selected === p.key} onClick={() => useFilters.getState().select(selected === p.key ? null : p.key)}
                onPointerEnter={() => dots.highlight(p.at)} onFocus={() => dots.highlight(p.at)} onBlur={() => dots.highlight(null)}
                className={cn('flex w-full gap-2.5 rounded-md px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent', hovered === p.key && 'bg-accent')}>
                <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: colours[p.group]?.[theme] }} />
                {card ? <Row card={card} by={by} /> : <span className="flex flex-1 flex-col gap-1.5 py-0.5"><Skeleton className="h-3.5 w-3/4" /><Skeleton className="h-3 w-1/2" /></span>}
              </button>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

const Row = ({ card: c, by }: { card: PlaceCard; by: DotStyle['by'] }) => (
  <>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm">{c.name}</span>
      <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
        {c.rating !== null && <><StarIcon className="size-3 shrink-0 fill-warning stroke-warning" />{dec(c.rating)}{c.reviews !== null && ` (${num(c.reviews)})`}</>}
        <span className={cn('truncate', c.rating !== null && 'ml-1')}>{c.category}</span>
      </span>
      {(!c.website || c.lead_stage) && (
        <span className="mt-1 flex gap-1">
          {!c.website && <Badge variant="outline">No website</Badge>}
          {c.lead_stage && <Badge variant="secondary">{STAGES[c.lead_stage]} lead</Badge>}
        </span>
      )}
    </span>
    {by === 'score' && <span className="text-lg font-semibold tracking-tight tabular-nums" title="Lead score">{c.lead_score}</span>}
  </>
)
