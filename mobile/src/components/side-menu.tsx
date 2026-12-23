import { formatPhone, ROLE_LABELS, type Permission } from '@atlease/shared';
import { router, type Href } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_NAVY } from '@/components/app-header';
import { useRoleBase } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';
import { useHostels } from '@/lib/queries';

const icon = (ios: string, android: string) => ({ ios, android, web: android }) as SymbolViewProps['name'];

function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'A';
}

/** The hamburger menu: who is signed in, the main places, and log out. */
export function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { session, membership, logout } = useAuth();
  const base = useRoleBase();
  const isOwner = membership?.role === 'owner';
  const can = (p: Permission) => membership?.permissions.includes(p) ?? false;

  const go = (href: Href) => {
    onClose();
    router.push(href);
  };

  const confirmLogout = () =>
    Alert.alert('Log out?', 'You will need your mobile number and password to log in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: () => {
          onClose();
          void logout();
        },
      },
    ]);

  // The mess is only for hostels that serve food.
  const messSomewhere = (useHostels().data ?? []).some((h) => h.messEnabled);
  const items: Array<{ key: string; label: string; icon: SymbolViewProps['name']; href: Href; show: boolean }> = [
    { key: 'account', label: 'My profile', icon: icon('person.crop.circle', 'account_circle'), href: `${base}/more`, show: true },
    { key: 'hostels', label: 'Hostels', icon: icon('building.2', 'apartment'), href: '/owner/properties', show: isOwner },
    { key: 'tenants', label: 'Tenants', icon: icon('person.2', 'group'), href: `${base}/students`, show: can('student.read') },
    { key: 'payments', label: 'Payments', icon: icon('creditcard', 'credit_card'), href: `${base}/collections`, show: can('payment.read') },
    { key: 'staff', label: 'Staff', icon: icon('person.3', 'groups'), href: '/owner/staff', show: isOwner },
    { key: 'expenses', label: 'Expenses', icon: icon('doc.text', 'receipt_long'), href: '/owner/expenses', show: isOwner },
    { key: 'mess', label: 'Mess', icon: icon('fork.knife', 'restaurant'), href: `${base}/mess`, show: can('mess.manage') && messSomewhere },
    { key: 'inout', label: 'In / Out', icon: icon('arrow.left.arrow.right', 'swap_horiz'), href: `${base}/in-out`, show: can('attendance.manage') },
    { key: 'add', label: 'Add hostel / PG', icon: icon('plus.circle', 'add_business'), href: '/owner/hostel/new', show: isOwner },
  ];

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <View style={[styles.panel, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.profile}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials(session?.user.name)}</Text>
              </View>
              <Text style={styles.name} numberOfLines={2}>
                {session?.user.name ?? 'Your account'}
              </Text>
              {session ? <Text style={styles.meta}>{formatPhone(session.user.phone)}</Text> : null}
              {membership?.memberCodes?.length ? (
                <Text style={styles.meta}>ID: {membership.memberCodes.map((c) => c.code).join(', ')}</Text>
              ) : null}
              {membership ? (
                <Text style={styles.meta} numberOfLines={2}>
                  {ROLE_LABELS[membership.role]} · {membership.organization.name}
                </Text>
              ) : null}
            </View>

            {items
              .filter((i) => i.show)
              .map((i) => (
                <Pressable key={i.key} accessibilityRole="button" onPress={() => go(i.href)} style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
                  <SymbolView name={i.icon} size={24} tintColor={HEADER_NAVY} />
                  <Text style={styles.itemText}>{i.label}</Text>
                </Pressable>
              ))}
          </ScrollView>

          <Pressable accessibilityRole="button" onPress={confirmLogout} style={({ pressed }) => [styles.item, styles.logout, pressed && styles.pressed]}>
            <SymbolView name={icon('rectangle.portrait.and.arrow.right', 'logout')} size={24} tintColor="#D93636" />
            <Text style={[styles.itemText, styles.logoutText]}>Log out</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={styles.backdrop} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, flexDirection: 'row' },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,12,40,0.45)' },
  panel: { width: '78%', maxWidth: 340, backgroundColor: '#FFFFFF', paddingHorizontal: 16 },
  content: { gap: 4 },
  profile: { backgroundColor: HEADER_NAVY, borderRadius: 20, padding: 18, gap: 4, marginBottom: 12 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FCD34D',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  avatarText: { color: HEADER_NAVY, fontWeight: '800', fontSize: 20 },
  name: { color: '#FFFFFF', fontSize: 20, fontWeight: '700' },
  meta: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 10, borderRadius: 14 },
  itemText: { color: '#16194A', fontSize: 16, fontWeight: '600' },
  pressed: { backgroundColor: '#EEF1F9' },
  logout: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E0E4EF', marginTop: 8 },
  logoutText: { color: '#D93636' },
});
