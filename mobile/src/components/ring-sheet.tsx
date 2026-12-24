import { BELL_KIND_LABELS, BELL_KINDS, type BellKind } from '@atlease/shared';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_NAVY } from '@/components/app-header';
import { AppText, Button, InlineError } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { ringSummary, useRing } from '@/lib/bell';
import { sym } from '@/screens/tenant/parts';

/** Who to ring: one tenant, everyone on a floor, or the whole hostel. */
export interface RingTarget {
  hostelId: string;
  /** "Neha Jain", "everyone on First floor", "all tenants". */
  who: string;
  studentIds?: string[];
  floorId?: string;
}

const ICONS: Record<BellKind, ReturnType<typeof sym>> = {
  visitor: sym('person.badge.clock.fill', 'person_pin'),
  parcel: sym('shippingbox.fill', 'inventory_2'),
  meal: sym('fork.knife', 'restaurant'),
  office: sym('building.2.fill', 'apartment'),
  custom: sym('text.bubble.fill', 'chat'),
};

/**
 * Hostel Bell: pick why, add a note if needed, ring. The tenant's phone rings loudly (alarm sound,
 * even on silent) and they answer Coming / OK / Not available.
 */
export function RingSheet({ target, onClose }: { target: RingTarget | null; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const ring = useRing();
  const [kind, setKind] = useState<BellKind>('visitor');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setError(null);
    setMessage('');
    onClose();
  };

  const send = async () => {
    if (!target) return;
    if (kind === 'custom' && !message.trim()) {
      setError('Write the message to send.');
      return;
    }
    setError(null);
    try {
      const result = await ring.mutateAsync({
        hostelId: target.hostelId,
        kind,
        ...(message.trim() ? { message: message.trim() } : {}),
        ...(target.studentIds ? { studentIds: target.studentIds } : {}),
        ...(target.floorId ? { floorId: target.floorId } : {}),
      });
      close();
      Alert.alert('Bell rung 🔔', ringSummary(result));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not ring. Please try again.');
    }
  };

  return (
    <Modal visible={target !== null} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: Spacing.lg + (keyboard || insets.bottom) }]}>
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <View>
          <AppText variant="heading">Ring {target?.who ?? ''}</AppText>
          <AppText color="textSecondary">Their phone rings loudly, even on silent, until they see it.</AppText>
        </View>

        <View style={styles.kinds}>
          {BELL_KINDS.map((k) => {
            const on = k === kind;
            return (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => setKind(k)}
                style={[styles.kind, { borderColor: on ? HEADER_NAVY : theme.border, backgroundColor: on ? HEADER_NAVY : theme.surface }]}>
                <SymbolView name={ICONS[k]} size={18} tintColor={on ? '#FFFFFF' : HEADER_NAVY} />
                <Text style={[styles.kindText, { color: on ? '#FFFFFF' : HEADER_NAVY }]}>{BELL_KIND_LABELS[k]}</Text>
              </Pressable>
            );
          })}
        </View>

        <TextInput
          value={message}
          onChangeText={setMessage}
          maxLength={120}
          placeholder={kind === 'custom' ? 'Write your message' : 'Add a note (optional), e.g. "Your father is here"'}
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { borderColor: theme.border, color: theme.text }]}
        />
        <InlineError message={error} />
        <Button title={`🔔  Ring ${target?.who ?? ''}`} onPress={() => void send()} loading={ring.isPending} disabled={!target} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 18, 50, 0.45)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: Spacing.sm, paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  kind: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  kindText: { fontSize: 14, fontWeight: '700' },
  input: { borderWidth: 1.5, borderRadius: Radius.lg, paddingHorizontal: Spacing.md, paddingVertical: 12, fontSize: 15 },
});
