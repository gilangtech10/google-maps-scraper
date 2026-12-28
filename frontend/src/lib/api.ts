import { type Bounds, decodePoints, type Shape } from './geo'
import type {
  AppSettings, Every, ExportEvent, Facet, FacetLevel, Job, JobArea, Lead, LeadPatch, Market, Options, Overview, PlaceCard, PlaceDetail, PlaceFilter, PlaceRow, Region,
  RegionHit, RunnerState, Schedule, Status, StorageUse,
} from './types'

/** The desktop shell writes a fresh token into the page on every launch; "dev" matches `app.py --serve`. */
export const token = document.querySelector<HTMLMetaElement>('meta[name="app-token"]')?.content ?? 'dev'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      headers: { 'X-App-Token': token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiError(0, 'The app’s background service is not responding. Restart the app.')
  }
  if (!res.ok) {
    const detail = await res.json().then((d) => d.detail, () => null)
    throw new ApiError(res.status, typeof detail === 'string' ? detail : `Request failed (${res.status})`)
  }
  return res
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await request(method, path, body, signal)
  return res.status === 204 ? (undefined as T) : res.json()
}

export interface RowsRequest {
  filter: PlaceFilter
  columns: string[]
  order: string
  desc: boolean
}
export interface NewJob {
  villages: string[]
  keywords: string[]
  depth: string
  find_emails: boolean
  fetch_details: boolean
}
type Started = { id: number; outcome: 'running' | 'queued' }
export type ExportFormat = 'csv' | 'xlsx' | 'geojson'

export const api = {
  status: () => call<Status>('GET', '/status'),
  stats: () => call<{ places: number }>('GET', '/stats'),
  overview: () => call<Overview>('GET', '/overview'),
  storage: () => call<StorageUse>('GET', '/storage'),
  cleanUp: (originals: boolean) => call<{ id: number }>('POST', '/storage/clean', { originals }),
  demo: (on: boolean) => call<Pick<Status, 'phase' | 'demo'>>('POST', '/demo', { on }),
  options: () => call<Options>('GET', '/options'),
  connect: () => call<Pick<Status, 'phase' | 'error'>>('POST', '/connect'),
  settings: (patch: Partial<AppSettings>) => call<AppSettings>('PATCH', '/settings', patch),
  quit: () => call('POST', '/quit'),

  marketAreas: (category: string, parent: string, signal?: AbortSignal) =>
    call<Market>('GET', `/market/areas?${new URLSearchParams({ category, parent })}`, undefined, signal),
  marketCategories: (parent: string, signal?: AbortSignal) => call<Market>('GET', `/market/categories?parent=${parent}`, undefined, signal),

  regions: (parent: string) => call<Region[]>('GET', `/regions?parent=${encodeURIComponent(parent)}`),
  searchRegions: (q: string, signal?: AbortSignal) =>
    call<RegionHit[]>('GET', `/regions/search?q=${encodeURIComponent(q)}`, undefined, signal),
  villages: (code: string) => call<string[]>('GET', `/regions/${code}/villages`),

  shapes: (q: { level: number; box?: Bounds } | { code: string }, signal?: AbortSignal) =>
    call<Shape[]>('GET', 'code' in q ? `/regions/shapes?code=${q.code}` : `/regions/shapes?level=${q.level}${q.box ? `&box=${q.box}` : ''}`, undefined, signal),

  jobs: () => call<Job[]>('GET', '/jobs'),
  jobAreas: (id: number) => call<JobArea[]>('GET', `/jobs/${id}/areas`),
  jobShapes: (id: number) => call<Shape[]>('GET', `/jobs/${id}/shapes`),
  createJob: (job: NewJob & { refresh: boolean }) => call<Started>('POST', '/jobs', job),
  resumeJob: (id: number) => call<{ outcome: Started['outcome'] }>('POST', `/jobs/${id}/resume`),
  stopJob: () => call<RunnerState>('POST', '/jobs/stop'),
  unqueueJob: (id: number) => call<RunnerState>('POST', `/jobs/${id}/unqueue`),
  deleteJob: (id: number) => call('DELETE', `/jobs/${id}`),

  schedules: () => call<Schedule[]>('GET', '/schedules'),
  createSchedule: (s: NewJob & { every: Every; time: string }) => call<{ id: number; next_at: string }>('POST', '/schedules', s),
  updateSchedule: (id: number, patch: Partial<Pick<Schedule, 'every' | 'time' | 'active'>>) => call<void>('PATCH', `/schedules/${id}`, patch),
  runSchedule: (id: number) => call<Started>('POST', `/schedules/${id}/run`),
  deleteSchedule: (id: number) => call<void>('DELETE', `/schedules/${id}`),

  places: (q: RowsRequest & { offset: number; limit: number }, signal?: AbortSignal) =>
    call<{ rows: PlaceRow[]; more: boolean }>('POST', '/places/query', q, signal),
  countPlaces: (f: PlaceFilter, signal?: AbortSignal) => call<{ count: number }>('POST', '/places/count', f, signal),
  points: async (f: PlaceFilter, signal?: AbortSignal) =>
    decodePoints(await (await request('POST', '/places/points', f, signal)).arrayBuffer()),
  facets: (level: FacetLevel, filter: PlaceFilter, signal?: AbortSignal) =>
    call<Facet[]>('POST', '/places/facets', { level, filter }, signal),
  deletePlaces: (filter: PlaceFilter, expect: number) => call<{ deleted: number }>('POST', '/places/delete', { filter, expect }),
  cards: (keys: string[], signal?: AbortSignal) => call<PlaceCard[]>('POST', '/places/cards', { keys }, signal),
  place: (key: string) => call<PlaceDetail>('GET', `/places/${encodeURIComponent(key)}`),
  fetchDetails: (key: string) => call<PlaceDetail>('POST', `/places/${encodeURIComponent(key)}/details`),
  fetchContacts: (key: string) => call<PlaceDetail>('POST', `/places/${encodeURIComponent(key)}/contacts`),

  leads: () => call<Lead[]>('GET', '/leads'),
  addLeads: (keys: string[]) => call<{ added: number }>('POST', '/leads', { keys }),
  addMatchingLeads: (f: PlaceFilter) => call<{ added: number }>('POST', '/leads/matching', f),
  updateLead: (key: string, patch: LeadPatch) => call<void>('PATCH', `/leads/${encodeURIComponent(key)}`, patch),
  deleteLead: (key: string) => call<void>('DELETE', `/leads/${encodeURIComponent(key)}`),

  export: (q: RowsRequest & { format: ExportFormat }) => call<{ id: number | null }>('POST', '/export', q),
  backup: () => call<{ id: number | null }>('POST', '/backup'),
  restore: () => call<{ id: number | null }>('POST', '/restore'),
  cancelExport: (id: ExportEvent['id']) => call('POST', `/export/${id}/cancel`),
  revealExport: (id: ExportEvent['id']) => call('POST', `/export/${id}/reveal`),
}
