import type { StudentStatus } from '@atlease/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppText, Badge, Card, EmptyState, ErrorState, ListRow, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { STUDENT_STATUS_TONE } from '@/constants/theme';
import { useHostels, useStudents } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';

type Filter = StudentStatus | 'all';

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'checked_out', label: 'Checked out' },
  { value: 'all', label: 'All' },
];

export const STUDENT_STATUS_LABEL: Record<StudentStatus, string> = {
  lead: 'Lead',
  reserved: 'Reserved',
  active: 'Active',
  on_leave: 'On leave',
  notice: 'Notice period',
  checked_out: 'Checked out',
  blacklisted: 'Blacklisted',
};

export default function StudentsScreen() {
  const base = useRoleBase();
  const canAdmit = useCan('student.manage');
  const hostels = useHostels(canAdmit);
  /** A tenant is admitted to a vacant bed, so "Add" opens the rooms of the hostel (or the hostel list). */
  const addTenant = () => {
    const list = hostels.data ?? [];
    const [only] = list;
    if (list.length === 1 && only) router.push(`${base}/hostel/${only.id}`);
    else if (base === '/owner') router.push('/owner/properties');
    else router.push(base);
  };
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, error, refetch, isRefetching } = useStudents(query, filter);

  return (
    <Screen
      title="Tenants"
      addButtons={canAdmit ? [{ label: 'tenant', onPress: addTenant }] : undefined}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}>
      <TextField label="Search" value={search} onChangeText={setSearch} placeholder="Name or phone number" autoCorrect={false} />
      <OptionGroup label="Show" options={FILTERS} value={filter} onChange={setFilter} />

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.data.length ? (
        <EmptyState title="No students found" message="Admit a student from a hostel's rooms screen by tapping a free bed." />
      ) : (
        <Card>
          <AppText variant="caption" color="textSecondary">
            {data.meta.total} student{data.meta.total === 1 ? '' : 's'}
          </AppText>
          {data.data.map((s) => (
            <ListRow
              key={s.id}
              title={s.name}
              subtitle={[s.memberCode, s.bedLabel, s.hostel?.name, s.institutionName].filter(Boolean).join(' · ') || s.phone}
              right={<Badge label={STUDENT_STATUS_LABEL[s.status]} tone={STUDENT_STATUS_TONE[s.status]} />}
              onPress={() => router.push(`${base}/student/${s.id}`)}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
