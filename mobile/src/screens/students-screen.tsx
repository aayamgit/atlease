import type { InviteLinkDTO, StudentListItemDTO, StudentStatus } from '@atlease/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader, HEADER_NAVY } from '@/components/app-header';
import { BedPicker } from '@/components/bed-picker';
import { EditReservedSheet } from '@/components/edit-reserved-sheet';
import { RingSheet, type RingTarget } from '@/components/ring-sheet';
import { AppText, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { MaxContentWidth, Spacing, STUDENT_STATUS_TONE } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { toneColors, useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { dayLabel } from '@/lib/finance';
import { hostelPhotoSource } from '@/lib/photos';
import { useFloors, useHostels, useStudents } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';
import { bedShort, call, sym } from './tenant/parts';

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

interface LinkAction {
  label: string;
  danger?: boolean;
  onPress: () => void;
}

/** One tenant in a compact row: photo or initial, name and status, room and bed with dates, call. */
function TenantCard({ s, onPress, actions = [] }: { s: StudentListItemDTO; onPress: () => void; actions?: readonly LinkAction[] }) {
  const theme = useTheme();
  const tone = toneColors(theme, STUDENT_STATUS_TONE[s.status]);
  const where = bedShort(s.bedLabel) ?? 'No bed';
  const dates = [
    s.admissionDate ? `${s.pendingInviteId ? 'Joining' : 'Joined'} ${dayLabel(s.admissionDate)}` : null,
    s.expectedCheckoutDate ? `Out ${dayLabel(s.expectedCheckoutDate)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.surface }, pressed && styles.pressed]}>
      <View style={styles.avatar}>
        {s.photoPath ? (
          <Image source={hostelPhotoSource(s.photoPath)} style={styles.avatarImage} contentFit="cover" />
        ) : (
          <Text style={styles.avatarText}>{s.name.trim().charAt(0).toUpperCase() || 'T'}</Text>
        )}
      </View>
      <View style={styles.cardBody}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {s.name}
          </Text>
          <View style={[styles.status, { backgroundColor: tone.bg }]}>
            <Text style={[styles.statusText, { color: tone.fg }]}>{STUDENT_STATUS_LABEL[s.status]}</Text>
          </View>
        </View>
        <Text style={styles.where} numberOfLines={1}>
          {where}
        </Text>
        {s.pendingInviteId ? <Text style={styles.linkSent}>Link sent · form not filled yet</Text> : null}
        {dates ? (
          <Text style={[styles.dates, { color: theme.textSecondary }]} numberOfLines={1}>
            {dates}
          </Text>
        ) : null}
        {actions.length > 0 ? (
          <View style={styles.actions}>
            {actions.map((a) => (
              <Pressable
                key={a.label}
                accessibilityRole="button"
                accessibilityLabel={`${a.label}: ${s.name}`}
                hitSlop={4}
                onPress={a.onPress}
                style={({ pressed }) => [styles.actionBtn, { backgroundColor: a.danger ? '#FDE2E2' : theme.primarySoft }, pressed && styles.pressed]}>
                <Text style={[styles.actionText, { color: a.danger ? '#B91C1C' : HEADER_NAVY }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Call ${s.name}`}
        hitSlop={8}
        onPress={() => call(s.phone)}
        style={({ pressed }) => [styles.callBtn, { backgroundColor: theme.primarySoft }, pressed && styles.pressed]}>
        <SymbolView name={sym('phone', 'call')} size={18} tintColor={HEADER_NAVY} />
      </Pressable>
    </Pressable>
  );
}

/** A small filter chip for hostels and floors. */
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, { borderColor: active ? HEADER_NAVY : theme.border, backgroundColor: active ? HEADER_NAVY : theme.surface }]}>
      <Text style={[styles.chipText, { color: active ? '#FFFFFF' : HEADER_NAVY }]}>{label}</Text>
    </Pressable>
  );
}

export default function StudentsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const base = useRoleBase();
  const canAdmit = useCan('student.manage');
  const canManageLink = useCan('invite.manage');
  const canRing = useCan('call.send');
  const [ringing, setRinging] = useState<RingTarget | null>(null);
  /** A tenant is admitted to a vacant bed, so "Add" first asks for the room and bed in a pop-up. */
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const [sort, setSort] = useState<Sort>('name');
  /** null: every hostel / every floor. */
  const [chosenHostel, setChosenHostel] = useState<string | null>(null);
  const [floorId, setFloorId] = useState<string | null>(null);
  const hostels = useHostels().data ?? [];
  // Floors only make sense inside one hostel: the only one, or the one picked.
  const hostelId = hostels.length === 1 ? (hostels[0]?.id ?? null) : chosenHostel;
  const floors = [...(useFloors(hostelId ?? '').data ?? [])].sort((a, b) => a.level - b.level);
  const pickHostel = (id: string | null) => {
    setChosenHostel(id);
    setFloorId(null);
  };

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, error, refetch, isRefetching } = useStudents(query, filter, sort, { hostelId, floorId });
  const total = data?.meta.total ?? 0;

  const queryClient = useQueryClient();
  const cancelLink = (s: StudentListItemDTO) =>
    api
      .delete(`/v1/hostels/${s.hostel?.id}/invites/${s.pendingInviteId}`)
      .then(() => queryClient.invalidateQueries())
      .catch((err: unknown) => Alert.alert('Could not delete', err instanceof ApiError ? err.message : 'Please try again.'));
  const [editing, setEditing] = useState<StudentListItemDTO | null>(null);
  const [resending, setResending] = useState(false);
  /** Says where the new link went, or offers to share it when WhatsApp did not take it. */
  const linkResult = ({ invite, fresh }: InviteLinkDTO) => {
    void queryClient.invalidateQueries();
    if (!fresh) return;
    if (fresh.sentOnWhatsApp) {
      Alert.alert('Link sent', `A new form link was sent to ${invite.name} on WhatsApp (${invite.phone}). The old link no longer works.`);
      return;
    }
    Alert.alert('WhatsApp did not send it', `The new link for ${invite.name} is ready. Share it another way.`, [
      { text: 'Close', style: 'cancel' },
      { text: 'Share link', onPress: () => void Share.share({ message: fresh.message }) },
    ]);
  };
  const resend = async (s: StudentListItemDTO) => {
    if (resending) return;
    setResending(true);
    try {
      linkResult(await api.post<InviteLinkDTO>(`/v1/hostels/${s.hostel?.id}/invites/${s.pendingInviteId}/resend`, {}));
    } catch (err) {
      Alert.alert('Could not send', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setResending(false);
    }
  };
  const askResend = (s: StudentListItemDTO) =>
    Alert.alert('Send the link again?', `${s.name} gets a new form link on ${s.phone}. The old link stops working.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send', onPress: () => void resend(s) },
    ]);
  const askRemove = (s: StudentListItemDTO) =>
    Alert.alert(
      `Delete ${s.name}?`,
      `The admission form is not filled in yet. The link stops working and ${bedShort(s.bedLabel) ?? 'the bed'} becomes vacant.`,
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void cancelLink(s) },
      ],
    );
  /** Someone with only an admission link has no tenant page yet. */
  const open = (s: StudentListItemDTO) => {
    if (!s.pendingInviteId) return router.push(`${base}/student/${s.id}`);
    Alert.alert(
      `${bedShort(s.bedLabel) ?? 'A bed'} is kept for ${s.name}`,
      `The admission form link was sent to ${s.phone}. They become an active tenant as soon as they fill it in.`,
    );
  };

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

      {hostels.length > 1 || floors.length > 0 ? (
        <View style={styles.filters}>
          {hostels.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Chip label="All hostels" active={chosenHostel === null} onPress={() => pickHostel(null)} />
              {hostels.map((h) => (
                <Chip key={h.id} label={h.name} active={chosenHostel === h.id} onPress={() => pickHostel(h.id)} />
              ))}
            </ScrollView>
          ) : null}
          {floors.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Chip label="All floors" active={floorId === null} onPress={() => setFloorId(null)} />
              {floors.map((f) => (
                <Chip key={f.id} label={f.block ? `${f.block} · ${f.name}` : f.name} active={floorId === f.id} onPress={() => setFloorId(f.id)} />
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}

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
            {canRing && hostelId && filter === 'active' && total > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ring these tenants with Hostel Bell"
                hitSlop={8}
                onPress={() => {
                  const floor = floors.find((f) => f.id === floorId);
                  setRinging(
                    floor
                      ? { hostelId, floorId: floor.id, who: `everyone on ${floor.block ? `${floor.block} · ${floor.name}` : floor.name}` }
                      : { hostelId, who: 'all tenants' },
                  );
                }}
                style={({ pressed }) => [styles.ringBtn, pressed && styles.pressed]}>
                <SymbolView name={sym('bell.fill', 'notifications_active')} size={16} tintColor={HEADER_NAVY} />
                <Text style={styles.ringText}>{floorId ? 'Ring floor' : 'Ring all'}</Text>
              </Pressable>
            ) : null}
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
        renderItem={({ item }) => (
          <TenantCard
            s={item}
            onPress={() => open(item)}
            {...(item.pendingInviteId && item.hostel && canManageLink
              ? {
                  actions: [
                    { label: 'Edit', onPress: () => setEditing(item) },
                    { label: 'Resend link', onPress: () => askResend(item) },
                    { label: 'Delete', danger: true, onPress: () => askRemove(item) },
                  ],
                }
              : {})}
          />
        )}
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
      {editing ? (
        <EditReservedSheet
          key={editing.id}
          person={editing}
          onClose={() => setEditing(null)}
          onSaved={(result) => {
            setEditing(null);
            linkResult(result);
          }}
        />
      ) : null}
      <RingSheet target={ringing} onClose={() => setRinging(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  searchBand: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: '#FFFFFF',
    borderColor: HEADER_NAVY,
    borderWidth: 1.5,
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
    // Same gap between every label, whatever its length.
    justifyContent: 'space-evenly',
    borderBottomWidth: 1,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  tab: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.sm, paddingHorizontal: 6 },
  tabText: { fontSize: 15, fontWeight: '600' },
  tabTextActive: { fontWeight: '800' },
  tabLine: { height: 4, alignSelf: 'stretch', borderRadius: 2, marginBottom: -1 },
  list: { padding: Spacing.md, gap: Spacing.sm, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ringText: { fontSize: 13, fontWeight: '800', color: HEADER_NAVY },
  ringBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: YELLOW, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, marginLeft: 'auto', marginRight: Spacing.md },
  sortText: { fontSize: 15, fontWeight: '700', color: HEADER_NAVY },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
    shadowColor: HEADER_NAVY,
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontSize: 17, fontWeight: '800', color: HEADER_NAVY },
  cardBody: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '800', color: HEADER_NAVY },
  status: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  statusText: { fontSize: 11, fontWeight: '700' },
  where: { fontSize: 14, fontWeight: '700', color: HEADER_NAVY },
  linkSent: { fontSize: 12, fontWeight: '600', color: '#B45309' },
  dates: { fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: 6 },
  actionBtn: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  actionText: { fontSize: 12, fontWeight: '800' },
  callBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  filters: { gap: Spacing.sm, paddingTop: Spacing.sm },
  chipRow: { gap: Spacing.sm, paddingHorizontal: Spacing.md },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: '700' },
  addBar: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.lg, paddingTop: 12 },
  addBtn: { backgroundColor: HEADER_NAVY, borderRadius: 14, alignItems: 'center', paddingVertical: 15, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  addText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
});
