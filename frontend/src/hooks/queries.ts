import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { setPalette, setTheme } from '@/lib/theme'
import type { AppSettings, LeadPatch, PlaceFilter, Status } from '@/lib/types'

export const useStatus = () =>
  useQuery({
    queryKey: ['status'],
    queryFn: api.status,
    refetchInterval: (q) => (q.state.data?.phase === 'ready' ? false : 1000),
  })
export const useStats = () => useQuery({ queryKey: ['stats'], queryFn: api.stats })
export const useStorage = () => useQuery({ queryKey: ['storage'], queryFn: api.storage })
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: api.overview })
export const useOptions = () => useQuery({ queryKey: ['options'], queryFn: api.options, staleTime: Infinity })
export const useJobs = () => useQuery({ queryKey: ['jobs'], queryFn: api.jobs })

/** One place. The map, its hover label, the pin and the sidebar all share what this loads. */
export const placeQuery = (key: string) => queryOptions({ queryKey: ['places', 'detail', key], queryFn: () => api.place(key) })

export const useLeads = () => useQuery({ queryKey: ['leads'], queryFn: api.leads })

export type LeadChange = { add: string[] } | { match: PlaceFilter } | { remove: string } | { key: string; patch: LeadPatch }

/** Every change to the pipeline goes through here, so all the lists that show leads stay in step. */
export function useChangeLeads() {
  const client = useQueryClient()
  return useMutation({
    scope: { id: 'leads' }, // one at a time, so an older note can never overwrite a newer one
    mutationFn: async (c: LeadChange): Promise<{ added: number } | undefined> => {
      if ('match' in c) return api.addMatchingLeads(c.match)
      if ('add' in c) await api.addLeads(c.add)
      else if ('remove' in c) await api.deleteLead(c.remove)
      else await api.updateLead(c.key, c.patch)
    },
    onError: showError('The lead could not be saved'),
    onSettled: () => {
      // these take seconds on a million places, so nobody waits for them
      for (const key of ['places', 'place-count', 'place-points']) void client.invalidateQueries({ queryKey: [key] })
      return client.invalidateQueries({ queryKey: ['leads'] })
    },
  })
}

export const useSchedules = () => useQuery({ queryKey: ['schedules'], queryFn: api.schedules })

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system', palette: 'survey', speed: 'Normal', depth: 'Normal', find_emails: true, fetch_details: false, street_map: true, table: null, views: [], message: '',
}
export const useSettings = () => useStatus().data?.settings ?? DEFAULT_SETTINGS

/** Applies a preference at once and saves it in the background. */
export function useSaveSettings() {
  const client = useQueryClient()
  const { mutate } = useMutation({
    mutationFn: api.settings,
    onMutate: (patch) => {
      if (patch.theme) setTheme(patch.theme)
      if (patch.palette) setPalette(patch.palette)
      client.setQueryData<Status>(['status'], (s) => s && { ...s, settings: { ...s.settings, ...patch } })
    },
    onError: (e) => toast.error('Your preference could not be saved', { description: e.message }),
  })
  return mutate
}

export const showError = (title: string) => (e: Error) => toast.error(title, { description: e.message })
