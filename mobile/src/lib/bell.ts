import type { BellCallDTO, BellReply, MyBellCallDTO, RingBellInput, RingResultDTO } from '@atlease/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

/** Recent rings in one hostel (or all the person may see), refreshed while open to show answers. */
export const useBellCalls = (hostelId: string | null) =>
  useQuery({
    queryKey: ['bell', hostelId],
    queryFn: () => api.get<BellCallDTO[]>(`/v1/bell${hostelId ? `?hostelId=${hostelId}` : ''}`),
    refetchInterval: 10_000,
  });

export function useRing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RingBellInput) => api.post<RingResultDTO>('/v1/bell', input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['bell'] }),
  });
}

/** The tenant's rings, newest first. */
export const useMyBell = () => useQuery({ queryKey: ['my-bell'], queryFn: () => api.get<MyBellCallDTO[]>('/v1/my/bell'), refetchInterval: 15_000 });

export function useBellReply() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ callId, reply }: { callId: string; reply: BellReply }) => api.post(`/v1/my/bell/${callId}/reply`, { reply }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['my-bell'] }),
  });
}

/** "Rang 6 phones. 2 tenants don't have the app yet." */
export function ringSummary(r: RingResultDTO): string {
  const total = r.call.recipients.length;
  if (!r.pushEnabled) return 'The bell is not set up on the server yet, so no phone rang.';
  const lines = [r.rang === total ? `${total === 1 ? 'Their phone' : `All ${total} phones`} rang.` : `Rang ${r.rang} of ${total} phones.`];
  if (r.noApp > 0) {
    lines.push(
      `${r.noApp} tenant${r.noApp === 1 ? " doesn't" : "s don't"} have the atLease app with notifications on, so ${r.noApp === 1 ? 'their phone' : 'their phones'} did not ring.`,
    );
  }
  lines.push('Their answers (Coming / OK / Not available) show up in Hostel Bell.');
  return lines.join('\n');
}
