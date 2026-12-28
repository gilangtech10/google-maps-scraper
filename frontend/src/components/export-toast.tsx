import { toast } from 'sonner'
import { Progress } from '@/components/ui/progress'
import { api } from '@/lib/api'
import { num, size } from '@/lib/format'
import type { ExportEvent } from '@/lib/types'

const WORDS = {
  export: { running: 'Exporting', done: 'Exported', failed: 'Export failed', cancelled: 'Export cancelled', undone: 'No file was saved.', unit: 'places' },
  backup: { running: 'Backing up to', done: 'Backed up', failed: 'Backup failed', cancelled: 'Backup cancelled', undone: 'No file was saved.', unit: 'records' },
  restore: { running: 'Restoring', done: 'Restored', failed: 'Nothing was restored', cancelled: 'Restore cancelled', undone: 'Your data is as it was.', unit: 'records' },
  clean: { running: 'Cleaning up', done: 'Clean-up finished', failed: 'Clean-up failed', cancelled: 'Clean-up cancelled', undone: 'Your places are as they were.', unit: '' },
}

/** One toast per export, backup or restore, updated in place from "running" to its final state. */
export function onExport(e: ExportEvent) {
  const id = `export-${e.id}`
  const words = WORDS[e.kind]
  if (e.kind === 'clean' && e.state === 'running') {
    toast.loading(words.running, { id, duration: Infinity, description: 'Lists and maps wait until this is done.' })
  } else if (e.kind === 'clean' && e.state === 'done') {
    toast.success(words.done, { id, duration: 12_000, description: e.freed ? `${size(e.freed)} is free again.` : 'There was nothing left to free.' })
  } else if (e.state === 'running') {
    toast.loading(`${words.running} ${e.file}`, {
      id,
      duration: Infinity,
      description: (
        <div className="flex w-64 flex-col gap-1.5 pt-1">
          <Progress value={(e.done / Math.max(1, e.total)) * 100} aria-label="Progress" />
          <span className="tabular-nums">{num(e.done)} of {num(e.total)} {words.unit}</span>
        </div>
      ),
      action: { label: 'Cancel', onClick: (ev) => { ev.preventDefault(); void api.cancelExport(e.id) } },
    })
  } else if (e.state === 'done') {
    toast.success(`${words.done} ${num(e.done)} ${words.unit}`, {
      id,
      duration: 12_000,
      description: e.bytes === undefined || e.kind === 'restore' ? e.file : `${e.file}, ${size(e.bytes)}`,
      action: {
        label: 'Show in folder',
        onClick: () => void api.revealExport(e.id).catch((x: Error) => toast.error(x.message)),
      },
    })
  } else if (e.state === 'cancelled') {
    toast.info(words.cancelled, { id, duration: 4000, description: words.undone, action: undefined })
  } else {
    toast.error(words.failed, { id, duration: 15_000, description: e.error, action: undefined })
  }
}
