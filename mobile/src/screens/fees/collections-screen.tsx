import {
  formatINR,
  todayISO,
  type CollectionTenantDTO,
  type DepositItemDTO,
  type MonthDueItemDTO,
  type MonthPaidItemDTO,
} from '@atlease/shared';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { HEADER_NAVY } from '@/components/app-header';
import { Segments } from '@/components/segments';
import { AppText, EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { dayLabel, monthLabel, useDeposits, useMonthlyCollection } from '@/lib/finance';
import { useHostels } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';
import { bedShort, sym } from '../tenant/parts';
import { reminderWhen, ReminderSheet, type ReminderTarget } from './reminder-sheet';

const YELLOW = '#FCD34D';
const GREEN = '#15803D';
const RED = '#B91C1C';

type Section = 'monthly' | 'deposits';
const SECTIONS = [
  { value: 'monthly', label: 'Monthly collection' },
  { value: 'deposits', label: 'Deposits' },
] as const;

/** Moves a YYYY-MM month by `delta` months. */
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const shortMonth = (month: string) => monthLabel(month).split(' ')[0] ?? month;

/** Tabs with the same gap between every label and a yellow line under the chosen one. */
function Tabs<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.tabs, { borderBottomColor: theme.border }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => onChange(o.value)} style={styles.tab}>
            <Text style={[styles.tabText, { color: active ? HEADER_NAVY : theme.textSecondary }, active && styles.tabTextActive]}>{o.label}</Text>
            <View style={[styles.tabLine, active && { backgroundColor: YELLOW }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

function Counter({ label, tone }: { label: string; tone: 'good' | 'bad' }) {
  return (
    <View style={[styles.counter, { backgroundColor: tone === 'good' ? 'rgba(134,239,172,0.18)' : 'rgba(252,211,77,0.2)' }]}>
      <Text style={[styles.counterText, { color: tone === 'good' ? '#BBF7D0' : YELLOW }]}>{label}</Text>
    </View>
  );
}

/** A compact tenant row: initial, name, a detail line, and the amount on the right. */
function TenantRow({
  student,
  detail,
  amount,
  amountColor,
  badge,
  note,
  action,
  onPress,
}: {
  student: CollectionTenantDTO;
  detail: string;
  amount: number;
  amountColor: string;
  badge?: ReactNode;
  /** A small third line, e.g. when the last reminder went. */
  note?: string | null;
  /** A small button on the right, e.g. remind this tenant. */
  action?: ReactNode;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: theme.surface }, pressed && styles.pressed]}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{student.name.trim().charAt(0).toUpperCase() || 'T'}</Text>
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={styles.rowName} numberOfLines={1}>
            {student.name}
          </Text>
          {badge}
        </View>
        <Text style={[styles.rowDetail, { color: theme.textSecondary }]} numberOfLines={1}>
          {detail}
        </Text>
        {note ? (
          <Text style={[styles.rowNote, { color: theme.textSecondary }]} numberOfLines={1}>
            {note}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.rowAmount, { color: amountColor }]}>{formatINR(amount)}</Text>
      {action}
    </Pressable>
  );
}

function Pill({ label, color, bg }: { label: string; color: string; bg: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

/* ----------------------------- monthly collection ---------------------------- */

function MonthlyCollection({ hostelId }: { hostelId: string | null }) {
  const base = useRoleBase();
  const current = todayISO().slice(0, 7);
  const [month, setMonth] = useState(current);
  const [tab, setTab] = useState<'paid' | 'due'>('due');
  const [reminding, setReminding] = useState<ReminderTarget | null>(null);
  const canRemind = useCan('payment.collect');
  const { data, isLoading, error, refetch } = useMonthlyCollection(month, hostelId);
  const openTenant = (id: string) => router.push(`${base}/student/${id}`);

  const dueDetail = (d: MonthDueItemDTO) => {
    const bed = d.student.bedLabel ? `${bedShort(d.student.bedLabel)} · ` : '';
    if (d.earlier === 0) return `${bed}${shortMonth(month)} ${formatINR(d.thisMonth)}`;
    const months = d.months.map((mo) => shortMonth(mo.month)).join(', ');
    return `${bed}${months} · ${formatINR(d.earlier)} from earlier`;
  };
  const paidDetail = (p: MonthPaidItemDTO) =>
    [bedShort(p.student.bedLabel), p.paidOn ? `Paid ${dayLabel(p.paidOn.slice(0, 10))}` : null].filter(Boolean).join(' · ');

  return (
    <View style={styles.section}>
      <View style={styles.monthBar}>
        <Pressable accessibilityLabel="Previous month" hitSlop={10} onPress={() => setMonth(shiftMonth(month, -1))} style={styles.monthArrow}>
          <SymbolView name={sym('chevron.left', 'chevron_left')} size={22} tintColor={HEADER_NAVY} />
        </Pressable>
        <Text style={styles.monthText}>{monthLabel(month)}</Text>
        <Pressable
          accessibilityLabel="Next month"
          hitSlop={10}
          disabled={month >= current}
          onPress={() => setMonth(shiftMonth(month, 1))}
          style={[styles.monthArrow, month >= current && styles.disabled]}>
          <SymbolView name={sym('chevron.right', 'chevron_right')} size={22} tintColor={HEADER_NAVY} />
        </Pressable>
      </View>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data ? (
        <>
          <View style={styles.hero}>
            <View style={styles.heroTop}>
              <Text style={styles.heroLabel}>Collected</Text>
              <View style={styles.counters}>
                <Counter label={`✓ ${data.paid.length} paid`} tone="good" />
                <Counter label={`${data.due.length} due`} tone="bad" />
              </View>
            </View>
            <Text style={styles.heroValue}>{formatINR(data.collected)}</Text>
            <Text style={styles.heroSub}>of {formatINR(data.billed)} billed this month</Text>
            <View style={styles.heroBar}>
              <View style={[styles.heroFill, { width: `${data.billed ? Math.min(100, (data.collected / data.billed) * 100) : 0}%` }]} />
            </View>
            <View style={styles.heroPending}>
              <Text style={styles.heroLabel}>Pending</Text>
              <Text style={styles.heroPendingValue}>{formatINR(data.pending)}</Text>
            </View>
            {data.pendingEarlier > 0 ? (
              <Text style={styles.heroSub}>Includes {formatINR(data.pendingEarlier)} left from earlier months</Text>
            ) : null}
            {canRemind && month === current && data.due.length > 0 ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setReminding({ kind: 'all', count: data.due.length, amount: data.pending })}
                  style={({ pressed }) => [styles.remindBtn, pressed && styles.pressed]}>
                  <SymbolView name={sym('bell.badge.fill', 'notifications_active')} size={18} tintColor={HEADER_NAVY} />
                  <Text style={styles.remindText}>Send payment reminder to all</Text>
                </Pressable>
                <Text style={styles.lastSent}>
                  {data.lastReminder ? `Last reminder sent ${reminderWhen(data.lastReminder)}` : 'No reminder sent yet'}
                </Text>
              </>
            ) : null}
          </View>
          <ReminderSheet target={reminding} onClose={() => setReminding(null)} hostelId={hostelId} />

          <Tabs
            options={[
              { value: 'due', label: `Due (${data.due.length})` },
              { value: 'paid', label: `Paid (${data.paid.length})` },
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === 'due' ? (
            data.due.length === 0 ? (
              <EmptyState title="Nothing due" message={`Everyone has paid for ${monthLabel(month)}.`} />
            ) : (
              <View style={styles.list}>
                {data.due.map((d) => (
                  <TenantRow
                    key={d.student.id}
                    student={d.student}
                    detail={dueDetail(d)}
                    amount={d.due}
                    amountColor={RED}
                    note={d.lastReminder ? `Reminded ${reminderWhen(d.lastReminder)}` : null}
                    action={
                      canRemind && month === current ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Send ${d.student.name} a payment reminder`}
                          hitSlop={8}
                          onPress={() =>
                            setReminding({ kind: 'one', studentId: d.student.id, name: d.student.name, amount: d.due, lastReminder: d.lastReminder })
                          }
                          style={({ pressed }) => [styles.bellBtn, pressed && styles.pressed]}>
                          <SymbolView name={sym('bell.fill', 'notifications')} size={16} tintColor={HEADER_NAVY} />
                        </Pressable>
                      ) : undefined
                    }
                    onPress={() => openTenant(d.student.id)}
                  />
                ))}
              </View>
            )
          ) : data.paid.length === 0 ? (
            <EmptyState title="No one has paid yet" message={`Payments for ${monthLabel(month)} show here.`} />
          ) : (
            <View style={styles.list}>
              {data.paid.map((p) => (
                <TenantRow
                  key={p.student.id}
                  student={p.student}
                  detail={paidDetail(p)}
                  amount={p.amount}
                  amountColor={GREEN}
                  badge={p.advance ? <Pill label="Advance" color="#1E40AF" bg="#DBEAFE" /> : undefined}
                  onPress={() => openTenant(p.student.id)}
                />
              ))}
            </View>
          )}
          <AppText variant="caption" color="textSecondary" style={styles.note}>
            A month shows as paid even when the money came later. Advance paid earlier settles each month as its bill is made.
          </AppText>
        </>
      ) : null}
    </View>
  );
}

/* ---------------------------------- deposits --------------------------------- */

function Deposits({ hostelId }: { hostelId: string | null }) {
  const base = useRoleBase();
  const [tab, setTab] = useState<'held' | 'pending' | 'refund'>('held');
  const { data, isLoading, error, refetch } = useDeposits(hostelId);

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return null;

  const lists: Record<typeof tab, DepositItemDTO[]> = { held: data.heldList, pending: data.pendingList, refund: data.refundList };
  const color = tab === 'held' ? GREEN : tab === 'pending' ? RED : '#B45309';
  const empty = {
    held: 'No deposit is held right now.',
    pending: 'Every tenant has paid their deposit.',
    refund: 'No refunds are owed to tenants who have left.',
  }[tab];

  return (
    <View style={styles.section}>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <Text style={styles.heroLabel}>Deposit held</Text>
          <View style={styles.counters}>
            <Counter label={`${data.heldList.length} tenants`} tone="good" />
          </View>
        </View>
        <Text style={styles.heroValue}>{formatINR(data.held)}</Text>
        <Text style={styles.heroSub}>Refundable caution money, returned at check-out</Text>
        <View style={styles.depositSplit}>
          <View style={styles.flex}>
            <Text style={styles.heroLabel}>To collect</Text>
            <Text style={styles.heroPendingValue}>{formatINR(data.pending)}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.heroLabel}>To refund</Text>
            <Text style={styles.heroPendingValue}>{formatINR(data.toRefund)}</Text>
          </View>
        </View>
      </View>

      <Tabs
        options={[
          { value: 'held', label: `Held (${data.heldList.length})` },
          { value: 'pending', label: `To collect (${data.pendingList.length})` },
          { value: 'refund', label: `To refund (${data.refundList.length})` },
        ]}
        value={tab}
        onChange={setTab}
      />

      {lists[tab].length === 0 ? (
        <EmptyState title="Nothing here" message={empty} />
      ) : (
        <View style={styles.list}>
          {lists[tab].map((d) => (
            <TenantRow
              key={d.student.id}
              student={d.student}
              detail={bedShort(d.student.bedLabel) ?? (d.student.status === 'checked_out' ? 'Checked out' : 'No bed')}
              amount={d.amount}
              amountColor={color}
              onPress={() => router.push(`${base}/student/${d.student.id}`)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** Payments: monthly rent and charges, and caution deposits, each in its own section. */
export default function CollectionsScreen() {
  const theme = useTheme();
  const canRead = useCan('fee.read');
  const [section, setSection] = useState<Section>('monthly');
  const [hostelId, setHostelId] = useState<string | null>(null);
  const hostels = useHostels().data ?? [];
  const queryClient = useQueryClient();
  const fetching = useIsFetching({ queryKey: ['collections'] }) > 0;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['collections'] });

  if (!canRead) {
    return (
      <Screen title="Payments">
        <EmptyState title="No access" message="Ask the owner for access to fees." />
      </Screen>
    );
  }

  return (
    <Screen title="Payments" refreshing={fetching} onRefresh={refresh}>
      <Segments options={SECTIONS} value={section} onChange={setSection} />
      {hostels.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {[{ id: null, name: 'All hostels' } as { id: string | null; name: string }, ...hostels].map((h) => {
            const active = h.id === hostelId;
            return (
              <Pressable
                key={h.id ?? 'all'}
                onPress={() => setHostelId(h.id)}
                style={[styles.chip, { borderColor: active ? HEADER_NAVY : theme.border, backgroundColor: active ? HEADER_NAVY : theme.surface }]}>
                <Text style={[styles.chipText, { color: active ? '#FFFFFF' : HEADER_NAVY }]}>{h.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {section === 'monthly' ? <MonthlyCollection hostelId={hostelId} /> : <Deposits hostelId={hostelId} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.3 },
  section: { gap: Spacing.md },
  chips: { gap: Spacing.sm },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: '700' },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthArrow: { padding: 6 },
  monthText: { fontSize: 17, fontWeight: '800', color: HEADER_NAVY },
  hero: { backgroundColor: HEADER_NAVY, borderRadius: 18, padding: Spacing.lg, gap: 4 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600' },
  heroValue: { color: '#FFFFFF', fontSize: 28, fontWeight: '800' },
  heroSub: { color: 'rgba(255,255,255,0.65)', fontSize: 12 },
  heroBar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: Spacing.sm, overflow: 'hidden' },
  heroFill: { height: '100%', backgroundColor: YELLOW, borderRadius: 3 },
  heroPending: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  heroPendingValue: { color: YELLOW, fontSize: 18, fontWeight: '800' },
  remindBtn: {
    marginTop: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: YELLOW,
    borderRadius: 12,
    paddingVertical: 10,
  },
  remindText: { fontSize: 15, fontWeight: '800', color: HEADER_NAVY },
  lastSent: { color: 'rgba(255,255,255,0.7)', fontSize: 12, textAlign: 'center', marginTop: 6 },
  bellBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  rowNote: { fontSize: 11 },
  depositSplit: { flexDirection: 'row', gap: Spacing.md, marginTop: Spacing.sm },
  counters: { flexDirection: 'row', gap: 6 },
  counter: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  counterText: { fontSize: 12, fontWeight: '800' },
  tabs: { flexDirection: 'row', justifyContent: 'space-evenly', borderBottomWidth: 1 },
  tab: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.sm, paddingHorizontal: 6 },
  tabText: { fontSize: 14, fontWeight: '600' },
  tabTextActive: { fontWeight: '800' },
  tabLine: { height: 4, alignSelf: 'stretch', borderRadius: 2, marginBottom: -1 },
  list: { gap: Spacing.sm },
  row: {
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
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '800', color: HEADER_NAVY },
  rowBody: { flex: 1, gap: 2 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  rowName: { flexShrink: 1, fontSize: 15, fontWeight: '800', color: HEADER_NAVY },
  rowDetail: { fontSize: 12 },
  rowAmount: { fontSize: 15, fontWeight: '800' },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  pillText: { fontSize: 11, fontWeight: '700' },
  note: { marginTop: Spacing.sm },
});
