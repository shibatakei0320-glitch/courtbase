/** S01 ログイン（初回起動・同意）。ログインなしでも端末内の解析は使える（CEO決定）。 */
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { codeFromRedirect, errorFromRedirect, stateFromRedirect } from '@/api/client';
import { Body, Button, Card, CheckRow, H1, Meta, Notice, Screen } from '@/components/ui';
import { consent, disclaimers, s01 } from '@/copy/ja';
import { loginErrorText } from '@/lib/apiErrors';
import { useApp } from '@/state/app';
import { beginLineLogin, completeLineLogin } from '@/state/lineLogin';
import { TERMS_VERSION } from '@/storage/settings';
import { colors, spacing, typography } from '@/theme';

export default function Welcome() {
  const { api, signIn, updateSettings, settings } = useApp();
  const [agreed, setAgreed] = useState(!!settings.terms);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const agree = async (mode: 'guest' | 'member' | 'staff') =>
    updateSettings({ terms: { version: TERMS_VERSION, at: new Date().toISOString() }, mode });

  const lineLogin = async () => {
    if (!agreed) return setError(s01.agreeRequired);
    setError(null);
    setBusy(true);
    try {
      const pkce = await beginLineLogin();
      const res = await WebBrowser.openAuthSessionAsync(api.lineStartUrl(pkce, 'swinglab://auth'), 'swinglab://auth');
      if (res.type !== 'success') return;
      // state が一致したときだけ、{ code, codeVerifier } で交換する（PKCE）
      const auth = await completeLineLogin(api, {
        code: codeFromRedirect(res.url),
        state: stateFromRedirect(res.url),
        error: errorFromRedirect(res.url),
      });
      await signIn(auth.token, auth.user);
      await agree('member');
      // 規約の版と日時をサーバーにも記録する（同意の証跡）
      await api.putConsent({ termsVersion: TERMS_VERSION }).catch(() => undefined);
      router.replace('/home');
    } catch (e) {
      setError(loginErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen>
        <H1 sub={s01.intro[0].body}>{s01.intro[0].title}</H1>
        {s01.intro.slice(1).map((c) => (
          <Card key={c.title}>
            <Text style={[typography.heading, { color: colors.ink }]}>{c.title}</Text>
            <Body>{c.body}</Body>
          </Card>
        ))}
        <Card>
          <Text style={[typography.heading, { color: colors.ink }]}>{consent.termsSummaryHeading}</Text>
          {consent.termsSummary.map((t) => (
            <Text key={t} style={[typography.bodySmall, { color: colors.ink }]}>
              ・{t}
            </Text>
          ))}
          <Meta>{consent.minorNotice}</Meta>
          <View style={{ flexDirection: 'row', gap: spacing.lg, flexWrap: 'wrap' }}>
            <Button kind="link" title={s01.termsLink} onPress={() => router.push('/legal')} />
            <Button kind="link" title={s01.privacyLink} onPress={() => router.push('/legal')} />
          </View>
          <CheckRow label={s01.agreeCheck} value={agreed} onChange={setAgreed} />
          <Meta>{consent.versionNote}</Meta>
        </Card>
        <Notice>{disclaimers.summary}</Notice>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        <Button title={s01.lineLogin} onPress={lineLogin} disabled={!agreed} busy={busy} />
        <Button
          kind="secondary"
          title={s01.guest}
          disabled={!agreed}
          onPress={async () => {
            await agree('guest');
            router.replace('/home');
          }}
        />
        <Meta>{s01.guestNote}</Meta>
        <Button
          kind="link"
          title={s01.staffLink}
          disabled={!agreed}
          onPress={async () => {
            await agree('staff');
            router.push('/staff-login');
          }}
        />
      </Screen>
    </SafeAreaView>
  );
}
