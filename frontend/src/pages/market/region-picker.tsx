import { useQuery } from '@tanstack/react-query'
import { ChevronDownIcon, MapPinIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useDebounced } from '@/hooks/use-debounced'
import { api } from '@/lib/api'

export function RegionPicker({ onPick }: { onPick: (code: string) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 150)
  const hits = useQuery({
    queryKey: ['region-search', q], queryFn: ({ signal }) => api.searchRegions(q, signal), enabled: open && q.length >= 2, placeholderData: (old) => old,
  })
  const pick = (code: string) => {
    onPick(code)
    setOpen(false)
    setText('')
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm"><MapPinIcon data-icon="inline-start" />Go to region<ChevronDownIcon data-icon="inline-end" /></Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-88 p-0">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Find a city, district or village…" value={text} onValueChange={setText} />
          <CommandList>
            {q.length >= 2 && hits.data && <CommandEmpty>No region with that name.</CommandEmpty>}
            <CommandGroup>
              <CommandItem value="all" onSelect={() => pick('')}>All Indonesia</CommandItem>
              {q.length >= 2 && hits.data?.map((r) => (
                <CommandItem key={r.code} value={r.code} onSelect={() => pick(r.code)}>
                  <span className="shrink-0">{r.name}</span>
                  <span className="truncate text-muted-foreground">{r.path.toReversed().join(', ')}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
