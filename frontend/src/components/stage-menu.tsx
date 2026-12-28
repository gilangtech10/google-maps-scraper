import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { STAGE_KEYS, STAGES } from '@/lib/leads'
import type { LeadStage } from '@/lib/types'

export function StageMenu({ stage, name, size = 'sm', onPick }: {
  stage: LeadStage
  name: string
  size?: 'xs' | 'sm'
  onPick: (stage: LeadStage) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size={size} variant="outline" aria-label={`Stage of ${name}: ${STAGES[stage]}`}>
          {STAGES[stage]}<ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={stage} onValueChange={(v) => v !== stage && onPick(v as LeadStage)}>
          {STAGE_KEYS.map((s) => <DropdownMenuRadioItem key={s} value={s}>{STAGES[s]}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
