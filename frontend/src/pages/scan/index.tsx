import { ListIcon, MapIcon } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { PageHeader } from '@/components/page'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useSelection } from '@/store/selection'
import { RegionBrowser } from './region-browser'
import { RegionSearch } from './region-search'
import { SetupPanel } from './setup-panel'

const RegionMap = lazy(() => import('./region-map'))

export function ScanPage() {
  const view = useSelection((s) => s.view)
  const setView = useSelection((s) => s.setView)
  return (
    <>
      <PageHeader title="New scan">
        <ToggleGroup type="single" variant="outline" value={view} aria-label="Pick regions from" onValueChange={(v) => v && setView(v as typeof view)}>
          <ToggleGroupItem value="list"><ListIcon />List</ToggleGroupItem>
          <ToggleGroupItem value="map"><MapIcon />Map</ToggleGroupItem>
        </ToggleGroup>
        <RegionSearch />
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        {view === 'map' ? <Suspense fallback={<div className="flex-1" />}><RegionMap /></Suspense> : <RegionBrowser />}
        <SetupPanel />
      </div>
    </>
  )
}
