import type {
  CreateOrganizationInput,
  LoginResponseDTO,
  MembershipDTO,
  OtpRequestResponseDTO,
  SessionInfoDTO,
  SignupAccountType,
  SignupHostelInput,
  SwitchMembershipResponseDTO,
} from '@atlease/shared';

export interface RegisterRequest {
  phone: string;
  code: string;
  password: string;
  name: string;
  accountType: SignupAccountType;
  hostel?: SignupHostelInput;
}
import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { api, ApiError, onSessionEnded, refreshAccessToken, setAccessToken } from '@/lib/api';
import { APP_VERSION } from '@/lib/config';
import { clearRefreshToken, getRefreshToken, setRefreshToken } from '@/lib/token-store';
import { unregisterPush } from '@/lib/push';

export type AuthState =
  | { status: 'loading' }
  /** A session is stored but the server could not be reached. */
  | { status: 'offline' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; session: SessionInfoDTO };

interface AuthContextValue {
  state: AuthState;
  session: SessionInfoDTO | null;
  /** The organization + role the app is acting as. */
  membership: MembershipDTO | null;
  requestOtp: (phone: string) => Promise<OtpRequestResponseDTO>;
  verifyOtp: (phone: string, code: string) => Promise<void>;
  loginWithPassword: (phone: string, password: string) => Promise<void>;
  /** First password or forgotten password, after an OTP. */
  resetPassword: (phone: string, code: string, password: string) => Promise<void>;
  /** Sign up after an OTP. `beforeShow` runs signed in, before the app moves on (e.g. photo uploads). */
  register: (input: RegisterRequest, beforeShow?: () => Promise<void>) => Promise<void>;
  createOrganization: (input: CreateOrganizationInput) => Promise<void>;
  switchMembership: (membershipId: string) => Promise<void>;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const devicePlatform = () => (Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web');

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const signOutLocally = useCallback(async () => {
    setAccessToken(null);
    await clearRefreshToken();
    queryClient.clear();
    setState({ status: 'signedOut' });
  }, [queryClient]);

  const reload = useCallback(async () => {
    try {
      if (!(await refreshAccessToken())) {
        setState({ status: 'signedOut' });
        return;
      }
      const session = await api.get<SessionInfoDTO>('/v1/auth/me');
      setState({ status: 'signedIn', session });
    } catch (err) {
      // Offline or server trouble: keep the stored session and let the user retry.
      if (err instanceof ApiError && err.status === 401) setState({ status: 'signedOut' });
      else setState({ status: 'offline' });
    }
  }, []);

  useEffect(() => {
    onSessionEnded(() => void signOutLocally());
    void reload();
    return () => onSessionEnded(null);
  }, [reload, signOutLocally]);

  const requestOtp = useCallback(
    (phone: string) => api.post<OtpRequestResponseDTO>('/v1/auth/otp/request', { phone }, false),
    [],
  );

  /**
   * Every way of logging in returns the same tokens + session; store them and show the app.
   * `beforeShow` runs once the new access token works but before the app switches screens.
   */
  const finishLogin = useCallback(
    async (path: string, body: Record<string, unknown>, beforeShow?: () => Promise<void>) => {
      const login = await api.post<LoginResponseDTO>(
        path,
        { ...body, device: { platform: devicePlatform(), name: Device.modelName ?? undefined, appVersion: APP_VERSION } },
        false,
      );
      setAccessToken(login.accessToken);
      await setRefreshToken(login.refreshToken);
      if (beforeShow) await beforeShow().catch(() => undefined);
      queryClient.clear();
      setState({
        status: 'signedIn',
        session: {
          user: login.user,
          memberships: login.memberships,
          activeMembershipId: login.activeMembershipId,
          isSuperAdmin: login.isSuperAdmin,
        },
      });
    },
    [queryClient],
  );

  const verifyOtp = useCallback(
    (phone: string, code: string) => finishLogin('/v1/auth/otp/verify', { phone, code }),
    [finishLogin],
  );

  const loginWithPassword = useCallback(
    (phone: string, password: string) => finishLogin('/v1/auth/login', { phone, password }),
    [finishLogin],
  );

  const resetPassword = useCallback(
    (phone: string, code: string, password: string) => finishLogin('/v1/auth/password/reset', { phone, code, password }),
    [finishLogin],
  );

  const register = useCallback(
    (input: RegisterRequest, beforeShow?: () => Promise<void>) => finishLogin('/v1/auth/register', { ...input }, beforeShow),
    [finishLogin],
  );

  const createOrganization = useCallback(
    async (input: CreateOrganizationInput) => {
      const result = await api.post<{ accessToken: string }>('/v1/organization/onboarding', input);
      setAccessToken(result.accessToken);
      queryClient.clear();
      setState({ status: 'signedIn', session: await api.get<SessionInfoDTO>('/v1/auth/me') });
    },
    [queryClient],
  );

  const switchMembership = useCallback(
    async (membershipId: string) => {
      const result = await api.post<SwitchMembershipResponseDTO>('/v1/auth/switch', { membershipId });
      setAccessToken(result.accessToken);
      queryClient.clear();
      setState((prev) =>
        prev.status === 'signedIn'
          ? { status: 'signedIn', session: { ...prev.session, activeMembershipId: result.activeMembershipId } }
          : prev,
      );
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    // Stop pushes to this phone before the session ends.
    await unregisterPush();
    const refreshToken = await getRefreshToken();
    if (refreshToken) {
      // Best effort: the local sign-out happens even if the server cannot be reached.
      await api.post('/v1/auth/logout', { refreshToken }, false).catch(() => undefined);
    }
    await signOutLocally();
  }, [signOutLocally]);

  const value = useMemo<AuthContextValue>(() => {
    const session = state.status === 'signedIn' ? state.session : null;
    const membership = session?.memberships.find((m) => m.id === session.activeMembershipId) ?? null;
    return {
      state,
      session,
      membership,
      requestOtp,
      verifyOtp,
      loginWithPassword,
      resetPassword,
      register,
      createOrganization,
      switchMembership,
      reload,
      logout,
    };
  }, [state, requestOtp, verifyOtp, loginWithPassword, resetPassword, register, createOrganization, switchMembership, reload, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
