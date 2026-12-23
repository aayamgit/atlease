import {
  NIGHT_STATUS_LABELS,
  NIGHT_STATUSES,
  todayISO,
  type InOutDTO,
  type MovementType,
  type NightAttendanceDTO,
  type NightStatus,
} from '@atlease/shared';
import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { HostelChips, Segments, useHostelChoice } from '@/components/segments';
import { AppText, Button, EmptyState, ErrorState, LoadingState, Row, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { isoToDmy } from '@/screens/tenant-form';
import { bedShort } from '../tenant/parts';

type Tab = 'move' | 'night';

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
function shiftDay(iso: string, by: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** Who went out and came back, and the night roll call. */
export default function InOutScreen() {
  const { hostels, hostelId, setHostelId, loading } = useHostelChoice();
  const [tab, setTab] = useState<Tab>('move');

  const header = (
    <>
      <Stack.Screen options={{ title: 'In / Out' }} />
      <HostelChips hostels={hostels} value={hostelId} onChange={setHostelId} />
      <Segments
        options={[
          { value: 'move', label: 'In / Out' },
          { value: 'night', label: 'Night roll call' },
        ]}
        value={tab}
        onChange={setTab}
      />
    </>
  );

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {loading ? (
        <Screen edges={['left', 'right']}>
          <Stack.Screen options={{ title: 'In / Out' }} />
          <LoadingState />
        </Screen>
      ) : !hostelId ? (
        <Screen edges={['left', 'right']}>
          <Stack.Screen options={{ title: 'In / Out' }} />
          <EmptyState title="No hostel yet" message="Add a hostel first." />
        </Screen>
      ) : tab === 'move' ? (
        <MovesTab key={hostelId} hostelId={hostelId} header={header} />
      ) : (
        <NightTab key={hostelId} hostelId={hostelId} header={header} />
      )}
    </KeyboardAvoidingView>
  );
}

/* ---------------------------------- in / out ---------------------------------- */

function MovesTab({ hostelId, header }: { hostelId: string; header: ReactNode }) {
  const theme = useTheme();
  const query = useQuery({
    queryKey: ['in-out', hostelId],
    queryFn: () => api.get<InOutDTO>(`/v1/hostels/${hostelId}/in-out`),
  });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'out'>('all');

  const record = async (studentId: string, type: MovementType) => {
    setBusy(studentId);
    try {
      const note = notes[studentId]?.trim();
      await api.post(`/v1/hostels/${hostelId}/in-out`, { studentId, type, ...(note ? { note } : {}) });
      setNotes((n) => ({ ...n, [studentId]: '' }));
      await query.refetch();
    } catch (err) {
      Alert.alert('Could not save', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const data = query.data;
  const tenants = (data?.tenants ?? []).filter((t) => filter === 'all' || t.out);
  return (
    <Screen edges={['left', 'right']} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {header}
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data || data.tenants.length === 0 ? (
        <EmptyState title="No tenants" message="Tenants staying in this hostel show here." />
      ) : (
        <>
          <Row>
            <Stat label="Inside" value={data.tenants.length - data.outNow} tone={theme.success} bg={theme.successSoft} />
            <Stat label="Out now" value={data.outNow} tone={theme.warning} bg={theme.warningSoft} />
            <Stat label="Moves today" value={data.movements.length} tone={theme.primary} bg={theme.primarySoft} />
          </Row>
          <Segments
            options={[
              { value: 'all', label: `Everyone (${data.tenants.length})` },
              { value: 'out', label: `Out now (${data.outNow})` },
            ]}
            value={filter}
            onChange={setFilter}
          />
          {tenants.length === 0 ? (
            <AppText color="textSecondary" style={styles.center}>
              Everyone is inside.
            </AppText>
          ) : null}
          {tenants.map((t) => (
            <View key={t.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: t.out ? theme.warning : theme.border }]}>
              <Row>
                <View style={styles.flex}>
                  <AppText variant="subheading">{t.name}</AppText>
                  <AppText variant="caption" color="textSecondary">
                    {[t.bedLabel ? bedShort(t.bedLabel) : null, t.out && t.lastAt ? `Out since ${timeOf(t.lastAt)}` : null, t.outCountToday ? `Went out ${t.outCountToday}× today` : null]
                      .filter(Boolean)
                      .join(' · ') || 'Inside'}
                  </AppText>
                </View>
                <View style={[styles.pill, { backgroundColor: t.out ? theme.warningSoft : theme.successSoft }]}>
                  <AppText variant="caption" style={{ color: t.out ? theme.warning : theme.success }}>
                    {t.out ? 'OUT' : 'IN'}
                  </AppText>
                </View>
              </Row>
              <Row>
                <TextInput
                  value={notes[t.id] ?? ''}
                  onChangeText={(v) => setNotes((n) => ({ ...n, [t.id]: v }))}
                  placeholder={t.out ? 'Note (optional)' : 'Where to? (optional)'}
                  placeholderTextColor={theme.textSecondary}
                  maxLength={200}
                  style={[styles.note, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background }]}
                />
                <Button
                  title={t.out ? 'Came back' : 'Going out'}
                  variant={t.out ? 'primary' : 'secondary'}
                  loading={busy === t.id}
                  disabled={busy !== null && busy !== t.id}
                  onPress={() => void record(t.id, t.out ? 'in' : 'out')}
                />
              </Row>
            </View>
          ))}

          {data.movements.length > 0 ? (
            <>
              <AppText variant="subheading" style={styles.logTitle}>
                Today’s log
              </AppText>
              {data.movements.map((m) => (
                <Row key={m.id} style={[styles.logRow, { borderBottomColor: theme.border }]}>
                  <SymbolView
                    name={
                      m.type === 'out'
                        ? { ios: 'arrow.up.right', android: 'logout', web: 'logout' }
                        : { ios: 'arrow.down.left', android: 'login', web: 'login' }
                    }
                    size={20}
                    tintColor={m.type === 'out' ? theme.warning : theme.success}
                  />
                  <View style={styles.flex}>
                    <AppText variant="label">
                      {m.student.name} {m.type === 'out' ? 'went out' : 'came back'}
                    </AppText>
                    {m.note || m.recordedBy ? (
                      <AppText variant="caption" color="textSecondary">
                        {[m.note, m.recordedBy ? `by ${m.recordedBy}` : null].filter(Boolean).join(' · ')}
                      </AppText>
                    ) : null}
                  </View>
                  <AppText variant="caption" color="textSecondary">
                    {timeOf(m.at)}
                  </AppText>
                </Row>
              ))}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function Stat({ label, value, tone, bg }: { label: string; value: number; tone: string; bg: string }) {
  return (
    <View style={[styles.stat, { backgroundColor: bg }]}>
      <AppText variant="heading" style={{ color: tone }}>
        {value}
      </AppText>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
    </View>
  );
}

/* ------------------------------- night roll call ------------------------------- */

function NightTab({ hostelId, header }: { hostelId: string; header: ReactNode }) {
  const theme = useTheme();
  const today = todayISO();
  const [date, setDate] = useState(today);
  const [marks, setMarks] = useState<Record<string, NightStatus>>({});
  const [saving, setSaving] = useState(false);
  const query = useQuery({
    queryKey: ['night', hostelId, date],
    queryFn: () => api.get<NightAttendanceDTO>(`/v1/hostels/${hostelId}/night-attendance?date=${date}`),
  });

  const [loaded, setLoaded] = useState<NightAttendanceDTO | undefined>();
  if (query.data && query.data !== loaded) {
    setLoaded(query.data);
    const next: Record<string, NightStatus> = {};
    for (const t of query.data.tenants) if (t.status) next[t.id] = t.status;
    setMarks(next);
  }

  const tenants = query.data?.tenants ?? [];
  const count = (s: NightStatus) => tenants.filter((t) => marks[t.id] === s).length;
  const unmarked = tenants.filter((t) => !marks[t.id]).length;

  const save = async () => {
    setSaving(true);
    try {
      const records = Object.entries(marks).map(([studentId, status]) => ({ studentId, status }));
      await api.put(`/v1/hostels/${hostelId}/night-attendance`, { date, records });
      await query.refetch();
      Alert.alert('Roll call saved', `${count('present')} present, ${count('absent')} absent, ${count('leave')} on leave.`);
    } catch (err) {
      Alert.alert('Could not save', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const toneOf = (s: NightStatus) =>
    s === 'present' ? { fg: theme.success, bg: theme.successSoft } : s === 'absent' ? { fg: theme.danger, bg: theme.dangerSoft } : { fg: theme.warning, bg: theme.warningSoft };

  return (
    <Screen
      edges={['left', 'right']}
      footer={tenants.length > 0 ? <Button title={unmarked ? `Save · ${unmarked} not marked` : 'Save roll call'} onPress={() => void save()} loading={saving} /> : undefined}>
      {header}
      <Row style={styles.dayRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous day" hitSlop={10} onPress={() => setDate((d) => shiftDay(d, -1))}>
          <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} size={26} tintColor={theme.primary} />
        </Pressable>
        <AppText variant="subheading" style={styles.dayTitle}>
          {date === today ? `Tonight · ${isoToDmy(date)}` : isoToDmy(date)}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next day"
          hitSlop={10}
          disabled={date >= today}
          onPress={() => setDate((d) => shiftDay(d, 1))}
          style={date >= today ? styles.dim : undefined}>
          <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={26} tintColor={theme.primary} />
        </Pressable>
      </Row>

      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : tenants.length === 0 ? (
        <EmptyState title="No tenants" message="Tenants staying in this hostel show here." />
      ) : (
        <>
          <Row>
            <Stat label="Present" value={count('present')} tone={theme.success} bg={theme.successSoft} />
            <Stat label="Absent" value={count('absent')} tone={theme.danger} bg={theme.dangerSoft} />
            <Stat label="Leave" value={count('leave')} tone={theme.warning} bg={theme.warningSoft} />
          </Row>
          <Row>
            <AppText variant="label" style={styles.flex}>
              {tenants.length} tenants
            </AppText>
            <Pressable hitSlop={8} onPress={() => setMarks((m) => Object.fromEntries(tenants.map((t) => [t.id, m[t.id] ?? 'present'])))}>
              <AppText variant="label" color="primary">
                Rest present
              </AppText>
            </Pressable>
          </Row>
          {tenants.map((t) => (
            <View key={t.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View>
                <AppText variant="subheading">{t.name}</AppText>
                {t.bedLabel ? (
                  <AppText variant="caption" color="textSecondary">
                    {bedShort(t.bedLabel)}
                  </AppText>
                ) : null}
              </View>
              <Row>
                {NIGHT_STATUSES.map((s) => {
                  const on = marks[t.id] === s;
                  const tone = toneOf(s);
                  return (
                    <Pressable
                      key={s}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      onPress={() => setMarks((m) => ({ ...m, [t.id]: s }))}
                      style={[styles.mark, { borderColor: on ? tone.fg : theme.border, backgroundColor: on ? tone.bg : theme.surface }]}>
                      <AppText variant="label" style={{ color: on ? tone.fg : theme.textSecondary }}>
                        {NIGHT_STATUS_LABELS[s]}
                      </AppText>
                    </Pressable>
                  );
                })}
              </Row>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  dim: { opacity: 0.3 },
  dayRow: { justifyContent: 'space-between' },
  dayTitle: { flex: 1, textAlign: 'center' },
  card: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.sm },
  pill: { borderRadius: Radius.pill, paddingHorizontal: Spacing.sm + 2, paddingVertical: 2 },
  note: { flex: 1, borderWidth: 1, borderRadius: Radius.sm, paddingHorizontal: Spacing.sm + 2, paddingVertical: Spacing.sm, fontSize: 14 },
  stat: { flex: 1, borderRadius: Radius.md, paddingVertical: Spacing.sm + 2, alignItems: 'center' },
  logTitle: { marginTop: Spacing.md },
  logRow: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.sm },
  mark: { flex: 1, alignItems: 'center', borderWidth: 1, borderRadius: Radius.sm, paddingVertical: Spacing.sm },
});
