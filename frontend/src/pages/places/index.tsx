import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { MapIcon, TableIcon } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { PageHeader } from '@/components/page'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useOptions, useStorage } from '@/hooks/queries'
import { useDebounced } from '@/hooks/use-debounced'
import { api } from '@/lib/api'
import { plural, size } from '@/lib/format'
import { useFilters } from '@/store/filters'
import { ColumnsMenu } from './columns-menu'
import { DetailPanel } from './detail-panel'
import { ExportMenu } from './export-menu'
import { FilterBar } from './filter-bar'
import { PlacesTable } from './places-table'
import { useLayout } from './use-layout'

const PlacesMap = lazy(() => import('./places-map'))

export function PlacesPage() {
  const view = useFilters((s) => s.view)
  const setView = useFilters((s) => s.setView)
  const options = useOptions()
  const live = useFilters((s) => s.filter)
  const selected = useFilters((s) => s.selected)
  const filter = useDebounced(live, 200)
  const count = useQuery({
    queryKey: ['place-count', filter],
    queryFn: ({ signal }) => api.countPlaces(filter, signal),
    placeholderData: keepPreviousData,
  })
  const each = useStorage().data?.per_place
  const layout = useLayout(options.data?.columns)
  if (!options.data || !layout) return null
  return (
    <>
      <PageHeader title="Places">
        <span className="mr-2 text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {count.isError ? 'Could not count' : count.data ? plural(count.data.count, 'place') : 'Counting…'}
          {each && !!count.data?.count && <span title="Roughly what these places take up on disk">, about {size(count.data.count * each)}</span>}
        </span>
        <ToggleGroup type="single" variant="outline" value={view} aria-label="Show places as" onValueChange={(v) => v && setView(v as typeof view)}>
          <ToggleGroupItem value="table"><TableIcon />Table</ToggleGroupItem>
          <ToggleGroupItem value="map"><MapIcon />Map</ToggleGroupItem>
        </ToggleGroup>
        {view === 'table' && <ColumnsMenu layout={layout} />}
        <ExportMenu filter={filter} columns={layout.visible.map((c) => c.key)} count={count.data?.count} />
      </PageHeader>
      <FilterBar />
      <div className="flex min-h-0 flex-1">
        {view === 'map' ? <Suspense fallback={<div className="flex-1" />}><PlacesMap filter={filter} count={count.isPlaceholderData ? undefined : count.data?.count} columns={layout.visible.map((c) => c.key)} /></Suspense>
          : <PlacesTable filter={filter} layout={layout} count={count.isPlaceholderData ? undefined : count.data?.count} />}
        {selected && <DetailPanel key={selected} placeKey={selected} onClose={() => useFilters.getState().select(null)} onOpen={useFilters.getState().select} />}
      </div>
    </>
  )
}
