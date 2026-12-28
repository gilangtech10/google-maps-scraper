import { useQuery } from '@tanstack/react-query'
import { ActivityIcon, PlayIcon, SquareIcon, TableIcon } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Contours } from '@/components/contours'
import { PageHeader } from '@/components/page'
import { MODE_LABEL, StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { showError, useJobs } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dec, duration, num } from '@/lib/format'
import type { Job, JobArea } from '@/lib/types'
import { PlaceSidebar, usePicked } from '@/pages/places/place-sidebar'
import { useFilters } from '@/store/filters'
import { useLive } from '@/store/live'
import { LogView } from './log-view'
import { VillageGrid, VillageLegend } from './village-grid'
import { YieldChart } from './yield-chart'

const LiveMap = lazy(() => import('./live-map'))

export function LivePage() {
  const jobId = useLive((s) => s.jobId)
  const jobs = useJobs()
  const job = jobs.data?.find((j) => j.id === jobId)
  if (jobId === null || (jobs.isSuccess && !job)) return <Idle />
  return job ? <Run key={job.id} job={job} /> : null
}

function Idle() {
  return (
    <>
      <PageHeader title="Live" />
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <Contours seed={11} page />
        <Empty className="relative max-w-md flex-none bg-background p-10">
          <EmptyHeader>
            <EmptyMedia variant="icon"><ActivityIcon /></EmptyMedia>
            <EmptyTitle>Nothing is running</EmptyTitle>
            <EmptyDescription>Start a scan and watch each village fill in here as places are found.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Button asChild><Link to="/scan">New scan</Link></Button>
            <Button asChild variant="outline"><Link to="/jobs">Resume a job</Link></Button>
          </EmptyContent>
        </Empty>
      </div>
    </>
  )
}

function Run({ job }: { job: Job }) {
  const navigate = useNavigate()
  const picked = usePicked()
  const { progress: p, outcome, runner } = useLive()
  const [stopping, setStopping] = useState(false)
  const running = runner.job_id === job.id
  const status = running ? 'running' : (outcome ?? job.status)
  const isSearch = job.mode === 'full_scan' || job.mode === 'keyword'
  const areas = useQuery({ queryKey: ['job-areas', job.id], queryFn: () => api.jobAreas(job.id), enabled: isSearch })

  const done = isSearch ? (p?.areas_done ?? job.villages_done) : (p?.items_done ?? 0)
  const total = isSearch ? (p?.areas_total ?? job.villages_total) : (p?.items_total ?? 0)
  const fraction = status === 'completed' ? 1 : isSearch ? scanFraction(areas.data, done, total) : total ? done / total : 0

  const stats: [string, string][] = isSearch
    ? [['Results', num(p?.found ?? job.found)], ['New places', num(p?.new ?? job.new)],
       ['Requests per second', dec(p?.rate ?? 0)], ['Elapsed', duration(p?.elapsed ?? 0)]]
    : [['Processed', num(done)], [job.mode === 'emails' ? 'Contacts found' : 'Details fetched', num(p?.items_ok ?? 0)],
       ['Remaining', num(Math.max(0, total - done))], ['Elapsed', duration(p?.elapsed ?? 0)]]

  const stop = () => {
    setStopping(true)
    api.stopJob().catch(showError('Could not stop the job')).finally(() => setStopping(false))
  }

  return (
    <>
      <PageHeader title="Live">
        {!running && isSearch && (
          <Button variant="outline" onClick={() => { useFilters.getState().replace({ job_id: job.id }); void navigate('/places') }}>
            <TableIcon data-icon="inline-start" />View places
          </Button>
        )}
        {running ? (
          <Button variant="outline" onClick={stop} disabled={stopping || runner.stopping}>
            <SquareIcon data-icon="inline-start" />{runner.stopping ? 'Stopping…' : 'Stop'}
          </Button>
        ) : (status === 'paused' || status === 'failed') && (
          <Button onClick={() => void api.resumeJob(job.id).catch(showError('Could not resume the job'))}>
            <PlayIcon data-icon="inline-start" />Resume
          </Button>
        )}
      </PageHeader>

      <section aria-label="Progress" className="relative shrink-0 overflow-hidden border-b bg-card px-5 pt-5 pb-4">
        <Contours seed={job.id} progress={fraction} />
        <div className="halo relative flex flex-col gap-5">
          <div className="flex min-w-0 items-center gap-3">
            <StatusBadge status={status} stopping={runner.stopping} />
            <h2 className="truncate text-lg font-semibold tracking-tight" title={job.name}>{job.name}</h2>
            <span className="shrink-0 text-sm text-muted-foreground">{job.depth ? `${job.depth} depth` : MODE_LABEL[job.mode]}</span>
          </div>
          <dl className="grid grid-cols-4 gap-4">
            {stats.map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-3xl font-semibold tracking-tight tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex items-center justify-between text-sm" role="progressbar" aria-label="Job progress"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
            <span className="truncate text-muted-foreground">
              {running && isSearch && p?.current ? <>Scanning <span className="text-foreground">{p.current}</span></> : null}
              {running && !isSearch && (job.mode === 'emails' ? 'Visiting websites' : 'Fetching details')}
              {status === 'paused' && 'Paused. Everything so far is saved.'}
              {status === 'completed' && 'All done.'}
              {status === 'failed' && 'Something went wrong. The log has the details.'}
            </span>
            <span className="shrink-0 font-medium tabular-nums">
              {num(done)} of {num(total)} {isSearch ? 'villages' : 'places'}
            </span>
          </div>
        </div>
      </section>

      {isSearch ? (
        <div className="relative flex min-h-0 flex-1">
          <Tabs defaultValue="map" className="flex min-w-0 flex-1 flex-col gap-0">
            <div className="flex h-11 shrink-0 items-center border-b px-4">
              <TabsList variant="line"><TabsTrigger value="map">Map</TabsTrigger><TabsTrigger value="villages">Villages</TabsTrigger></TabsList>
              <VillageLegend />
            </div>
            <TabsContent value="map" className="flex min-h-0 flex-1">
              <Suspense fallback={null}><LiveMap jobId={job.id} areas={areas.data} selected={picked.selected} onPick={picked.pick} /></Suspense>
            </TabsContent>
            <TabsContent value="villages" className="min-h-0 flex-1"><VillageGrid areas={areas.data} /></TabsContent>
          </Tabs>
          <Tabs defaultValue="queries" className="flex w-[25rem] shrink-0 flex-col gap-0 border-l">
            <div className="flex h-11 shrink-0 items-center border-b px-4">
              <TabsList variant="line"><TabsTrigger value="queries">Queries</TabsTrigger><TabsTrigger value="log">Log</TabsTrigger></TabsList>
            </div>
            <TabsContent value="queries" className="min-h-0 flex-1"><YieldChart running={running} /></TabsContent>
            <TabsContent value="log" className="min-h-0 flex-1"><LogView /></TabsContent>
          </Tabs>
          <PlaceSidebar picked={picked} className="w-[25rem]" />
        </div>
      ) : (
        <div className="min-h-0 flex-1"><LogView /></div>
      )}
    </>
  )
}

/** Villages in progress count for half, so the map moves even while a single village is being scanned. */
function scanFraction(areas: JobArea[] | undefined, done: number, total: number) {
  if (!total) return 0
  const active = areas?.filter((a) => a.status === 'running').length ?? 0
  return Math.min(0.99, (done + active * 0.5) / total)
}
