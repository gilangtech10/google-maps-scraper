import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { showError } from '@/hooks/queries'
import { api } from '@/lib/api'

/** Swaps the whole app between the user's database and the demo one. The page resets itself on the way (see use-events). */
export function useSwitchDemo() {
  const client = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: api.demo,
    onSuccess: () => void navigate('/dashboard'),
    onError: showError('Could not switch'),
    onSettled: () => client.invalidateQueries({ queryKey: ['status'] }),
  })
}
