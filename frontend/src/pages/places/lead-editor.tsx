import { TargetIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Confirm } from '@/components/confirm'
import { StageMenu } from '@/components/stage-menu'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useChangeLeads } from '@/hooks/queries'
import type { LeadPatch, PlaceDetail } from '@/lib/types'

const SAVE_AFTER = 600

/** Turns a place into a lead, and keeps its stage, follow-up day and notes. */
export function LeadEditor({ p }: { p: PlaceDetail }) {
  const change = useChangeLeads()
  if (!p.lead_stage) {
    return (
      <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate({ add: [p.key] })}>
        <TargetIcon data-icon="inline-start" />Add to leads
      </Button>
    )
  }
  const save = (patch: LeadPatch) => change.mutate({ key: p.key, patch })
  return (
    <section aria-label="Lead" className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <StageMenu stage={p.lead_stage} name={p.name} onPick={(stage) => save({ stage })} />
        <RemoveLead p={p} />
      </div>
      <Field>
        <FieldLabel htmlFor="lead-follow-up">Follow up on</FieldLabel>
        {/* uncontrolled: a half-typed date must not be reset while it is being entered */}
        <Input id="lead-follow-up" type="date" min="2000-01-01" max="2099-12-31" defaultValue={p.lead_follow_up ?? ''}
          onChange={(e) => {
            const { value, validity } = e.target
            if (validity.valid) save({ follow_up: value || null })
          }} />
      </Field>
      <Notes initial={p.lead_notes ?? ''} onSave={(notes) => save({ notes })} />
    </section>
  )
}

/** Asks first when there are notes to lose. */
function RemoveLead({ p }: { p: PlaceDetail }) {
  const change = useChangeLeads()
  const [asking, setAsking] = useState(false)
  const remove = () => change.mutate({ remove: p.key })
  return (
    <>
      <Button size="sm" variant="ghost" disabled={change.isPending} onClick={() => (p.lead_notes ? setAsking(true) : remove())}>Remove</Button>
      <Confirm open={asking} onOpenChange={setAsking} destructive title="Remove this lead?" action="Remove lead"
        description={<>Your notes and the follow-up day for “{p.name}” are deleted. The place itself stays in your database.</>} onConfirm={remove} />
    </>
  )
}

/** Saves shortly after typing stops, and at once when the field or the panel is left. */
function Notes({ initial, onSave }: { initial: string; onSave: (notes: string) => void }) {
  const [text, setText] = useState(initial)
  const saved = useRef(initial)
  const flush = useRef(() => {})
  useEffect(() => {
    flush.current = () => {
      if (text === saved.current) return
      saved.current = text
      onSave(text)
    }
  })
  useEffect(() => {
    const timer = window.setTimeout(() => flush.current(), SAVE_AFTER)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => () => flush.current(), [])
  return (
    <Field>
      <FieldLabel htmlFor="lead-notes">Notes</FieldLabel>
      <Textarea id="lead-notes" maxLength={5000} placeholder="Who you spoke to, what they need…" value={text}
        onChange={(e) => setText(e.target.value)} onBlur={() => flush.current()} />
    </Field>
  )
}
