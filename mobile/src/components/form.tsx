import { Image, type ImageSource } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/* -------------------------------- dropdown -------------------------------- */

/**
 * A dropdown with search. With `allowCustom`, a value that is not in the list can be typed in
 * (for places a list misses).
 */
export function SelectField({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select',
  error,
  disabled = false,
  allowCustom = false,
}: {
  label: string;
  value: string | null;
  options: readonly string[];
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string | null | undefined;
  disabled?: boolean;
  allowCustom?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const typed = query.trim();
  const canUseTyped = allowCustom && typed.length >= 2 && !options.some((o) => o.toLowerCase() === typed.toLowerCase());

  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
    setQuery('');
  };

  return (
    <View style={styles.field}>
      <AppText variant="label" color="textSecondary">
        {label}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ?? placeholder}`}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.box,
          { backgroundColor: theme.surface, borderColor: error ? theme.danger : theme.border },
          disabled && styles.disabled,
          pressed && styles.pressed,
        ]}>
        <Text style={[styles.boxText, { color: value ? theme.text : theme.textSecondary }]} numberOfLines={1}>
          {value ?? placeholder}
        </Text>
        <SymbolView name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} size={22} tintColor={theme.textSecondary} />
      </Pressable>
      {error ? (
        <AppText variant="caption" color="danger">
          {error}
        </AppText>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={[styles.modal, { backgroundColor: theme.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom }]}>
          <View style={styles.modalHead}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={() => setOpen(false)}>
              <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={26} tintColor={theme.text} />
            </Pressable>
            <AppText variant="heading" style={styles.flex}>
              {label}
            </AppText>
          </View>
          <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} size={22} tintColor={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={allowCustom ? 'Search or type a name' : 'Search'}
              placeholderTextColor={theme.textSecondary}
              style={[styles.searchInput, { color: theme.text }]}
              autoFocus
              autoCorrect={false}
            />
          </View>
          <FlatList
            data={filtered}
            keyExtractor={(item) => item}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              canUseTyped ? (
                <Pressable onPress={() => choose(typed)} style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
                  <Text style={[styles.optionText, { color: theme.primary }]}>Use “{typed}”</Text>
                </Pressable>
              ) : undefined
            }
            ListEmptyComponent={
              !canUseTyped ? (
                <AppText color="textSecondary" style={styles.empty}>
                  Nothing matches “{typed}”.
                </AppText>
              ) : undefined
            }
            renderItem={({ item }) => {
              const selected = item === value;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => choose(item)}
                  style={({ pressed }) => [
                    styles.option,
                    { borderBottomColor: theme.border },
                    selected && { backgroundColor: theme.primarySoft },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.optionText, { color: theme.text }]}>{item}</Text>
                  {selected ? <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={20} tintColor={theme.primary} /> : null}
                </Pressable>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

/* ----------------------------- contact numbers ---------------------------- */

/** One to `max` phone numbers, each in its own box, with add / remove. */
export function PhoneListField({
  label,
  values,
  onChange,
  max = 3,
  errors = {},
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  max?: number;
  /** Errors by index ("0", "1", ...) or for the whole list (""). */
  errors?: Record<string, string>;
}) {
  const theme = useTheme();
  const list = values.length > 0 ? values : [''];
  return (
    <View style={styles.field}>
      {list.map((v, i) => (
        <View key={i} style={styles.phoneRow}>
          <TextField
            label={i === 0 ? label : `Mobile number ${i + 1}`}
            value={v}
            onChangeText={(text) => onChange(list.map((x, j) => (j === i ? text : x)))}
            placeholder="Enter mobile number"
            keyboardType="phone-pad"
            maxLength={14}
            error={errors[String(i)]}
            containerStyle={styles.flex}
          />
          {i > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove number ${i + 1}`}
              hitSlop={8}
              onPress={() => onChange(list.filter((_, j) => j !== i))}
              style={styles.removePhone}>
              <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline', web: 'remove_circle_outline' }} size={26} tintColor={theme.danger} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {errors[''] ? (
        <AppText variant="caption" color="danger">
          {errors['']}
        </AppText>
      ) : null}
      {list.length < max ? (
        <Pressable accessibilityRole="button" onPress={() => onChange([...list, ''])} style={({ pressed }) => [styles.addLink, pressed && styles.pressed]}>
          <SymbolView name={{ ios: 'plus.circle', android: 'add_circle_outline', web: 'add_circle_outline' }} size={22} tintColor={theme.primary} />
          <AppText variant="label" color="primary">
            Add another number
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/* --------------------------------- photos --------------------------------- */

/**
 * Thumbnails of chosen photos with remove buttons, and an "Add photos" tile. `existing` are photos
 * already saved on the server; they count towards `max`.
 */
export function PhotoPickerField({
  label,
  uris,
  max,
  onAdd,
  onRemove,
  hint,
  existing = [],
  onRemoveExisting,
}: {
  label: string;
  uris: string[];
  max: number;
  onAdd: () => void;
  onRemove: (uri: string) => void;
  hint?: string;
  existing?: ReadonlyArray<{ id: string; source: ImageSource }>;
  onRemoveExisting?: (id: string) => void;
}) {
  const theme = useTheme();
  const count = existing.length + uris.length;
  return (
    <View style={styles.field}>
      <AppText variant="label" color="textSecondary">
        {label} ({count}/{max})
      </AppText>
      <View style={styles.photos}>
        {existing.map((photo) => (
          <View key={photo.id} style={[styles.photo, { borderColor: theme.border }]}>
            <Image source={photo.source} style={StyleSheet.absoluteFill} contentFit="cover" />
            {onRemoveExisting ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete photo"
                hitSlop={8}
                onPress={() => onRemoveExisting(photo.id)}
                style={styles.photoRemove}>
                <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} size={14} tintColor="#FFFFFF" />
              </Pressable>
            ) : null}
          </View>
        ))}
        {uris.map((uri) => (
          <View key={uri} style={[styles.photo, { borderColor: theme.border }]}>
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              hitSlop={8}
              onPress={() => onRemove(uri)}
              style={styles.photoRemove}>
              <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={16} tintColor="#FFFFFF" />
            </Pressable>
          </View>
        ))}
        {count < max ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            onPress={onAdd}
            style={({ pressed }) => [styles.photo, styles.photoAdd, { borderColor: theme.primary, backgroundColor: theme.primarySoft }, pressed && styles.pressed]}>
            <SymbolView name={{ ios: 'photo.badge.plus', android: 'add_photo_alternate', web: 'add_photo_alternate' }} size={30} tintColor={theme.primary} />
            <AppText variant="caption" color="primary">
              Add photos
            </AppText>
          </Pressable>
        ) : null}
      </View>
      {hint ? (
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

/* ------------------------------- section card ------------------------------ */

export function FormSection({ title, children }: { title?: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.section, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {title ? <AppText variant="subheading">{title}</AppText> : null}
      {children}
    </View>
  );
}

/** The top of each page of a step-by-step form: "STEP 2 OF 6", the page's heading, a hint and progress. */
export function StepHeader({ step, total, title, hint }: { step: number; total: number; title: string; hint?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.stepHeader}>
      <AppText variant="caption" color="primary" style={styles.stepCount}>
        STEP {step + 1} OF {total}
      </AppText>
      <AppText variant="heading">{title}</AppText>
      {hint ? (
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      ) : null}
      <View style={styles.stepBars}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={[styles.stepBar, { backgroundColor: i <= step ? theme.primary : theme.border }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stepHeader: { gap: 4 },
  stepCount: { fontWeight: '700', letterSpacing: 0.8 },
  stepBars: { flexDirection: 'row', gap: 6, marginTop: Spacing.sm },
  stepBar: { flex: 1, height: 6, borderRadius: 3 },
  field: { gap: Spacing.xs },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  box: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  boxText: { flex: 1, fontSize: 16 },
  modal: { flex: 1, paddingHorizontal: Spacing.lg, gap: Spacing.md },
  modalHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm },
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: Spacing.md },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: Spacing.md },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
  },
  optionText: { flex: 1, fontSize: 16 },
  empty: { textAlign: 'center', paddingVertical: Spacing.xl },
  phoneRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm },
  removePhone: { paddingBottom: 12 },
  addLink: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, alignSelf: 'flex-start', paddingVertical: Spacing.xs },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  photo: { width: 96, height: 96, borderRadius: Radius.md, overflow: 'hidden', borderWidth: 1 },
  photoAdd: { alignItems: 'center', justifyContent: 'center', gap: 4, borderStyle: 'dashed' },
  photoRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
});
