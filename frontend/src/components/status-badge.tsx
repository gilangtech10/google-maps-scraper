import { CheckIcon, ClockIcon, PauseIcon, XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { JobMode, JobStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

export const MODE_LABEL: Record<JobMode, string> = {
  full_scan: 'Full Scan', keyword: 'Keywords', details: 'Details', emails: 'Emails',
}
const STATUS = {
  pending: { label: 'Pending', Icon: ClockIcon, tone: 'text-muted-foreground' },
  paused: { label: 'Paused', Icon: PauseIcon, tone: 'text-warning' },
  completed: { label: 'Completed', Icon: CheckIcon, tone: 'text-success' },
  failed: { label: 'Failed', Icon: XIcon, tone: 'text-destructive' },
}

export function StatusBadge({ status, queued, stopping }: { status: JobStatus; queued?: boolean; stopping?: boolean }) {
  if (status === 'running') {
    return (
      <Badge variant="outline" className="gap-1.5 bg-card text-primary">
        <span className="size-1.5 animate-pulse rounded-full bg-current" />
        {stopping ? 'Stopping' : 'Running'}
      </Badge>
    )
  }
  const { label, Icon, tone } = STATUS[status]
  return (
    <Badge variant="outline" className={cn('bg-card', tone)}>
      <Icon data-icon="inline-start" />
      {queued ? 'In queue' : label}
    </Badge>
  )
}
