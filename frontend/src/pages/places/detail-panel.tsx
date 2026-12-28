import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ClockIcon, CopyIcon, ExternalLinkIcon, GlobeIcon, MailIcon, MapPinIcon, PhoneIcon, RefreshCwIcon, SparklesIcon, StarIcon, UserIcon, WalletIcon, XIcon,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { ChatButton } from '@/components/chat-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { placeQuery, showError, useStatus } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dateTime, dayOnly, dec, num, plural, prettyUrl, relative, safeUrl } from '@/lib/format'
import { STAGES } from '@/lib/leads'
import type { PlaceDetail } from '@/lib/types'
import { cn } from '@/lib/utils'
import { LeadEditor } from './lead-editor'
import { Lightbox, PhotoButton } from './photos'
import { Reviews } from './reviews'

const FRESH = 86_400_000 // a day: until then the full info is shown without asking Google again
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })

export function DetailPanel({ placeKey, onClose, onOpen, nav, className }: {
  placeKey: string; onClose: () => void; onOpen: (key: string) => void; nav?: ReactNode; className?: string
}) {
  const place = useQuery(placeQuery(placeKey))
  return (
    <aside aria-label="Place details" className={cn('flex w-[22rem] shrink-0 flex-col border-l bg-card', className)}>
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-2">
        <div>{nav}</div>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}><XIcon /></Button>
      </div>
      <div className="selectable min-h-0 flex-1 overflow-y-auto">
        {place.isError ? <p className="p-5 text-sm text-destructive">{place.error.message}</p>
          : place.data ? <Details p={place.data} onOpen={onOpen} />
          : <div className="flex flex-col gap-3 p-5"><Skeleton className="h-6 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-24" /></div>}
      </div>
    </aside>
  )
}

/** Asks Google for everything about the place, then looks for an email on its website. */
function useFullInfo(p: PlaceDetail) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const save = (place: PlaceDetail) => {
    client.setQueryData(placeQuery(p.key).queryKey, place)
    void client.invalidateQueries({ queryKey: ['places'], predicate: (q) => q.queryKey[1] !== 'detail' })
  }
  const contacts = useMutation({ mutationFn: () => api.fetchContacts(p.key), onSuccess: save })
  const details = useMutation({
    mutationFn: () => api.fetchDetails(p.key),
    onSuccess: (place) => {
      save(place)
      if (place.website && !place.website_checked_at) contacts.mutate()
    },
    onError: showError('Could not get the latest from Google'),
    onSettled: () => setOpen(true), // what the scan already found is still worth showing
  })
  const show = () => {
    if (p.details_at && Date.now() - new Date(p.details_at).getTime() < FRESH) setOpen(true)
    else details.mutate()
  }
  return { open, show, refresh: () => details.mutate(), loading: details.isPending, searching: contacts.isPending }
}

function Details({ p, onOpen }: { p: PlaceDetail; onOpen: (key: string) => void }) {
  const demo = useStatus().data?.demo
  const full = useFullInfo(p)
  const [broken, setBroken] = useState<string[]>([])
  const [photo, setPhoto] = useState<number | null>(null)
  const photos = p.photos.filter((f) => !broken.includes(f.small))
  const picture = (i: number, className: string) => (
    <PhotoButton key={photos[i].small} photo={photos[i]} name={p.name} className={className} onOpen={() => setPhoto(i)}
      onBroken={(f) => setBroken((s) => [...s, f.small])} />
  )
  const today = p.hours?.[weekday.format(new Date())]
  const socials = ([['Instagram', p.instagram], ['Facebook', p.facebook], ['TikTok', p.tiktok],
    ['Reservations', p.reservation_link], ['Order online', p.order_link]] as const).filter(([, url]) => safeUrl(url))
  return (
    <>
      {photos.length > 0 && picture(0, 'h-44 w-full rounded-none')}
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-lg leading-snug font-semibold tracking-tight text-balance break-words">{p.name}</h2>
          <p className="text-sm text-muted-foreground">{p.categories ?? p.category}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {p.rating !== null && (
              <span className="flex items-center gap-1 tabular-nums">
                <StarIcon className="size-3.5 fill-warning stroke-warning" />
                <span className="font-medium">{dec(p.rating)}</span>
                {p.reviews !== null && <span className="text-muted-foreground">{plural(p.reviews, 'review')}</span>}
              </span>
            )}
            {p.status !== 'open' && <Badge variant="destructive">{p.status === 'permanently_closed' ? 'Permanently closed' : 'Temporarily closed'}</Badge>}
            {p.unclaimed && <Badge variant="secondary">Unclaimed</Badge>}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {!full.open && (
            <Button onClick={full.show} disabled={full.loading}>
              {full.loading ? <><Spinner data-icon="inline-start" />Asking Google…</> : <><SparklesIcon data-icon="inline-start" />Full info</>}
            </Button>
          )}
          {demo ? <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">An invented place, so it has no photos or Google Maps page.</p> : (
            <Button asChild variant="outline">
              <a href={p.maps_link} target="_blank" rel="noreferrer">Open in Google Maps<ExternalLinkIcon data-icon="inline-end" /></a>
            </Button>
          )}
        </div>

        <ul className="flex flex-col gap-2.5 text-sm">
          {p.address && <Line icon={<MapPinIcon />} copy={p.address}>{p.address}</Line>}
          {today && <Line icon={<ClockIcon />}>{today === 'Tutup' ? 'Closed today' : `Today ${today}`}</Line>}
          {p.phone && <Line icon={<PhoneIcon />} copy={p.phone}>{p.phone}</Line>}
          {p.email && <Line icon={<MailIcon />} copy={p.email}>{p.email}</Line>}
          {full.searching && <Line icon={<Spinner />}><span className="text-muted-foreground">Looking for an email on their website…</span></Line>}
          {p.website && (
            <Line icon={<GlobeIcon />} copy={p.website}>
              {safeUrl(p.website) ? <a className="break-all underline-offset-2 hover:underline" href={p.website} target="_blank" rel="noreferrer">{prettyUrl(p.website)}</a> : p.website}
            </Line>
          )}
          {p.price && <Line icon={<WalletIcon />}>{p.price}</Line>}
          {p.owner && <Line icon={<UserIcon />}>{p.owner}</Line>}
        </ul>

        {(socials.length > 0 || p.phone || p.whatsapp) && (
          <div className="flex flex-wrap gap-1.5 empty:hidden">
            <ChatButton place={p} />
            {socials.map(([label, url]) => (
              <Button key={label} asChild size="xs" variant="secondary"><a href={url!} target="_blank" rel="noreferrer">{label}</a></Button>
            ))}
          </div>
        )}

        <LeadEditor p={p} />

        {p.same_phone.length > 0 && (
          <div className="flex flex-col items-start gap-1 rounded-md bg-muted p-3 text-sm">
            <span className="text-muted-foreground">Same phone number as</span>
            {p.same_phone.map((o) => (
              <button key={o.key} type="button" onClick={() => onOpen(o.key)}
                className="rounded-sm text-left underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {o.name}{o.lead_stage && <span className="text-muted-foreground"> ({STAGES[o.lead_stage]} lead)</span>}
              </button>
            ))}
          </div>
        )}

        {full.open && (
          <>
            {(p.description || p.owner_description) && <p className="text-sm leading-relaxed text-pretty">{p.owner_description ?? p.description}</p>}
            {photos.length > 1 && (
              <Section title="Photos"><div className="grid grid-cols-3 gap-1.5">{photos.slice(1).map((_, i) => picture(i + 1, 'aspect-square'))}</div></Section>
            )}
            {p.hours && (
              <Section title="Opening hours">
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
                  {Object.entries(p.hours).map(([day, hours]) => (
                    <div key={day} className="contents"><dt className="text-muted-foreground">{day}</dt><dd className="tabular-nums">{hours}</dd></div>
                  ))}
                </dl>
              </Section>
            )}
            {p.rating_breakdown && <Section title="Ratings"><Ratings counts={p.rating_breakdown} /></Section>}
            {!!p.review_topics?.length && (
              <Section title="Reviews mention">
                <div className="flex flex-wrap gap-1.5">
                  {p.review_topics.slice(0, 12).map(([t, n]) => <Badge key={t} variant="secondary">{t} <span className="text-muted-foreground tabular-nums">{num(n)}</span></Badge>)}
                </div>
              </Section>
            )}
            {p.top_reviews.length > 0 && (
              <Section title="Top reviews">
                <Reviews reviews={p.top_reviews} />
                {(p.reviews ?? 0) > p.top_reviews.length && (
                  <a className="text-sm text-muted-foreground underline-offset-2 hover:underline" href={p.maps_link} target="_blank" rel="noreferrer">All {num(p.reviews!)} reviews on Google Maps</a>
                )}
              </Section>
            )}
            {p.history.length > 0 && <Section title="Changes over time"><History p={p} /></Section>}
            {p.attributes && Object.entries(p.attributes).map(([group, names]) => (
              <Section key={group} title={group}><p className="text-sm text-muted-foreground">{names.join(', ')}</p></Section>
            ))}
          </>
        )}
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          Updated {relative(p.last_seen)}
          {full.open && <Button size="xs" variant="ghost" disabled={full.loading} onClick={full.refresh}>{full.loading ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}Refresh</Button>}
        </div>
      </div>
      <Lightbox photos={photos} index={photo} name={p.name} onIndex={setPhoto} />
    </>
  )
}

function Line({ icon, copy, children }: { icon: ReactNode; copy?: string; children: ReactNode }) {
  return (
    <li className="group flex items-start gap-2.5 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
      {icon}
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {copy && (
        <Button size="icon-xs" variant="ghost" aria-label={`Copy ${copy}`} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => void navigator.clipboard.writeText(copy).then(() => toast.success('Copied'), () => toast.error('Could not copy'))}>
          <CopyIcon />
        </Button>
      )}
    </li>
  )
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2 border-t pt-4"><h3 className="text-sm font-medium">{title}</h3>{children}</section>
)

const STATUS = { open: null, permanently_closed: 'Permanently closed', temporarily_closed: 'Temporarily closed' }

/** What earlier scans saw, the latest first, with the reviews gained since the scan before. */
function History({ p }: { p: PlaceDetail }) {
  const rows = [...p.history.map((h) => ({ ...h, day: dayOnly(h.date) })), { ...p, day: dateTime(p.last_seen).split(',')[0] }]
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {rows.map((r, i) => {
        const gained = i > 0 && r.reviews !== null ? r.reviews - (rows[i - 1].reviews ?? r.reviews) : 0
        return (
          <li key={r.day} className="grid grid-cols-[6.5rem_2.75rem_1fr_auto] items-center gap-x-2 tabular-nums">
            <span className="text-muted-foreground">{r.day}</span>
            <span className="flex items-center gap-1">{r.rating !== null && <><StarIcon className="size-3 fill-warning stroke-warning" />{dec(r.rating)}</>}</span>
            <span>{r.reviews !== null && plural(r.reviews, 'review')}</span>
            {gained !== 0 && <span className="text-muted-foreground">{gained > 0 ? '+' : '−'}{num(Math.abs(gained))}</span>}
            {STATUS[r.status] && <span className="col-start-2 col-end-5 text-destructive">{STATUS[r.status]}</span>}
          </li>
        )
      }).reverse()}
    </ul>
  )
}

function Ratings({ counts }: { counts: number[] }) {
  const max = Math.max(1, ...counts)
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {counts.map((n, i) => ({ stars: i + 1, n })).reverse().map(({ stars, n }) => (
        <li key={stars} className="flex items-center gap-2 tabular-nums" aria-label={`${stars} stars: ${n}`}>
          <span className="w-3 text-muted-foreground">{stars}</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-warning" style={{ width: `${(n / max) * 100}%` }} /></span>
          <span className="w-12 text-right text-muted-foreground">{num(n)}</span>
        </li>
      ))}
    </ul>
  )
}
