import { ChevronDownIcon, SearchIcon, XIcon } from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useJobs } from '@/hooks/queries'
import { toggleFamily } from '@/lib/dots'
import { dec, num, regionLabel } from '@/lib/format'
import { FAMILIES } from '@/lib/kinds'
import { useResolvedTheme } from '@/lib/theme'
import type { PlaceFilter } from '@/lib/types'
import { cn } from '@/lib/utils'
import { EMPTY, useFilters } from '@/store/filters'
import { FacetPicker } from './facet-picker'
import { ViewsMenu } from './views-menu'

const LEVELS = ['province', 'city', 'district', 'village'] as const
const LEVEL_LABEL = { province: 'Province', city: 'City', district: 'District', village: 'Village' }

function Trigger({ label, active, ...props }: { label: ReactNode; active: boolean } & React.ComponentProps<typeof Button>) {
  return (
    <Button variant="outline" size="sm" className={cn('max-w-56', active && 'border-primary/60')} {...props}>
      <span className="truncate">{label}</span><ChevronDownIcon data-icon="inline-end" />
    </Button>
  )
}

export function FilterBar() {
  const { filter: f, patch, replace } = useFilters()
  const active = Object.keys(f).length > 1 || !f.hide_closed
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-2.5">
      <InputGroup className="h-7 w-64">
        <InputGroupAddon><SearchIcon /></InputGroupAddon>
        <InputGroupInput aria-label="Search places" placeholder="Name, address or category…" value={f.search ?? ''}
          onChange={(e) => patch({ search: e.target.value })} />
      </InputGroup>
      <RegionFilter f={f} patch={patch} />
      <CategoryFilter f={f} patch={patch} />
      <KindFilter f={f} patch={patch} />
      <RatingFilter f={f} patch={patch} />
      <MoreFilter f={f} patch={patch} />
      <JobFilter f={f} patch={patch} />
      {f.box && <Button variant="outline" size="sm" className="border-primary/60" aria-label="Remove the area drawn on the map" onClick={() => patch({ box: undefined })}>Area on map<XIcon data-icon="inline-end" /></Button>}
      {active && <Button variant="ghost" size="sm" onClick={() => replace(EMPTY)}><XIcon data-icon="inline-start" />Clear</Button>}
      <ViewsMenu />
    </div>
  )
}

type Props = { f: PlaceFilter; patch: (p: Partial<PlaceFilter>) => void }

export function RegionFilter({ f, patch }: Props) {
  const [open, setOpen] = useState(false)
  const deepest = LEVELS.findLast((l) => f[l])
  const [tab, setTab] = useState<string>('city')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Trigger label={deepest ? regionLabel(f[deepest]!) : 'Region'} active={!!deepest} /></PopoverTrigger>
      <PopoverContent align="start" className="w-88 p-0">
        <Tabs value={tab} onValueChange={setTab} className="gap-0">
          <TabsList variant="line" className="w-full border-b">
            {LEVELS.map((l) => (
              <TabsTrigger key={l} value={l}>{LEVEL_LABEL[l]}{f[l] && <span className="size-1.5 rounded-full bg-primary" aria-label="set" />}</TabsTrigger>
            ))}
          </TabsList>
          {LEVELS.map((l, i) => (
            <TabsContent key={l} value={l}>
              <FacetPicker level={l} filter={f} value={f[l]} placeholder={`Find a ${LEVEL_LABEL[l].toLowerCase()}…`}
                onPick={(v) => {
                  patch({ [l]: v })
                  if (v && i < 3) setTab(LEVELS[i + 1])
                  else if (v) setOpen(false)
                }} />
            </TabsContent>
          ))}
        </Tabs>
      </PopoverContent>
    </Popover>
  )
}

export function CategoryFilter({ f, patch }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Trigger label={f.category ?? 'Category'} active={!!f.category} /></PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <FacetPicker level="category" filter={f} value={f.category} placeholder="Find a category…"
          onPick={(category) => { patch({ category }); setOpen(false) }} />
      </PopoverContent>
    </Popover>
  )
}

/** The same switches as the legend on the map, so the table can use them too. */
function KindFilter({ f, patch }: Props) {
  const theme = useResolvedTheme()
  const hide = f.hide_kinds ?? []
  const on = FAMILIES.filter((g) => !g.kinds.every((k) => hide.includes(k)))
  const label = on.length === FAMILIES.length ? 'Kind' : on.map((g) => g.label).join(', ') || 'No kind'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Trigger label={label} active={hide.length > 0} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuGroup>
          {FAMILIES.map((g) => (
            <DropdownMenuCheckboxItem key={g.label} checked={on.includes(g)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => patch({ hide_kinds: toggleFamily(hide, g.kinds) })}>
              <span className="size-2.5 rounded-full" style={{ background: g[theme] }} />{g.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RatingFilter({ f, patch }: Props) {
  const parts = [f.min_rating && `${dec(f.min_rating)}+ stars`, f.min_reviews && `${num(f.min_reviews)}+ reviews`, f.min_score && `Score ${f.min_score}+`].filter(Boolean)
  return (
    <Popover>
      <PopoverTrigger asChild><Trigger label={parts.join(', ') || 'Rating and score'} active={parts.length > 0} /></PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <FieldGroup>
          <Field>
            <FieldLabel id="min-rating" className="justify-between">
              Minimum rating <span className="tabular-nums">{f.min_rating ? dec(f.min_rating) : 'Any'}</span>
            </FieldLabel>
            <Slider aria-labelledby="min-rating" min={0} max={5} step={0.5} value={[f.min_rating ?? 0]} onValueChange={([v]) => patch({ min_rating: v })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="min-reviews">Minimum reviews</FieldLabel>
            <Input id="min-reviews" type="number" min={0} inputMode="numeric" placeholder="Any" value={f.min_reviews ?? ''}
              onChange={(e) => patch({ min_reviews: Math.max(0, Math.floor(Number(e.target.value))) || undefined })} />
          </Field>
          <Field>
            <FieldLabel id="min-score" className="justify-between">
              Minimum lead score <span className="tabular-nums">{f.min_score || 'Any'}</span>
            </FieldLabel>
            <Slider aria-labelledby="min-score" min={0} max={100} step={5} value={[f.min_score ?? 0]} onValueChange={([v]) => patch({ min_score: v })} />
          </Field>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

function MoreFilter({ f, patch }: Props) {
  const on = [f.has_phone && 'Phone', f.has_email && 'Email', f.website === 'yes' && 'Website', f.website === 'no' && 'No website',
    f.unclaimed && 'Unclaimed', f.lead === 'yes' && 'Leads', f.only_closed ? 'Closed' : !f.hide_closed && 'Including closed',
    f.shared_phone && 'Shared phone', f.stale_days && `Not seen for ${f.stale_days} days`].filter(Boolean)
  const item = (label: string, checked: boolean, change: Partial<PlaceFilter>) => (
    <DropdownMenuCheckboxItem checked={checked} onSelect={(e) => e.preventDefault()} onCheckedChange={() => patch(change)}>{label}</DropdownMenuCheckboxItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Trigger label={on.join(', ') || 'Contact and status'} active={on.length > 0} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Contact</DropdownMenuLabel>
          {item('Has a phone number', !!f.has_phone, { has_phone: !f.has_phone })}
          {item('Has an email', !!f.has_email, { has_email: !f.has_email })}
          {item('Has a website', f.website === 'yes', { website: f.website === 'yes' ? undefined : 'yes' })}
          {item('Has no website', f.website === 'no', { website: f.website === 'no' ? undefined : 'no' })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Status</DropdownMenuLabel>
          {item('Unclaimed on Google', !!f.unclaimed, { unclaimed: !f.unclaimed })}
          {item('In your leads', f.lead === 'yes', { lead: f.lead === 'yes' ? undefined : 'yes' })}
          {item('Hide closed places', f.hide_closed, { hide_closed: !f.hide_closed, only_closed: undefined })}
          {item('Only closed places', !!f.only_closed, { only_closed: !f.only_closed, hide_closed: !!f.only_closed })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Tidy up</DropdownMenuLabel>
          {item('Same phone as another place', !!f.shared_phone, { shared_phone: !f.shared_phone })}
          {[30, 90, 180].map((d) => <Fragment key={d}>{item(`Not seen for ${d} days`, f.stale_days === d, { stale_days: f.stale_days === d ? undefined : d })}</Fragment>)}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function JobFilter({ f, patch }: Props) {
  const jobs = useJobs()
  const scans = jobs.data?.filter((j) => j.mode === 'full_scan' || j.mode === 'keyword') ?? []
  if (!scans.length) return null
  const current = scans.find((j) => j.id === f.job_id)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Trigger label={current ? `#${current.id} ${current.name}` : 'Found by job'} active={!!current} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 w-88 overflow-y-auto">
        <DropdownMenuGroup>
          {scans.map((j) => (
            <DropdownMenuCheckboxItem key={j.id} checked={j.id === f.job_id} onCheckedChange={(on) => patch({ job_id: on ? j.id : undefined })}>
              <span className="text-muted-foreground tabular-nums">#{j.id}</span><span className="truncate">{j.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
