import { useInfiniteQuery } from '@tanstack/react-query'
import {
  type ColumnDef, columnOrderingFeature, columnResizingFeature, columnSizingFeature, tableFeatures, useTable,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDownIcon, ArrowUpIcon, SearchXIcon } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import type { PlaceFilter, PlaceRow } from '@/lib/types'
import { cn } from '@/lib/utils'
import { EMPTY, useFilters } from '@/store/filters'
import { Cell, isNumeric } from './cell'
import type { Layout } from './use-layout'

const PAGE = 200
const ROW = 38
const features = tableFeatures({ columnSizingFeature, columnResizingFeature, columnOrderingFeature })
const NO_ROWS: PlaceRow[] = []

/** Sorting, filtering and paging happen in PostgreSQL; only the rows on screen exist in the page. */
export function PlacesTable({ filter, layout }: { filter: PlaceFilter; layout: Layout }) {
  const { order, desc, sort, selected, select, replace } = useFilters()
  const { visible } = layout
  const keys = visible.map((c) => c.key)
  const box = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)

  // the column set, not its order, decides what has to be fetched
  const wanted = [...keys].sort()
  const query = useInfiniteQuery({
    queryKey: ['places', filter, order, desc, wanted],
    queryFn: ({ pageParam, signal }) => api.places({ filter, order, desc, columns: wanted, offset: pageParam, limit: PAGE }, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length * PAGE : undefined),
    placeholderData: (old) => old,
  })
  const rows = useMemo(() => query.data?.pages.flatMap((p) => p.rows) ?? NO_ROWS, [query.data])

  const columns = useMemo<ColumnDef<typeof features, PlaceRow>[]>(
    () => visible.map((c) => ({ id: c.key, accessorFn: (r) => r[c.key], header: c.label, size: layout.sizes[c.key] ?? c.width, minSize: 60, maxSize: 900 })),
    [visible, layout.sizes],
  )
  const table = useTable({ features, columns, data: rows, getRowId: (r) => r.key, columnResizeMode: 'onChange' })
  const resizing = table.state.columnResizing.isResizingColumn
  const sizing = table.state.columnSizing
  const { resize } = layout
  useEffect(() => {
    // save widths once the drag ends, then let the saved layout own them again
    if (!resizing && Object.keys(sizing).length) {
      resize(sizing)
      table.setColumnSizing({})
    }
  }, [resizing, sizing, resize, table])

  const width = table.getTotalSize()
  const tableRows = table.getRowModel().rows
  const virtual = useVirtualizer({
    count: tableRows.length, getScrollElement: () => box.current, estimateSize: () => ROW, overscan: 12, scrollPaddingStart: 40,
  })
  const items = virtual.getVirtualItems()
  const last = items.at(-1)?.index ?? 0
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && last >= rows.length - PAGE / 2) void fetchNextPage()
  }, [last, rows.length, hasNextPage, isFetchingNextPage, fetchNextPage])

  useEffect(() => { box.current?.scrollTo({ top: 0 }) }, [filter, order, desc])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return select(null)
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const at = rows.findIndex((r) => r.key === selected)
    const next = Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
    if (rows[next] && !query.isPlaceholderData) {
      select(rows[next].key)
      virtual.scrollToIndex(next)
    }
  }

  if (query.isError) return <p className="flex-1 p-5 text-sm text-destructive">{query.error.message}</p>
  if (query.isPending) return <div className="flex flex-1 flex-col gap-3 p-5">{Array.from({ length: 14 }, (_, i) => <Skeleton key={i} className="h-6" />)}</div>
  if (!rows.length) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
          <EmptyTitle>No places match</EmptyTitle>
          <EmptyDescription>Remove a filter, or scan the area you’re looking for.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button variant="outline" onClick={() => replace(EMPTY)}>Clear filters</Button></EmptyContent>
      </Empty>
    )
  }

  return (
    <div ref={box} role="grid" aria-label="Places" aria-rowcount={-1} tabIndex={0} onKeyDown={onKey}
      className={cn('min-w-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset',
        query.isPlaceholderData && 'opacity-60 transition-opacity delay-150')}>
      <div role="row" className="sticky top-0 z-10 flex h-10 border-b bg-card text-sm" style={{ width, minWidth: '100%' }}>
        {table.getHeaderGroups()[0].headers.map((h) => {
          const info = visible.find((c) => c.key === h.column.id)!
          const sorted = order === info.key
          return (
            <div key={h.id} role="columnheader" aria-sort={sorted ? (desc ? 'descending' : 'ascending') : 'none'}
              draggable={!resizing} style={{ width: h.getSize() }}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDragging(info.key) }}
              onDragEnd={() => { setDragging(null); setTarget(null) }}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); setTarget(info.key) } }}
              onDrop={() => dragging && layout.move(dragging, info.key)}
              className={cn('group relative flex shrink-0', dragging === info.key && 'opacity-40', target === info.key && dragging !== info.key && 'bg-accent')}>
              <button type="button" tabIndex={-1} onClick={() => sort(info.key)}
                className={cn('flex min-w-0 flex-1 items-center gap-1 px-3 font-medium hover:text-foreground',
                  sorted ? 'text-foreground' : 'text-muted-foreground', isNumeric(info.kind) && 'justify-end')}>
                <span className="truncate">{info.label}</span>
                {sorted && (desc ? <ArrowDownIcon className="size-3.5 shrink-0" /> : <ArrowUpIcon className="size-3.5 shrink-0" />)}
              </button>
              <div aria-hidden="true" draggable onDragStart={(e) => { e.preventDefault(); e.stopPropagation() }}
                onMouseDown={h.getResizeHandler()} onTouchStart={h.getResizeHandler()}
                className={cn('absolute inset-y-0 right-0 w-1.5 cursor-col-resize hover:bg-primary/60', resizing === h.column.id && 'bg-primary')} />
            </div>
          )
        })}
      </div>
      <div className="relative" style={{ height: virtual.getTotalSize(), width, minWidth: '100%' }}>
        {items.map((item) => {
          const row = tableRows[item.index]
          const active = row.id === selected
          return (
            <div key={row.id} role="row" aria-selected={active} onClick={() => select(active ? null : row.id)}
              className={cn('absolute flex w-full border-b border-border/60 text-sm hover:bg-accent/50', active && 'bg-accent hover:bg-accent')}
              style={{ height: ROW, transform: `translateY(${item.start}px)` }}>
              {row.getAllCells().map((cell, i) => {
                const info = visible[i]
                return (
                  <div key={cell.id} role="gridcell" style={{ width: cell.column.getSize() }}
                    className={cn('flex shrink-0 items-center px-3', i === 0 ? 'font-medium' : 'text-foreground/85', isNumeric(info.kind) && 'justify-end tabular-nums')}>
                    <span className="min-w-0"><Cell column={info} value={cell.getValue()} /></span>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
