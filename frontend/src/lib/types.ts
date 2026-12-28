export type Phase = 'starting' | 'ready' | 'db_error'
export type JobMode = 'full_scan' | 'keyword' | 'details' | 'emails'
export type JobStatus = 'pending' | 'running' | 'paused' | 'completed' | 'failed'
export type AreaStatus = 'pending' | 'running' | 'saturated' | 'completed'
export type Theme = 'light' | 'dark' | 'system'
export type Palette = 'survey' | 'ocean' | 'plum' | 'sand' | 'graphite'

export interface RunnerState {
  job_id: number | null
  queue: number[]
  stopping: boolean
  speed: string
}

export interface TableLayout {
  order: string[]
  hidden: string[]
  sizes: Record<string, number>
}

/** A filter with its sorting, kept under a name. */
export interface SavedView {
  name: string
  filter: PlaceFilter
  order: string
  desc: boolean
}

/** Bytes on disk. */
export interface StorageUse {
  total: number
  free: number | null // on that drive
  places: number
  with_originals: number // places whose photos and reviews can be removed
  per_place: number | null
  parts: Record<'places' | 'originals' | 'indexes' | 'scans' | 'system', number>
}

export interface AppSettings {
  theme: Theme
  palette: Palette
  speed: string
  depth: string
  find_emails: boolean
  fetch_details: boolean
  street_map: boolean
  table: TableLayout | null
  views: SavedView[]
  message: string // WhatsApp text, with {name}, {category} and {city}
}

export interface Status {
  phase: Phase
  error: string | null
  database: { host: string; port: string; name: string; user: string; env_file: string | null }
  runner: RunnerState
  settings: AppSettings
  version: string
  demo: boolean
}

export type ColumnKind =
  | 'text' | 'number' | 'rating' | 'coord' | 'date' | 'bool' | 'url' | 'hours' | 'attributes' | 'ratings' | 'topics' | 'day' | 'stage'

export interface ColumnInfo {
  key: string
  label: string
  kind: ColumnKind
  default: boolean
  width: number
}

export interface Options {
  columns: ColumnInfo[]
  speeds: { name: string; rate: number }[]
  depths: { name: string; max_queries: number }[]
}

export interface Region {
  code: string
  name: string
  level: number
  villages: number
  scanned: number
  places: number
}

export interface RegionHit extends Region {
  path: string[]
}

export interface Job {
  id: number
  name: string
  mode: JobMode
  status: JobStatus
  found: number
  new: number
  requests: number
  queries_done: number
  queries_total: number
  villages_done: number
  villages_total: number
  created_at: string
  updated_at: string
  keywords: string[]
  depth: string | null
  location: string | null
}

export type Every = 1 | 7 | 30

export interface Schedule {
  id: number
  name: string
  every: Every
  time: string // "22:00", this computer's own time
  next_at: string
  active: boolean
  last: {
    id: number
    status: JobStatus
    started_at: string
    new: number
    closed: number
    risers: { key: string; name: string; gained: number }[]
  } | null
}

export interface JobArea {
  code: string
  name: string
  district: string
  status: AreaStatus
  queries: number
  found: number
}

export interface Progress {
  job_id: number
  mode: 'sapu' | 'keyword' | 'detail' | 'email'
  found: number
  new: number
  rate: number
  requests: number
  elapsed: number
  areas_total?: number
  areas_done?: number
  current?: string
  pending?: number
  items_total?: number
  items_done?: number
  items_ok?: number
}

export interface QueryEvent {
  code: string
  village: string
  keyword: string
  pages: number
  found: number
  new: number
  in_village: number
  new_in_village: number
  queries: number
  village_total: number
  points: [lng: number, lat: number, kind: number][]
}

export interface ExportEvent {
  id: number
  kind: 'export' | 'backup' | 'restore' | 'clean'
  state: 'running' | 'done' | 'failed' | 'cancelled'
  done: number
  total: number
  file: string
  folder?: string
  bytes?: number // of the finished file
  freed?: number
  error?: string
}

export interface PlaceFilter {
  search?: string
  job_id?: number
  province?: string
  city?: string
  district?: string
  village?: string
  category?: string
  min_rating?: number
  min_reviews?: number
  min_score?: number
  has_phone?: boolean
  has_email?: boolean
  website?: 'yes' | 'no'
  unclaimed?: boolean
  reachable?: boolean
  lead?: 'yes' | 'no'
  hide_closed: boolean
  hide_kinds?: number[] // see lib/kinds.ts
  only_closed?: boolean
  shared_phone?: boolean
  stale_days?: number // not seen by any scan for this long
  keys?: string[] // picked by hand
  box?: [west: number, south: number, east: number, north: number] // drawn on the map
}

export interface Overview {
  places: number
  closed: number
  open: number
  phone: number
  website: number
  email: number
  social: number
  whatsapp: number
  unclaimed: number
  leads: number
  villages: number
  scanned: number
  cities_total: number
  ratings: { from: number; count: number }[]
  weeks: { start: string; count: number }[]
  categories: { name: string; count: number }[]
  cities: { province: string; city: string; label: string; count: number }[]
}

export interface MarketRow {
  key: string // region code or category
  name: string
  places: number
  usual: number | null
  rating: number | null
  reviews_each: number | null
  weak: number | null
  no_website: number | null
  opening: boolean
  scanned?: number
  filter?: Partial<PlaceFilter>
}

export interface Market {
  scope: { code: string; path: { code: string; name: string }[]; scanned: number | null; filter: Partial<PlaceFilter> }
  rows: MarketRow[]
}

export type FacetLevel = 'province' | 'city' | 'district' | 'village' | 'category'

export interface Facet {
  value: string
  label: string
  count: number
}

export type PlaceRow = { key: string } & Record<string, unknown>

export type LeadStage = 'new' | 'contacted' | 'interested' | 'won' | 'lost'

export interface Lead {
  key: string
  name: string
  category: string | null
  city: string | null
  phone: string | null
  whatsapp: string | null
  email: string | null
  rating: number | null
  reviews: number | null
  status: PlaceDetail['status']
  lead_score: number
  lead_stage: LeadStage
  lead_follow_up: string | null
  lead_notes: string
}

/** The essentials of a place on the map. */
export type PlaceCard = Pick<PlaceDetail, 'key' | 'name' | 'category' | 'rating' | 'reviews' | 'phone' | 'website' | 'status' | 'lead_score' | 'lead_stage'>

export interface LeadPatch {
  stage?: LeadStage
  notes?: string
  follow_up?: string | null
}

/** `small` and `large` are links to Google, which stop working after a while. */
export interface Photo {
  small: string
  large: string
  street: boolean
}

export interface Review {
  name: string | null
  stars: number
  at: number | null
  text: string | null
  reply: string | null
  photos: Photo[]
}

export interface PlaceDetail {
  key: string
  kind: number
  photos: Photo[]
  top_reviews: Review[]
  name: string
  category: string | null
  categories: string | null
  address: string | null
  phone: string | null
  website: string | null
  email: string | null
  instagram: string | null
  facebook: string | null
  tiktok: string | null
  whatsapp: string | null
  rating: number | null
  reviews: number | null
  status: 'open' | 'permanently_closed' | 'temporarily_closed'
  unclaimed: boolean | null
  description: string | null
  owner_description: string | null
  owner: string | null
  price: string | null
  hours: Record<string, string> | null
  attributes: Record<string, string[]> | null
  rating_breakdown: number[] | null
  review_topics: [string, number][] | null
  reservation_link: string | null
  order_link: string | null
  maps_link: string
  lat: number | null
  lng: number | null
  city: string | null
  province: string | null
  details_at: string | null
  website_checked_at: string | null
  last_seen: string
  lead_score: number
  lead_stage: LeadStage | null
  lead_follow_up: string | null
  lead_notes: string | null
  same_phone: { key: string; name: string; lead_stage: LeadStage | null }[]
  history: { date: string; rating: number | null; reviews: number | null; status: PlaceDetail['status'] }[]
}
