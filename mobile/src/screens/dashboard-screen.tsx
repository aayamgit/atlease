import { formatINR, type DuesItemDTO, type Permission } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text as NativeText, View, type TextProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SideMenu } from '@/components/side-menu';
import { MaxContentWidth } from '@/constants/theme';
import { dayLabel, useDues, useTodayPayments } from '@/lib/finance';
import { useDashboard, useHostels } from '@/lib/queries';
import { useRoleBase } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';
import { bedShort } from './tenant/parts';
import { useNotifications } from '@/lib/complaints';

/** Home keeps the brand's light look in both themes. */
const C = {
  navy: '#1F2266',
  ink: '#16194A',
  icon: '#2B2F5E',
  muted: '#6A6E8A',
  line: '#E3E6F0',
  page: '#EEF1F9',
  card: '#FFFFFF',
  gold: '#FCD34D',
  goldInk: '#3A2E00',
  blue: '#2F55D4',
  red: '#E5373A',
  white: '#FFFFFF',
};

/** Soft circle colours for quick actions and stat icons. */
const TINT = {
  blue: '#DFE6FC',
  green: '#DDF3E5',
  peach: '#FDE5DB',
  purple: '#EEE4FB',
  amber: '#FDF0D3',
};

type IconName = SymbolViewProps['name'];
const icon = (ios: string, android: string): IconName => ({ ios, android, web: android }) as IconName;

type HostelAction = 'admit' | 'rooms';

/** Follows the phone's font size only up to a point: beyond it the cards here get cut off. */
const Text = (props: TextProps) => <NativeText maxFontSizeMultiplier={1.1} {...props} />;

interface QuickAction {
  key: string;
  label: string;
  icon: IconName;
  tint: string;
  permission: Permission;
  /** What the button does; null = not built yet. */
  run: HostelAction | Href | null;
}

function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'A';
}

function todayLong(): string {
  return new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function DashboardScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { session, membership } = useAuth();
  const base = useRoleBase();
  const permissions = membership?.permissions ?? [];
  const can = (p: Permission) => permissions.includes(p);
  const canSeeMoney = can('payment.read') || can('fee.read');
  const canCreateHostel = can('hostel.create');

  /** Chosen unit: a hostel id, 'all', or null for the default (the first hostel). */
  const [choice, setChoice] = useState<string | null>(null);
  const [picker, setPicker] = useState<'filter' | HostelAction | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const hostels = useHostels();
  const unread = useNotifications().data?.unread ?? 0;
  const firstHostelId = hostels.data?.[0]?.id ?? null;
  const hostelId = choice === 'all' ? null : (choice ?? (hostels.data && hostels.data.length > 1 ? firstHostelId : null));
  const dashboard = useDashboard(hostelId);
  const today = useTodayPayments(canSeeMoney);
  const dues = useDues(false);

  const hostelList = hostels.data ?? [];
  const summary = dashboard.data;
  /** Nothing works until there is a hostel, so the screen is shown with everything switched off. */
  const locked = hostels.isSuccess && hostelList.length === 0;
  const selected = hostelList.find((h) => h.id === hostelId) ?? null;

  const available = summary?.beds.available ?? 0;
  const occupied = (summary?.beds.occupied ?? 0) + (summary?.beds.notice ?? 0);
  const occupancy = summary?.occupancyPct ?? 0;

  const dueRows = (dues.data?.data ?? []).filter((d) => !hostelId || d.student.hostel?.id === hostelId);
  const dueCount = hostelId ? dueRows.length : (dues.data?.meta.total ?? dueRows.length);
  const todayPayments = (today.data?.data ?? []).filter((p) => p.status === 'success' && (!hostelId || p.hostelId === hostelId));
  const collectedToday = hostelId ? todayPayments.reduce((sum, p) => sum + p.amount, 0) : (today.data?.totals.amount ?? 0);
  // Due by the end of this month (older months too); next months' bills are not counted yet.
  const pending = summary?.finance?.pendingTillThisMonth ?? 0;
  const pendingStudents = summary?.finance?.pendingTillThisMonthStudents ?? 0;

  const refresh = async () => {
    setRefreshing(true);
    await queryClient.invalidateQueries();
    setRefreshing(false);
  };

  // Order set by the owner: rooms, tenants, money first; screens not built yet show "Soon".
  const actions: QuickAction[] = [
    { key: 'rooms', label: 'Room / Bed', icon: icon('bed.double', 'bed'), tint: TINT.blue, permission: 'hostel.read', run: 'rooms' },
    { key: 'tenants', label: 'Tenants', icon: icon('person.2', 'group'), tint: TINT.green, permission: 'student.read', run: `${base}/students` },
    { key: 'payments', label: 'Payments', icon: icon('creditcard', 'credit_card'), tint: TINT.peach, permission: 'payment.read', run: `${base}/collections` },
    { key: 'staff', label: 'Staff', icon: icon('person.3', 'groups'), tint: TINT.purple, permission: 'staff.read', run: base === '/owner' ? '/owner/staff' : null },
    { key: 'expense', label: 'Expenses', icon: icon('doc.text', 'receipt_long'), tint: TINT.peach, permission: 'expense.manage', run: base === '/owner' ? '/owner/expenses' : null },
    { key: 'bell', label: 'Hostel Bell', icon: icon('bell.and.waves.left.and.right', 'notifications_active'), tint: TINT.amber, permission: 'call.send', run: base === '/owner' ? '/owner/bell' : '/staff/calls' },
    { key: 'complaints', label: 'Complaints', icon: icon('exclamationmark.bubble', 'feedback'), tint: TINT.blue, permission: 'complaint.manage', run: `${base}/complaints` },
    // Only when at least one hostel serves food.
    ...((hostels.data ?? []).some((h) => h.messEnabled)
      ? [{ key: 'mess', label: 'Mess management', icon: icon('fork.knife', 'restaurant'), tint: TINT.purple, permission: 'mess.manage' as const, run: `${base}/mess` }]
      : []),
    { key: 'inout', label: 'In / Out', icon: icon('arrow.left.arrow.right', 'swap_horiz'), tint: TINT.blue, permission: 'attendance.manage', run: `${base}/in-out` },
  ];

  const openForHostel = (action: HostelAction, id: string) => {
    setPicker(null);
    router.push(action === 'admit' ? `${base}/hostel/${id}/admit` : `${base}/hostel/${id}`);
  };

  const runAction = (action: QuickAction) => {
    const { run } = action;
    if (run === null) return;
    if (run === 'admit' || run === 'rooms') {
      const id = hostelId ?? (hostelList.length === 1 ? hostelList[0]?.id : undefined);
      if (id) openForHostel(run, id);
      else setPicker(run);
      return;
    }
    router.push(run);
  };

  const remind = (d: DuesItemDTO) => {
    const digits = d.student.phone.replace(/\D/g, '');
    const text = `Hello ${d.student.name}, a gentle reminder that ${formatINR(d.outstanding)} is due at ${d.student.hostel?.name ?? 'your hostel'}. Please pay at the earliest. Thank you.`;
    void Linking.openURL(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`).catch(() =>
      Alert.alert('Could not open WhatsApp', 'Please send the reminder another way.'),
    );
  };

  const hostelLabel = selected ? selected.name : hostelList.length === 1 ? (hostelList[0]?.name ?? '') : 'All hostels';

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        {/* ------------------------------ header ------------------------------ */}
        <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
          <View pointerEvents="none" style={styles.rings}>
            {[420, 330, 240].map((size) => (
              <View key={size} style={[styles.ring, { width: size, height: size, borderRadius: size / 2 }]} />
            ))}
          </View>
          <View style={styles.inner}>
            <View style={styles.topBar}>
              <Pressable accessibilityRole="button" accessibilityLabel="Menu" hitSlop={10} onPress={() => setMenuOpen(true)}>
                <SymbolView name={icon('line.3.horizontal', 'menu')} size={30} tintColor={C.white} />
              </Pressable>
              <Image source={require('@/assets/images/splash-icon.png')} style={styles.logo} contentFit="contain" />
              {/* Home always shows the brand: the hostel's name is already in the banner below. */}
              <Text style={styles.wordmark} numberOfLines={1}>
                atLease
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Notifications"
                hitSlop={10}
                onPress={() => router.push(`${base}/notifications`)}>
                <SymbolView name={icon('bell', 'notifications')} size={28} tintColor={C.white} />
                {unread > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
                  </View>
                ) : null}
              </Pressable>
            </View>

            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>{session?.user.name ?? 'Welcome'}</Text>
            <Text style={styles.date}>{todayLong()}</Text>

            {locked ? (
              <View style={styles.banner}>
                <SymbolView name={icon('building.2', 'apartment')} size={30} tintColor={C.white} />
                <Text style={styles.bannerText} numberOfLines={2}>
                  {canCreateHostel ? 'Add your first hostel or PG' : 'Ask the owner to give you a hostel'}
                </Text>
                {canCreateHostel ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/owner/hostel/new')}
                    style={({ pressed }) => [styles.addPill, pressed && styles.pressed]}>
                    <Text style={styles.addPillText}>+ Add</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : hostelList.length > 0 ? (
              <View style={styles.banner}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Choose which hostel the dashboard shows"
                  onPress={() => setPicker('filter')}
                  disabled={hostelList.length < 2}
                  style={({ pressed }) => [styles.bannerPick, pressed && styles.pressed]}>
                  <SymbolView name={icon('building.2', 'apartment')} size={30} tintColor={C.white} />
                  <Text style={styles.bannerText} numberOfLines={1}>
                    {hostelLabel}
                  </Text>
                  {hostelList.length > 1 ? <SymbolView name={icon('chevron.down', 'expand_more')} size={26} tintColor={C.white} /> : null}
                </Pressable>
                {canCreateHostel ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add another hostel or PG"
                    onPress={() => router.push('/owner/hostel/new')}
                    style={({ pressed }) => [styles.addPill, pressed && styles.pressed]}>
                    <Text style={styles.addPillText}>+ Add</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        {/* ------------------------------- body ------------------------------- */}
        <View style={[styles.body, { paddingBottom: insets.bottom + 28 }]}>
          <View style={styles.inner}>
            <View style={[styles.statsCard, styles.shadow]}>
              {canSeeMoney ? (
                <>
                  <View style={styles.moneyRow}>
                    <MoneyStat tint={TINT.green} iconName={icon('banknote', 'savings')} color="#2E8B57" label="Collected today" value={formatINR(collectedToday)} />
                    <View style={styles.vLine} />
                    <MoneyStat tint={TINT.amber} iconName={icon('calendar', 'calendar_month')} color="#D9822B" label={pendingStudents > 0 ? `Pending dues · ${pendingStudents}` : 'Pending dues'} value={formatINR(pending)} />
                  </View>
                  <View style={styles.hLine} />
                </>
              ) : null}
              <View style={styles.bedRow}>
                <BedStat value={`${occupancy}%`} label="Occupancy" />
                <View style={styles.vLine} />
                <BedStat
                  value={String(available)}
                  label="Available beds"
                  onPress={locked ? undefined : () => router.push(selected ? `${base}/hostel/${selected.id}` : base === '/owner' ? '/owner/properties' : `${base}/students`)}
                />
                <View style={styles.vLine} />
                <BedStat value={String(occupied)} label="Occupied beds" onPress={locked ? undefined : () => router.push(`${base}/students`)} />
              </View>
            </View>

            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Quick actions</Text>
              {locked ? (
                <View style={styles.rowCenter}>
                  <SymbolView name={icon('lock', 'lock')} size={18} tintColor={C.muted} />
                  <Text style={styles.unlockText}>Add a hostel to unlock</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.grid}>
              {actions.map((a) => {
                const soon = a.run === null;
                const allowed = can(a.permission);
                const disabled = locked || soon || !allowed;
                return (
                  <Pressable
                    key={a.key}
                    accessibilityRole="button"
                    accessibilityState={{ disabled }}
                    accessibilityHint={locked ? 'Add a hostel first' : soon ? 'Coming soon' : !allowed ? 'You do not have access' : undefined}
                    disabled={disabled}
                    onPress={() => runAction(a)}
                    style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
                    <View style={[styles.actionCircle, { backgroundColor: a.tint }, disabled && !locked && styles.dim]}>
                      <SymbolView name={a.icon} size={26} tintColor={C.icon} />
                    </View>
                    <Text style={[styles.actionLabel, disabled && !locked && styles.mutedText]} numberOfLines={2}>
                      {a.label}
                    </Text>
                    {soon && !locked ? <Text style={styles.soon}>Soon</Text> : null}
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.divider} />

            {canSeeMoney ? (
              <View style={[styles.dueCard, styles.shadow]}>
                <View style={styles.dueHead}>
                  <SymbolView name={icon('calendar', 'calendar_month')} size={24} tintColor={C.icon} />
                  <View style={styles.flex}>
                    <Text style={styles.dueTitle}>Rent due{dueCount > 0 ? ` · ${dueCount}` : ''}</Text>
                    {dueRows.length === 0 ? <Text style={styles.mutedText}>{locked ? 'No rent due yet.' : 'Nobody owes rent right now.'}</Text> : null}
                  </View>
                  {dueCount > 0 ? (
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push(`${base}/collections`)}>
                      <Text style={styles.link}>View all</Text>
                    </Pressable>
                  ) : null}
                </View>
                {dueRows.slice(0, 3).map((d) => (
                  <DueRow key={d.student.id} due={d} onRemind={() => remind(d)} base={base} />
                ))}
              </View>
            ) : null}

            {!locked && (summary?.checkoutsNext30Days ?? 0) > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`${base}/students`)}
                style={({ pressed }) => [styles.soonBeds, styles.shadow, pressed && styles.pressed]}>
                <SymbolView name={icon('bed.double', 'bed')} size={26} tintColor={C.icon} />
                <Text style={styles.soonBedsText}>
                  {summary?.checkoutsNext30Days} {summary?.checkoutsNext30Days === 1 ? 'bed becomes' : 'beds become'} free in 30 days
                </Text>
                <SymbolView name={icon('chevron.right', 'chevron_right')} size={22} tintColor={C.icon} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </ScrollView>

      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} />

      <Modal visible={picker !== null} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPicker(null)}>
          <Pressable style={[styles.modalSheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sectionTitle}>{picker === 'filter' ? 'Show dashboard for' : 'Choose a hostel'}</Text>
            {picker === 'filter' ? (
              <PickRow
                label="All hostels"
                active={hostelId === null}
                onPress={() => {
                  setChoice('all');
                  setPicker(null);
                }}
              />
            ) : null}
            {hostelList.map((h) => (
              <PickRow
                key={h.id}
                label={h.name}
                hint={h.code}
                active={picker === 'filter' && hostelId === h.id}
                onPress={() => {
                  if (picker === 'filter') {
                    setChoice(h.id);
                    setPicker(null);
                  } else if (picker) openForHostel(picker, h.id);
                }}
              />
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function MoneyStat({ tint, iconName, color, label, value }: { tint: string; iconName: IconName; color: string; label: string; value: string }) {
  return (
    <View style={styles.moneyStat}>
      <View style={[styles.statIcon, { backgroundColor: tint }]}>
        <SymbolView name={iconName} size={20} tintColor={color} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.statLabel} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.moneyValue} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </View>
    </View>
  );
}

function BedStat({ value, label, onPress }: { value: string; label: string; onPress?: (() => void) | undefined }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={styles.bedStat}>
      <Text style={styles.bedValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function DueRow({ due, onRemind, base }: { due: DuesItemDTO; onRemind: () => void; base: string }) {
  const where = due.student.bedLabel ? (bedShort(due.student.bedLabel) ?? '') : (due.student.hostel?.name ?? '');
  return (
    <View style={styles.dueRow}>
      <Pressable accessibilityRole="button" onPress={() => router.push(`${base}/student/${due.student.id}` as Href)} style={styles.dueWho}>
        <View style={styles.dueAvatar}>
          <Text style={styles.dueAvatarText}>{initials(due.student.name)}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.dueName} numberOfLines={1}>
            {due.student.name}
          </Text>
          <Text style={styles.mutedSmall} numberOfLines={1}>
            <Text style={styles.dueAmount}>{formatINR(due.outstanding)}</Text>
            {where ? ` · ${where}` : ''}
          </Text>
          <Text style={styles.mutedSmall} numberOfLines={1}>
            Due {dayLabel(due.oldestDueDate).replace(/ \d{4}$/, '')}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Call ${due.student.name}`}
        onPress={() => void Linking.openURL(`tel:${due.student.phone}`)}
        style={({ pressed }) => [styles.callBtn, pressed && styles.pressed]}>
        <SymbolView name={icon('phone', 'call')} size={20} tintColor={C.navy} />
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onRemind} style={({ pressed }) => [styles.remindBtn, pressed && styles.pressed]}>
        <Text style={styles.remindText}>Remind</Text>
      </Pressable>
    </View>
  );
}

function PickRow({ label, hint, active, onPress }: { label: string; hint?: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.pickRow, active && styles.pickRowActive, pressed && styles.pressed]}>
      <Text style={styles.pickLabel} numberOfLines={1}>
        {label}
      </Text>
      {hint ? <Text style={styles.mutedText}>{hint}</Text> : null}
      {active ? <SymbolView name={icon('checkmark', 'check')} size={20} tintColor={C.navy} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: '#DC2626', alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  root: { flex: 1, backgroundColor: C.page },
  scroll: { flexGrow: 1 },
  flex: { flex: 1 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pressed: { opacity: 0.75 },
  dim: { opacity: 0.45 },
  mutedText: { color: C.muted, fontSize: 13 },
  mutedSmall: { color: C.muted, fontSize: 12 },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  shadow: {
    shadowColor: '#1F2266',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },

  header: {
    paddingHorizontal: 20,
    paddingBottom: 64,
    backgroundColor: C.navy,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
  },
  rings: { position: 'absolute', right: -150, top: 80, width: 420, height: 420, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.07)' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  logo: { width: 30, height: 34, marginLeft: 6 },
  wordmark: { flex: 1, color: C.white, fontSize: 23, fontWeight: '600', letterSpacing: -0.3, marginLeft: -6 },
  avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: C.navy, fontWeight: '700', fontSize: 17 },

  title: { marginTop: 20, color: C.white, fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5 },
  date: { marginTop: 2, color: 'rgba(255,255,255,0.92)', fontSize: 14 },

  banner: {
    marginTop: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 16,
    paddingVertical: 14,
    paddingLeft: 16,
    paddingRight: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  bannerText: { flex: 1, color: C.white, fontSize: 15, fontWeight: '500' },
  bannerPick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 },
  addPill: { backgroundColor: C.gold, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  addPillText: { color: C.goldInk, fontWeight: '700', fontSize: 14 },

  body: { flexGrow: 1, marginTop: -40, paddingHorizontal: 16 },
  statsCard: { backgroundColor: C.card, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 18 },
  moneyRow: { flexDirection: 'row', alignItems: 'center' },
  moneyStat: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  statIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  statLabel: { color: C.muted, fontSize: 12 },
  moneyValue: { color: C.ink, fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  vLine: { width: 1, alignSelf: 'stretch', backgroundColor: C.line, marginHorizontal: 10 },
  hLine: { height: 1, backgroundColor: C.line, marginVertical: 12 },
  bedRow: { flexDirection: 'row' },
  bedStat: { flex: 1, gap: 2 },
  bedValue: { color: C.ink, fontSize: 22, fontWeight: '700' },

  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 14, paddingHorizontal: 4 },
  sectionTitle: { color: C.ink, fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  unlockText: { color: C.muted, fontSize: 14 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  action: { width: '25%', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  actionCircle: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: C.ink, fontSize: 12, textAlign: 'center', lineHeight: 16 },
  soon: { color: C.muted, fontSize: 11, fontWeight: '700', marginTop: -4 },

  divider: { height: 1, backgroundColor: '#D9DEEC', marginTop: 20, marginBottom: 16 },

  dueCard: { backgroundColor: C.card, borderRadius: 20, padding: 14, gap: 6 },
  dueHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  dueTitle: { color: C.ink, fontSize: 17, fontWeight: '700' },
  link: { color: C.blue, fontSize: 13, fontWeight: '700' },
  dueRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12, marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  dueWho: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dueAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: TINT.blue, alignItems: 'center', justifyContent: 'center' },
  dueAvatarText: { color: C.navy, fontWeight: '700', fontSize: 13 },
  dueName: { color: C.ink, fontSize: 14, fontWeight: '700' },
  dueAmount: { color: C.red, fontSize: 13, fontWeight: '700' },
  callBtn: { width: 38, height: 36, borderRadius: 10, backgroundColor: TINT.blue, alignItems: 'center', justifyContent: 'center' },
  remindBtn: { backgroundColor: C.navy, borderRadius: 10, paddingHorizontal: 12, height: 36, justifyContent: 'center' },
  remindText: { color: C.white, fontWeight: '700', fontSize: 13 },

  soonBeds: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    backgroundColor: C.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  soonBedsText: { flex: 1, color: C.ink, fontSize: 14, fontWeight: '600' },

  backdrop: { flex: 1, backgroundColor: 'rgba(10,12,40,0.45)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 8 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 12, borderRadius: 14 },
  pickRowActive: { backgroundColor: TINT.blue },
  pickLabel: { flex: 1, color: C.ink, fontSize: 15, fontWeight: '600' },
});
