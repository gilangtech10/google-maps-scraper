import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { Photo } from '@/lib/types'
import { cn } from '@/lib/utils'

/** A picture straight from Google. Its link may have expired, so whoever shows it hears about that. */
export function PhotoButton({ photo, name, onOpen, onBroken, className }: {
  photo: Photo; name: string; onOpen: () => void; onBroken: (photo: Photo) => void; className?: string
}) {
  return (
    <button type="button" onClick={onOpen} aria-label={photo.street ? `Street View of ${name}` : `Photo of ${name}`}
      className={cn('group relative block overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
      <img src={photo.small} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => onBroken(photo)}
        className="size-full object-cover transition-opacity group-hover:opacity-85" />
      {photo.street && <span className="absolute bottom-1 left-1 rounded-sm bg-card/90 px-1.5 text-xs">Street View</span>}
    </button>
  )
}

/** One photo at full size, with the others a click or an arrow key away. */
export function Lightbox({ photos, index, name, onIndex }: { photos: Photo[]; index: number | null; name: string; onIndex: (i: number | null) => void }) {
  const photo = index === null ? undefined : photos[index]
  const step = (by: number) => index !== null && onIndex((index + by + photos.length) % photos.length)
  return (
    <Dialog open={!!photo} onOpenChange={(open) => !open && onIndex(null)}>
      <DialogContent className="flex max-h-[90dvh] w-fit max-w-[80vw] flex-col gap-3 p-3 sm:max-w-[80vw]"
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1) }}>
        <DialogTitle className="truncate pr-10 pl-1 text-base">{name}</DialogTitle>
        <DialogDescription className="sr-only">Photos from Google Maps</DialogDescription>
        {photo && <img key={photo.large} src={photo.large} alt={`${photo.street ? 'Street View' : 'Photo'} of ${name}`} referrerPolicy="no-referrer"
          className="max-h-[72dvh] min-h-60 min-w-80 rounded-md bg-muted object-contain" />}
        {photos.length > 1 && (
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground tabular-nums">
            <Button size="icon-sm" variant="ghost" aria-label="Previous photo" onClick={() => step(-1)}><ChevronLeftIcon /></Button>
            {(index ?? 0) + 1} of {photos.length}
            <Button size="icon-sm" variant="ghost" aria-label="Next photo" onClick={() => step(1)}><ChevronRightIcon /></Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
