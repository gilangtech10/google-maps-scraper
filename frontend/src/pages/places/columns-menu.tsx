import { Columns3Icon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Layout } from './use-layout'

export function ColumnsMenu({ layout }: { layout: Layout }) {
  const [text, setText] = useState('')
  const shown = new Set(layout.visible.map((c) => c.key))
  const list = layout.columns.filter((c) => c.label.toLowerCase().includes(text.trim().toLowerCase()))
  return (
    <Popover onOpenChange={() => setText('')}>
      <PopoverTrigger asChild><Button variant="outline"><Columns3Icon data-icon="inline-start" />Columns</Button></PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2 p-2">
        <Input aria-label="Find a column" placeholder="Find a column…" value={text} onChange={(e) => setText(e.target.value)} />
        <ul className="max-h-80 overflow-y-auto">
          {list.map((c) => (
            <li key={c.key}>
              <label className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent">
                <Checkbox checked={shown.has(c.key)} disabled={shown.size === 1 && shown.has(c.key)} onCheckedChange={() => layout.toggle(c.key)} />
                {c.label}
              </label>
            </li>
          ))}
        </ul>
        <div className="flex gap-2 border-t pt-2">
          <Button size="sm" variant="ghost" className="flex-1" onClick={layout.showAll}>Show all</Button>
          <Button size="sm" variant="ghost" className="flex-1" onClick={layout.reset}>Reset layout</Button>
        </div>
        <p className="px-2 pb-1 text-xs text-muted-foreground">Drag a column header to move it. Exports use the same columns and order.</p>
      </PopoverContent>
    </Popover>
  )
}
