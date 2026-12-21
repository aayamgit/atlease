import { gatewayConfigSchema, type GatewayConfigDTO, type GatewayEnvironment } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Badge, Button, Card, ErrorState, InlineError, ListRow, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { financeKeys, useGatewayConfig } from '@/lib/finance';

const ENVIRONMENTS: ReadonlyArray<{ value: GatewayEnvironment; label: string }> = [
  { value: 'sandbox', label: 'Test (Sandbox)' },
  { value: 'production', label: 'Live (Production)' },
];

/** The owner connects their own Cashfree account so online fees settle straight to them. */
export default function PaymentSettingsScreen() {
  const queryClient = useQueryClient();
  const config = useGatewayConfig();
  const [editing, setEditing] = useState(false);
  const [environment, setEnvironment] = useState<GatewayEnvironment>('sandbox');
  const [appId, setAppId] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (config.isLoading) return <LoadingState />;
  if (config.error || !config.data) return <ErrorState error={config.error} onRetry={() => void config.refetch()} />;
  const current = config.data;
  const showForm = editing || !current.configured;

  const save = async () => {
    const parsed = gatewayConfigSchema.safeParse({ environment, appId, secretKey });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const saved = await api.put<GatewayConfigDTO>('/v1/organization/payment-gateway', parsed.data);
      queryClient.setQueryData(financeKeys.gateway, saved);
      setEditing(false);
      setSecretKey('');
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    if (!(await confirmAction('Turn off online payments?', 'Students will not be able to pay in the app until you connect again.', 'Turn off'))) {
      return;
    }
    await api.delete('/v1/organization/payment-gateway');
    await queryClient.invalidateQueries({ queryKey: financeKeys.gateway });
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']}>
        <Stack.Screen options={{ title: 'Online payments' }} />
        <Card>
          <AppText variant="subheading">Cashfree</AppText>
          {current.configured ? (
            <>
              <Badge label={current.environment === 'production' ? 'Live' : 'Test mode'} tone={current.environment === 'production' ? 'success' : 'warning'} />
              <ListRow title="App ID" right={<AppText>{current.appId}</AppText>} />
              <ListRow title="Secret key" right={<AppText>{`••••${current.secretLast4}`}</AppText>} />
              <AppText variant="caption" color="textSecondary">
                {current.webhookUrl
                  ? 'Payments are confirmed automatically.'
                  : 'Payments are confirmed when the student returns to the app.'}
              </AppText>
            </>
          ) : (
            <AppText color="textSecondary">
              Connect your own Cashfree account. Students then pay fees by UPI, cards or net banking in the app, and the money
              settles directly to your bank account.
            </AppText>
          )}
        </Card>

        {showForm ? (
          <Card>
            <AppText variant="caption" color="textSecondary">
              Cashfree dashboard → Developers → API Keys. Use test keys first, then switch to live keys.
            </AppText>
            <OptionGroup label="Mode" options={ENVIRONMENTS} value={environment} onChange={setEnvironment} />
            <TextField label="App ID (Client ID)" value={appId} onChangeText={setAppId} autoCapitalize="none" autoCorrect={false} error={errors.appId} />
            <TextField
              label="Secret Key"
              value={secretKey}
              onChangeText={setSecretKey}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              error={errors.secretKey}
            />
            <InlineError message={error} />
            <Button title="Check and save" onPress={save} loading={saving} />
            {current.configured ? <Button title="Cancel" variant="ghost" onPress={() => setEditing(false)} /> : null}
          </Card>
        ) : (
          <>
            <Button title="Change keys" variant="secondary" onPress={() => setEditing(true)} />
            <Button title="Turn off online payments" variant="ghost" onPress={disconnect} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
