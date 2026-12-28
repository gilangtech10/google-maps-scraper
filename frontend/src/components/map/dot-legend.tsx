import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { BANDS, type DotStyle, toggleFamily } from '@/lib/dots'
import { FAMILIES } from '@/lib/kinds'
import { useResolvedTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/** What the colours of the dots mean. Clicking one hides those dots, or brings them back. With `scores` the colours can show lead scores instead. */
export function DotLegend({ style, onChange, scores }: { style: DotStyle; onChange: (style: DotStyle) => void; scores?: boolean }) {
  const theme = useResolvedTheme()
  const rows = style.by === 'kind'
    ? FAMILIES.map((f) => {
      const on = !f.kinds.every((k) => style.hide.includes(k))
      return { label: f.label, colour: f[theme], on, hint: on ? 'Click to hide' : 'Click to show', next: { ...style, hide: toggleFamily(style.hide, f.kinds) } }
    })
    : BANDS.map((b) => ({
      label: b.label, colour: b[theme], on: b.from >= style.min, hint: style.min === b.from ? 'Click to show all' : `Click to show only ${b.from} and up`,
      next: { ...style, min: style.min === b.from ? 0 : b.from },
    }))
  return (
    <div className={cn('flex flex-col gap-2', scores && 'w-48')}>
      {scores && (
        <ToggleGroup type="single" variant="outline" size="sm" value={style.by} aria-label="Colour the dots by" className="w-full"
          onValueChange={(by) => by && onChange({ ...style, by: by as DotStyle['by'] })}>
          <ToggleGroupItem value="kind" className="flex-1">Kind</ToggleGroupItem>
          <ToggleGroupItem value="score" className="flex-1">Lead score</ToggleGroupItem>
        </ToggleGroup>
      )}
      <ul aria-label="Colours of the dots" className="-mx-1.5 -my-1 flex flex-col text-xs">
        {rows.map((r) => (
          <li key={r.label}>
            <button type="button" aria-pressed={r.on} title={r.hint} onClick={() => onChange(r.next)}
              className={cn('flex w-full items-center gap-2 rounded-sm px-1.5 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring', r.on ? 'text-foreground' : 'text-muted-foreground line-through')}>
              <span className="size-2.5 shrink-0 rounded-full border-2" style={{ borderColor: r.colour, background: r.on ? r.colour : 'transparent' }} />{r.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
