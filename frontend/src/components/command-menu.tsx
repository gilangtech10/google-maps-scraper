import { useQuery } from '@tanstack/react-query'
import { MapPinIcon, MoonIcon, PaletteIcon, SquareIcon, SunIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { NAV } from '@/components/sidebar'
import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command'
import { showError, useSaveSettings } from '@/hooks/queries'
import { useDebounced } from '@/hooks/use-debounced'
import { api } from '@/lib/api'
import { PALETTE_KEYS, PALETTES } from '@/lib/palette'
import { usePalette, useResolvedTheme } from '@/lib/theme'
import { useFilters } from '@/store/filters'
import { useLive } from '@/store/live'
import { useSelection } from '@/store/selection'

/** Ctrl+K: jump to a page, a region or a place search from anywhere. */
export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const theme = useResolvedTheme()
  const palette = usePalette()
  const save = useSaveSettings()
  const running = useLive((s) => s.runner.job_id !== null)
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 150)
  const regions = useQuery({
    queryKey: ['region-search', q],
    queryFn: ({ signal }) => api.searchRegions(q, signal),
    enabled: open && q.length >= 2,
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onOpenChange])

  const run = (fn: () => void) => () => {
    onOpenChange(false)
    setText('')
    fn()
  }
  const match = (label: string) => label.toLowerCase().includes(text.trim().toLowerCase())
  const pages = NAV.filter((n) => match(n.label))
  const next = theme === 'dark' ? 'light' : 'dark'
  const themeLabel = `Switch to ${next} theme`
  const paletteLabel = (k: (typeof PALETTE_KEYS)[number]) => `Use ${PALETTES[k].label} colours`
  const palettes = text.trim() ? PALETTE_KEYS.filter((k) => k !== palette && match(paletteLabel(k))) : []
  const showStop = running && match('Stop the running job')
  const hits = q.length >= 2 ? (regions.data ?? []).slice(0, 8) : []

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Go to" description="Search pages, regions and places" className="sm:max-w-xl">
      <Command shouldFilter={false} loop>
        <CommandInput placeholder="Search pages, regions or places…" value={text} onValueChange={setText} />
        <CommandList>
          <CommandEmpty>Nothing found.</CommandEmpty>
          {pages.length > 0 && (
            <CommandGroup heading="Pages">
              {pages.map(({ to, label, Icon }) => (
                <CommandItem key={to} value={to} onSelect={run(() => navigate(to))}><Icon />{label}</CommandItem>
              ))}
            </CommandGroup>
          )}
          {hits.length > 0 && (
            <CommandGroup heading="Scan a region">
              {hits.map((r) => (
                <CommandItem key={r.code} value={`region-${r.code}`}
                  onSelect={run(() => {
                    const parts = r.code.split('.')
                    useSelection.getState().open(parts.slice(0, 3).map((_, i) => parts.slice(0, i + 1).join('.')), r.code)
                    navigate('/scan')
                  })}>
                  <MapPinIcon />
                  <span className="shrink-0">{r.name}</span>
                  <span className="truncate text-muted-foreground">{r.path.toReversed().join(', ')}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {(text.trim() || match(themeLabel) || showStop) && (
            <CommandGroup heading="Actions">
              {text.trim() && (
                <CommandItem value="find-places"
                  onSelect={run(() => { useFilters.getState().replace({ search: text.trim() }); navigate('/places') })}>
                  <MapPinIcon />Find places matching “{text.trim()}”
                </CommandItem>
              )}
              {showStop && (
                <CommandItem value="stop" onSelect={run(() => void api.stopJob().catch(showError('Could not stop the job')))}>
                  <SquareIcon />Stop the running job
                </CommandItem>
              )}
              {match(themeLabel) && (
                <CommandItem value="theme" onSelect={run(() => save({ theme: next }))}>
                  {next === 'dark' ? <MoonIcon /> : <SunIcon />}{themeLabel}
                </CommandItem>
              )}
              {palettes.map((k) => (
                <CommandItem key={k} value={`palette-${k}`} onSelect={run(() => save({ palette: k }))}><PaletteIcon />{paletteLabel(k)}</CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
