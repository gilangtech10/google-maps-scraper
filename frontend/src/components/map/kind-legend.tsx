import { FAMILIES } from '@/lib/kinds'
import { useResolvedTheme } from '@/lib/theme'

/** What the colours of the dots mean. */
export function KindLegend() {
  const theme = useResolvedTheme()
  return (
    <ul aria-label="Colours of the dots" className="flex flex-col gap-1 text-xs text-muted-foreground">
      {FAMILIES.map((f) => (
        <li key={f.label} className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: f[theme] }} />{f.label}</li>
      ))}
    </ul>
  )
}
