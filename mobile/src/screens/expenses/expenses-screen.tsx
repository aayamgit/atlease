import { EXPENSE_CATEGORY_LABELS, EXPENSE_PAY_MODE_LABELS, formatINR, todayISO, type ExpenseCategory, type ExpenseDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Card, EmptyState, ErrorState, LoadingState, Row, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { useExpenses } from '@/lib/queries';
import { isoToDmy } from '@/screens/tenant-form';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
const monthTitle = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${y}`;
};

/** A month's spending with salaries still to pay; "+ Add expense" at the bottom. */
export default function ExpensesScreen() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const thisMonth = todayISO().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const { data, isLoading, error, refetch, isRefetching } = useExpenses(month);

  const remove = (e: ExpenseDTO) =>
    Alert.alert('Delete this expense?', `${EXPENSE_CATEGORY_LABELS[e.category]} · ${formatINR(e.amount)} on ${isoToDmy(e.date)}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void api
            .delete(`/v1/expenses/${e.id}`)
            .then(() => queryClient.invalidateQueries())
            .catch((err: unknown) => Alert.alert('Could not delete', err instanceof ApiError ? err.message : 'Please try again.')),
      },
    ]);

  const categories = Object.entries(data?.byCategory ?? {}).sort((a, b) => b[1] - a[1]) as Array<[ExpenseCategory, number]>;

  return (
    <Screen
      edges={['left', 'right']}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      addButtons={[{ label: 'expense', onPress: () => router.push('/owner/expenses/new') }]}>
      <Stack.Screen options={{ title: 'Expenses' }} />

      <Row style={styles.monthRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={10} onPress={() => setMonth((m) => shiftMonth(m, -1))}>
          <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} size={28} tintColor={theme.primary} />
        </Pressable>
        <AppText variant="heading" style={styles.monthTitle}>
          {monthTitle(month)}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next month"
          hitSlop={10}
          disabled={month >= thisMonth}
          onPress={() => setMonth((m) => shiftMonth(m, 1))}
          style={month >= thisMonth ? styles.dim : undefined}>
          <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={28} tintColor={theme.primary} />
        </Pressable>
      </Row>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data ? (
        <>
          <View style={[styles.summary, { backgroundColor: theme.primary }]}>
            <View style={styles.flex}>
              <AppText variant="caption" style={styles.light}>
                Spent
              </AppText>
              <AppText variant="title" style={styles.white}>
                {formatINR(data.total)}
              </AppText>
            </View>
            <View style={styles.flex}>
              <AppText variant="caption" style={styles.light}>
                Salary left to pay
              </AppText>
              <AppText variant="title" style={styles.yellow}>
                {formatINR(data.salaryDue)}
              </AppText>
            </View>
          </View>

          {categories.length > 0 ? (
            <Card>
              {categories.map(([category, total]) => (
                <Row key={category}>
                  <AppText style={styles.flex}>{EXPENSE_CATEGORY_LABELS[category]}</AppText>
                  <AppText variant="label">{formatINR(total)}</AppText>
                </Row>
              ))}
            </Card>
          ) : null}

          {data.expenses.length === 0 ? (
            <EmptyState title="Nothing spent yet" message="Add bills, repairs, mess shopping, salaries and advances here." />
          ) : (
            data.expenses.map((e) => (
              <Pressable
                key={e.id}
                onLongPress={() => remove(e)}
                delayLongPress={400}
                style={[styles.item, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.flex}>
                  <AppText variant="subheading">
                    {EXPENSE_CATEGORY_LABELS[e.category]}
                    {e.staff ? ` · ${e.staff.name ?? ''}` : e.party ? ` · ${e.party}` : ''}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    {isoToDmy(e.date)}
                    {e.payMode ? ` · ${EXPENSE_PAY_MODE_LABELS[e.payMode]}` : ''}
                    {e.hostel ? ` · ${e.hostel.name}` : ''}
                    {e.note ? ` · ${e.note}` : ''}
                  </AppText>
                </View>
                <AppText variant="subheading">{formatINR(e.amount)}</AppText>
              </Pressable>
            ))
          )}
          {data.expenses.length > 0 ? (
            <AppText variant="caption" color="textSecondary" style={styles.center}>
              Press and hold an expense to delete it.
            </AppText>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  dim: { opacity: 0.3 },
  monthRow: { justifyContent: 'space-between' },
  monthTitle: { flex: 1, textAlign: 'center' },
  summary: { flexDirection: 'row', borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
  light: { color: 'rgba(255,255,255,0.8)' },
  white: { color: '#FFFFFF' },
  yellow: { color: '#FCD34D' },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: Radius.lg, padding: Spacing.lg },
});
