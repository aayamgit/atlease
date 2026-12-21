import { STAFF_ROLES, type Permission, type Role } from '@atlease/shared';
import { useAuth } from '@/providers/auth-provider';

export type RoleHome = '/owner' | '/staff' | '/student';

/** Which part of the app a role uses. Guardians get their own area later. */
export function homeForRole(role: Role): RoleHome | null {
  if (role === 'owner') return '/owner';
  if ((STAFF_ROLES as readonly Role[]).includes(role)) return '/staff';
  if (role === 'student') return '/student';
  return null;
}

/** Base path for screens shared by the owner and staff areas. */
export function useRoleBase(): '/owner' | '/staff' {
  return useAuth().membership?.role === 'owner' ? '/owner' : '/staff';
}

export function useCan(permission: Permission): boolean {
  return useAuth().membership?.permissions.includes(permission) ?? false;
}
