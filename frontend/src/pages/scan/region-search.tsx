import { useQuery } from '@tanstack/react-query'
import { SearchIcon } from 'lucide-react'
import { useState } from 'react'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useDebounced } from '@/hooks/use-debounced'
import { api } from '@/lib/api'
import { useSelection } from '@/store/selection'

const LEVEL = ['Province', 'City', 'District', 'Village']

export function RegionSearch() {
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const q = useDebounced(text.trim(), 150)
  const hits = useQuery({
    queryKey: ['region-search', q],
    queryFn: ({ signal }) => api.searchRegions(q, signal),
    enabled: q.length >= 2,
    placeholderData: (old) => old,
  })
  const open = focused && q.length >= 2 && hits.data !== undefined

  const pick = (code: string) => {
    const parts = code.split('.')
    useSelection.getState().open(parts.slice(0, 3).map((_, i) => parts.slice(0, i + 1).join('.')), code)
    setText('')
  }
  return (
    <Command shouldFilter={false} loop className="w-80 overflow-visible bg-transparent p-0">
      <Popover open={open}>
        <PopoverAnchor asChild>
          <InputGroup>
            <InputGroupAddon><SearchIcon /></InputGroupAddon>
            <InputGroupInput aria-label="Find a region" placeholder="Find a city, district or village…" value={text}
              onChange={(e) => setText(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setText('')
                if (e.key === 'Enter' && hits.data?.[0] && !document.querySelector('[cmdk-item][data-selected=true]')) pick(hits.data[0].code)
              }} />
          </InputGroup>
        </PopoverAnchor>
        <PopoverContent align="end" className="w-96 p-0" onOpenAutoFocus={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}>
          <CommandList>
            <CommandEmpty>No region with that name.</CommandEmpty>
            {!!hits.data?.length && (
              <CommandGroup>
                {hits.data.map((r) => (
                  <CommandItem key={r.code} value={r.code} onSelect={() => pick(r.code)}>
                    <div className="min-w-0">
                      <div className="truncate">{r.name}</div>
                      <div className="truncate text-xs text-muted-foreground">{r.path.toReversed().join(', ') || 'Indonesia'}</div>
                    </div>
                    <CommandShortcut className="tracking-normal">{LEVEL[r.level]}</CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </PopoverContent>
      </Popover>
    </Command>
  )
}
