import { ActivityIcon, CalendarClockIcon, HardDriveIcon, HistoryIcon, LayoutDashboardIcon, MapPinnedIcon, SearchIcon, Settings2Icon, StoreIcon, TableIcon, TargetIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useLeads, useStats, useStatus, useStorage } from '@/hooks/queries'
import { useSwitchDemo } from '@/hooks/use-demo'
import { num, size } from '@/lib/format'
import { isDue } from '@/lib/leads'
import { cn } from '@/lib/utils'
import { useLive } from '@/store/live'

export const NAV = [
  { to: '/dashboard', label: 'Dashboard', Icon: LayoutDashboardIcon },
  { to: '/scan', label: 'New scan', Icon: MapPinnedIcon },
  { to: '/live', label: 'Live', Icon: ActivityIcon },
  { to: '/places', label: 'Places', Icon: TableIcon },
  { to: '/leads', label: 'Leads', Icon: TargetIcon },
  { to: '/market', label: 'Market', Icon: StoreIcon },
  { to: '/jobs', label: 'Jobs', Icon: HistoryIcon },
  { to: '/schedules', label: 'Schedules', Icon: CalendarClockIcon },
  { to: '/storage', label: 'Storage', Icon: HardDriveIcon },
  { to: '/settings', label: 'Settings', Icon: Settings2Icon },
]

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const running = useLive((s) => s.runner.job_id !== null)
  const queued = useLive((s) => s.runner.queue.length)
  const stats = useStats()
  const storage = useStorage()
  const due = useLeads().data?.filter((l) => isDue(l)).length ?? 0
  const demo = useStatus().data?.demo
  const switchDemo = useSwitchDemo()
  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Logo className="size-7 shrink-0" />
        <span className="text-sm leading-tight font-semibold text-sidebar-accent-foreground">Google Maps Scraper</span>
      </div>
      <button type="button" onClick={onSearch}
        className="mx-3 mb-3 flex h-8 items-center gap-2 rounded-md border border-sidebar-border px-2.5 text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring">
        <SearchIcon className="size-3.5" /> Go to… <Kbd className="ml-auto">Ctrl K</Kbd>
      </button>
      <nav aria-label="Main" className="flex flex-col gap-0.5 px-3">
        {NAV.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to}
            className={({ isActive }) =>
              cn('flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring',
                isActive && 'bg-sidebar-accent text-sidebar-accent-foreground')}>
            <Icon className="size-4" />
            {label}
            {to === '/live' && running && (
              <span className="ml-auto size-2 animate-pulse rounded-full bg-primary" role="img" aria-label="A job is running" />
            )}
            {to === '/leads' && due > 0 && <span className="ml-auto text-xs tabular-nums">{num(due)} due</span>}
            {to === '/jobs' && queued > 0 && <span className="ml-auto text-xs tabular-nums">{queued} queued</span>}
          </NavLink>
        ))}
      </nav>
      {demo && (
        <div className="mx-3 mt-auto flex flex-col gap-2 rounded-md border border-primary/40 bg-primary/10 p-3 text-xs">
          <p><span className="font-semibold text-sidebar-accent-foreground">Demo mode.</span> Every place here is invented, and scans never contact Google.</p>
          <Button size="xs" variant="outline" disabled={running || switchDemo.isPending} onClick={() => switchDemo.mutate(false)}
            title={running ? 'Stop the running job first' : undefined}>Back to my data</Button>
        </div>
      )}
      <div className={cn('flex flex-col px-5 py-4', !demo && 'mt-auto')}>
        <span className="text-lg font-semibold tracking-tight text-sidebar-accent-foreground tabular-nums">
          {stats.data ? num(stats.data.places) : '…'}
        </span>
        <span className="text-xs">{demo ? 'demo places' : 'places collected'}{storage.data && `, ${size(storage.data.total)}`}</span>
      </div>
    </aside>
  )
}
