import { formatINR, formatPhone, INSTITUTION_TYPE_LABELS, type GuardianRelation, type StudentDetailDTO } from '@atlease/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Badge, Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { dayLabel, useStudentAccount } from '@/lib/finance';
import { useCan, useRoleBase } from '@/lib/roles';
import { CallButton, Figure, IconRow, NAVY, Panel, sym } from './parts';

const RELATION_LABEL: Record<GuardianRelation, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
  sibling: 'Brother / sister',
  spouse: 'Spouse',
  other: 'Other',
  local_guardian: 'Local guardian',
};

const ALLOCATION_LABEL: Record<string, string> = { admission: 'Admission', transfer: 'Moved', swap: 'Swapped' };

function Name({ name, role }: { name: string; role: string }) {
  return (
    <AppText variant="subheading" numberOfLines={1}>
      {name} <AppText color="textSecondary">· {role}</AppText>
    </AppText>
  );
}

export function OverviewTab({
  student,
  onCheckout,
  checkingOut,
  onMove,
}: {
  student: StudentDetailDTO;
  onCheckout: (() => void) | null;
  checkingOut: boolean;
  /** Opens the move screen; null when this tenant cannot be moved. `hostel` is left out with a single hostel. */
  onMove: { room: () => void; hostel: (() => void) | null } | null;
}) {
  const theme = useTheme();
  const base = useRoleBase();
  const canReadFees = useCan('fee.read');
  const canCollect = useCan('payment.collect');
  const account = useStudentAccount(student.id, canReadFees);
  const stay = student.currentStay;
  const due = account.data?.outstanding ?? 0;
  const inst = student.institution;

  return (
    <>
      {canReadFees && account.data ? (
        <Panel>
          <View style={styles.dueRow}>
            <View style={styles.flex}>
              <AppText color="textSecondary">{due > 0 ? 'Amount due' : 'No dues'}</AppText>
              <AppText style={[styles.due, { color: due > 0 ? theme.danger : theme.success }]}>{formatINR(due)}</AppText>
            </View>
            {canCollect ? <Button title="Collect payment" onPress={() => router.push(`${base}/pay/${student.id}`)} /> : null}
          </View>
        </Panel>
      ) : null}

      {stay ? (
        <Panel title="Current stay">
          <View style={styles.figures}>
            <Figure label="Admitted" value={dayLabel(stay.admissionDate)} />
            <Figure label="Monthly rent" value={formatINR(stay.monthlyRent)} divider />
            <Figure label="Caution money" value={formatINR(stay.cautionMoney)} divider />
          </View>
          <View style={[styles.idLine, { borderTopColor: theme.border }]}>
            {student.memberCode ? (
              <AppText>
                Member ID <AppText style={styles.bold}>{student.memberCode}</AppText>
              </AppText>
            ) : (
              <AppText color="textSecondary">Member ID issued after first payment</AppText>
            )}
          </View>
        </Panel>
      ) : null}

      <Panel title="Contacts">
        <IconRow first icon={sym('graduationcap', 'school')} right={<CallButton phone={student.phone} label={student.name} />}>
          <Name name={student.name} role="Student" />
          <AppText color="textSecondary">{formatPhone(student.phone)}</AppText>
        </IconRow>
        {student.guardians.map((g, i) => (
          <IconRow
            // The same number can be given for two people, so it is not the key.
            key={`${i}-${g.relation}`}
            icon={g.relation === 'local_guardian' ? sym('person.2', 'group') : sym('person', 'person')}
            right={<CallButton phone={g.phone} label={g.name} />}>
            <Name name={g.name} role={RELATION_LABEL[g.relation]} />
            <AppText color="textSecondary">{[g.phone, g.altPhone].filter(Boolean).map((p) => formatPhone(p!)).join(' · ')}</AppText>
          </IconRow>
        ))}
      </Panel>

      <Panel title="Student details">
        {inst ? (
          <IconRow first icon={sym('graduationcap', 'school')}>
            <AppText variant="subheading">
              {inst.name}
              {inst.course ? <AppText color="textSecondary"> · {inst.course}</AppText> : null}
            </AppText>
            {inst.type ? (
              <AppText variant="caption" color="textSecondary">
                {INSTITUTION_TYPE_LABELS[inst.type]}
              </AppText>
            ) : null}
          </IconRow>
        ) : null}
        {student.bloodGroup ? (
          <IconRow first={!inst} icon={sym('drop', 'water_drop')}>
            <AppText>
              Blood group <AppText style={styles.bold}>{student.bloodGroup}</AppText>
            </AppText>
          </IconRow>
        ) : null}
        {student.dob ? (
          <IconRow first={!inst && !student.bloodGroup} icon={sym('gift', 'cake')}>
            <AppText>
              Born <AppText style={styles.bold}>{dayLabel(student.dob)}</AppText>
            </AppText>
          </IconRow>
        ) : null}
        {student.email ? (
          <IconRow first={!inst && !student.bloodGroup && !student.dob} icon={sym('envelope', 'mail')}>
            <AppText>{student.email}</AppText>
          </IconRow>
        ) : null}
        {student.permanentAddress ? (
          <IconRow first={!inst && !student.bloodGroup && !student.dob && !student.email} icon={sym('house', 'home')}>
            <AppText>
              {[
                student.permanentAddress.line1,
                student.permanentAddress.line2,
                student.permanentAddress.city,
                student.permanentAddress.district,
                student.permanentAddress.state,
                student.permanentAddress.pincode,
              ]
                .filter(Boolean)
                .join(', ')}
            </AppText>
          </IconRow>
        ) : null}
        {!inst && !student.bloodGroup && !student.dob && !student.email && !student.permanentAddress ? (
          <AppText color="textSecondary">No details yet.</AppText>
        ) : null}
      </Panel>

      <Panel title="Bed history">
        {student.allocations.length === 0 ? <AppText color="textSecondary">No beds yet.</AppText> : null}
        {student.allocations.map((a, i) => (
          <IconRow key={a.id} first={i === 0} icon={sym('bed.double', 'bed')} right={<Badge label={ALLOCATION_LABEL[a.kind] ?? a.kind} />}>
            <AppText>
              <AppText style={styles.bold}>{a.bedLabel}</AppText>
              <AppText color="textSecondary">
                {' '}
                · {dayLabel(a.from)} – {a.to ? dayLabel(a.to) : 'Present'}
              </AppText>
            </AppText>
          </IconRow>
        ))}
      </Panel>

      {onMove ? (
        <Panel title="Move tenant">
          <View style={styles.moveRow}>
            <Button title="Change room" variant="secondary" onPress={onMove.room} style={styles.flex} />
            {onMove.hostel ? <Button title="Another hostel" variant="secondary" onPress={onMove.hostel} style={styles.flex} /> : null}
          </View>
        </Panel>
      ) : null}

      {onCheckout ? (
        <Pressable
          accessibilityRole="button"
          disabled={checkingOut}
          onPress={onCheckout}
          style={({ pressed }) => [styles.checkout, { backgroundColor: theme.dangerSoft }, (pressed || checkingOut) && styles.pressed]}>
          <AppText variant="subheading" style={{ color: theme.danger }}>
            {student.status === 'reserved' ? 'Cancel reservation' : checkingOut ? 'Checking out…' : 'Check out'}
          </AppText>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dueRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  moveRow: { flexDirection: 'row', gap: Spacing.md },
  due: { fontSize: 30, lineHeight: 38, fontWeight: '800' },
  figures: { flexDirection: 'row', gap: Spacing.md, paddingVertical: Spacing.xs },
  idLine: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.md },
  bold: { fontWeight: '700', color: NAVY },
  checkout: { borderRadius: 16, alignItems: 'center', paddingVertical: Spacing.lg },
  pressed: { opacity: 0.7 },
});
