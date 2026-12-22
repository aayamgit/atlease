import type { BedStatus, StudentStatus } from '@atlease/shared';

export const Colors = {
  /** atLease brand: navy on a soft blue-white page, matching the home screen. */
  light: {
    text: '#16194A',
    textSecondary: '#6A6E8A',
    background: '#EEF1F9',
    surface: '#FFFFFF',
    surfaceMuted: '#F2F4F9',
    border: '#E0E4EF',
    primary: '#1F2266',
    onPrimary: '#FFFFFF',
    primarySoft: '#DFE6FC',
    /** Brand yellow for "+ Add" buttons, as on the home screen. */
    accent: '#FCD34D',
    onAccent: '#1F2266',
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
    accent: '#FCD34D',
    onAccent: '#1F2266',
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

/** atLease brand colours, for screens that keep the brand's light look in both themes (login). */
export const Brand = {
  navy: '#1F2266',
  gold: '#F2B200',
  background: '#FFFFFF',
  text: '#1B1F45',
  textSecondary: '#6B6F82',
  placeholder: '#8A8EA0',
  icon: '#3A3F5C',
  border: '#C9CCDA',
} as const;

export type ThemeColors ={ [K in keyof (typeof Colors)['light']]: string };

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
