import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon, SearchXIcon, StarIcon, TableIcon } from 'lucide-react'
import { Fragment, useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useOverview } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dec, num } from '@/lib/format'
import { sortRows } from '@/lib/market'
import type { MarketRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { CategoryFilter } from '@/pages/places/filter-bar'
import { EMPTY, useFilters } from '@/store/filters'
import { type MarketSort, useMarket } from '@/store/market'
import { RegionPicker } from './region-picker'

const VILLAGE = 13 // length of a village code
const percent = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`)

export function MarketPage() {
  const { view, category: chosen, parent, openings, sort, desc, set } = useMarket()
  const navigate = useNavigate()
  const overview = useOverview()
  const where = view === 'where'
  const category = chosen ?? overview.data?.categories[0]?.name ?? null
  const market = useQuery({
    queryKey: ['market', view, where ? category : null, parent],
    queryFn: ({ signal }) => (where ? api.marketAreas(category!, parent, signal) : api.marketCategories(parent, signal)),
    enabled: !where || category !== null,
    placeholderData: keepPreviousData,
  })
  const rows = useMemo(() => sortRows(market.data?.rows ?? [], sort, desc, openings), [market.data, sort, desc, openings])
  const path = market.data?.scope.path ?? []
  const place = path.at(-1)?.name ?? 'Indonesia'
  const noData = overview.data?.places === 0

  const showPlaces = (r: MarketRow) => {
    useFilters.getState().replace({ ...(r.filter ?? market.data?.scope.filter), category: where ? category! : r.key })
    void navigate('/places')
  }
  const open = (r: MarketRow) => {
    if (!where) set({ view: 'where', category: r.key })
    else if (r.key.length < VILLAGE) set({ parent: r.key })
    else set({ view: 'what', parent: r.key })
  }

  return (
    <>
      <PageHeader title="Market">
        <ToggleGroup type="single" variant="outline" value={view} aria-label="Question" onValueChange={(v) => v && set({ view: v as typeof view })}>
          <ToggleGroupItem value="where">Where to open</ToggleGroupItem>
          <ToggleGroupItem value="what">What to open</ToggleGroupItem>
        </ToggleGroup>
      </PageHeader>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-5 py-2.5">
        {where && <CategoryFilter f={{ ...EMPTY, category: category ?? undefined }} patch={(p) => set({ category: p.category ?? null })} />}
        <RegionPicker onPick={(code) => set({ parent: code })} />
        <nav aria-label="Region" className="flex min-w-0 items-center gap-1 text-sm">
          {[{ code: '', name: 'Indonesia' }, ...path].map((p, i, all) => (
            <Fragment key={p.code}>
              {i > 0 && <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />}
              {i === all.length - 1 ? <span className="truncate font-medium" aria-current="page">{p.name}</span>
                : <Button size="xs" variant="ghost" onClick={() => set({ parent: p.code })}>{p.name}</Button>}
            </Fragment>
          ))}
        </nav>
        <label className="ml-auto flex items-center gap-2 text-sm"><Switch checked={openings} onCheckedChange={(v) => set({ openings: v })} />Openings only</label>
      </div>

      {market.isError ? <p className="p-5 text-sm text-destructive">{market.error.message}</p>
        : noData ? <Nothing title="No places yet" text="Scan a city first. The more of it is scanned, the better the comparison." />
        : !market.data ? <div className="flex flex-col gap-3 p-5">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>
        : (
          <div className={cn('min-h-0 flex-1 overflow-y-auto', market.isPlaceholderData && 'opacity-60 transition-opacity delay-150')}>
            <p className="max-w-3xl px-5 py-3 text-sm text-muted-foreground">
              {where ? <>“Usual” is how many there would be if {category} were as common there as in {place} overall.</>
                : parent ? <>“Usual” is how many there would be if {place} were like the rest of your data.</>
                : <>Every category in your data. Pick a region to see what it is missing.</>}
              {(where || parent) && <> An <strong className="font-medium text-foreground">opening</strong> has clearly fewer than usual, and the ones there get at least as many reviews as usual.</>}
              {!where && parent && market.data.scope.scanned !== null && market.data.scope.scanned < 0.5
                && <> Only {percent(market.data.scope.scanned)} of the villages here are scanned, which is too little to point out openings.</>}
            </p>
            {rows.length === 0 ? (
              <Nothing title={openings && market.data.rows.length ? 'No openings here' : 'Nothing to compare'}
                text={openings && market.data.rows.length ? 'Nothing is both rarer than usual and popular. Regions count only once half of their villages are fully scanned.' : `There are no such places in ${place} yet.`}
                clear={openings ? () => set({ openings: false }) : undefined} />
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-card text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
                  <tr>
                    <Head k="name" left>{where ? 'Area' : 'Category'}</Head>
                    <Head k="places">Places</Head>
                    {(where || parent) && <Head k="usual">Usual</Head>}
                    <Head k="reviews_each" title="Average number of reviews per place">Reviews each</Head>
                    <Head k="rating">Rating</Head>
                    <Head k="weak" title="Rated below 4 stars">Below 4 stars</Head>
                    <Head k="no_website">No website</Head>
                    {where && <th scope="col" className="h-10 px-3 text-right font-medium">Scanned</th>}
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {rows.map((r) => (
                    <tr key={r.key} className="border-b border-border/60 hover:bg-accent/40">
                      <td className="max-w-80 py-1.5 pr-3 pl-5">
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => open(r)} title={where ? (r.key.length < VILLAGE ? `Look inside ${r.name}` : `What is missing in ${r.name}`) : `Where to open: ${r.name}`}
                            className="truncate rounded-sm text-left font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{r.name}</button>
                          {r.opening && <Badge>Opening</Badge>}
                        </div>
                      </td>
                      <td className="px-3 text-right font-medium">{num(r.places)}</td>
                      {(where || parent) && <td className="px-3 text-right text-muted-foreground">{r.usual === null ? '–' : r.usual < 10 ? dec(r.usual) : num(r.usual)}</td>}
                      <td className="px-3 text-right">{r.reviews_each === null ? '–' : num(r.reviews_each)}</td>
                      <td className="px-3">
                        <span className="flex items-center justify-end gap-1">{r.rating === null ? '–' : <><StarIcon className="size-3 fill-warning stroke-warning" />{dec(r.rating)}</>}</span>
                      </td>
                      <td className="px-3 text-right">{percent(r.weak)}</td>
                      <td className="px-3 text-right">{percent(r.no_website)}</td>
                      {where && <td className="px-3 text-right text-muted-foreground">{percent(r.scanned ?? null)}</td>}
                      <td className="w-px pr-5 pl-2">
                        <Button size="icon-sm" variant="ghost" disabled={!r.places} aria-label={`Show these places: ${r.name}`} title="Show these places" onClick={() => showPlaces(r)}><TableIcon /></Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
    </>
  )
}

function Head({ k, left, title, children }: { k: MarketSort; left?: boolean; title?: string; children: string }) {
  const { sort, desc, sortBy } = useMarket()
  const Icon = desc ? ArrowDownIcon : ArrowUpIcon
  return (
    <th scope="col" title={title} aria-sort={sort === k ? (desc ? 'descending' : 'ascending') : 'none'} className={cn('h-10 px-3 font-medium', left ? 'pl-5 text-left' : 'text-right')}>
      <button type="button" onClick={() => sortBy(k)}
        className={cn('inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', sort === k && 'text-foreground')}>
        {children}{sort === k && <Icon className="size-3.5" />}
      </button>
    </th>
  )
}

const Nothing = ({ title, text, clear }: { title: string; text: string; clear?: () => void }) => (
  <Empty className="flex-1 py-16">
    <EmptyHeader>
      <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyDescription>{text}</EmptyDescription>
    </EmptyHeader>
    <EmptyContent>
      {clear ? <Button variant="outline" onClick={clear}>Show everything</Button> : <Button asChild variant="outline"><Link to="/scan">New scan</Link></Button>}
    </EmptyContent>
  </Empty>
)
