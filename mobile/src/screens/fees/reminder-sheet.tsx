import { formatINR, type LastReminderDTO, type ReminderChannel, type ReminderResultDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_NAVY } from '@/components/app-header';
import { AppText, Button, InlineError } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { sym } from '../tenant/parts';

type Option = { value: ReminderChannel; title: string; hint: string; icon: ReturnType<typeof sym> };

const OPTIONS: Option[] = [
  { value: 'whatsapp', title: 'WhatsApp', hint: 'Message with a Pay now button', icon: sym('phone.bubble.fill', 'chat') },
  { value: 'sms', title: 'SMS', hint: 'Text message with the payment link', icon: sym('message.fill', 'sms') },
  { value: 'push', title: 'App notification', hint: 'For tenants who use the atLease app', icon: sym('bell.fill', 'notifications') },
];

/** "23 Dec, 10:15 am" in India time. */
export function reminderWhen(r: LastReminderDTO): string {
  const at = new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  return `${at}${r.auto ? ' · auto' : ''}`;
}

/** Everyone who owes money, or one tenant. */
export type ReminderTarget =
  | { kind: 'all'; count: number; amount: number }
  | { kind: 'one'; studentId: string; name: string; amount: number; lastReminder: LastReminderDTO | null };

/** How the reminder went, in plain words. */
function summary(r: ReminderResultDTO, channels: ReminderChannel[]): string {
  const lines = [`Reminder sent to ${r.tenants} tenant${r.tenants === 1 ? '' : 's'} with a payment link.`];
  if (channels.includes('whatsapp')) {
    lines.push(
      r.whatsappReady
        ? `WhatsApp: ${r.whatsapp.sent} sent${r.whatsapp.failed ? `, ${r.whatsapp.failed} failed` : ''}.`
        : 'WhatsApp: not set up on the server yet.',
    );
  }
  if (channels.includes('sms')) {
    lines.push(
      r.smsReady
        ? `SMS: ${r.sms.sent} sent${r.sms.failed ? `, ${r.sms.failed} failed` : ''}.`
        : 'SMS: not set up yet (needs the SMS template), so no SMS went out.',
    );
  }
  if (channels.includes('push')) {
    lines.push(r.push.enabled ? `App notification: ${r.push.sent} delivered.` : 'App notification: not set up yet.');
  }
  return lines.join('\n');
}

/**
 * Sends rent reminders to every tenant who owes money (this month and earlier). Each gets a link
 * to pay by cash (confirmed by OTP) or online.
 */
export function ReminderSheet({
  target,
  onClose,
  hostelId,
}: {
  /** null: closed. */
  target: ReminderTarget | null;
  onClose: () => void;
  hostelId: string | null;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [channels, setChannels] = useState<ReminderChannel[]>(['whatsapp', 'sms', 'push']);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (c: ReminderChannel) => setChannels((list) => (list.includes(c) ? list.filter((x) => x !== c) : [...list, c]));

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const result = await api.post<ReminderResultDTO>('/v1/collections/reminders', {
        channels,
        ...(hostelId ? { hostelId } : {}),
        ...(target?.kind === 'one' ? { studentIds: [target.studentId] } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ['collections'] });
      onClose();
      Alert.alert('Reminders sent', summary(result, channels));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the reminders. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={target !== null} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: Spacing.lg + insets.bottom }]}>
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <View>
          <AppText variant="heading">Send payment reminder</AppText>
          <AppText color="textSecondary">
            {target?.kind === 'one'
              ? `To ${target.name}, who owes ${formatINR(target.amount)}. They get a link to pay by cash or online.`
              : `To all ${target?.count ?? 0} tenants who owe ${formatINR(target?.amount ?? 0)}. Each gets a link to pay by cash or online.`}
          </AppText>
          {target?.kind === 'one' && target.lastReminder ? (
            <AppText variant="caption" color="warning">
              Last reminder: {reminderWhen(target.lastReminder)}
            </AppText>
          ) : null}
        </View>

        <View style={styles.options}>
          {OPTIONS.map((o) => {
            const on = channels.includes(o.value);
            return (
              <Pressable
                key={o.value}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => toggle(o.value)}
                style={[styles.option, { borderColor: on ? HEADER_NAVY : theme.border, backgroundColor: on ? theme.primarySoft : theme.surface }]}>
                <SymbolView name={o.icon} size={22} tintColor={HEADER_NAVY} />
                <View style={styles.optionBody}>
                  <Text style={styles.optionTitle}>{o.title}</Text>
                  <Text style={[styles.optionHint, { color: theme.textSecondary }]}>{o.hint}</Text>
                </View>
                <View style={[styles.check, { borderColor: on ? HEADER_NAVY : theme.border, backgroundColor: on ? HEADER_NAVY : 'transparent' }]}>
                  {on ? <Text style={styles.tick}>✓</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <AppText variant="caption" color="textSecondary">
          Reminders also go out on their own every morning from the 1st to the 8th to tenants who still owe rent.
        </AppText>
        <InlineError message={error} />
        <Button
          title={target?.kind === 'one' ? `Send to ${target.name}` : `Send to all ${target?.count ?? 0}`}
          onPress={() => void send()}
          loading={sending}
          disabled={channels.length === 0 || !target}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 18, 50, 0.45)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: Spacing.sm, paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  options: { gap: Spacing.sm },
  option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1.5, borderRadius: Radius.lg, padding: Spacing.md },
  optionBody: { flex: 1 },
  optionTitle: { fontSize: 15, fontWeight: '700', color: HEADER_NAVY },
  optionHint: { fontSize: 12 },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  tick: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
