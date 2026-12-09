/** S01 スタッフ（コーチ）のログイン：メール＋パスワード（courtbase の5回失敗ロックに従う） */
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput } from 'react-native';

import { Button, Card, Notice, Screen } from '@/components/ui';
import { s01 } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { loginErrorText } from '@/lib/apiErrors';
import { useApp } from '@/state/app';
import { TERMS_VERSION } from '@/storage/settings';
import { colors, radius, spacing, typography } from '@/theme';

export default function StaffLogin() {
  const { api, signIn, updateSettings, settings } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const auth = await api.staffLogin(email.trim(), password);
      await signIn(auth.token);
      await updateSettings({
        mode: 'staff',
        terms: settings.terms ?? { version: TERMS_VERSION, at: new Date().toISOString() },
      });
      router.replace('/inbox');
    } catch (e) {
      setError(loginErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: missing.staffLogin.title }} />
      <Screen>
        <Card>
          <Text style={[typography.label, { color: colors.ink2 }]}>{s01.email}</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            style={input}
            accessibilityLabel={s01.email}
          />
          <Text style={[typography.label, { color: colors.ink2 }]}>{s01.password}</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            style={input}
            accessibilityLabel={s01.password}
            onSubmitEditing={submit}
          />
        </Card>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        <Button title={s01.staffLogin} onPress={submit} busy={busy} disabled={!email || !password} />
      </Screen>
    </>
  );
}

const input = {
  minHeight: 52,
  borderWidth: 1.5,
  borderColor: colors.border,
  borderRadius: radius.md,
  paddingHorizontal: spacing.md,
  fontSize: 17,
  color: colors.ink,
  backgroundColor: colors.surface,
} as const;
