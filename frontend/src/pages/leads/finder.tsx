import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { PlusIcon, SearchXIcon, StarIcon } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useChangeLeads, useLeads } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dec, num, plural, regionLabel } from '@/lib/format'
import type { PlaceDetail, PlaceFilter } from '@/lib/types'
import { cn } from '@/lib/utils'
import { CategoryFilter, RegionFilter } from '@/pages/places/filter-bar'
import { useFinder } from '@/store/leads'

const PAGE = 50
const MOST = 500 // the server takes this many at once
const COLUMNS = ['name', 'category', 'district', 'city', 'phone', 'whatsapp', 'email', 'website', 'instagram', 'facebook', 'tiktok',
  'unclaimed', 'rating', 'reviews', 'lead_score']
type Row = Pick<PlaceDetail, 'key' | 'name' | 'category' | 'phone' | 'whatsapp' | 'email' | 'website' | 'instagram' | 'facebook'
  | 'tiktok' | 'unclaimed' | 'rating' | 'reviews' | 'lead_score'> & { district: string | null; city: string | null }

const NEEDS: Record<string, { label: string; patch: Partial<PlaceFilter> }> = {
  website: { label: 'No website', patch: { website: 'no', unclaimed: undefined } },
  unclaimed: { label: 'Unclaimed on Google', patch: { website: undefined, unclaimed: true } },
  any: { label: 'Everyone', patch: { website: undefined, unclaimed: undefined } },
}

/** Places worth contacting that are not in the pipeline yet, the most promising first. */
export function Finder() {
  const { filter, patch, selected, select } = useFinder()
  const change = useChangeLeads()
  const leads = useLeads()
  const need = filter.unclaimed ? 'unclaimed' : filter.website === 'no' ? 'website' : 'any'
  const query = useInfiniteQuery({
    queryKey: ['places', 'finder', filter],
    queryFn: ({ pageParam, signal }) =>
      api.places({ filter, columns: COLUMNS, order: 'lead_score', desc: true, offset: pageParam, limit: PAGE }, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length * PAGE : undefined),
    placeholderData: keepPreviousData,
  })
  const count = useQuery({
    queryKey: ['place-count', filter],
    queryFn: ({ signal }) => api.countPlaces(filter, signal),
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => {
    // a place that was just added leaves at once; the slower search catches up later
    const added = new Set(leads.data?.map((l) => l.key))
    return ((query.data?.pages.flatMap((p) => p.rows) ?? []) as unknown as Row[]).filter((r) => !added.has(r.key))
  }, [query.data, leads.data])
  const narrowed = !!(filter.province || filter.city || filter.district || filter.village || filter.category || need !== 'any')

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-2.5">
        <ToggleGroup type="single" variant="outline" size="sm" value={need} aria-label="What they are missing"
          onValueChange={(v) => v && patch(NEEDS[v].patch)}>
          {Object.entries(NEEDS).map(([k, n]) => <ToggleGroupItem key={k} value={k}>{n.label}</ToggleGroupItem>)}
        </ToggleGroup>
        <RegionFilter f={filter} patch={patch} />
        <CategoryFilter f={filter} patch={patch} />
        <span className="ml-auto text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {count.data && plural(count.data.count, 'reachable place')}
        </span>
        <Button size="sm" variant="outline" disabled={!rows.length || change.isPending || query.isPlaceholderData}
          onClick={() => change.mutate({ add: rows.slice(0, MOST).map((r) => r.key) })}>
          <PlusIcon data-icon="inline-start" />Add these {num(Math.min(rows.length, MOST))}
        </Button>
      </div>
      {query.isError ? <p className="p-5 text-sm text-destructive">{query.error.message}</p>
        : query.isPending ? <div className="flex flex-col gap-3 p-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
        : rows.length === 0 ? (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
              <EmptyTitle>No leads to find here</EmptyTitle>
              <EmptyDescription>Only open places with a phone, WhatsApp or email that aren’t in your pipeline are listed.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {narrowed ? <Button variant="outline" onClick={() => patch({ ...NEEDS.any.patch, province: undefined, category: undefined })}>Clear filters</Button>
                : <Button asChild><Link to="/scan">New scan</Link></Button>}
            </EmptyContent>
          </Empty>
        ) : (
          <div className={cn('min-h-0 flex-1 overflow-y-auto', query.isPlaceholderData && 'opacity-60 transition-opacity delay-150')}>
            <p className="px-5 pt-3 pb-1 text-xs text-muted-foreground">
              The score out of 100 adds up what is missing (website 40, claimed listing 15, social media 5), a phone or WhatsApp number (15)
              and popularity (up to 25).
            </p>
            <ul className="divide-y">
              {rows.map((r) => (
                <li key={r.key} className={cn('flex items-center gap-4 px-5 hover:bg-accent/40', r.key === selected && 'bg-accent hover:bg-accent')}>
                  <button type="button" aria-expanded={r.key === selected} onClick={() => select(r.key === selected ? null : r.key)}
                    className="flex min-w-0 flex-1 items-center gap-4 rounded-md py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="w-9 shrink-0 text-right text-xl font-semibold tracking-tight tabular-nums" title="Lead score">{r.lead_score}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[r.category, r.district, r.city && regionLabel(r.city)].filter(Boolean).join(', ')}
                      </span>
                    </span>
                    {!selected && <span className="hidden shrink-0 gap-1 xl:flex">{missing(r).map((m) => <Badge key={m} variant="secondary">{m}</Badge>)}</span>}
                    <span className="w-28 shrink-0 text-sm tabular-nums">
                      {r.rating !== null && (
                        <span className="flex items-center gap-1">
                          <StarIcon className="size-3.5 fill-warning stroke-warning" />{dec(r.rating)}
                          <span className="text-muted-foreground">({num(r.reviews ?? 0)})</span>
                        </span>
                      )}
                    </span>
                    <span className="hidden w-36 shrink-0 truncate text-sm tabular-nums lg:block">{r.phone ?? r.email ?? 'WhatsApp'}</span>
                  </button>
                  <Button size="sm" variant="outline" aria-label={`Add ${r.name} to leads`} disabled={change.isPending || query.isPlaceholderData}
                    onClick={() => change.mutate({ add: [r.key] })}><PlusIcon data-icon="inline-start" />Add</Button>
                </li>
              ))}
            </ul>
            {query.hasNextPage && (
              <div className="flex justify-center border-t p-4">
                <Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Show more</Button>
              </div>
            )}
          </div>
        )}
    </div>
  )
}

const missing = (r: Row) =>
  [!r.website && 'No website', r.unclaimed && 'Unclaimed', !r.instagram && !r.facebook && !r.tiktok && 'No social media']
    .filter((m): m is string => !!m)
