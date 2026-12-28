import { useQuery } from '@tanstack/react-query'
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon, StarIcon, TargetIcon, XIcon } from 'lucide-react'
import { type Map, Marker } from 'maplibre-gl'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { ChatButton } from '@/components/chat-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useChangeLeads, useStatus } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dec, plural, prettyUrl, safeUrl } from '@/lib/format'
import { STAGES } from '@/lib/leads'
import { useFilters } from '@/store/filters'
import { MOST } from './place-dots'

/** Rings the selected place on the map for as long as it is shown. */
export function useRing(map: Map | undefined, at: { lng: number | null; lat: number | null } | undefined) {
  const [lng, lat] = [at?.lng ?? null, at?.lat ?? null]
  useEffect(() => {
    if (!map || lng === null || lat === null) return
    const dot = document.createElement('div')
    dot.className = 'size-5 rounded-full border-3 border-primary bg-primary/20 ring-2 ring-card'
    const marker = new Marker({ element: dot }).setLngLat([lng, lat]).addTo(map)
    return () => { marker.remove() }
  }, [map, lng, lat])
}

/** What a clicked dot is. Give it a `key` that changes with `keys`, so it starts at the first place again. */
export function PlaceCard({ map, keys, onClose }: { map: Map; keys: string[]; onClose: () => void }) {
  const navigate = useNavigate()
  const demo = useStatus().data?.demo
  const change = useChangeLeads()
  const [index, setIndex] = useState(0)
  const key = keys[index]
  const place = useQuery({ queryKey: ['places', 'detail', key], queryFn: () => api.place(key) })
  const p = place.data
  useRing(map, p)
  const details = () => {
    useFilters.getState().replace({ hide_closed: false })
    useFilters.getState().select(key)
    useFilters.getState().setView('map')
    void navigate('/places')
  }
  return (
    <section aria-label="Selected place" className="selectable absolute bottom-3 left-3 z-10 flex max-h-[calc(100%-1.5rem)] w-80 flex-col gap-3 overflow-y-auto rounded-lg border bg-card p-4">
      {keys.length > 1 && (
        <div className="-my-1 flex items-center gap-1 pr-7 text-xs text-muted-foreground tabular-nums">
          <Button size="icon-xs" variant="ghost" aria-label="Previous place" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronLeftIcon /></Button>
          {index + 1} of {keys.length}{keys.length === MOST && '+'} at this spot
          <Button size="icon-xs" variant="ghost" aria-label="Next place" disabled={index === keys.length - 1} onClick={() => setIndex(index + 1)}><ChevronRightIcon /></Button>
        </div>
      )}
      <Button size="icon-xs" variant="ghost" aria-label="Close" className="absolute top-2 right-2" onClick={onClose}><XIcon /></Button>
      {place.isError ? <p className="pr-6 text-sm text-destructive">{place.error.message}</p>
        : !p ? <div className="flex flex-col gap-2 pr-6"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4" /></div>
        : (
          <>
            <div className="flex flex-col gap-1 pr-6">
              <h2 className="leading-snug font-semibold break-words">{p.name}</h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                {p.category}
                {p.rating !== null && (
                  <span className="flex items-center gap-1 tabular-nums">
                    <StarIcon className="size-3.5 fill-warning stroke-warning" /><span className="font-medium text-foreground">{dec(p.rating)}</span>
                    {p.reviews !== null && plural(p.reviews, 'review')}
                  </span>
                )}
                {p.status !== 'open' && <Badge variant="destructive">{p.status === 'permanently_closed' ? 'Permanently closed' : 'Temporarily closed'}</Badge>}
              </div>
            </div>
            <div className="flex flex-col gap-1 text-sm">
              {p.address && <p className="line-clamp-2" title={p.address}>{p.address}</p>}
              {p.phone && <p className="tabular-nums">{p.phone}</p>}
              {safeUrl(p.website) ? <a className="truncate underline-offset-2 hover:underline" href={p.website!} target="_blank" rel="noreferrer">{prettyUrl(p.website!)}</a>
                : !p.website && <p className="text-muted-foreground">No website</p>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="xs" onClick={details}>All details</Button>
              {p.lead_stage ? <Badge variant="secondary">{STAGES[p.lead_stage]} lead</Badge> : (
                <Button size="xs" variant="outline" disabled={change.isPending} onClick={() => change.mutate({ add: [key] })}><TargetIcon data-icon="inline-start" />Add to leads</Button>
              )}
              <ChatButton place={p} />
              {!demo && <Button asChild size="xs" variant="ghost"><a href={p.maps_link} target="_blank" rel="noreferrer">Google Maps<ExternalLinkIcon data-icon="inline-end" /></a></Button>}
            </div>
          </>
        )}
    </section>
  )
}
