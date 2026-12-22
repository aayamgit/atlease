import type { StudentListItemDTO, StudentStatus } from '@atlease/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader, HEADER_NAVY } from '@/components/app-header';
import { BedPicker } from '@/components/bed-picker';
import { AppText, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { MaxContentWidth, Spacing, STUDENT_STATUS_TONE } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { toneColors, useTheme } from '@/hooks/use-theme';
import { dayLabel } from '@/lib/finance';
import { hostelPhotoSource } from '@/lib/photos';
import { useStudents } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';
import { call, roomAndBed, sym } from './tenant/parts';

type Filter = StudentStatus | 'all';
type Sort = 'name' | 'newest';

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'checked_out', label: 'Checked out' },
  { value: 'all', label: 'All' },
];

const YELLOW = '#FCD34D';

export const STUDENT_STATUS_LABEL: Record<StudentStatus, string> = {
  lead: 'Lead',
  reserved: 'Reserved',
  active: 'Active',
  on_leave: 'On leave',
  notice: 'Notice period',
  checked_out: 'Checked out',
  blacklisted: 'Blacklisted',
};

/** One tenant: photo or initial, name, status, call; room and bed; joining and check-out dates. */
function TenantCard({ s, onPress }: { s: StudentListItemDTO; onPress: () => void }) {
  const theme = useTheme();
  const tone = toneColors(theme, STUDENT_STATUS_TONE[s.status]);
  const place = roomAndBed(s.bedLabel);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.surface }, pressed && styles.pressed]}>
      <View style={styles.cardTop}>
        <View style={styles.avatar}>
          {s.photoPath ? (
            <Image source={hostelPhotoSource(s.photoPath)} style={styles.avatarImage} contentFit="cover" />
          ) : (
            <Text style={styles.avatarText}>{s.name.trim().charAt(0).toUpperCase() || 'T'}</Text>
          )}
        </View>
        <View style={styles.nameWrap}>
          <Text style={styles.name} numberOfLines={1}>
            {s.name}
          </Text>
          <View style={[styles.status, { backgroundColor: tone.bg }]}>
            <Text style={[styles.statusText, { color: tone.fg }]}>{STUDENT_STATUS_LABEL[s.status]}</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${s.name}`}
          hitSlop={6}
          onPress={() => call(s.phone)}
          style={({ pressed }) => [styles.callBtn, { backgroundColor: theme.primarySoft }, pressed && styles.pressed]}>
          <SymbolView name={sym('phone', 'call')} size={20} tintColor={HEADER_NAVY} />
        </Pressable>
        <SymbolView name={sym('chevron.right', 'chevron_right')} size={22} tintColor={HEADER_NAVY} />
      </View>

      <View style={styles.bedRow}>
        <SymbolView name={sym('bed.double', 'bed')} size={30} tintColor={HEADER_NAVY} />
        <Text style={styles.bedText} numberOfLines={1}>
          {place ? `Room ${place.room} · Bed ${place.bed}` : (s.bedLabel ?? 'No bed')}
        </Text>
      </View>

      <View style={[styles.dates, { borderTopColor: theme.border }]}>
        <View style={styles.date}>
          <AppText variant="caption" color="textSecondary">
            Date of joining
          </AppText>
          <Text style={styles.dateValue}>{s.admissionDate ? dayLabel(s.admissionDate) : 'Not set'}</Text>
        </View>
        <View style={[styles.date, styles.dateRight, { borderLeftColor: theme.border }]}>
          <AppText variant="caption" color="textSecondary">
            Estimated check-out date
          </AppText>
          <Text style={styles.dateValue}>{s.expectedCheckoutDate ? dayLabel(s.expectedCheckoutDate) : 'Not set'}</Text>
        </View>
      </View>
    </Pressable>
  );
}

export default function StudentsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const base = useRoleBase();
  const canAdmit = useCan('student.manage');
  /** A tenant is admitted to a vacant bed, so "Add" first asks for the room and bed in a pop-up. */
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const [sort, setSort] = useState<Sort>('name');

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, error, refetch, isRefetching } = useStudents(query, filter, sort);
  const total = data?.meta.total ?? 0;

  return (
    <View style={[styles.flex, { backgroundColor: theme.background, paddingBottom: keyboard }]}>
      <AppHeader title="Tenants" />
      <View style={styles.searchBand}>
        <View style={styles.search}>
          <SymbolView name={sym('magnifyingglass', 'search')} size={22} tintColor="#5D6178" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name or phone number"
            placeholderTextColor="#7A7E96"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.searchInput}
          />
          {search ? (
            <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => setSearch('')}>
              <SymbolView name={sym('xmark.circle.fill', 'cancel')} size={20} tintColor="#9A9DB0" />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={[styles.tabs, { borderBottomColor: theme.border }]}>
        {FILTERS.map((f) => {
          const active = f.value === filter;
          return (
            <Pressable key={f.value} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => setFilter(f.value)} style={styles.tab}>
              <Text style={[styles.tabText, { color: active ? HEADER_NAVY : theme.textSecondary }, active && styles.tabTextActive]}>{f.label}</Text>
              <View style={[styles.tabLine, active && { backgroundColor: YELLOW }]} />
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={data?.data ?? []}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[styles.list, { paddingBottom: Spacing.lg + (canAdmit ? 0 : insets.bottom) }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={theme.primary} />}
        ListHeaderComponent={
          <View style={styles.listHead}>
            <AppText color="textSecondary">
              {total} tenant{total === 1 ? '' : 's'}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sort === 'name' ? 'Sorted A to Z. Tap for newest first' : 'Newest first. Tap for A to Z'}
              hitSlop={8}
              onPress={() => setSort((s) => (s === 'name' ? 'newest' : 'name'))}
              style={styles.sortBtn}>
              <SymbolView name={sym('arrow.up.arrow.down', 'swap_vert')} size={20} tintColor={HEADER_NAVY} />
              <Text style={styles.sortText}>{sort === 'name' ? 'A–Z' : 'Newest'}</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <EmptyState
              title={query ? 'No tenants found' : 'No tenants here yet'}
              message={query ? 'Try another name or number.' : canAdmit ? 'Tap “+ Add tenant” to add one.' : undefined}
            />
          )
        }
        renderItem={({ item }) => <TenantCard s={item} onPress={() => router.push(`${base}/student/${item.id}`)} />}
      />

      {canAdmit ? (
        <View style={[styles.addBar, { backgroundColor: theme.surface, borderTopColor: theme.border, paddingBottom: 12 + (keyboard ? 0 : insets.bottom) }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPicking(true)}
            style={({ pressed }) => [styles.addBtn, pressed && styles.pressed]}>
            <Text style={styles.addText}>+ Add tenant</Text>
          </Pressable>
        </View>
      ) : null}
      {canAdmit ? <BedPicker visible={picking} onClose={() => setPicking(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  searchBand: {
    backgroundColor: HEADER_NAVY,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg + 4,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: Spacing.lg,
    height: 52,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  searchInput: { flex: 1, fontSize: 16, color: '#16194A', paddingVertical: 0 },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  tab: { flex: 1, alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.sm },
  tabText: { fontSize: 15, fontWeight: '600' },
  tabTextActive: { fontWeight: '800' },
  tabLine: { height: 4, alignSelf: 'stretch', borderRadius: 2, marginBottom: -1 },
  list: { padding: Spacing.md, gap: Spacing.md, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sortText: { fontSize: 15, fontWeight: '700', color: HEADER_NAVY },
  card: {
    borderRadius: 18,
    padding: Spacing.lg,
    gap: Spacing.md,
    shadowColor: HEADER_NAVY,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontSize: 20, fontWeight: '800', color: HEADER_NAVY },
  nameWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  name: { flexShrink: 1, fontSize: 19, fontWeight: '800', color: HEADER_NAVY },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  statusText: { fontSize: 12, fontWeight: '700' },
  callBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  bedRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  bedText: { flex: 1, fontSize: 22, fontWeight: '800', color: HEADER_NAVY },
  dates: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.md },
  date: { flex: 1, gap: 2 },
  dateRight: { borderLeftWidth: 1, paddingLeft: Spacing.md },
  dateValue: { fontSize: 16, fontWeight: '800', color: HEADER_NAVY },
  addBar: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.lg, paddingTop: 12 },
  addBtn: { backgroundColor: HEADER_NAVY, borderRadius: 14, alignItems: 'center', paddingVertical: 15, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  addText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
});
