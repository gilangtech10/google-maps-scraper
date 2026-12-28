import { ArrowRightIcon, MapPinnedIcon, SparklesIcon } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link, useNavigate } from 'react-router'
import { Contours } from '@/components/contours'
import { PageHeader } from '@/components/page'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { useJobs, useOverview } from '@/hooks/queries'
import { useSwitchDemo } from '@/hooks/use-demo'
import { dec, num, plural, regionLabel, relative } from '@/lib/format'
import type { Overview, PlaceFilter } from '@/lib/types'
import { PlaceSidebar, usePicked } from '@/pages/places/place-sidebar'
import { useFilters } from '@/store/filters'
import { useLive } from '@/store/live'
import { Columns, Meter, Panel, RankedBars } from './charts'

const CoverageMap = lazy(() => import('./coverage-map'))

export function DashboardPage() {
  const overview = useOverview()
  const picked = usePicked()
  return (
    <>
      <PageHeader title="Dashboard">
        <Button asChild><Link to="/scan"><MapPinnedIcon data-icon="inline-start" />New scan</Link></Button>
      </PageHeader>
      {overview.isError ? <p className="p-5 text-sm text-destructive">{overview.error.message}</p>
        : !overview.data ? <Loading />
        : overview.data.places === 0 ? <FirstRun />
        : <div className="relative flex min-h-0 flex-1"><Content o={overview.data} picked={picked} /><PlaceSidebar picked={picked} /></div>}
    </>
  )
}

const Loading = () => (
  <div className="grid flex-1 grid-cols-[1.7fr_1fr] gap-5 p-5" aria-busy="true"><Skeleton /><Skeleton /><Skeleton className="col-span-2 h-48" /></div>
)

function FirstRun() {
  const demo = useSwitchDemo()
  return (
    <div className="relative flex flex-1 items-center justify-center overflow-hidden">
      <Contours seed={7} page />
      <Empty className="relative max-w-md flex-none bg-background p-10">
        <EmptyHeader>
          <EmptyMedia variant="icon"><MapPinnedIcon /></EmptyMedia>
          <EmptyTitle>No places yet</EmptyTitle>
          <EmptyDescription>Pick a village or a whole city and scan it. Or look around first with invented data; nothing gets mixed up.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button asChild><Link to="/scan">Start a scan</Link></Button>
          <Button variant="outline" disabled={demo.isPending} onClick={() => demo.mutate(true)}>
            {demo.isPending ? <Spinner data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}Try the demo
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  )
}

const week = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

function Content({ o, picked }: { o: Overview; picked: ReturnType<typeof usePicked> }) {
  const navigate = useNavigate()
  const show = (filter: Partial<PlaceFilter>) => () => {
    useFilters.getState().replace(filter)
    void navigate('/places')
  }
  const added = o.weeks.reduce((n, w) => n + w.count, 0)
  const share = (o.scanned / o.villages) * 100
  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="grid border-b lg:grid-cols-[minmax(0,1.7fr)_minmax(21rem,1fr)]">
        <div className="relative flex h-[30rem] border-r">
          <Suspense fallback={null}><CoverageMap selected={picked.selected} onPick={picked.pick} /></Suspense>
          <div className="halo pointer-events-none absolute top-4 left-5">
            <div className="text-5xl font-semibold tracking-tight">{num(o.places)}</div>
            <p className="mt-1 text-sm text-muted-foreground">places in {plural(o.cities_total, 'city', 'cities')}</p>
          </div>
        </div>
        <div className="flex flex-col divide-y">
          <Panel title="Ways to reach them" note={`Out of ${plural(o.open, 'open place')}`} className="flex-1">
            <div className="-mx-1.5 flex flex-col">
              <Meter label="Phone" count={o.phone} total={o.open} onClick={show({ has_phone: true })} />
              <Meter label="Website" count={o.website} total={o.open} onClick={show({ website: 'yes' })} />
              <Meter label="Email" count={o.email} total={o.open} onClick={show({ has_email: true })} />
              <Meter label="Social media" count={o.social} total={o.open} />
            </div>
          </Panel>
          <button type="button" onClick={show({ has_phone: true, website: 'no', min_rating: 4, min_reviews: 20 })}
            className="group flex items-center gap-4 p-5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <span className="min-w-0 flex-1">
              <span className="block text-2xl font-semibold tracking-tight">{num(o.leads)}</span>
              <span className="block text-sm">popular places without a website</span>
              <span className="block text-xs text-muted-foreground">With a phone number, 4 stars or more and 20+ reviews</span>
            </span>
            <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </button>
          <div className="flex flex-col gap-2 p-5">
            <div className="flex items-baseline justify-between text-sm">
              <span>Villages fully scanned</span>
              <span className="text-muted-foreground tabular-nums">{num(o.scanned)} of {num(o.villages)}</span>
            </div>
            <span className="h-1.5 overflow-hidden rounded-full bg-success/20">
              <span className="block h-full rounded-full bg-success" style={{ width: `max(${o.scanned ? 3 : 0}px, ${share}%)` }} />
            </span>
          </div>
        </div>
      </div>

      <div className="grid divide-x border-b lg:grid-cols-2">
        <Panel title="Places added per week" note={`${num(added)} in the last ${o.weeks.length} weeks`}>
          <Columns label="Places added per week" columns={o.weeks.map((w, i) => {
            const day = week.format(new Date(w.start))
            return { key: w.start, label: day, count: w.count, tick: i % 3 === 0 ? day : undefined, hint: `Week of ${day}: ${plural(w.count, 'place')}` }
          })} />
        </Panel>
        <Panel title="Ratings" note="Open places by star rating, in half-star steps">
          <Columns label="Places by star rating" columns={o.ratings.map((r) => ({
            key: String(r.from), label: dec(r.from), count: r.count, tick: dec(r.from), onClick: show({ min_rating: r.from }),
            hint: r.from === 5 ? `5,0 stars: ${plural(r.count, 'place')}` : `${dec(r.from)} to ${dec(r.from + 0.4)} stars: ${plural(r.count, 'place')}`,
          }))} />
        </Panel>
      </div>

      <div className="grid divide-x lg:grid-cols-3">
        <Panel title="Top categories">
          <RankedBars action="Show" bars={o.categories.map((c) => ({ key: c.name, label: c.name, count: c.count, onClick: show({ category: c.name }) }))} />
        </Panel>
        <Panel title="Top cities">
          <RankedBars action="Show places in" bars={o.cities.map((c) => ({
            key: c.province + c.city, label: regionLabel(c.city), count: c.count, onClick: show({ province: c.province, city: c.city }),
          }))} />
        </Panel>
        <RecentJobs />
      </div>
    </div>
  )
}

function RecentJobs() {
  const jobs = useJobs()
  const running = useLive((s) => s.runner.job_id)
  return (
    <Panel title="Recent jobs">
      {jobs.data?.length === 0 && <p className="text-sm text-muted-foreground">Jobs you start show up here.</p>}
      <ul className="-mx-1.5 flex flex-col">
        {jobs.data?.slice(0, 6).map((j) => (
          <li key={j.id}>
            <Link to={j.id === running ? '/live' : '/jobs'}
              className="flex items-center gap-3 rounded-md px-1.5 py-2 text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring">
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={j.name}>{j.name}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">{relative(j.updated_at)}, {num(j.new)} new</span>
              </span>
              <StatusBadge status={j.id === running ? 'running' : j.status} />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
