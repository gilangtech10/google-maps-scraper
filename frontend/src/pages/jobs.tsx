import { useMutation, useQueryClient } from '@tanstack/react-query'
import { HistoryIcon, MoreHorizontalIcon, PlayIcon, SquareIcon, TableIcon, Trash2Icon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Confirm } from '@/components/confirm'
import { PageHeader } from '@/components/page'
import { MODE_LABEL, StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { showError, useJobs } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dateTime, num, plural, relative } from '@/lib/format'
import type { Job } from '@/lib/types'
import { useFilters } from '@/store/filters'
import { useLive } from '@/store/live'

const FILTERS = {
  all: { label: 'All', test: () => true },
  open: { label: 'Unfinished', test: (j: Job) => j.status !== 'completed' },
  scans: { label: 'Scans', test: (j: Job) => j.mode === 'full_scan' || j.mode === 'keyword' },
}

export function JobsPage() {
  const jobs = useJobs()
  const [show, setShow] = useState<keyof typeof FILTERS>('all')
  const [deleting, setDeleting] = useState<Job | null>(null)
  const client = useQueryClient()
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteJob(id),
    onSuccess: () => {
      for (const key of ['jobs', 'regions', 'region-shapes', 'overview', 'facets', 'storage']) void client.invalidateQueries({ queryKey: [key] })
    },
    onError: showError('The job could not be deleted'),
  })
  const visible = jobs.data?.filter(FILTERS[show].test)

  return (
    <>
      <PageHeader title="Jobs">
        <ToggleGroup type="single" variant="outline" size="sm" value={show} aria-label="Show" onValueChange={(v) => v && setShow(v as typeof show)}>
          {Object.entries(FILTERS).map(([k, f]) => <ToggleGroupItem key={k} value={k}>{f.label}</ToggleGroupItem>)}
        </ToggleGroup>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {jobs.isError ? <p className="p-5 text-sm text-destructive">{jobs.error.message}</p>
          : !visible ? <div className="flex flex-col gap-3 p-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
          : visible.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon"><HistoryIcon /></EmptyMedia>
                <EmptyTitle>{jobs.data?.length ? 'No jobs here' : 'No jobs yet'}</EmptyTitle>
                <EmptyDescription>Every scan is kept here, so you can stop one and pick it up later.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button asChild><Link to="/scan">New scan</Link></Button></EmptyContent>
            </Empty>
          ) : <ul className="divide-y">{visible.map((j) => <JobRow key={j.id} job={j} onDelete={() => setDeleting(j)} />)}</ul>}
      </div>
      <Confirm open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} destructive title="Delete this job?" action="Delete job"
        description={<>“{deleting?.name}” disappears from the history, along with the record of which search found which place. The places themselves stay in your database.</>}
        onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </>
  )
}

function JobRow({ job: j, onDelete }: { job: Job; onDelete: () => void }) {
  const navigate = useNavigate()
  const runner = useLive((s) => s.runner)
  const running = runner.job_id === j.id
  const queued = runner.queue.includes(j.id)
  const isSearch = j.mode === 'full_scan' || j.mode === 'keyword'
  const canResume = !running && !queued && j.status !== 'completed'
  const resume = useMutation({
    mutationFn: () => api.resumeJob(j.id),
    onSuccess: (r) => r.outcome === 'running' && navigate('/live'),
    onError: showError('Could not resume the job'),
  })
  const viewPlaces = () => { useFilters.getState().replace({ job_id: j.id }); void navigate('/places') }
  const share = j.villages_total ? j.villages_done / j.villages_total : 0

  return (
    <li className="group flex items-center gap-5 px-5 py-3 hover:bg-accent/40">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          <span className="truncate font-medium" title={j.name}>{j.name}</span>
          <StatusBadge status={running ? 'running' : j.status === 'running' ? 'paused' : j.status} queued={queued} stopping={running && runner.stopping} />
        </div>
        <div className="mt-0.5 flex gap-1.5 text-sm text-muted-foreground">
          <span>#{j.id}</span><span>{MODE_LABEL[j.mode]}</span>
          <time dateTime={j.updated_at} title={dateTime(j.updated_at)}>{relative(j.updated_at)}</time>
        </div>
      </div>
      {isSearch && j.villages_total > 0 && (
        <div className="w-36 shrink-0 text-sm">
          <div className="flex justify-between tabular-nums"><span>{num(j.villages_done)} / {num(j.villages_total)}</span><span className="text-muted-foreground">villages</span></div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
            <div className={share === 1 ? 'h-full bg-success' : 'h-full bg-primary'} style={{ width: `${share * 100}%` }} />
          </div>
        </div>
      )}
      <div className="w-36 shrink-0 text-right text-sm tabular-nums">
        <div>{plural(j.found, isSearch ? 'result' : 'place')}</div>
        {isSearch && <div className="text-muted-foreground">{num(j.new)} new</div>}
      </div>
      <div className="flex w-32 shrink-0 justify-end gap-1">
        {running && (
          <Button size="sm" variant="outline" disabled={runner.stopping} onClick={() => void api.stopJob().catch(showError('Could not stop the job'))}>
            <SquareIcon data-icon="inline-start" />Stop
          </Button>
        )}
        {queued && (
          <Button size="sm" variant="outline" onClick={() => void api.unqueueJob(j.id).catch(showError('Could not update the queue'))}>
            <XIcon data-icon="inline-start" />Unqueue
          </Button>
        )}
        {canResume && (
          <Button size="sm" variant="outline" disabled={resume.isPending} onClick={() => resume.mutate()}>
            <PlayIcon data-icon="inline-start" />Resume
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={`More actions for job ${j.id}`}><MoreHorizontalIcon /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              {isSearch && <DropdownMenuItem onSelect={viewPlaces}><TableIcon />View places</DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" disabled={running} onSelect={onDelete}><Trash2Icon />Delete job</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}
