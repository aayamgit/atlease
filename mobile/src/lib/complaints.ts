import type { ComplaintDetailDTO, ComplaintDTO, ComplaintPersonDTO, ComplaintStatus, NotificationsDTO } from '@atlease/shared';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/providers/auth-provider';
import { api } from './api';

/** Tenants use their own complaint routes; owner and staff the shared ones. */
export function useIsTenant(): boolean {
  return useAuth().membership?.role === 'student';
}

export const complaintsApi = (tenant: boolean) => (tenant ? '/v1/my/complaints' : '/v1/complaints');

export const useComplaints = (tenant: boolean, status?: ComplaintStatus) =>
  useQuery({
    queryKey: ['complaints', tenant, status ?? 'all'],
    queryFn: () => api.get<ComplaintDTO[]>(`${complaintsApi(tenant)}${status && !tenant ? `?status=${status}` : ''}`),
  });

/** One complaint with its conversation; checks for new messages every few seconds while open. */
export const useComplaint = (tenant: boolean, complaintId: string) =>
  useQuery({
    queryKey: ['complaint', complaintId],
    queryFn: () => api.get<ComplaintDetailDTO>(`${complaintsApi(tenant)}/${complaintId}`),
    refetchInterval: 8000,
  });

export const useComplaintRecipients = () =>
  useQuery({ queryKey: ['complaint-recipients'], queryFn: () => api.get<ComplaintPersonDTO[]>('/v1/my/complaints/recipients') });

/** The signed-in person's notifications; the unread count refreshes every half minute. */
export const useNotifications = () =>
  useQuery({ queryKey: ['notifications'], queryFn: () => api.get<NotificationsDTO>('/v1/notifications'), refetchInterval: 30_000 });

/** "5 min ago", "3 h ago", "12 Dec". */
export function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}
