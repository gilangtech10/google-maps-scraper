import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { setTheme } from '@/lib/theme'
import type { AppSettings, Status } from '@/lib/types'

export const useStatus = () =>
  useQuery({
    queryKey: ['status'],
    queryFn: api.status,
    refetchInterval: (q) => (q.state.data?.phase === 'ready' ? false : 1000),
  })
export const useStats = () => useQuery({ queryKey: ['stats'], queryFn: api.stats })
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: api.overview })
export const useOptions = () => useQuery({ queryKey: ['options'], queryFn: api.options, staleTime: Infinity })
export const useJobs = () => useQuery({ queryKey: ['jobs'], queryFn: api.jobs })

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system', speed: 'Normal', depth: 'Normal', find_emails: true, fetch_details: false, street_map: true, table: null,
}
export const useSettings = () => useStatus().data?.settings ?? DEFAULT_SETTINGS

/** Applies a preference at once and saves it in the background. */
export function useSaveSettings() {
  const client = useQueryClient()
  const { mutate } = useMutation({
    mutationFn: api.settings,
    onMutate: (patch) => {
      if (patch.theme) setTheme(patch.theme)
      client.setQueryData<Status>(['status'], (s) => s && { ...s, settings: { ...s.settings, ...patch } })
    },
    onError: (e) => toast.error('Your preference could not be saved', { description: e.message }),
  })
  return mutate
}

export const showError = (title: string) => (e: Error) => toast.error(title, { description: e.message })
