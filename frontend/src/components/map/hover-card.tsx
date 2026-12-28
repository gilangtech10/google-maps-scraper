import { useQuery } from '@tanstack/react-query'
import { GlobeIcon, GlobeOffIcon, MailIcon, PhoneIcon, StarIcon, TargetIcon } from 'lucide-react'
import type { Map } from 'maplibre-gl'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { placeQuery } from '@/hooks/queries'
import { dec, num } from '@/lib/format'
import type { PointSet } from '@/lib/geo'
import { openNow } from '@/lib/hours'
import { KIND_ICONS, kindColours } from '@/lib/kinds'
import { STAGES } from '@/lib/leads'
import { useResolvedTheme } from '@/lib/theme'
import type { PlaceDetail } from '@/lib/types'
import { cn } from '@/lib/utils'
import { type Hovered, MOST, trackDots } from './place-dots'

const WIDTH = 264
const EDGE = 8 // room kept to the sides of the map

/** Follows the pointer over the dots and says what each one is. Only shows what is already stored, so it never asks Google anything new. */
export function HoverCard({ map, latest, minZoom }: { map: Map | undefined; latest: () => PointSet | undefined; minZoom: number }) {
  const [dot, setDot] = useState<Hovered | null>(null)
  const points = useRef(latest)
  useEffect(() => { points.current = latest })
  useEffect(() => map && trackDots(map, () => points.current(), minZoom, setDot), [map, minZoom])
  const place = useQuery({ ...placeQuery(dot?.key ?? ''), enabled: !!dot }).data
  if (!map || !dot || place?.key !== dot.key) return null
  const { clientWidth, clientHeight } = map.getContainer()
  // grows away from the dot, towards the roomier half of the map
  const vertical = dot.y > clientHeight / 2 ? { bottom: clientHeight - dot.y + dot.gap } : { top: dot.y + dot.gap }
  return (
    <div key={dot.key} aria-hidden style={{ width: WIDTH, left: Math.max(EDGE, Math.min(clientWidth - WIDTH - EDGE, dot.x - WIDTH / 2)), ...vertical }}
      className="pointer-events-none absolute z-10 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg animate-in fade-in duration-100">
      <Content p={place} others={dot.others} />
    </div>
  )
}

function Content({ p, others }: { p: PlaceDetail; others: number }) {
  const theme = useResolvedTheme()
  const [loaded, setLoaded] = useState(false)
  const photo = p.photos.find((f) => !f.street) ?? p.photos[0]
  const now = p.status === 'open' ? openNow(p) : null
  return (
    <>
      {/* its link may have expired: takes up no room until it really is there */}
      {photo && <img src={photo.small} alt="" referrerPolicy="no-referrer" onLoad={() => setLoaded(true)} className={cn('h-24 w-full object-cover', !loaded && 'hidden')} />}
      <div className="flex flex-col gap-1.5 px-3 py-2.5 text-xs">
        <div className="line-clamp-2 text-sm leading-snug font-semibold break-words">{p.name}</div>
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <span className="flex size-4.5 shrink-0 items-center justify-center rounded-full" style={{ background: kindColours(theme)[p.kind] }}>
            <svg viewBox="0 0 24 24" className="size-3 fill-none stroke-popover" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={KIND_ICONS[p.kind]} /></svg>
          </span>
          <span className="truncate">{p.category ?? 'No category'}</span>
        </div>
        {(p.rating !== null || p.price) && (
          <div className="flex items-center gap-1 text-muted-foreground tabular-nums">
            {p.rating !== null && <><StarIcon className="size-3.5 fill-warning stroke-warning" /><span className="font-medium text-foreground">{dec(p.rating)}</span></>}
            {p.reviews !== null && <span>({num(p.reviews)})</span>}
            {p.price && <span className="ml-1.5 truncate">{p.price}</span>}
          </div>
        )}
        {p.status !== 'open' ? <div className="font-medium text-destructive">{p.status === 'permanently_closed' ? 'Permanently closed' : 'Temporarily closed'}</div>
          : now && <div className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', now.open ? 'bg-success' : 'bg-muted-foreground/60')} />{now.text}</div>}
        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 border-t pt-2 text-muted-foreground">
          {p.phone && <Fact icon={<PhoneIcon />}>{p.phone}</Fact>}
          {p.email && <Fact icon={<MailIcon />}>Email</Fact>}
          {p.website ? <Fact icon={<GlobeIcon />}>Website</Fact> : <Fact icon={<GlobeOffIcon />} strong>No website</Fact>}
          {p.lead_stage && <Fact icon={<TargetIcon />} strong>{STAGES[p.lead_stage]} lead</Fact>}
        </div>
        {others > 0 && <div className="text-muted-foreground">and {others}{others + 1 === MOST && '+'} more at this spot</div>}
      </div>
    </>
  )
}

const Fact = ({ icon, strong, children }: { icon: ReactNode; strong?: boolean; children: ReactNode }) => (
  <span className={cn('flex items-center gap-1 [&>svg]:size-3.5', strong && 'font-medium text-foreground')}>{icon}{children}</span>
)
