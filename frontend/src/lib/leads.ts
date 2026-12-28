import { regionLabel, safeUrl, today, whatsappUrl } from './format'
import type { Lead, LeadStage } from './types'

export const STAGES: Record<LeadStage, string> = {
  new: 'New', contacted: 'Contacted', interested: 'Interested', won: 'Won', lost: 'Lost',
}
export const STAGE_KEYS = Object.keys(STAGES) as LeadStage[]

export const isClosed = (stage: LeadStage) => stage === 'won' || stage === 'lost'

/** Time to get back to them: the follow-up day has come and the deal is still open. */
export const isDue = (l: Pick<Lead, 'lead_stage' | 'lead_follow_up'>, day = today()) =>
  !isClosed(l.lead_stage) && l.lead_follow_up !== null && l.lead_follow_up <= day

type Contact = Pick<Lead, 'name' | 'category' | 'city' | 'phone' | 'whatsapp'>

export const fillMessage = (template: string, p: Contact) =>
  template.replace(/\{(name|category|city)\}/g, (_, k: 'name' | 'category' | 'city') => (k === 'city' ? regionLabel(p.city ?? '') : (p[k] ?? '')))
    .replace(/ {2,}/g, ' ').trim()

/** A WhatsApp chat with the message filled in. Links scraped from a website keep working even when they hold no number. */
export function chatUrl(p: Contact, template: string): string | undefined {
  const link = safeUrl(p.whatsapp)
  const number = whatsappUrl(link?.match(/(?:wa\.me\/|phone=)\+?(\d+)/)?.[1]) ?? (link ? undefined : whatsappUrl(p.phone))
  const text = fillMessage(template, p)
  return number && text ? `${number}?text=${encodeURIComponent(text)}` : (number ?? link)
}

/** Leads per stage: the earliest follow-up first, then the best score. */
export function byStage(leads: Lead[]): Record<LeadStage, Lead[]> {
  const out: Record<LeadStage, Lead[]> = { new: [], contacted: [], interested: [], won: [], lost: [] }
  for (const l of leads) out[l.lead_stage].push(l)
  for (const list of Object.values(out)) {
    list.sort((a, b) => (a.lead_follow_up ?? '9').localeCompare(b.lead_follow_up ?? '9') || b.lead_score - a.lead_score)
  }
  return out
}
