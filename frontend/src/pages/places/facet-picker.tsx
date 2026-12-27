import { useQuery } from '@tanstack/react-query'
import { CheckIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { num } from '@/lib/format'
import type { FacetLevel, PlaceFilter } from '@/lib/types'

const SHOWN = 100 // village lists can hold tens of thousands of entries; typing narrows them down

export function FacetPicker({ level, filter, value, placeholder, onPick }: {
  level: FacetLevel
  filter: PlaceFilter
  value: string | undefined
  placeholder: string
  onPick: (value: string | undefined) => void
}) {
  const [text, setText] = useState('')
  const above: PlaceFilter = {
    hide_closed: filter.hide_closed, job_id: filter.job_id,
    ...(level !== 'province' && { province: filter.province }),
    ...(['district', 'village', 'category'].includes(level) && { city: filter.city }),
    ...(['village', 'category'].includes(level) && { district: filter.district }),
    ...(level === 'category' && { village: filter.village }),
  }
  const facets = useQuery({ queryKey: ['facets', level, above], queryFn: ({ signal }) => api.facets(level, above, signal) })
  const matches = useMemo(() => {
    const q = text.trim().toLowerCase()
    return (facets.data ?? []).filter((f) => f.label.toLowerCase().includes(q))
  }, [facets.data, text])

  return (
    <Command shouldFilter={false}>
      <CommandInput placeholder={placeholder} value={text} onValueChange={setText} />
      <CommandList>
        {facets.isPending ? <div className="flex justify-center p-6"><Spinner /></div>
          : facets.isError ? <p className="p-4 text-sm text-destructive">{facets.error.message}</p>
          : <CommandEmpty>Nothing found.</CommandEmpty>}
        {matches.length > 0 && (
          <CommandGroup>
            {matches.slice(0, SHOWN).map((f) => (
              <CommandItem key={f.value} value={f.value}
                onSelect={() => onPick(f.value === value ? undefined : f.value)}>
                <span className="truncate">{f.label}</span>
                {f.value === value && <CheckIcon className="text-primary" />}
                <CommandShortcut className="tracking-normal tabular-nums">{num(f.count)}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {matches.length > SHOWN && (
          <p className="px-3 pb-2 text-xs text-muted-foreground">{num(matches.length - SHOWN)} more. Type to narrow the list.</p>
        )}
      </CommandList>
    </Command>
  )
}
