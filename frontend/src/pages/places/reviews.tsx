import { StarIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { relative } from '@/lib/format'
import type { Photo, Review } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Lightbox, PhotoButton } from './photos'

/** The handful of reviews Google puts first. */
export function Reviews({ reviews }: { reviews: Review[] }) {
  return <ul className="flex flex-col gap-4">{reviews.map((r, i) => <Item key={i} r={r} />)}</ul>
}

function Item({ r }: { r: Review }) {
  const [all, setAll] = useState(false)
  const [long, setLong] = useState(false)
  const measure = useCallback((text: HTMLElement | null) => { if (text) setLong(text.scrollHeight > text.clientHeight + 1) }, [])
  const [open, setOpen] = useState<number | null>(null)
  const [broken, setBroken] = useState<string[]>([])
  const photos = r.photos.filter((p: Photo) => !broken.includes(p.small))
  const name = r.name ?? 'Google user'
  return (
    <li className="flex flex-col gap-1.5 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="truncate font-medium">{name}</span>
        {r.at !== null && <span className="shrink-0 text-xs text-muted-foreground">{relative(new Date(r.at).toISOString())}</span>}
      </div>
      <span role="img" aria-label={`${r.stars} of 5 stars`} className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => <StarIcon key={n} className={cn('size-3.5', n <= r.stars ? 'fill-warning stroke-warning' : 'stroke-muted-foreground/50')} />)}
      </span>
      {r.text && <p ref={measure} className={cn('leading-relaxed break-words whitespace-pre-line', !all && 'line-clamp-4')}>{r.text}</p>}
      {long && (
        <button type="button" onClick={() => setAll(!all)} className="self-start rounded-sm text-xs text-muted-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {all ? 'Show less' : 'Read all'}
        </button>
      )}
      {photos.length > 0 && (
        <div className="flex gap-1.5">
          {photos.map((p, i) => <PhotoButton key={p.small} photo={p} name={`the review by ${name}`} className="size-14" onOpen={() => setOpen(i)} onBroken={(b) => setBroken((s) => [...s, b.small])} />)}
        </div>
      )}
      {r.reply && <p className="border-l-2 pl-3 text-muted-foreground"><span className="font-medium text-foreground">Owner: </span>{r.reply}</p>}
      <Lightbox photos={photos} index={open} name={`Review by ${name}`} onIndex={setOpen} />
    </li>
  )
}
