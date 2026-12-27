import { useMutation } from '@tanstack/react-query'
import { DownloadIcon, FileJsonIcon, FileSpreadsheetIcon, FileTextIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { showError } from '@/hooks/queries'
import { api, type ExportFormat } from '@/lib/api'
import { plural } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'
import { useFilters } from '@/store/filters'

const FORMATS: { format: ExportFormat; label: string; Icon: typeof FileTextIcon }[] = [
  { format: 'xlsx', label: 'Excel workbook', Icon: FileSpreadsheetIcon },
  { format: 'csv', label: 'CSV', Icon: FileTextIcon },
  { format: 'geojson', label: 'GeoJSON for maps', Icon: FileJsonIcon },
]

export function ExportMenu({ filter, columns, count }: { filter: PlaceFilter; columns: string[]; count: number | undefined }) {
  const { order, desc } = useFilters()
  const run = useMutation({
    mutationFn: (format: ExportFormat) => api.export({ format, filter, columns, order, desc }),
    onError: showError('Nothing was exported'),
  })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button disabled={!count || run.isPending}>
          {run.isPending ? <Spinner data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{plural(count ?? 0, 'place')}, {plural(columns.length, 'column')}</DropdownMenuLabel>
          {FORMATS.map(({ format, label, Icon }) => (
            <DropdownMenuItem key={format} onSelect={() => run.mutate(format)}><Icon />{label}</DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
