import type {
  DashboardSummaryDTO,
  ExpensesMonthDTO,
  StaffDTO,
  FloorDTO,
  HostelSummaryDTO,
  PaginatedResponse,
  RoomDTO,
  StudentDetailDTO,
  StudentHomeDTO,
  StudentListItemDTO,
  StudentStatus,
} from '@atlease/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export const queryKeys = {
  dashboard: (hostelId: string | null = null) => ['dashboard', hostelId] as const,
  hostels: ['hostels'] as const,
  hostel: (hostelId: string) => ['hostel', hostelId] as const,
  floors: (hostelId: string) => ['floors', hostelId] as const,
  rooms: (hostelId: string) => ['rooms', hostelId] as const,
  students: (q: string, status: StudentStatus | 'all') => ['students', q, status] as const,
  student: (studentId: string) => ['student', studentId] as const,
  myHome: ['my-home'] as const,
};

/** Whole business, or one hostel when `hostelId` is given. */
export const useDashboard = (hostelId: string | null = null) =>
  useQuery({
    queryKey: queryKeys.dashboard(hostelId),
    queryFn: () =>
      api.get<DashboardSummaryDTO>(`/v1/dashboard/summary${hostelId ? `?hostelId=${encodeURIComponent(hostelId)}` : ''}`),
  });

export const useHostels = (enabled = true) =>
  useQuery({ queryKey: queryKeys.hostels, queryFn: () => api.get<HostelSummaryDTO[]>('/v1/hostels'), enabled });

export const useHostel = (hostelId: string) =>
  useQuery({ queryKey: queryKeys.hostel(hostelId), queryFn: () => api.get<HostelSummaryDTO>(`/v1/hostels/${hostelId}`) });

export const useFloors = (hostelId: string) =>
  useQuery({
    queryKey: queryKeys.floors(hostelId),
    queryFn: () => api.get<FloorDTO[]>(`/v1/hostels/${hostelId}/floors`),
    enabled: Boolean(hostelId),
  });

export const useRooms = (hostelId: string) =>
  useQuery({
    queryKey: queryKeys.rooms(hostelId),
    queryFn: () => api.get<RoomDTO[]>(`/v1/hostels/${hostelId}/rooms`),
    enabled: Boolean(hostelId),
  });

export const useStudents = (
  q: string,
  status: StudentStatus | 'all',
  sort: 'name' | 'newest' = 'name',
  place: { hostelId?: string | null; floorId?: string | null } = {},
) =>
  useQuery({
    queryKey: [...queryKeys.students(q, status), sort, place.hostelId ?? null, place.floorId ?? null],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50', sort });
      if (q) params.set('q', q);
      if (status !== 'all') params.set('status', status);
      if (place.hostelId) params.set('hostelId', place.hostelId);
      if (place.floorId) params.set('floorId', place.floorId);
      return api.page<PaginatedResponse<StudentListItemDTO>>(`/v1/students?${params.toString()}`);
    },
  });

export const useStudent = (studentId: string) =>
  useQuery({ queryKey: queryKeys.student(studentId), queryFn: () => api.get<StudentDetailDTO>(`/v1/students/${studentId}`) });

export const useMyHome = () =>
  useQuery({ queryKey: queryKeys.myHome, queryFn: () => api.get<StudentHomeDTO>('/v1/my/home') });

/* ------------------------------ staff & expenses ----------------------------- */

export const staffKeys = {
  list: ['staff'] as const,
  one: (staffId: string) => ['staff', staffId] as const,
  expenses: (month: string) => ['expenses', month] as const,
};

/** Staff of the business (the owner is left out). */
export const useStaffList = () =>
  useQuery({
    queryKey: staffKeys.list,
    queryFn: async () => (await api.get<StaffDTO[]>('/v1/staff')).filter((s) => s.role !== 'owner'),
  });

export const useStaffMember = (staffId: string) =>
  useQuery({ queryKey: staffKeys.one(staffId), queryFn: () => api.get<StaffDTO>(`/v1/staff/${staffId}`) });

export const useExpenses = (month: string) =>
  useQuery({ queryKey: staffKeys.expenses(month), queryFn: () => api.get<ExpensesMonthDTO>(`/v1/expenses?month=${month}`) });
