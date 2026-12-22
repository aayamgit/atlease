import { Redirect } from 'expo-router';
import { homeForRole } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';

/** Sends everyone to the right place: login, business setup, role picker or their home. */
export default function Index() {
  const { state, session, membership } = useAuth();
  if (state.status !== 'signedIn' || !session) return <Redirect href="/login" />;
  if (!membership) {
    if (session.memberships.length > 0) return <Redirect href="/choose-role" />;
    // Signed up as a warden, student or guardian: wait for a hostel to add them.
    const waitsForHostel = session.user.signupAs !== null && session.user.signupAs !== 'owner';
    return <Redirect href={waitsForHostel ? '/waiting' : '/onboarding'} />;
  }
  return <Redirect href={homeForRole(membership.role) ?? '/choose-role'} />;
}
