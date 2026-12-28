import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClockIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { PageHeader } from '@/components/page'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { showError, useSchedules } from '@/hooks/queries'
import { api } from '@/lib/api'
import { num, plural, relative, upcoming } from '@/lib/format'
import type { Every, Schedule } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useFilters } from '@/store/filters'
import { useLive } from '@/store/live'

const EVERY: { value: Every; label: string }[] = [{ value: 1, label: 'Daily' }, { value: 7, label: 'Weekly' }, { value: 30, label: '30 days' }]

export function SchedulesPage() {
  const schedules = useSchedules()
  const client = useQueryClient()
  const [deleting, setDeleting] = useState<Schedule | null>(null)
  const refresh = () => client.invalidateQueries({ queryKey: ['schedules'] })
  const remove = useMutation({ mutationFn: api.deleteSchedule, onSettled: refresh, onError: showError('The schedule could not be deleted') })
  return (
    <>
      <PageHeader title="Schedules">
        <Button asChild><Link to="/scan">New scan</Link></Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {schedules.isError ? <p className="p-5 text-sm text-destructive">{schedules.error.message}</p>
          : !schedules.data ? <div className="flex flex-col gap-3 p-5">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
          : schedules.data.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon"><CalendarClockIcon /></EmptyMedia>
                <EmptyTitle>Nothing scheduled</EmptyTitle>
                <EmptyDescription>Set up a scan as usual and choose how often to repeat it. Each run shows what is new, closed or getting popular.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button asChild><Link to="/scan">New scan</Link></Button></EmptyContent>
            </Empty>
          ) : <ul className="divide-y">{schedules.data.map((s) => <Row key={s.id} schedule={s} onDelete={() => setDeleting(s)} />)}</ul>}
      </div>
      <Confirm open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} destructive title="Delete this schedule?" action="Delete schedule"
        description={<>“{deleting?.name}” will not run again. Its earlier scans and all places stay.</>}
        onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </>
  )
}

function Row({ schedule: s, onDelete }: { schedule: Schedule; onDelete: () => void }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const runner = useLive((r) => r.runner)
  const busy = !!s.last && (runner.job_id === s.last.id || runner.queue.includes(s.last.id))
  const refresh = () => client.invalidateQueries({ queryKey: ['schedules'] })
  const change = useMutation({
    mutationFn: (patch: Partial<Pick<Schedule, 'every' | 'time' | 'active'>>) => api.updateSchedule(s.id, patch),
    onSettled: refresh, onError: showError('The schedule could not be changed'),
  })
  const run = useMutation({
    mutationFn: () => api.runSchedule(s.id),
    onSuccess: (r) => {
      if (r.outcome === 'running') void navigate('/live')
      else toast.success('Added to the queue')
    },
    onSettled: refresh, onError: showError('The scan could not start'),
  })
  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex items-center gap-4">
        <Switch aria-label={`Run ${s.name} on schedule`} checked={s.active} disabled={change.isPending} onCheckedChange={(active) => change.mutate({ active })} />
        <div className={cn('min-w-0 flex-1', !s.active && 'opacity-60')}>
          <div className="truncate font-medium" title={s.name}>{s.name}</div>
          <div className="text-sm text-muted-foreground">{s.active ? `Next run ${upcoming(s.next_at)}` : 'Paused'}</div>
        </div>
        <ToggleGroup type="single" variant="outline" size="sm" value={String(s.every)} aria-label="Repeat" disabled={change.isPending}
          onValueChange={(v) => v && change.mutate({ every: Number(v) as Every })}>
          {EVERY.map((e) => <ToggleGroupItem key={e.value} value={String(e.value)}>{e.label}</ToggleGroupItem>)}
        </ToggleGroup>
        {/* saved when leaving the field: every keystroke would otherwise move the plan */}
        <Input key={s.time} type="time" aria-label="Start time" className="w-28" defaultValue={s.time}
          onBlur={(e) => e.target.value && e.target.value !== s.time && change.mutate({ time: e.target.value })} />
        <Button size="sm" variant="outline" disabled={busy || run.isPending} onClick={() => run.mutate()}><PlayIcon data-icon="inline-start" />Run now</Button>
        <Button size="icon-sm" variant="ghost" aria-label={`Delete ${s.name}`} onClick={onDelete}><Trash2Icon /></Button>
      </div>
      {s.last && <LastRun last={s.last} running={runner.job_id === s.last.id} queued={runner.queue.includes(s.last.id)} />}
    </li>
  )
}

function LastRun({ last, running, queued }: { last: NonNullable<Schedule['last']>; running: boolean; queued: boolean }) {
  const navigate = useNavigate()
  const show = (key?: string) => {
    useFilters.getState().replace({ job_id: last.id, hide_closed: false })
    if (key) useFilters.getState().select(key)
    void navigate('/places')
  }
  return (
    <div className="ml-12 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm">
      <StatusBadge status={running ? 'running' : last.status === 'running' ? 'paused' : last.status} queued={queued} />
      <span className="text-muted-foreground">Last run {relative(last.started_at)}</span>
      <span className="tabular-nums">{num(last.new)} new</span>
      <span className="tabular-nums">{num(last.closed)} closed</span>
      {last.risers.length > 0 && (
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="text-muted-foreground">Most new reviews</span>
          {last.risers.map((r) => (
            <Button key={r.key} size="xs" variant="secondary" title={`${r.name}: ${plural(r.gained, 'new review')}`} onClick={() => show(r.key)}>
              <span className="max-w-44 truncate">{r.name}</span><span className="text-muted-foreground tabular-nums">+{num(r.gained)}</span>
            </Button>
          ))}
        </span>
      )}
      <Button size="xs" variant="ghost" onClick={() => show()}>View places</Button>
    </div>
  )
}
