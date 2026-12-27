import { PageHeader } from '@/components/page'
import { RegionBrowser } from './region-browser'
import { RegionSearch } from './region-search'
import { SetupPanel } from './setup-panel'

export function ScanPage() {
  return (
    <>
      <PageHeader title="New scan"><RegionSearch /></PageHeader>
      <div className="flex min-h-0 flex-1">
        <RegionBrowser />
        <SetupPanel />
      </div>
    </>
  )
}
