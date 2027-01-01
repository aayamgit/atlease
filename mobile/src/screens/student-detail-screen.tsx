import { RESIDENT_STUDENT_STATUSES, todayISO, type StudentDetailDTO, type StudentStatus } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, ErrorState, LoadingState } from '@/components/ui';
import { MaxContentWidth, Spacing, STUDENT_STATUS_TONE } from '@/constants/theme';
import { toneColors, useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useStudentAccount } from '@/lib/finance';
import { hostelPhotoSource, pickPhotos, uploadStudentDocument } from '@/lib/photos';
import { useHostels, useStudent } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';
import { RingSheet, type RingTarget } from '@/components/ring-sheet';
import { STUDENT_STATUS_LABEL } from './students-screen';
import { DocumentsTab } from './tenant/documents-tab';
import { FeesTab } from './tenant/fees-tab';
import { OverviewTab } from './tenant/overview-tab';
import { bedShort, call, NAVY, roomAndBed, sym } from './tenant/parts';

const RESIDENT: readonly StudentStatus[] = RESIDENT_STUDENT_STATUSES;
const YELLOW = '#FCD34D';

type Tab = 'overview' | 'fees' | 'documents';
const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: 'overview', label: 'Overview' },
  { value: 'fees', label: 'Fees' },
  { value: 'documents', label: 'Documents' },
];

/** Navy band under the navbar: photo or initial, name, status, hostel, room and bed, call. */
function ProfileBand({ student, canEdit }: { student: StudentDetailDTO; canEdit: boolean }) {
  const canRing = useCan('call.send') && Boolean(student.hostel) && ['active', 'on_leave', 'notice'].includes(student.status);
  const [ringing, setRinging] = useState<RingTarget | null>(null);
  const base = useRoleBase();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const photo = [...student.documents].reverse().find((d) => d.kind === 'student_photo' && d.contentType.startsWith('image/'));

  /** Tap the avatar: see the photo big, or add one if there is none. */
  const onAvatar = async () => {
    if (photo) {
      setViewing(true);
      return;
    }
    if (!canEdit) return;
    try {
      const [uri] = await pickPhotos(1);
      if (!uri) return;
      setUploading(true);
      await uploadStudentDocument(student.id, 'student_photo', uri);
      await queryClient.invalidateQueries({ queryKey: ['student', student.id] });
    } catch (err) {
      Alert.alert('Could not upload', err instanceof ApiError ? err.message : 'Please check the internet and try again.');
    } finally {
      setUploading(false);
    }
  };
  const place = roomAndBed(student.bedLabel);
  const tone = toneColors(theme, STUDENT_STATUS_TONE[student.status]);
  return (
    <View style={styles.band}>
      <View style={styles.bandInner}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={photo ? 'See photo' : canEdit ? 'Add photo' : 'Photo'}
          disabled={uploading || (!photo && !canEdit)}
          onPress={() => void onAvatar()}
          style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
          {uploading ? (
            <ActivityIndicator color={NAVY} />
          ) : photo ? (
            <Image source={hostelPhotoSource(photo.path)} style={styles.avatarImage} contentFit="cover" />
          ) : (
            <Text style={styles.avatarText}>{student.name.trim().charAt(0).toUpperCase() || 'T'}</Text>
          )}
          {!photo && canEdit && !uploading ? (
            <View style={styles.avatarAdd}>
              <SymbolView name={sym('camera.fill', 'photo_camera')} size={14} tintColor="#FFFFFF" />
            </View>
          ) : null}
        </Pressable>
        <View style={styles.bandText}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {student.name}
            </Text>
            <View style={[styles.status, { backgroundColor: tone.bg }]}>
              <Text style={[styles.statusText, { color: tone.fg }]}>{STUDENT_STATUS_LABEL[student.status]}</Text>
            </View>
          </View>
          {student.hostel ? (
            <Text style={styles.bandLine} numberOfLines={1}>
              {student.hostel.name}
            </Text>
          ) : null}
          <Text style={styles.bandLine} numberOfLines={1}>
            {place ? `Room ${place.room} · Bed ${place.bed}` : (student.bedLabel ?? 'No bed right now')}
          </Text>
          {canEdit ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`${base}/edit-tenant/${student.id}`)}
              style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}>
              <SymbolView name={sym('pencil', 'edit')} size={14} tintColor={NAVY} />
              <Text style={styles.editText}>Edit details</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.bandActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Call ${student.name}`}
            onPress={() => call(student.phone)}
            style={({ pressed }) => [styles.bigCall, pressed && styles.pressed]}>
            <SymbolView name={sym('phone.fill', 'call')} size={26} tintColor={NAVY} />
          </Pressable>
          {canRing && student.hostel ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Ring ${student.name} with Hostel Bell`}
              onPress={() => student.hostel && setRinging({ hostelId: student.hostel.id, who: student.name, studentIds: [student.id] })}
              style={({ pressed }) => [styles.bigCall, styles.bellBtn, pressed && styles.pressed]}>
              <SymbolView name={sym('bell.fill', 'notifications_active')} size={24} tintColor={NAVY} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <RingSheet target={ringing} onClose={() => setRinging(null)} />
      <Modal visible={viewing} transparent animationType="fade" onRequestClose={() => setViewing(false)} statusBarTranslucent>
        <Pressable style={styles.viewer} onPress={() => setViewing(false)} accessibilityLabel="Close">
          {photo ? <Image source={hostelPhotoSource(photo.path)} style={styles.viewerImage} contentFit="contain" /> : null}
        </Pressable>
      </Modal>
    </View>
  );
}

export default function StudentDetailScreen() {
  const { studentId = '' } = useLocalSearchParams<{ studentId: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const base = useRoleBase();
  const queryClient = useQueryClient();
  const canCheckout = useCan('student.checkout');
  const canEdit = useCan('student.manage');
  const canReadFees = useCan('fee.read');
  const canCollect = useCan('payment.collect');
  const canCharge = useCan('fee.manage');
  const { data: student, isLoading, error, refetch, isRefetching } = useStudent(studentId);
  const account = useStudentAccount(studentId, canReadFees);
  const hostels = useHostels(canEdit);
  const [tab, setTab] = useState<Tab>('overview');
  const [checkingOut, setCheckingOut] = useState(false);

  if (isLoading) return <LoadingState />;
  if (error || !student) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const checkout = async () => {
    const isReservation = student.status === 'reserved';
    const ok = await confirmAction(
      isReservation ? 'Cancel reservation?' : 'Check out tenant?',
      `${student.name} will leave ${bedShort(student.bedLabel) ?? 'the bed'} today and the bed becomes vacant. Their history is kept.`,
      isReservation ? 'Cancel reservation' : 'Check out',
    );
    if (!ok) return;
    setCheckingOut(true);
    try {
      const checkoutDate = isReservation ? (student.currentStay?.admissionDate ?? todayISO()) : todayISO();
      await api.post(`/v1/students/${student.id}/checkout`, { checkoutDate });
      await queryClient.invalidateQueries();
    } catch (err) {
      Alert.alert('Could not check out', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setCheckingOut(false);
    }
  };

  const openMove = (to: 'room' | 'hostel') => router.push({ pathname: `${base}/move-tenant/[studentId]`, params: { studentId: student.id, to } });
  const canMove = canEdit && RESIDENT.includes(student.status) && Boolean(student.bedLabel);
  const hasOtherHostel = (hostels.data ?? []).some((h) => h.id !== student.hostel?.id && h.status === 'active');

  const refresh = () => {
    void refetch();
    if (canReadFees) void account.refetch();
  };
  const feesFooter = tab === 'fees' && (canCollect || canCharge);

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: 'Tenant details' }} />
      <ProfileBand student={student} canEdit={canEdit} />

      <View style={[styles.tabs, { backgroundColor: theme.surface }]}>
        {TABS.map((t) => {
          const active = t.value === tab;
          return (
            <Pressable key={t.value} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => setTab(t.value)} style={styles.tab}>
              <Text style={[styles.tabText, { color: active ? NAVY : theme.textSecondary }, active && styles.tabTextActive]}>{t.label}</Text>
              <View style={[styles.tabLine, active && { backgroundColor: YELLOW }]} />
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: feesFooter ? Spacing.lg : Spacing.lg + insets.bottom }]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refresh} tintColor={theme.primary} />}>
        <View style={styles.inner}>
          {tab === 'overview' ? (
            <OverviewTab
              student={student}
              onCheckout={canCheckout && RESIDENT.includes(student.status) ? () => void checkout() : null}
              checkingOut={checkingOut}
              onMove={canMove ? { room: () => openMove('room'), hostel: hasOtherHostel ? () => openMove('hostel') : null } : null}
            />
          ) : tab === 'fees' ? (
            <FeesTab student={student} account={canReadFees ? account : null} />
          ) : (
            <DocumentsTab student={student} canEdit={canEdit} />
          )}
        </View>
      </ScrollView>

      {feesFooter ? (
        <View style={[styles.footer, { backgroundColor: theme.surface, borderTopColor: theme.border, paddingBottom: Spacing.md + insets.bottom }]}>
          {canCollect ? <Button title="Collect payment" onPress={() => router.push(`${base}/pay/${student.id}`)} style={styles.flex} /> : null}
          {canCharge ? (
            <Button title="Add charge" variant="secondary" onPress={() => router.push(`${base}/charge/${student.id}`)} style={styles.flex} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 6, backgroundColor: '#FCD34D', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  editText: { fontSize: 12, fontWeight: '800', color: NAVY },
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  band: { backgroundColor: NAVY, paddingBottom: 36, paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  bandInner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontSize: 32, fontWeight: '800', color: NAVY },
  avatarAdd: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: NAVY,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '80%' },
  bandText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  name: { flexShrink: 1, fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  statusText: { fontSize: 13, fontWeight: '700' },
  bandLine: { fontSize: 15, color: 'rgba(255,255,255,0.88)' },
  bigCall: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  bandActions: { gap: Spacing.sm, alignItems: 'center' },
  bellBtn: { backgroundColor: '#FCD34D' },
  tabs: {
    flexDirection: 'row',
    marginTop: -22,
    marginHorizontal: Spacing.md,
    borderRadius: 18,
    paddingTop: Spacing.md,
    shadowColor: '#1F2266',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  tab: { flex: 1, alignItems: 'center', gap: Spacing.sm },
  tabText: { fontSize: 16, fontWeight: '600' },
  tabTextActive: { fontWeight: '800' },
  tabLine: { height: 4, width: '62%', borderRadius: 2 },
  content: { padding: Spacing.md, paddingTop: Spacing.lg },
  inner: { gap: Spacing.md, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  footer: { flexDirection: 'row', gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
});
