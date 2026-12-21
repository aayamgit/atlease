import type { BedStatus, StudentStatus } from '@atlease/shared';

export const Colors = {
  light: {
    text: '#0F172A',
    textSecondary: '#64748B',
    background: '#F4F6F8',
    surface: '#FFFFFF',
    surfaceMuted: '#EEF2F5',
    border: '#E2E8F0',
    primary: '#0F766E',
    onPrimary: '#FFFFFF',
    primarySoft: '#D5F2EC',
    danger: '#DC2626',
    dangerSoft: '#FDE4E4',
    warning: '#B45309',
    warningSoft: '#FDF0D5',
    success: '#15803D',
    successSoft: '#DCF5E3',
    info: '#1D4ED8',
    infoSoft: '#DDE7FD',
    neutral: '#475569',
    neutralSoft: '#E5E9EF',
  },
  dark: {
    text: '#F1F5F9',
    textSecondary: '#94A3B8',
    background: '#0B1220',
    surface: '#131C2E',
    surfaceMuted: '#1A2438',
    border: '#243049',
    primary: '#2DD4BF',
    onPrimary: '#042F2E',
    primarySoft: '#123B39',
    danger: '#F87171',
    dangerSoft: '#3F1515',
    warning: '#FBBF24',
    warningSoft: '#3A2A0A',
    success: '#4ADE80',
    successSoft: '#0F2E1A',
    info: '#93B4FD',
    infoSoft: '#18264A',
    neutral: '#A3B1C6',
    neutralSoft: '#222D42',
  },
} as const;

export type ThemeColors = { [K in keyof (typeof Colors)['light']]: string };

export type Tone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const Radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;
export const MaxContentWidth = 720;

export const BED_STATUS_TONE: Record<BedStatus, Tone> = {
  available: 'success',
  occupied: 'info',
  reserved: 'warning',
  notice: 'warning',
  maintenance: 'neutral',
  blocked: 'danger',
};

export const STUDENT_STATUS_TONE: Record<StudentStatus, Tone> = {
  lead: 'neutral',
  reserved: 'warning',
  active: 'success',
  on_leave: 'info',
  notice: 'warning',
  checked_out: 'neutral',
  blacklisted: 'danger',
};
