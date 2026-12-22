import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { AppHeader } from '@/components/app-header';
import { MaxContentWidth, Radius, Spacing, type ThemeColors, type Tone } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { toneColors, useTheme } from '@/hooks/use-theme';

/* ---------------------------------- text ---------------------------------- */

type TextVariant = 'title' | 'heading' | 'subheading' | 'body' | 'label' | 'caption';

const textStyles = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  subheading: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16 },
});

export function AppText({
  variant = 'body',
  color = 'text',
  style,
  ...rest
}: TextProps & { variant?: TextVariant; color?: keyof ThemeColors }) {
  const theme = useTheme();
  return <Text style={[textStyles[variant], { color: theme[color] }, style]} {...rest} />;
}

/* --------------------------------- layout --------------------------------- */

interface ScreenProps {
  children: ReactNode;
  /** Pull-to-refresh. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /**
   * Screens under a stack header only need the bottom/side insets. Screens that include the
   * top edge get the atLease navbar (AppHeader) at the top instead of plain safe-area padding.
   */
  edges?: Edge[];
  footer?: ReactNode;
  /** Page title shown in the navbar. */
  title?: string;
  subtitle?: string;
  /** Show a back button in the navbar. */
  back?: boolean | undefined;
  headerRight?: ReactNode;
  /** Floating "+ Add …" buttons at the bottom centre of the screen. */
  addButtons?: ReadonlyArray<{ label: string; onPress: () => void }> | undefined;
  /** When this changes (e.g. the step of a form), the page scrolls back to the top. */
  scrollKey?: string | number;
}

export function Screen({
  children,
  refreshing = false,
  onRefresh,
  edges = ['top', 'left', 'right'],
  footer,
  title,
  subtitle,
  back,
  headerRight,
  addButtons = [],
  scrollKey,
}: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const keyboard = useKeyboardHeight();
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [scrollKey]);
  const withHeader = edges.includes('top');
  // The bottom inset (Android's navigation buttons, the iPhone home bar) is added by hand, so a
  // footer button always sits above it and its background still reaches the screen edge.
  return (
    <SafeAreaView edges={edges.filter((e) => e === 'left' || e === 'right')} style={[styles.flex, { backgroundColor: theme.background, paddingBottom: keyboard }]}>
      {withHeader ? <AppHeader title={title} subtitle={subtitle} back={back} right={headerRight} /> : null}
      <ScrollView
        ref={scroller}
        contentContainerStyle={[
          styles.screenContent,
          !footer && { paddingBottom: insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} /> : undefined
        }>
        <View style={styles.screenInner}>{children}</View>
      </ScrollView>
      {footer ? (
        <View
          style={[
            styles.footer,
            { borderTopColor: theme.border, backgroundColor: theme.surface, paddingBottom: Spacing.lg + insets.bottom },
          ]}>
          {footer}
        </View>
      ) : null}
      {addButtons.length > 0 && !footer ? (
        // Full-width buttons in a white bar at the bottom, like the Rooms & Beds screen. With two
        // buttons the first is outlined and the last filled.
        <View style={[styles.addBar, { borderTopColor: theme.border, backgroundColor: theme.surface, paddingBottom: 12 + insets.bottom }]}>
          <View style={styles.addBarRow}>
            {addButtons.map((b, i) => {
              const outlined = addButtons.length > 1 && i < addButtons.length - 1;
              return (
                <Pressable
                  key={b.label}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${b.label}`}
                  onPress={b.onPress}
                  style={({ pressed }) => [
                    styles.addBtn,
                    outlined ? { borderWidth: 1.5, borderColor: theme.primary, backgroundColor: theme.surface } : { backgroundColor: theme.primary },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.addBtnText, { color: outlined ? theme.primary : theme.onPrimary }]}>+ Add {b.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const theme = useTheme();
  const cardStyle = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, style];
  if (!onPress) return <View style={cardStyle}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [cardStyle, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

export function Row({ children, style, gap = Spacing.sm }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[styles.row, { gap }, style]}>{children}</View>;
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <Row style={styles.sectionHeader}>
      <AppText variant="subheading" style={styles.flex}>
        {title}
      </AppText>
      {action}
    </Row>
  );
}

/* --------------------------------- inputs --------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const palette: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: theme.primary, fg: theme.onPrimary, border: theme.primary },
    secondary: { bg: theme.surface, fg: theme.text, border: theme.border },
    ghost: { bg: 'transparent', fg: theme.primary, border: 'transparent' },
    danger: { bg: theme.dangerSoft, fg: theme.danger, border: theme.dangerSoft },
  };
  const colors = palette[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.bg, borderColor: colors.border },
        inactive && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={colors.fg} />
      ) : (
        <Text style={[styles.buttonText, { color: colors.fg }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function TextField({
  label,
  error,
  hint,
  prefix,
  style,
  containerStyle,
  ...inputProps
}: TextInputProps & {
  label: string;
  error?: string | null | undefined;
  hint?: string;
  prefix?: string;
  /** Style for the whole field (label + input), e.g. `{ flex: 1 }` inside a Row. */
  containerStyle?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.field, containerStyle]}>
      <AppText variant="label" color="textSecondary">
        {label}
      </AppText>
      <View
        style={[
          styles.inputBox,
          { backgroundColor: theme.surface, borderColor: error ? theme.danger : theme.border },
        ]}>
        {prefix ? (
          <AppText color="textSecondary" style={styles.prefix}>
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text }, style]}
          {...inputProps}
        />
      </View>
      {error ? (
        <AppText variant="caption" color="danger">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

/** A row of choice chips, e.g. room type or gender. */
export function OptionGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | null;
  onChange: (value: T) => void;
  error?: string | null | undefined;
}) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <AppText variant="label" color="textSecondary">
        {label}
      </AppText>
      <View style={styles.chips}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? theme.primarySoft : theme.surface,
                  borderColor: selected ? theme.primary : theme.border,
                },
              ]}>
              <AppText variant="label" color={selected ? 'primary' : 'text'}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <AppText variant="caption" color="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/* --------------------------------- display -------------------------------- */

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const { fg, bg } = toneColors(useTheme(), tone);
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function StatTile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: Tone }) {
  const theme = useTheme();
  const accent = tone ? toneColors(theme, tone).fg : theme.text;
  return (
    <Card style={styles.statTile}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <Text style={[styles.statValue, { color: accent }]}>{value}</Text>
      {hint ? (
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      ) : null}
    </Card>
  );
}

export function ProgressBar({ value, tone = 'primary' }: { value: number; tone?: Tone }) {
  const theme = useTheme();
  const { fg } = toneColors(theme, tone);
  const pct = Math.max(0, Math.min(100, value));
  return (
    <View style={[styles.progressTrack, { backgroundColor: theme.surfaceMuted }]}>
      <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: fg }]} />
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  right,
  onPress,
}: {
  title: string;
  subtitle?: string | null;
  right?: ReactNode;
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.listRow, { borderBottomColor: theme.border }, pressed && styles.pressed]}>
      <View style={styles.flex}>
        <AppText variant="subheading">{title}</AppText>
        {subtitle ? (
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

/* ---------------------------------- states --------------------------------- */

export function LoadingState() {
  const theme = useTheme();
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={theme.primary} size="large" />
    </View>
  );
}

export function EmptyState({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <Card style={styles.emptyState}>
      <AppText variant="subheading" style={styles.center}>
        {title}
      </AppText>
      {message ? (
        <AppText color="textSecondary" style={styles.center}>
          {message}
        </AppText>
      ) : null}
      {action}
    </Card>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <EmptyState
      title="Could not load this"
      message={message}
      action={onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} /> : undefined}
    />
  );
}

export function InlineError({ message }: { message: string | null }) {
  const theme = useTheme();
  if (!message) return null;
  return (
    <View style={[styles.inlineError, { backgroundColor: theme.dangerSoft }]}>
      <AppText color="danger">{message}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  screenContent: { flexGrow: 1, alignItems: 'center' },
  screenInner: { width: '100%', maxWidth: MaxContentWidth, padding: Spacing.lg, gap: Spacing.lg },
  footer: { padding: Spacing.lg, borderTopWidth: StyleSheet.hairlineWidth },
  addBar: { paddingHorizontal: Spacing.lg, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  addBarRow: { flexDirection: 'row', gap: Spacing.md, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  addBtn: { flex: 1, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  addBtnText: { fontSize: 17, fontWeight: '700' },
  card: { borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.lg, gap: Spacing.sm },
  sectionHeader: { marginTop: Spacing.sm },
  button: {
    minHeight: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  field: { gap: Spacing.xs },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    minHeight: 48,
  },
  prefix: { marginRight: Spacing.sm },
  input: { flex: 1, fontSize: 16, paddingVertical: Spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
  badge: { borderRadius: Radius.pill, paddingHorizontal: Spacing.sm, paddingVertical: 2, alignSelf: 'flex-start' },
  badgeText: { fontSize: 12, fontWeight: '600' },
  statTile: { flex: 1, minWidth: 140, gap: Spacing.xs },
  statValue: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  progressTrack: { height: 8, borderRadius: Radius.pill, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: Radius.pill },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xxl },
  emptyState: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  inlineError: { borderRadius: Radius.md, padding: Spacing.md },
});
