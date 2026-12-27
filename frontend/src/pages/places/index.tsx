import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/page'
import { useOptions } from '@/hooks/queries'
import { useDebounced } from '@/hooks/use-debounced'
import { api } from '@/lib/api'
import { plural } from '@/lib/format'
import { useFilters } from '@/store/filters'
import { ColumnsMenu } from './columns-menu'
import { DetailPanel } from './detail-panel'
import { EnrichMenu } from './enrich-menu'
import { ExportMenu } from './export-menu'
import { FilterBar } from './filter-bar'
import { PlacesTable } from './places-table'
import { useLayout } from './use-layout'

export function PlacesPage() {
  const options = useOptions()
  const live = useFilters((s) => s.filter)
  const selected = useFilters((s) => s.selected)
  const filter = useDebounced(live, 200)
  const count = useQuery({
    queryKey: ['place-count', filter],
    queryFn: ({ signal }) => api.countPlaces(filter, signal),
    placeholderData: keepPreviousData,
  })
  const layout = useLayout(options.data?.columns)
  if (!options.data || !layout) return null
  return (
    <>
      <PageHeader title="Places">
        <span className="mr-2 text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {count.isError ? 'Could not count' : count.data ? plural(count.data.count, 'place') : 'Counting…'}
        </span>
        <ColumnsMenu layout={layout} />
        <EnrichMenu filter={filter} />
        <ExportMenu filter={filter} columns={layout.visible.map((c) => c.key)} count={count.data?.count} />
      </PageHeader>
      <FilterBar />
      <div className="flex min-h-0 flex-1">
        <PlacesTable filter={filter} layout={layout} />
        {selected && <DetailPanel key={selected} placeKey={selected} />}
      </div>
    </>
  )
}
