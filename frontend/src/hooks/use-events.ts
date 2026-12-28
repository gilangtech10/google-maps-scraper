import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { onExport } from '@/components/export-toast'
import { token } from '@/lib/api'
import type { JobArea, Status } from '@/lib/types'
import { EMPTY, useFilters } from '@/store/filters'
import { EMPTY_FINDER, useFinder } from '@/store/leads'
import { EMPTY_MARKET, useMarket } from '@/store/market'
import { INITIAL, type LiveEvent, useLive } from '@/store/live'
import { useSelection } from '@/store/selection'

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
      if (e.type === 'export') {
        if ((e.data.kind === 'restore' || e.data.kind === 'clean') && e.data.state === 'done') void client.invalidateQueries()
        return onExport(e.data)
      }
      if (e.type === 'schedule') {
        void client.invalidateQueries({ queryKey: ['schedules'] })
        toast.info(e.data.outcome === 'running' ? 'A scheduled scan has started' : 'A scheduled scan joined the queue', { description: e.data.name })
        return
      }
      if (e.type === 'area') {
        const { job_id, ...area } = e.data
        client.setQueryData<JobArea[]>(['job-areas', job_id], (old) =>
          old?.map((a) => (a.code === area.code ? { ...a, ...area } : a)),
        )
        return
      }
      if (e.type === 'phase' && e.data.phase === 'ready') {
        // a different database may be open now (demo mode): forget everything read from the last one
        client.removeQueries({ predicate: (q) => !['status', 'options', 'province-outlines'].includes(q.queryKey[0] as string) })
      }
      if (e.type === 'phase' && e.data.phase === 'starting') {
        client.setQueryData<Status>(['status'], (s) => s && { ...s, phase: 'starting' }) // back to the splash screen
        useLive.setState({ ...INITIAL, connected: true })
        useFilters.getState().replace(EMPTY)
        useMarket.setState(EMPTY_MARKET)
        useFinder.setState({ filter: EMPTY_FINDER, selected: null })
        useSelection.getState().clear()
      }
      buffer.push(e)
      flush ??= window.setTimeout(drain, 120)
      if (e.type === 'phase' || e.type === 'snapshot') void client.invalidateQueries({ queryKey: ['status'] })
      if (e.type === 'runner') void client.invalidateQueries({ queryKey: ['jobs'] })
      if (e.type === 'job_finished') {
        for (const key of ['jobs', 'schedules', 'market', 'regions', 'region-shapes', 'stats', 'storage', 'overview', 'leads', 'places', 'place-count', 'place-points', 'facets', 'job-areas'])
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
