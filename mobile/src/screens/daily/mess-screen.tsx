import {
  MEAL_LABELS,
  MEALS,
  todayISO,
  WEEKDAY_LABELS,
  WEEKDAYS,
  type Meal,
  type MealAttendanceDTO,
  type MessMenuDTO,
  type Weekday,
} from '@atlease/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { FormSection } from '@/components/form';
import { HostelChips, Segments, useHostelChoice } from '@/components/segments';
import { AppText, Button, EmptyState, ErrorState, LoadingState, OptionGroup, Row, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { useCan } from '@/lib/roles';
import { isoToDmy } from '@/screens/tenant-form';
import { bedShort } from '../tenant/parts';

type Tab = 'menu' | 'meals';
type Days = MessMenuDTO['days'];

const DAY_OPTIONS = WEEKDAYS.map((d) => ({ value: d, label: WEEKDAY_LABELS[d].slice(0, 3) }));
const MEAL_OPTIONS = MEALS.map((m) => ({ value: m, label: MEAL_LABELS[m] }));

const todayWeekday = (): Weekday => WEEKDAYS[(new Date().getDay() + 6) % 7] ?? 'mon';
function shiftDay(iso: string, by: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
/** The meal that is on now, roughly by the clock. */
function mealNow(): Meal {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

/** Weekly menu and who ate each meal, for one hostel at a time. */
export default function MessScreen() {
  const canManage = useCan('mess.manage');
  const choice = useHostelChoice();
  // Only hostels that serve food have a mess.
  const hostels = choice.hostels.filter((h) => h.messEnabled);
  const hostelId = hostels.some((h) => h.id === choice.hostelId) ? choice.hostelId : (hostels[0]?.id ?? null);
  const { setHostelId, loading } = choice;
  const [tab, setTab] = useState<Tab>(canManage ? 'meals' : 'menu');

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {loading ? (
        <Screen edges={['left', 'right']}>
          <Stack.Screen options={{ title: 'Mess' }} />
          <LoadingState />
        </Screen>
      ) : !hostelId ? (
        <Screen edges={['left', 'right']}>
          <Stack.Screen options={{ title: 'Mess' }} />
          <EmptyState title="No mess" message="None of your hostels serves food. Turn on “Mess / food included” in a hostel’s details to use the mess." />
        </Screen>
      ) : tab === 'menu' ? (
        <MenuTab key={hostelId} hostelId={hostelId} header={<Header {...{ hostels, hostelId, setHostelId, tab, setTab, canManage }} />} />
      ) : (
        <MealsTab key={hostelId} hostelId={hostelId} header={<Header {...{ hostels, hostelId, setHostelId, tab, setTab, canManage }} />} />
      )}
    </KeyboardAvoidingView>
  );
}

function Header({
  hostels,
  hostelId,
  setHostelId,
  tab,
  setTab,
  canManage,
}: {
  hostels: readonly { id: string; name: string }[];
  hostelId: string;
  setHostelId: (id: string) => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  canManage: boolean;
}) {
  return (
    <>
      <Stack.Screen options={{ title: 'Mess' }} />
      <HostelChips hostels={hostels} value={hostelId} onChange={setHostelId} />
      {canManage ? (
        <Segments
          options={[
            { value: 'meals', label: 'Today’s meals' },
            { value: 'menu', label: 'Menu' },
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      {canManage && tab === 'meals' ? (
        <Button title="✎  Add / edit menu" variant="secondary" onPress={() => setTab('menu')} />
      ) : null}
    </>
  );
}

/* ---------------------------------- menu ---------------------------------- */

function MenuTab({ hostelId, header }: { hostelId: string; header: ReactNode }) {
  const queryClient = useQueryClient();
  const canManage = useCan('mess.manage');
  const menu = useQuery({ queryKey: ['mess-menu', hostelId], queryFn: () => api.get<MessMenuDTO>(`/v1/hostels/${hostelId}/mess/menu`) });
  const [day, setDay] = useState<Weekday>(todayWeekday);
  const [days, setDays] = useState<Days>({});
  const [saving, setSaving] = useState(false);

  // Start editing from the saved menu each time it loads.
  const [loaded, setLoaded] = useState<MessMenuDTO | undefined>();
  if (menu.data && menu.data !== loaded) {
    setLoaded(menu.data);
    setDays(menu.data.days);
  }

  const setDish = (meal: Meal, dish: string) => setDays((d) => ({ ...d, [day]: { ...d[day], [meal]: dish } }));

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/v1/hostels/${hostelId}/mess/menu`, { days });
      await queryClient.invalidateQueries({ queryKey: ['mess-menu', hostelId] });
      Alert.alert('Menu saved', 'The menu repeats every week.');
    } catch (err) {
      Alert.alert('Could not save', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen edges={['left', 'right']} footer={canManage ? <Button title="Save menu" onPress={() => void save()} loading={saving} /> : undefined}>
      {header}
      {menu.isLoading ? (
        <LoadingState />
      ) : menu.error ? (
        <ErrorState error={menu.error} onRetry={() => void menu.refetch()} />
      ) : (
        <FormSection title="Weekly menu">
          <AppText variant="caption" color="textSecondary">
            Set the dishes for each day. The same menu repeats every week.
          </AppText>
          <OptionGroup label="Day" options={DAY_OPTIONS} value={day} onChange={setDay} />
          {MEALS.map((meal) => (
            <TextField
              key={meal}
              label={MEAL_LABELS[meal]}
              value={days[day]?.[meal] ?? ''}
              onChangeText={(v) => setDish(meal, v)}
              placeholder={meal === 'breakfast' ? 'e.g. Poha, tea' : meal === 'dinner' ? 'e.g. Dal, rice, roti' : ''}
              editable={canManage}
            />
          ))}
        </FormSection>
      )}
    </Screen>
  );
}

/* ---------------------------------- meals --------------------------------- */

function MealsTab({ hostelId, header }: { hostelId: string; header: ReactNode }) {
  const theme = useTheme();
  const [date, setDate] = useState(todayISO());
  const [meal, setMeal] = useState<Meal>(mealNow);
  const [ate, setAte] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const today = todayISO();
  const query = useQuery({
    queryKey: ['meal', hostelId, date, meal],
    queryFn: () => api.get<MealAttendanceDTO>(`/v1/hostels/${hostelId}/mess/attendance?date=${date}&meal=${meal}`),
  });

  const [loaded, setLoaded] = useState<MealAttendanceDTO | undefined>();
  if (query.data && query.data !== loaded) {
    setLoaded(query.data);
    setAte(new Set(query.data.tenants.filter((t) => t.ate).map((t) => t.id)));
  }

  const toggle = (id: string) =>
    setAte((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/v1/hostels/${hostelId}/mess/attendance`, { date, meal, studentIds: [...ate] });
      await query.refetch();
      Alert.alert('Saved', `${ate.size} ${ate.size === 1 ? 'tenant' : 'tenants'} had ${MEAL_LABELS[meal].toLowerCase()}.`);
    } catch (err) {
      Alert.alert('Could not save', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const tenants = query.data?.tenants ?? [];
  return (
    <Screen edges={['left', 'right']} footer={<Button title={`Save · ${ate.size} ate`} onPress={() => void save()} loading={saving} />}>
      {header}
      <Row style={styles.dayRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous day" hitSlop={10} onPress={() => setDate((d) => shiftDay(d, -1))}>
          <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} size={26} tintColor={theme.primary} />
        </Pressable>
        <AppText variant="subheading" style={styles.dayTitle}>
          {date === today ? `Today · ${isoToDmy(date)}` : isoToDmy(date)}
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
      <OptionGroup label="Meal" options={MEAL_OPTIONS} value={meal} onChange={setMeal} />
      {query.data?.menu ? (
        <View style={[styles.menuBox, { backgroundColor: theme.primarySoft }]}>
          <AppText variant="caption" color="textSecondary">
            On the menu
          </AppText>
          <AppText variant="subheading">{query.data.menu}</AppText>
        </View>
      ) : query.data ? (
        <AppText variant="caption" color="warning">
          No menu set for {MEAL_LABELS[meal]} on this day. Tap “Add / edit menu” above to add it.
        </AppText>
      ) : null}

      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : tenants.length === 0 ? (
        <EmptyState title="No tenants" message="Tenants staying in this hostel show here." />
      ) : (
        <>
          <Row>
            <AppText variant="label" style={styles.flex}>
              {ate.size} of {tenants.length} ate
            </AppText>
            <Pressable hitSlop={8} onPress={() => setAte(new Set(tenants.map((t) => t.id)))}>
              <AppText variant="label" color="primary">
                All
              </AppText>
            </Pressable>
            <Pressable hitSlop={8} onPress={() => setAte(new Set())}>
              <AppText variant="label" color="primary">
                None
              </AppText>
            </Pressable>
          </Row>
          {tenants.map((t) => {
            const on = ate.has(t.id);
            return (
              <Pressable
                key={t.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => toggle(t.id)}
                style={[styles.tenant, { backgroundColor: on ? theme.successSoft : theme.surface, borderColor: on ? theme.success : theme.border }]}>
                <View style={styles.flex}>
                  <AppText variant="subheading">{t.name}</AppText>
                  {t.bedLabel ? (
                    <AppText variant="caption" color="textSecondary">
                      {bedShort(t.bedLabel)}
                    </AppText>
                  ) : null}
                </View>
                <SymbolView
                  name={on ? { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' } : { ios: 'circle', android: 'radio_button_unchecked', web: 'radio_button_unchecked' }}
                  size={26}
                  tintColor={on ? theme.success : theme.textSecondary}
                />
              </Pressable>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dim: { opacity: 0.3 },
  dayRow: { justifyContent: 'space-between' },
  dayTitle: { flex: 1, textAlign: 'center' },
  menuBox: { borderRadius: Radius.md, padding: Spacing.md, gap: 2 },
  tenant: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md },
});
