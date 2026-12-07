/**
 * ディープリンク swinglab://auth?code=...&state=...（LINE ログインの戻り。openAuthSessionAsync で受け取れなかったとき用）。
 * ログインを始めたときの state と一致するときだけ、一回限り・5分のコードを PKCE の verifier と一緒にトークンへ交換する
 * （server-api.md「LINE ログイン」）。一致しない・verifier が無い戻りは捨てる。
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { Button, Loading, Notice, Screen } from '@/components/ui';
import { common } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { loginErrorText } from '@/lib/apiErrors';
import { useApp } from '@/state/app';
import { completeLineLogin } from '@/state/lineLogin';
import { TERMS_VERSION } from '@/storage/settings';

export default function AuthCallback() {
  const { code, state, error: redirectError } = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const { api, signIn, updateSettings, settings, token } = useApp();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || (!code && !redirectError)) return;
    started.current = true;
    completeLineLogin(api, { code, state, error: redirectError })
      .then(async (auth) => {
        await signIn(auth.token, auth.user);
        await updateSettings({ mode: 'member', terms: settings.terms ?? { version: TERMS_VERSION, at: new Date().toISOString() } });
        router.replace('/home');
      })
      .catch((e) => {
        // ログイン画面の側（openAuthSessionAsync）で先に済んでいたら、そのままホームへ
        if (token) router.replace('/home');
        else setError(loginErrorText(e));
      });
  }, [api, code, state, redirectError, signIn, updateSettings, settings.terms, token]);

  return (
    <Screen>
      {error || (!code && !redirectError) ? (
        <>
          <Notice tone="alert">{error ?? missing.auth.failed}</Notice>
          <Button title={common.ok} onPress={() => router.replace('/welcome')} />
        </>
      ) : (
        <Loading label={missing.auth.exchanging} />
      )}
    </Screen>
  );
}
