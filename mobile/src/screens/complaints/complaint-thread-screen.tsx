import { COMPLAINT_CATEGORY_LABELS, type ComplaintDetailDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_NAVY } from '@/components/app-header';
import { AppText, Button, ErrorState, InlineError, LoadingState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { complaintsApi, timeAgo, useComplaint, useIsTenant } from '@/lib/complaints';
import { bedShort } from '../tenant/parts';

const YELLOW = '#FCD34D';

/**
 * A complaint as a chat: the tenant's messages on one side, the hostel's on the other, a box to
 * reply, and for owner or staff a button to mark it resolved (or open again).
 */
export default function ComplaintThreadScreen() {
  const { complaintId = '' } = useLocalSearchParams<{ complaintId: string }>();
  const tenant = useIsTenant();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const queryClient = useQueryClient();
  const query = useComplaint(tenant, complaintId);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const count = query.data?.messages.length ?? 0;

  // Keep the newest message in view.
  useEffect(() => {
    const t = setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(t);
  }, [count]);

  const update = (data: ComplaintDetailDTO) => {
    queryClient.setQueryData(['complaint', complaintId], data);
    void queryClient.invalidateQueries({ queryKey: ['complaints'] });
  };

  const send = async () => {
    const message = text.trim();
    if (!message) return;
    setSending(true);
    setError(null);
    try {
      update(await api.post<ComplaintDetailDTO>(`${complaintsApi(tenant)}/${complaintId}/messages`, { text: message }));
      setText('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const setStatus = async (status: 'open' | 'resolved') => {
    setSending(true);
    setError(null);
    try {
      update(await api.post<ComplaintDetailDTO>(`/v1/complaints/${complaintId}/status`, { status }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (query.isLoading) return <LoadingState />;
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const c = query.data;
  const resolved = c.status === 'resolved';

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: theme.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: COMPLAINT_CATEGORY_LABELS[c.category] }} />
      <View style={[styles.head, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={styles.flex}>
          <Text style={styles.headTitle} numberOfLines={1}>
            {tenant ? `To ${c.assignee.name} · ${c.assignee.title}` : `${c.tenant.name}${c.tenant.bedLabel ? ` · ${bedShort(c.tenant.bedLabel)}` : ''}`}
          </Text>
          <Text style={[styles.headSub, { color: theme.textSecondary }]} numberOfLines={1}>
            {COMPLAINT_CATEGORY_LABELS[c.category]} · {c.hostel.name}
            {!tenant ? ` · to ${c.assignee.name}` : ''}
          </Text>
        </View>
        <View style={[styles.status, { backgroundColor: resolved ? '#DCFCE7' : '#FEF3C7' }]}>
          <Text style={[styles.statusText, { color: resolved ? '#15803D' : '#92400E' }]}>{resolved ? 'Resolved' : 'Open'}</Text>
        </View>
      </View>

      <ScrollView ref={scroller} contentContainerStyle={styles.messages}>
        {c.messages.map((m) => (
          <View key={m.id} style={[styles.row, m.mine ? styles.rowMine : styles.rowTheirs]}>
            <View
              style={[
                styles.bubble,
                m.mine ? { backgroundColor: HEADER_NAVY, borderBottomRightRadius: 4 } : { backgroundColor: theme.surface, borderBottomLeftRadius: 4, borderColor: theme.border, borderWidth: StyleSheet.hairlineWidth },
              ]}>
              {!m.mine ? <Text style={[styles.author, { color: theme.primary }]}>{m.authorName}</Text> : null}
              <Text style={[styles.text, { color: m.mine ? '#FFFFFF' : theme.text }]}>{m.text}</Text>
              <Text style={[styles.time, { color: m.mine ? 'rgba(255,255,255,0.65)' : theme.textSecondary }]}>{timeAgo(m.at)}</Text>
            </View>
          </View>
        ))}
        {resolved ? (
          <AppText variant="caption" color="textSecondary" style={styles.center}>
            {tenant ? 'Marked resolved. Write again if the problem is still there.' : 'Marked resolved.'}
          </AppText>
        ) : null}
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: theme.surface, borderTopColor: theme.border, paddingBottom: Spacing.sm + (keyboard ? 0 : insets.bottom) + keyboard }]}>
        <InlineError message={error} />
        {!tenant ? (
          <Button
            title={resolved ? 'Open again' : '✓ Mark resolved'}
            variant="secondary"
            onPress={() => void setStatus(resolved ? 'open' : 'resolved')}
            loading={sending}
          />
        ) : null}
        <View style={styles.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Write a message"
            placeholderTextColor={theme.textSecondary}
            multiline
            style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={sending || !text.trim()}
            onPress={() => void send()}
            style={({ pressed }) => [styles.send, (sending || !text.trim()) && styles.disabled, pressed && styles.pressed]}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  center: { textAlign: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
  headTitle: { fontSize: 15, fontWeight: '800', color: HEADER_NAVY },
  headSub: { fontSize: 12 },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  statusText: { fontSize: 12, fontWeight: '800' },
  messages: { padding: Spacing.md, gap: Spacing.sm },
  row: { flexDirection: 'row' },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  author: { fontSize: 11, fontWeight: '800' },
  text: { fontSize: 15, lineHeight: 20 },
  time: { fontSize: 10, alignSelf: 'flex-end' },
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.sm },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm },
  input: { flex: 1, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, maxHeight: 120, fontSize: 15 },
  send: { backgroundColor: YELLOW, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10 },
  sendText: { fontSize: 15, fontWeight: '800', color: HEADER_NAVY },
});
