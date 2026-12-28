import { useMutation, useQueryClient } from '@tanstack/react-query'
import { TargetIcon, Trash2Icon, XIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { showError, useChangeLeads } from '@/hooks/queries'
import { api } from '@/lib/api'
import { num, plural } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'
import { useFilters } from '@/store/filters'
import { ExportMenu } from './export-menu'

export const MOST = 10_000 // the server takes this many keys at once; "all" has no limit

/** What can be done with the ticked places. */
export function BulkBar({ filter, count, columns, onAll }: {
  filter: PlaceFilter; count: number | undefined; columns: string[]; onAll: (() => void) | undefined
}) {
  const { picked, all, pick } = useFilters()
  const client = useQueryClient()
  const change = useChangeLeads()
  const [adding, setAdding] = useState(false)
  const [doomed, setDoomed] = useState<{ filter: PlaceFilter; count: number; leads: number } | null>(null)
  const target = useMemo<PlaceFilter>(() => (all ? filter : { hide_closed: false, keys: [...picked] }), [all, filter, picked])
  const n = all ? count : picked.size
  const clear = () => pick(new Set())

  const check = useMutation({
    mutationFn: async (f: PlaceFilter) => {
      const [total, leads] = await Promise.all([api.countPlaces(f), f.lead === 'no' ? { count: 0 } : api.countPlaces({ ...f, lead: 'yes' })])
      return { filter: f, count: total.count, leads: leads.count }
    },
    onSuccess: setDoomed,
    onError: showError('Could not count the places'),
  })
  const remove = useMutation({
    mutationFn: (d: NonNullable<typeof doomed>) => api.deletePlaces(d.filter, d.count),
    onSuccess: ({ deleted }) => {
      clear()
      useFilters.getState().select(null)
      toast.success(`${plural(deleted, 'place')} deleted`, { description: 'Clean up in Storage to give the room back to Windows.' })
    },
    onError: showError('Nothing was deleted'),
    onSettled: () => client.invalidateQueries(),
  })
  const add = () => change.mutate({ match: target }, {
    onSuccess: (r) => {
      clear()
      toast.success(r?.added ? `${plural(r.added, 'place')} added to your leads` : 'They were already in your leads')
    },
  })
  const busy = !n || change.isPending || check.isPending || remove.isPending

  return (
    <section aria-label="Selected places" className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border bg-popover py-1.5 pr-1.5 pl-4 text-sm whitespace-nowrap shadow-md">
      <span className="mr-2 font-medium tabular-nums" aria-live="polite">{n === undefined ? 'Counting…' : `${num(n)} selected`}</span>
      {onAll && <Button variant="ghost" onClick={onAll}>Select all {count !== undefined && num(count)}</Button>}
      <Button variant="outline" disabled={busy} onClick={() => (all ? setAdding(true) : add())}><TargetIcon data-icon="inline-start" />Add to leads</Button>
      <ExportMenu filter={target} columns={columns} count={n} />
      <Button variant="destructive" disabled={busy} onClick={() => check.mutate(target)}>
        {check.isPending || remove.isPending ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}{remove.isPending ? 'Deleting…' : 'Delete'}
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Clear selection" onClick={clear}><XIcon /></Button>
      <Confirm open={adding} onOpenChange={setAdding} title={`Add ${plural(n ?? 0, 'place')} to your leads?`} action="Add to leads" onConfirm={add}
        description="They start as new leads. Places that are already in your leads stay as they are." />
      <Confirm open={!!doomed} onOpenChange={(open) => !open && setDoomed(null)} destructive title={`Delete ${plural(doomed?.count ?? 0, 'place')}?`} action="Delete"
        description={<>{!!doomed?.leads && <>{plural(doomed.leads, 'of them is', 'of them are')} in your leads, and {doomed.leads === 1 ? 'its' : 'their'} notes go too. </>}
          This cannot be undone, so make a backup first if you are not sure. A later scan of the same area finds the places again.</>}
        onConfirm={() => doomed && remove.mutate(doomed)} />
    </section>
  )
}
