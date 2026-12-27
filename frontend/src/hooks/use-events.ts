import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { onExport } from '@/components/export-toast'
import { token } from '@/lib/api'
import type { JobArea } from '@/lib/types'
import { type LiveEvent, useLive } from '@/store/live'

/** Keeps one socket open, retrying forever, and routes events to the store and the query cache. */
export function useEvents() {
  const client = useQueryClient()
  useEffect(() => {
    let socket: WebSocket
    let retry: number | undefined
    let flush: number | undefined
    let buffer: LiveEvent[] = []
    let closed = false

    const drain = () => {
      flush = undefined
      const events = buffer
      buffer = []
      useLive.getState().apply(events)
    }

    const handle = (e: LiveEvent) => {
      if (e.type === 'export') return onExport(e.data)
      if (e.type === 'area') {
        const { job_id, ...area } = e.data
        client.setQueryData<JobArea[]>(['job-areas', job_id], (old) =>
          old?.map((a) => (a.code === area.code ? { ...a, ...area } : a)),
        )
        return
      }
      buffer.push(e)
      flush ??= window.setTimeout(drain, 120)
      if (e.type === 'phase' || e.type === 'snapshot') void client.invalidateQueries({ queryKey: ['status'] })
      if (e.type === 'runner') void client.invalidateQueries({ queryKey: ['jobs'] })
      if (e.type === 'job_finished') {
        for (const key of ['jobs', 'regions', 'stats', 'places', 'place-count', 'facets', 'job-areas'])
          void client.invalidateQueries({ queryKey: [key] })
      }
    }

    const open = () => {
      socket = new WebSocket(`ws://${location.host}/api/events?token=${encodeURIComponent(token)}`)
      socket.onopen = () => useLive.getState().setConnected(true)
      socket.onmessage = (m) => handle(JSON.parse(m.data))
      socket.onclose = () => {
        useLive.getState().setConnected(false)
        if (!closed) retry = window.setTimeout(open, 1000)
      }
    }
    open()
    return () => {
      closed = true
      clearTimeout(retry)
      clearTimeout(flush)
      socket.close()
    }
  }, [client])
}
