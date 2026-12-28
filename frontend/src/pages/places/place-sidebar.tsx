import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { MOST } from '@/components/map/place-dots'
import { Button } from '@/components/ui/button'
import { DetailPanel } from './detail-panel'

/** What was clicked on a map: often one place, sometimes several that share a building. */
export function usePicked() {
  const [{ keys, selected }, set] = useState<{ keys: string[]; selected: string | null }>({ keys: [], selected: null })
  const pick = useCallback((keys: string[]) => set({ keys, selected: keys[0] ?? null }), [])
  const select = useCallback((key: string) => set((s) => ({ keys: s.keys.includes(key) ? s.keys : [key], selected: key })), [])
  return { keys, selected, pick, select }
}

/** The details of the clicked place, over the right side of a page that is about something else. */
export function PlaceSidebar({ picked: { keys, selected, pick, select }, className }: { picked: ReturnType<typeof usePicked>; className?: string }) {
  if (!selected) return null
  const i = keys.indexOf(selected)
  return (
    <div className="absolute inset-y-0 right-0 z-20 flex shadow-xl animate-in fade-in slide-in-from-right-6 duration-200">
      <DetailPanel key={selected} placeKey={selected} className={className} onClose={() => pick([])} onOpen={select}
        nav={keys.length > 1 && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
            <Button size="icon-xs" variant="ghost" aria-label="Previous place" disabled={i === 0} onClick={() => select(keys[i - 1])}><ChevronLeftIcon /></Button>
            {i + 1} of {keys.length}{keys.length === MOST && '+'} at this spot
            <Button size="icon-xs" variant="ghost" aria-label="Next place" disabled={i === keys.length - 1} onClick={() => select(keys[i + 1])}><ChevronRightIcon /></Button>
          </div>
        )} />
    </div>
  )
}
