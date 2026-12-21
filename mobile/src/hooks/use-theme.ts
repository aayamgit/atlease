import { Colors, type ThemeColors, type Tone } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function useTheme(): ThemeColors {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

/** Foreground and soft background colors for a tone. */
export function toneColors(theme: ThemeColors, tone: Tone): { fg: string; bg: string } {
  switch (tone) {
    case 'primary':
      return { fg: theme.primary, bg: theme.primarySoft };
    case 'success':
      return { fg: theme.success, bg: theme.successSoft };
    case 'warning':
      return { fg: theme.warning, bg: theme.warningSoft };
    case 'danger':
      return { fg: theme.danger, bg: theme.dangerSoft };
    case 'info':
      return { fg: theme.info, bg: theme.infoSoft };
    case 'neutral':
      return { fg: theme.neutral, bg: theme.neutralSoft };
  }
}
