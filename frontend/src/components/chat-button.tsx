import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useChangeLeads, useSettings } from '@/hooks/queries'
import { chatUrl } from '@/lib/leads'
import type { LeadStage } from '@/lib/types'

/** Opens WhatsApp with the saved message filled in. Sending it is always up to the user. */
export function ChatButton({ place: p, variant = 'secondary' }: {
  place: { key: string; name: string; category: string | null; city: string | null; phone: string | null; whatsapp: string | null; lead_stage: LeadStage | null }
  variant?: 'secondary' | 'ghost'
}) {
  const { message } = useSettings()
  const change = useChangeLeads()
  const url = chatUrl(p, message)
  if (!url) return null
  const opened = () => {
    if (p.lead_stage !== 'new') return
    toast(`Did you write to ${p.name}?`, {
      duration: 60_000, action: { label: 'Mark as contacted', onClick: () => change.mutate({ key: p.key, patch: { stage: 'contacted' } }) },
    })
  }
  return <Button asChild size="xs" variant={variant}><a href={url} target="_blank" rel="noreferrer" onClick={opened}>WhatsApp</a></Button>
}
