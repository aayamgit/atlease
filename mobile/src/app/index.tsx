import { Redirect } from 'expo-router';
import { homeForRole } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';

/** Sends everyone to the right place: login, business setup, role picker or their home. */
export default function Index() {
  const { state, session, membership } = useAuth();
  if (state.status !== 'signedIn' || !session) return <Redirect href="/login" />;
  if (!membership) return <Redirect href={session.memberships.length > 0 ? '/choose-role' : '/onboarding'} />;
  return <Redirect href={homeForRole(membership.role) ?? '/choose-role'} />;
}
