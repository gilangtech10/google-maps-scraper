import { create } from 'zustand'
import type { ExportEvent, JobArea, JobStatus, Phase, Progress, QueryEvent, RunnerState } from '@/lib/types'

const MAX_LOGS = 500
const MAX_QUERIES = 160

export type LiveEvent =
  | { type: 'snapshot'; data: { logs: string[]; queries: QueryEvent[]; progress: Progress | null; phase: Phase; runner: RunnerState } }
  | { type: 'phase'; data: { phase: Phase } }
  | { type: 'runner'; data: RunnerState }
  | { type: 'run_reset'; data: { job_id: number } }
  | { type: 'progress'; data: Progress }
  | { type: 'query'; data: QueryEvent }
  | { type: 'log'; data: string }
  | { type: 'area'; data: Pick<JobArea, 'code' | 'status' | 'queries' | 'found'> & { job_id: number } }
  | { type: 'job_finished'; data: { job_id: number; status: JobStatus } }
  | { type: 'schedule'; data: { name: string; outcome: 'running' | 'queued' } }
  | { type: 'export'; data: ExportEvent }
  | { type: 'close_requested'; data: object }

interface Live {
  connected: boolean
  runner: RunnerState
  jobId: number | null // the job on screen: running now, or the last one that ran
  outcome: JobStatus | null
  progress: Progress | null
  queries: QueryEvent[]
  logs: string[]
  closing: boolean
  setConnected: (v: boolean) => void
  setClosing: (v: boolean) => void
  apply: (e: LiveEvent[]) => void
}

type Data = Omit<Live, 'setConnected' | 'setClosing' | 'apply'>

export function reduce(s: Data, e: LiveEvent): Data {
  switch (e.type) {
    case 'snapshot':
      return { ...s, ...e.data, jobId: e.data.runner.job_id ?? e.data.progress?.job_id ?? null }
    case 'runner':
      return { ...s, runner: e.data, jobId: e.data.job_id ?? s.jobId }
    case 'run_reset':
      return { ...s, jobId: e.data.job_id, outcome: null, progress: null, queries: [], logs: [] }
    case 'progress':
      return { ...s, progress: e.data }
    case 'query':
      return { ...s, queries: [...s.queries, e.data].slice(-MAX_QUERIES) }
    case 'log':
      return { ...s, logs: [...s.logs, e.data].slice(-MAX_LOGS) }
    case 'job_finished':
      return e.data.job_id === s.jobId ? { ...s, outcome: e.data.status } : s
    case 'close_requested':
      return { ...s, closing: true }
    default:
      return s
  }
}

export const INITIAL: Data = {
  connected: false,
  runner: { job_id: null, queue: [], stopping: false, speed: 'Normal' },
  jobId: null,
  outcome: null,
  progress: null,
  queries: [],
  logs: [],
  closing: false,
}

export const useLive = create<Live>((set) => ({
  ...INITIAL,
  setConnected: (connected) => set({ connected }),
  setClosing: (closing) => set({ closing }),
  // events arrive in bursts; folding them into one update keeps React to a few renders per second
  apply: (events) => set((s) => events.reduce<Data>(reduce, s)),
}))
