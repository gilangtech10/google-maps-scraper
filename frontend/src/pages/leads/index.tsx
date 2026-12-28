import { KanbanIcon, SearchIcon } from 'lucide-react'
import { PageHeader } from '@/components/page'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLeads } from '@/hooks/queries'
import { num } from '@/lib/format'
import { DetailPanel } from '@/pages/places/detail-panel'
import { ExportMenu } from '@/pages/places/export-menu'
import { useFinder } from '@/store/leads'
import { Finder } from './finder'
import { Pipeline } from './pipeline'

const EXPORT_COLUMNS = ['name', 'lead_stage', 'lead_follow_up', 'lead_notes', 'lead_score', 'category', 'phone', 'whatsapp', 'email',
  'website', 'rating', 'reviews', 'address', 'district', 'city', 'maps_link']

export function LeadsPage() {
  const { view, setView, selected, select } = useFinder()
  const leads = useLeads()
  return (
    <>
      <PageHeader title="Leads">
        <ToggleGroup type="single" variant="outline" value={view} aria-label="Show" onValueChange={(v) => v && setView(v as typeof view)}>
          <ToggleGroupItem value="find"><SearchIcon />Find</ToggleGroupItem>
          <ToggleGroupItem value="pipeline">
            <KanbanIcon />Pipeline{!!leads.data?.length && <span className="text-muted-foreground tabular-nums">{num(leads.data.length)}</span>}
          </ToggleGroupItem>
        </ToggleGroup>
        {view === 'pipeline' && <ExportMenu filter={{ lead: 'yes', hide_closed: false }} columns={EXPORT_COLUMNS} count={leads.data?.length} />}
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        {view === 'find' ? <Finder /> : <Pipeline />}
        {selected && <DetailPanel key={selected} placeKey={selected} onClose={() => select(null)} onOpen={select} />}
      </div>
    </>
  )
}
