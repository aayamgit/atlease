import {
  formatINR,
  formatPhone,
  RESIDENT_STUDENT_STATUSES,
  todayISO,
  type GuardianRelation,
  type StudentStatus,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { AppText, Badge, Button, Card, ErrorState, InlineError, ListRow, LoadingState, Row, Screen, SectionHeader } from '@/components/ui';
import { STUDENT_STATUS_TONE } from '@/constants/theme';
import { api, ApiError } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useStudent } from '@/lib/queries';
import { useCan } from '@/lib/roles';
import { StudentFeesCard } from './fees/student-fees-card';
import { StudentDocumentsCard } from './student-documents-card';
import { STUDENT_STATUS_LABEL } from './students-screen';

const RESIDENT: readonly StudentStatus[] = RESIDENT_STUDENT_STATUSES;
const call = (phone: string) => void Linking.openURL(`tel:${phone}`);
const RELATION_LABEL: Record<GuardianRelation, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
  sibling: 'Brother / sister',
  spouse: 'Spouse',
  other: 'Other',
  local_guardian: 'Local guardian',
};

export default function StudentDetailScreen() {
  const { studentId = '' } = useLocalSearchParams<{ studentId: string }>();
  const queryClient = useQueryClient();
  const canCheckout = useCan('student.checkout');
  const canEdit = useCan('student.manage');
  const { data: student, isLoading, error, refetch, isRefetching } = useStudent(studentId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);

  if (isLoading) return <LoadingState />;
  if (error || !student) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const checkout = async () => {
    const isReservation = student.status === 'reserved';
    const ok = await confirmAction(
      isReservation ? 'Cancel reservation?' : 'Check out student?',
      `${student.name} will leave ${student.bedLabel ?? 'the bed'} today and the bed becomes vacant. Their history is kept.`,
      isReservation ? 'Cancel reservation' : 'Check out',
    );
    if (!ok) return;
    setActionError(null);
    setCheckingOut(true);
    try {
      const checkoutDate = isReservation ? (student.currentStay?.admissionDate ?? todayISO()) : todayISO();
      await api.post(`/v1/students/${student.id}/checkout`, { checkoutDate });
      await queryClient.invalidateQueries();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not check out. Please try again.');
    } finally {
      setCheckingOut(false);
    }
  };

  const stay = student.currentStay;
  return (
    <Screen edges={['left', 'right']} refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Stack.Screen options={{ title: student.name }} />
      <Card>
        <Row>
          <AppText variant="heading" style={styles.flex}>
            {student.name}
          </AppText>
          <Badge label={STUDENT_STATUS_LABEL[student.status]} tone={STUDENT_STATUS_TONE[student.status]} />
        </Row>
        <AppText color="textSecondary">
          {[student.bedLabel, student.hostel?.name].filter(Boolean).join(' · ') || 'No bed right now'}
        </AppText>
        <AppText variant="label" color={student.memberCode ? 'primary' : 'textSecondary'}>
          {student.memberCode ? `Member ID: ${student.memberCode}` : 'Member ID comes after the first payment'}
        </AppText>
        <Button title={`Call ${formatPhone(student.phone)}`} variant="secondary" onPress={() => call(student.phone)} />
      </Card>

      {stay ? (
        <Card>
          <AppText variant="subheading">Current stay</AppText>
          <ListRow title="Admission date" right={<AppText>{stay.admissionDate}</AppText>} />
          {stay.expectedCheckoutDate ? <ListRow title="Expected checkout" right={<AppText>{stay.expectedCheckoutDate}</AppText>} /> : null}
          <ListRow title="Monthly rent" right={<AppText>{formatINR(stay.monthlyRent)}</AppText>} />
          <ListRow title="Caution money" right={<AppText>{formatINR(stay.cautionMoney)}</AppText>} />
        </Card>
      ) : null}

      <StudentFeesCard studentId={student.id} />

      <StudentDocumentsCard student={student} canEdit={canEdit} />

      {student.guardians.length > 0 ? (
        <Card>
          <AppText variant="subheading">Parent / guardian</AppText>
          {student.guardians.map((g, i) => (
            <ListRow
              // The same number can be given for two people, so it cannot be the key.
              key={`${i}-${g.relation}`}
              title={g.name}
              subtitle={[RELATION_LABEL[g.relation], formatPhone(g.phone), g.altPhone ? formatPhone(g.altPhone) : null].filter(Boolean).join(' · ')}
              right={<Button title="Call" variant="ghost" onPress={() => call(g.phone)} />}
            />
          ))}
        </Card>
      ) : null}

      <Card>
        <AppText variant="subheading">Details</AppText>
        {student.institution ? (
          <ListRow
            title={student.institution.name}
            subtitle={[student.institution.course, student.institution.year].filter(Boolean).join(' · ') || null}
          />
        ) : null}
        {student.idProof ? <ListRow title="ID proof" right={<AppText>{`${student.idProof.type.toUpperCase()} ••••${student.idProof.last4}`}</AppText>} /> : null}
        {student.bloodGroup ? <ListRow title="Blood group" right={<AppText>{student.bloodGroup}</AppText>} /> : null}
        {student.foodPreference ? <ListRow title="Food" right={<AppText>{student.foodPreference.replace('_', '-')}</AppText>} /> : null}
        {student.medicalNotes ? <ListRow title="Medical notes" subtitle={student.medicalNotes} /> : null}
      </Card>

      <SectionHeader title="Bed history" />
      <Card>
        {student.allocations.map((a) => (
          <ListRow key={a.id} title={a.bedLabel} subtitle={`${a.from} → ${a.to ?? 'now'}${a.reason ? ` · ${a.reason}` : ''}`} right={<Badge label={a.kind} />} />
        ))}
        {student.allocations.length === 0 ? <AppText color="textSecondary">No beds yet.</AppText> : null}
      </Card>

      <InlineError message={actionError} />
      {canCheckout && RESIDENT.includes(student.status) ? (
        <Button
          title={student.status === 'reserved' ? 'Cancel reservation' : 'Check out'}
          variant="danger"
          onPress={checkout}
          loading={checkingOut}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
