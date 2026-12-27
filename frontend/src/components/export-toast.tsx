import { toast } from 'sonner'
import { Progress } from '@/components/ui/progress'
import { api } from '@/lib/api'
import { num } from '@/lib/format'
import type { ExportEvent } from '@/lib/types'

/** One toast per export, updated in place from "running" to its final state. */
export function onExport(e: ExportEvent) {
  const id = `export-${e.id}`
  if (e.state === 'running') {
    toast.loading(`Exporting ${e.file}`, {
      id,
      duration: Infinity,
      description: (
        <div className="flex w-64 flex-col gap-1.5 pt-1">
          <Progress value={(e.done / Math.max(1, e.total)) * 100} aria-label="Export progress" />
          <span className="tabular-nums">{num(e.done)} of {num(e.total)} places</span>
        </div>
      ),
      action: { label: 'Cancel', onClick: (ev) => { ev.preventDefault(); void api.cancelExport(e.id) } },
    })
  } else if (e.state === 'done') {
    toast.success(`Exported ${num(e.done)} places`, {
      id,
      duration: 12_000,
      description: e.file,
      action: {
        label: 'Show in folder',
        onClick: () => void api.revealExport(e.id).catch((x: Error) => toast.error(x.message)),
      },
    })
  } else if (e.state === 'cancelled') {
    toast.info('Export cancelled', { id, duration: 4000, description: 'No file was saved.', action: undefined })
  } else {
    toast.error('Export failed', { id, duration: 15_000, description: e.error, action: undefined })
  }
}
