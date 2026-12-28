import { type DotStyle, toggleFamily } from '@/lib/dots'
import { FAMILIES } from '@/lib/kinds'
import { useResolvedTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/** What the colours of the dots mean. Clicking one hides those dots, or brings them back. */
export function KindLegend({ style, onChange }: { style: DotStyle; onChange: (style: DotStyle) => void }) {
  const theme = useResolvedTheme()
  return (
    <ul aria-label="Kinds of places on the map" className="pointer-events-auto -mx-1.5 -my-1 flex flex-col text-xs">
      {FAMILIES.map((f) => {
        const on = !f.kinds.every((k) => style.hide.includes(k))
        return (
          <li key={f.label}>
            <button type="button" aria-pressed={on} title={on ? 'Click to hide' : 'Click to show'} onClick={() => onChange({ ...style, hide: toggleFamily(style.hide, f.kinds) })}
              className={cn('flex w-full items-center gap-2 rounded-sm px-1.5 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring', on ? 'text-foreground' : 'text-muted-foreground line-through')}>
              <span className="size-2.5 shrink-0 rounded-full border-2" style={{ borderColor: f[theme], background: on ? f[theme] : 'transparent' }} />{f.label}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
