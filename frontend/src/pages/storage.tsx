import { useMutation } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { Confirm } from '@/components/confirm'
import { PageHeader } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { showError, useStorage } from '@/hooks/queries'
import { api } from '@/lib/api'
import { num, plural, size } from '@/lib/format'
import type { PlaceFilter, StorageUse } from '@/lib/types'
import { useFilters } from '@/store/filters'
import { useLive } from '@/store/live'

const PARTS: Record<keyof StorageUse['parts'], { label: string; hint: string }> = {
  places: { label: 'Places', hint: 'Names, addresses, contacts, ratings, changes over time and your leads' },
  originals: { label: 'Photos and reviews', hint: 'What Google sent for each place; the photos themselves stay online' },
  indexes: { label: 'Search and sorting', hint: 'Keeps lists, filters and maps quick' },
  scans: { label: 'Scan history', hint: 'Which job and search found which place' },
  system: { label: 'Regions and database', hint: 'The official regions of Indonesia and the database itself' },
}

export function StoragePage() {
  const storage = useStorage()
  return (
    <>
      <PageHeader title="Storage" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-8 px-5 py-6">
          {storage.isError ? <p className="text-sm text-destructive">{storage.error.message}</p>
            : storage.data ? <Content use={storage.data} />
            : <><Skeleton className="h-16" /><Skeleton className="h-64" /></>}
        </div>
      </div>
    </>
  )
}

function Content({ use }: { use: StorageUse }) {
  const parts = (Object.keys(PARTS) as (keyof typeof PARTS)[]).sort((a, b) => use.parts[b] - use.parts[a])
  const largest = Math.max(1, use.parts[parts[0]])
  return (
    <>
      <section>
        <div className="text-5xl font-semibold tracking-tight">{size(use.total)}</div>
        <p className="mt-1 text-sm text-muted-foreground">
          for {plural(use.places, 'place')}{use.free !== null && `, with ${size(use.free)} free on the drive`}
          {use.per_place && `. That is about ${size(use.per_place)} each, so a million places take about ${size(use.per_place * 1e6)}`}.
        </p>
      </section>
      <section>
        <h2 className="text-sm font-semibold">What takes up the room</h2>
        <ul className="mt-3 flex flex-col gap-4">
          {parts.map((k) => (
            <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 text-sm" title={`${num(Math.round((use.parts[k] / use.total) * 100))}% of the total`}>
              <span className="font-medium">{PARTS[k].label}</span>
              <span className="tabular-nums">{size(use.parts[k])}</span>
              <span className="col-span-2 my-1.5 h-1.5"><span className="block h-full rounded-r-sm bg-success" style={{ width: `${Math.max(0.5, (use.parts[k] / largest) * 100)}%` }} /></span>
              <span className="col-span-2 text-xs text-muted-foreground">{PARTS[k].hint}</span>
            </li>
          ))}
        </ul>
      </section>
      <MakeRoom use={use} />
    </>
  )
}

function Row({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 py-4">
      <div><h3 className="text-sm font-medium">{title}</h3><p className="mt-0.5 text-sm text-muted-foreground">{hint}</p></div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  )
}

function MakeRoom({ use }: { use: StorageUse }) {
  const navigate = useNavigate()
  const running = useLive((s) => s.runner.job_id !== null)
  const [asking, setAsking] = useState<'compact' | 'originals' | null>(null)
  const clean = useMutation({ mutationFn: api.cleanUp, onError: showError('Nothing was cleaned up') })
  const show = (filter: Partial<PlaceFilter>) => () => {
    useFilters.getState().replace(filter)
    useFilters.getState().setView('table')
    void navigate('/places')
  }
  const wait = 'Lists and maps have to wait while it works, up to a few minutes with a million places.'
  return (
    <section>
      <h2 className="text-sm font-semibold">Make room</h2>
      <div className="divide-y">
        <Row title="Find places to delete" hint="Opens them in Places, where you can tick them and delete them together.">
          <Button variant="outline" onClick={show({ only_closed: true, hide_closed: false })}>Closed</Button>
          <Button variant="outline" onClick={show({ stale_days: 180, hide_closed: false })}>Not seen for 180 days</Button>
        </Row>
        <Row title="Clean up after deleting" hint={running ? 'Stop the running job first.' : 'Gives the room of deleted and changed records back to Windows. No data is lost.'}>
          <Button variant="outline" disabled={running || clean.isPending} onClick={() => setAsking('compact')}>Clean up</Button>
        </Row>
        <Row title="Remove photos and reviews" hint={running ? 'Stop the running job first.'
          : use.with_originals ? `Up to ${size(use.parts.originals)} from ${plural(use.with_originals, 'place')}. Backups get smaller too. Your leads keep theirs.` : 'There is nothing to remove.'}>
          <Button variant="outline" disabled={running || clean.isPending || !use.with_originals} onClick={() => setAsking('originals')}>Remove…</Button>
        </Row>
      </div>
      <Confirm open={asking === 'compact'} onOpenChange={(o) => !o && setAsking(null)} title="Clean up now?" action="Clean up" description={wait} onConfirm={() => clean.mutate(false)} />
      <Confirm open={asking === 'originals'} onOpenChange={(o) => !o && setAsking(null)} destructive title={`Remove photos and reviews of ${plural(use.with_originals, 'place')}?`} action="Remove"
        description={<>Names, contacts, ratings and everything else in your table stay. To see the photos and reviews of a place again, open it and press Full info. {wait}</>}
        onConfirm={() => clean.mutate(true)} />
    </section>
  )
}
