import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { toast } from 'sonner'
import { showError } from '@/hooks/queries'
import { api } from '@/lib/api'
import { num, plural } from '@/lib/format'
import type { Region } from '@/lib/types'
import { tickOf, useSelection } from '@/store/selection'

const MAX_VILLAGES = 20_000

/** Ticks or unticks a region with every village beneath it. */
export function useToggleRegion() {
  const client = useQueryClient()
  return useCallback(async (r: Pick<Region, 'code' | 'name' | 'level' | 'villages'>) => {
    const { add, removeUnder, codes, counts } = useSelection.getState()
    if (tickOf(r, counts) === 'all') return removeUnder(r.code)
    if (codes.size + r.villages > MAX_VILLAGES) {
      toast.error(`${r.name} has ${plural(r.villages, 'village')}`, {
        description: `One job covers at most ${num(MAX_VILLAGES)} villages. Pick smaller regions and queue several jobs.`,
      })
      return
    }
    try {
      add(r.level === 3 ? [r.code] : await client.fetchQuery({
        queryKey: ['region-villages', r.code], queryFn: () => api.villages(r.code), staleTime: Infinity,
      }))
    } catch (e) {
      showError('Could not select this region')(e as Error)
    }
  }, [client])
}
