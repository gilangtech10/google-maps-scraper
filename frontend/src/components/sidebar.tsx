import { ActivityIcon, HistoryIcon, MapPinnedIcon, SearchIcon, Settings2Icon, TableIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { Logo } from '@/components/logo'
import { Kbd } from '@/components/ui/kbd'
import { useStats } from '@/hooks/queries'
import { num } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useLive } from '@/store/live'

export const NAV = [
  { to: '/scan', label: 'New scan', Icon: MapPinnedIcon },
  { to: '/live', label: 'Live', Icon: ActivityIcon },
  { to: '/places', label: 'Places', Icon: TableIcon },
  { to: '/jobs', label: 'Jobs', Icon: HistoryIcon },
  { to: '/settings', label: 'Settings', Icon: Settings2Icon },
]

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const running = useLive((s) => s.runner.job_id !== null)
  const queued = useLive((s) => s.runner.queue.length)
  const stats = useStats()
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
            {to === '/jobs' && queued > 0 && <span className="ml-auto text-xs tabular-nums">{queued} queued</span>}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto flex flex-col px-5 py-4">
        <span className="text-lg font-semibold tracking-tight text-sidebar-accent-foreground tabular-nums">
          {stats.data ? num(stats.data.places) : '…'}
        </span>
        <span className="text-xs">places collected</span>
      </div>
    </aside>
  )
}
