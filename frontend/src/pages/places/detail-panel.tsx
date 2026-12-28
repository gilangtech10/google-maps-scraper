import { useQuery } from '@tanstack/react-query'
import { CopyIcon, ExternalLinkIcon, GlobeIcon, MailIcon, MapPinIcon, PhoneIcon, StarIcon, UserIcon, WalletIcon, XIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { ChatButton } from '@/components/chat-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useStatus } from '@/hooks/queries'
import { api } from '@/lib/api'
import { dateTime, dayOnly, dec, num, plural, prettyUrl, relative, safeUrl } from '@/lib/format'
import { STAGES } from '@/lib/leads'
import type { PlaceDetail } from '@/lib/types'
import { LeadEditor } from './lead-editor'

export function DetailPanel({ placeKey, onClose, onOpen }: { placeKey: string; onClose: () => void; onOpen: (key: string) => void }) {
  const place = useQuery({ queryKey: ['places', 'detail', placeKey], queryFn: () => api.place(placeKey) })
  return (
    <aside aria-label="Place details" className="flex w-[22rem] shrink-0 flex-col border-l bg-card">
      <div className="flex h-10 shrink-0 items-center justify-end border-b px-2">
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}><XIcon /></Button>
      </div>
      <div className="selectable min-h-0 flex-1 overflow-y-auto p-5">
        {place.isError ? <p className="text-sm text-destructive">{place.error.message}</p>
          : place.data ? <Details p={place.data} onOpen={onOpen} />
          : <div className="flex flex-col gap-3"><Skeleton className="h-6 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-24" /></div>}
      </div>
    </aside>
  )
}

function Details({ p, onOpen }: { p: PlaceDetail; onOpen: (key: string) => void }) {
  const demo = useStatus().data?.demo
  const socials = ([['Instagram', p.instagram], ['Facebook', p.facebook], ['TikTok', p.tiktok],
    ['Reservations', p.reservation_link], ['Order online', p.order_link]] as const).filter(([, url]) => safeUrl(url))
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg leading-snug font-semibold tracking-tight text-balance">{p.name}</h2>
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

      {demo ? <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">An invented place, so it has no Google Maps page.</p> : (
        <Button asChild variant="outline">
          <a href={p.maps_link} target="_blank" rel="noreferrer">Open in Google Maps<ExternalLinkIcon data-icon="inline-end" /></a>
        </Button>
      )}

      <LeadEditor p={p} />

      <ul className="flex flex-col gap-2.5 text-sm">
        {p.address && <Line icon={<MapPinIcon />} copy={p.address}>{p.address}</Line>}
        {p.phone && <Line icon={<PhoneIcon />} copy={p.phone}>{p.phone}</Line>}
        {p.email && <Line icon={<MailIcon />} copy={p.email}>{p.email}</Line>}
        {p.website && (
          <Line icon={<GlobeIcon />} copy={p.website}>
            {safeUrl(p.website) ? <a className="break-all underline-offset-2 hover:underline" href={p.website} target="_blank" rel="noreferrer">{prettyUrl(p.website)}</a> : p.website}
          </Line>
        )}
        {p.price && <Line icon={<WalletIcon />}>{p.price}</Line>}
        {p.owner && <Line icon={<UserIcon />}>{p.owner}</Line>}
      </ul>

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

      {(socials.length > 0 || p.phone || p.whatsapp) && (
        <div className="flex flex-wrap gap-1.5 empty:hidden">
          <ChatButton place={p} />
          {socials.map(([label, url]) => (
            <Button key={label} asChild size="xs" variant="secondary"><a href={url!} target="_blank" rel="noreferrer">{label}</a></Button>
          ))}
        </div>
      )}

      {(p.description || p.owner_description) && <p className="text-sm leading-relaxed text-pretty">{p.owner_description ?? p.description}</p>}

      {p.rating_breakdown && <Section title="Ratings"><Ratings counts={p.rating_breakdown} /></Section>}
      {p.history.length > 0 && <Section title="Changes over time"><History p={p} /></Section>}
      {p.hours && (
        <Section title="Opening hours">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            {Object.entries(p.hours).map(([day, hours]) => (
              <div key={day} className="contents"><dt className="text-muted-foreground">{day}</dt><dd className="tabular-nums">{hours}</dd></div>
            ))}
          </dl>
        </Section>
      )}
      {!!p.review_topics?.length && (
        <Section title="Reviews mention">
          <div className="flex flex-wrap gap-1.5">
            {p.review_topics.slice(0, 12).map(([t, n]) => <Badge key={t} variant="secondary">{t} <span className="text-muted-foreground tabular-nums">{num(n)}</span></Badge>)}
          </div>
        </Section>
      )}
      {p.attributes && Object.entries(p.attributes).map(([group, names]) => (
        <Section key={group} title={group}><p className="text-sm text-muted-foreground">{names.join(', ')}</p></Section>
      ))}
      <p className="text-xs text-muted-foreground">
        Updated {relative(p.last_seen)}.{!p.details_at && ' Use Enrich to add prices, the rating breakdown and review topics.'}
      </p>
    </div>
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
