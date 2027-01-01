import { STAFF_ROLES, type MembershipDTO, type Permission, type Role, type SessionInfoDTO } from '@atlease/shared';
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

/** The screen a person starts on, as a route name of the root layout. */
export type StartRoute = 'login' | 'waiting' | 'onboarding' | 'choose-role' | 'owner' | 'staff' | 'student';

export function startRoute(session: SessionInfoDTO | null, membership: MembershipDTO | null): StartRoute {
  if (!session) return 'login';
  if (!membership) {
    if (session.memberships.length > 0) return 'choose-role';
    // Signed up as a warden, tenant or guardian: wait for a hostel to add them.
    return session.user.signupAs !== null && session.user.signupAs !== 'owner' ? 'waiting' : 'onboarding';
  }
  const home = homeForRole(membership.role);
  return home ? (home.slice(1) as StartRoute) : 'choose-role';
}
