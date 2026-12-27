import { num } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useLive } from '@/store/live'

const BARS = 80

/** New places per query. The bars shrinking to nothing is exactly what tells the engine a village is done. */
export function YieldChart({ running }: { running: boolean }) {
  const queries = useLive((s) => s.queries)
  if (!queries.length) {
    return <p className="p-5 text-sm text-muted-foreground">{running ? 'Waiting for the first results…' : 'Queries show up here while a scan runs.'}</p>
  }
  const bars = queries.slice(-BARS)
  const max = Math.max(5, ...bars.map((q) => q.new_in_village))
  return (
    <div className="flex h-full flex-col">
      <figure className="shrink-0 border-b p-5">
        <figcaption className="mb-3 flex justify-between text-sm">
          <span>New places per query</span>
          <span className="text-muted-foreground tabular-nums">peak {num(max)}</span>
        </figcaption>
        <div className="flex h-20 items-end gap-px" role="img"
          aria-label={`New places found by each of the last ${bars.length} queries, peak ${max}`}>
          {Array.from({ length: BARS - bars.length }, (_, i) => <span key={i} className="flex-1" />)}
          {bars.map((q, i) => (
            <span key={i} title={`${q.keyword} in ${q.village}: ${num(q.new_in_village)} new`}
              className={cn('min-h-px flex-1 rounded-t-xs', q.new_in_village ? 'bg-primary' : 'bg-input')}
              style={{ height: `${(q.new_in_village / max) * 100}%` }} />
          ))}
        </div>
      </figure>
      <ol className="min-h-0 flex-1 overflow-y-auto py-2" aria-label="Recent queries">
        {queries.toReversed().slice(0, 60).map((q) => (
          <li key={`${q.code}-${q.keyword}`} className="flex items-baseline gap-2 px-5 py-1 text-sm">
            <span className="truncate">{q.keyword}</span>
            <span className="truncate text-xs text-muted-foreground">{q.village}</span>
            <span className={cn('ml-auto shrink-0 tabular-nums', q.new_in_village ? 'font-medium' : 'text-muted-foreground')}>
              +{num(q.new_in_village)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
