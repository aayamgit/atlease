import { MEAL_LABELS, MEALS, todayISO, WEEKDAY_LABELS, WEEKDAYS, type StudentMessMenuDTO, type Weekday } from '@atlease/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppText, Card, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';

/** Today's weekday in India time, e.g. "tue". */
function todayWeekday(): Weekday {
  const day = new Date(`${todayISO()}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(day + 6) % 7] ?? 'mon';
}

/** The hostel's weekly mess menu: today first, any other day one tap away. */
function MessMenu() {
  const theme = useTheme();
  const today = todayWeekday();
  const [day, setDay] = useState<Weekday>(today);
  const query = useQuery({ queryKey: ['my-mess-menu'], queryFn: () => api.get<StudentMessMenuDTO>('/v1/my/mess/menu') });

  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  if (!data?.messEnabled) {
    return (
      <Card>
        <AppText variant="subheading">Mess menu</AppText>
        <AppText color="textSecondary">Your hostel does not serve food, so there is no mess menu.</AppText>
      </Card>
    );
  }
  const meals = data.menu?.days[day] ?? {};
  const empty = MEALS.every((m) => !meals[m]);

  return (
    <Card>
      <AppText variant="subheading">Mess menu</AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {WEEKDAYS.map((d) => {
          const active = d === day;
          return (
            <Pressable
              key={d}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setDay(d)}
              style={[styles.day, { borderColor: active ? theme.primary : theme.border, backgroundColor: active ? theme.primary : theme.surface }]}>
              <Text style={[styles.dayText, { color: active ? theme.onPrimary : theme.text }]}>
                {d === today ? 'Today' : WEEKDAY_LABELS[d].slice(0, 3)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {empty ? (
        <AppText color="textSecondary">The menu for {day === today ? 'today' : WEEKDAY_LABELS[day]} has not been added yet.</AppText>
      ) : (
        MEALS.map((m) => (
          <View key={m} style={[styles.meal, { borderTopColor: theme.border }]}>
            <AppText variant="caption" color="textSecondary">
              {MEAL_LABELS[m]}
            </AppText>
            <AppText variant="subheading">{meals[m] ?? '—'}</AppText>
          </View>
        ))
      )}
    </Card>
  );
}

/** The tenant's Services tab: the mess menu (more services, like complaints, come here too). */
export default function StudentServicesScreen() {
  return (
    <Screen title="Services">
      <MessMenu />
    </Screen>
  );
}

const styles = StyleSheet.create({
  days: { gap: Spacing.sm, paddingVertical: Spacing.sm },
  day: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  dayText: { fontSize: 13, fontWeight: '700' },
  meal: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm, gap: 2 },
});
