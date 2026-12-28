import { BookmarkIcon, Trash2Icon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useSaveSettings, useSettings } from '@/hooks/queries'
import { useFilters } from '@/store/filters'

const MOST = 50

/** Filters worth keeping, together with their sorting. */
export function ViewsMenu() {
  const views = useSettings().views
  const save = useSaveSettings()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const wanted = name.trim()
  const exists = views.some((v) => v.name === wanted)
  const full = !exists && views.length >= MOST
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!wanted || full) return
    const { filter, order, desc } = useFilters.getState()
    save({ views: [...views.filter((v) => v.name !== wanted), { name: wanted, filter, order, desc }].sort((a, b) => a.name.localeCompare(b.name)) })
    setName('')
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" className="ml-auto"><BookmarkIcon data-icon="inline-start" />Saved filters</Button></PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-2 p-2">
        {views.length === 0 ? <p className="px-2 pt-1 text-sm text-muted-foreground">Set some filters, then save them here to use them again.</p> : (
          <ul className="max-h-72 overflow-y-auto">
            {views.map((v) => (
              <li key={v.name} className="group flex items-center rounded-md hover:bg-accent">
                <button type="button" onClick={() => { useFilters.getState().open(v); setOpen(false) }}
                  className="h-8 min-w-0 flex-1 truncate rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">{v.name}</button>
                <Button variant="ghost" size="icon-sm" aria-label={`Delete the saved filter ${v.name}`} onClick={() => save({ views: views.filter((o) => o !== v) })}><Trash2Icon /></Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={submit} className="flex gap-2 border-t pt-2">
          <Input aria-label="Name for the current filters" placeholder="Name the current filters…" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" disabled={!wanted || full}>{exists ? 'Replace' : 'Save'}</Button>
        </form>
        {full && <p className="px-2 pb-1 text-xs text-muted-foreground">You can keep {MOST} filters. Delete one first.</p>}
      </PopoverContent>
    </Popover>
  )
}
