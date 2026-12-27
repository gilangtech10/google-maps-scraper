import { useMutation } from '@tanstack/react-query'
import { ListPlusIcon, MailIcon, SparklesIcon } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { showError, useOptions, useSettings } from '@/hooks/queries'
import { api, type EnrichMode } from '@/lib/api'
import { minutesRange, plural } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'

/** Adds data to the places in the current filter: contacts from their websites, or full Google details. */
export function EnrichMenu({ filter }: { filter: PlaceFilter }) {
  const navigate = useNavigate()
  const speeds = useOptions().data?.speeds
  const speed = useSettings().speed
  const [ask, setAsk] = useState<{ mode: EnrichMode; count: number; filter: PlaceFilter } | null>(null)
  const count = useMutation({
    mutationFn: async (mode: EnrichMode) => ({ mode, filter, count: (await api.enrichCount(mode, filter)).count }),
    onSuccess: (r) => (r.count ? setAsk(r) : toast.info('Nothing left to do', { description: 'Every place in this filter was already processed.' })),
    onError: showError('Could not check these places'),
  })
  const start = useMutation({
    mutationFn: (a: { mode: EnrichMode; filter: PlaceFilter }) => api.enrich(a.mode, a.filter),
    onSuccess: (r) => (r.outcome === 'queued' ? toast.success('Added to the queue') : navigate('/live')),
    onError: showError('Could not start'),
  })
  const minutes = ask ? ask.count / (speeds?.find((s) => s.name === speed)?.rate ?? 6) / 60 : 0
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={count.isPending}><SparklesIcon data-icon="inline-start" />Enrich</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => count.mutate('emails')}><MailIcon />Find emails and socials</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => count.mutate('details')}><ListPlusIcon />Fetch full details</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm open={!!ask} onOpenChange={(o) => !o && setAsk(null)}
        title={ask?.mode === 'emails' ? 'Find emails and socials?' : 'Fetch full details?'}
        description={ask?.mode === 'emails'
          ? `Visits the websites of ${plural(ask.count, 'place')} in the current filter.`
          : `Makes one request for each of ${plural(ask?.count ?? 0, 'place')} in the current filter: ${minutesRange(minutes, minutes)}.`}
        action="Start" onConfirm={() => ask && start.mutate(ask)} />
    </>
  )
}
