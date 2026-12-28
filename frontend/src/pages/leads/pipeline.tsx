import { CalendarIcon, StickyNoteIcon, TargetIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { StageMenu } from '@/components/stage-menu'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { useChangeLeads, useLeads } from '@/hooks/queries'
import { dayOnly, num, regionLabel, safeUrl, today, whatsappUrl } from '@/lib/format'
import { byStage, isClosed, isDue, STAGE_KEYS, STAGES } from '@/lib/leads'
import type { Lead, LeadStage } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useFinder } from '@/store/leads'

const SHOWN = 50

/** One column per stage. Cards move by dragging or with the stage menu on each card. */
export function Pipeline() {
  const leads = useLeads()
  const change = useChangeLeads()
  const setView = useFinder((s) => s.setView)
  const [dragging, setDragging] = useState<Lead | null>(null)
  const [over, setOver] = useState<LeadStage | null>(null)
  // a card jumps to its new column at once, before the server has answered
  const moving = change.isPending && 'patch' in change.variables ? change.variables : null
  const stages = useMemo(() => byStage((leads.data ?? []).map((l) =>
    (moving?.patch.stage && l.key === moving.key ? { ...l, lead_stage: moving.patch.stage } : l))), [leads.data, moving])
  const move = (l: Lead, stage: LeadStage) => {
    if (stage !== l.lead_stage) change.mutate({ key: l.key, patch: { stage } })
  }

  if (leads.isError) return <p className="flex-1 p-5 text-sm text-destructive">{leads.error.message}</p>
  if (!leads.data) return <div className="grid flex-1 grid-cols-5 gap-3 p-5">{STAGE_KEYS.map((s) => <Skeleton key={s} />)}</div>
  if (!leads.data.length) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon"><TargetIcon /></EmptyMedia>
          <EmptyTitle>No leads yet</EmptyTitle>
          <EmptyDescription>Add places from Find, or open any place and choose Add to leads.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button onClick={() => setView('find')}>Find leads</Button></EmptyContent>
      </Empty>
    )
  }
  return (
    <div className="grid min-w-0 flex-1 auto-cols-[minmax(13rem,1fr)] grid-flow-col divide-x overflow-x-auto">
      {STAGE_KEYS.map((stage) => (
        <Column key={stage} stage={stage} leads={stages[stage]} over={dragging !== null && over === stage && dragging.lead_stage !== stage}
          onOver={() => setOver(stage)} onDrop={() => dragging && move(dragging, stage)}
          onDrag={(l) => { setDragging(l); setOver(null) }} onMove={move} />
      ))}
    </div>
  )
}

function Column({ stage, leads, over, onOver, onDrop, onDrag, onMove }: {
  stage: LeadStage
  leads: Lead[]
  over: boolean
  onOver: () => void
  onDrop: () => void
  onDrag: (lead: Lead | null) => void
  onMove: (lead: Lead, stage: LeadStage) => void
}) {
  const [shown, setShown] = useState(SHOWN)
  return (
    <section aria-label={STAGES[stage]} className={cn('flex min-h-0 flex-col', over && 'bg-accent/60')}
      onDragOver={(e) => { e.preventDefault(); onOver() }} onDrop={(e) => { e.preventDefault(); onDrop() }}>
      <h2 className="flex h-10 shrink-0 items-center justify-between px-3 text-sm font-medium">
        {STAGES[stage]}<span className="font-normal text-muted-foreground tabular-nums">{num(leads.length)}</span>
      </h2>
      <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-3">
        {leads.slice(0, shown).map((l) => <Card key={l.key} lead={l} onDrag={onDrag} onMove={onMove} />)}
        {leads.length > shown && <li><Button size="sm" variant="ghost" className="w-full" onClick={() => setShown(shown + SHOWN)}>Show more</Button></li>}
      </ul>
    </section>
  )
}

function Card({ lead: l, onDrag, onMove }: { lead: Lead; onDrag: (lead: Lead | null) => void; onMove: (lead: Lead, stage: LeadStage) => void }) {
  const selected = useFinder((s) => s.selected === l.key)
  const select = useFinder((s) => s.select)
  const chat = safeUrl(l.whatsapp) ?? whatsappUrl(l.phone)
  const due = isDue(l)
  return (
    <li draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.name); onDrag(l) }}
      onDragEnd={() => onDrag(null)}
      className={cn('flex shrink-0 cursor-grab flex-col gap-2 rounded-lg border bg-card p-3', selected && 'border-primary')}>
      <button type="button" aria-expanded={selected} onClick={() => select(selected ? null : l.key)}
        className="cursor-[inherit] rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="block text-sm leading-snug font-medium break-words">{l.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{[l.category, l.city && regionLabel(l.city)].filter(Boolean).join(', ')}</span>
        {l.phone && <span className="mt-1 block text-xs tabular-nums">{l.phone}</span>}
        {l.lead_follow_up && !isClosed(l.lead_stage) && (
          <span className={cn('mt-2 flex items-center gap-1.5 text-xs', due ? 'font-medium text-primary' : 'text-muted-foreground')}>
            <CalendarIcon className="size-3.5 shrink-0" />
            {l.lead_follow_up === today() ? 'Follow up today' : `${due ? 'Overdue since' : 'Follow up'} ${dayOnly(l.lead_follow_up)}`}
          </span>
        )}
        {l.lead_notes && (
          <span className="mt-2 flex gap-1.5 text-xs text-muted-foreground">
            <StickyNoteIcon className="size-3.5 shrink-0" /><span className="line-clamp-2 min-w-0 break-words">{l.lead_notes}</span>
          </span>
        )}
      </button>
      <div className="flex flex-wrap items-center gap-1.5">
        <StageMenu size="xs" stage={l.lead_stage} name={l.name} onPick={(s) => onMove(l, s)} />
        {chat && <Button asChild size="xs" variant="ghost"><a href={chat} target="_blank" rel="noreferrer">WhatsApp</a></Button>}
      </div>
    </li>
  )
}
