/**
 * ディープリンク swinglab://auth?code=...（LINE ログインの戻り。openAuthSessionAsync で受け取れなかったとき用）。
 * 一回限り・5分のコードをアプリのトークンに交換する（contracts.md 6章）。
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { ApiError } from '@/api/client';
import type { ApiErrorCode } from '@/api/types';
import { Button, Loading, Notice, Screen } from '@/components/ui';
import { common } from '@/copy/ja';
import { missing } from '@/copy/missing';
import { loginErrorText } from '@/lib/apiErrors';
import { useApp } from '@/state/app';
import { TERMS_VERSION } from '@/storage/settings';

export default function AuthCallback() {
  const { code, error: redirectError } = useLocalSearchParams<{ code?: string; error?: string }>();
  const { api, signIn, updateSettings, settings } = useApp();
  const [error, setError] = useState<string | null>(
    redirectError ? loginErrorText(new ApiError(String(redirectError) as ApiErrorCode, 400)) : null,
  );
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !code) return;
    started.current = true;
    api
      .exchangeCode(String(code))
      .then(async (auth) => {
        await signIn(auth.token);
        await updateSettings({ mode: 'member', terms: settings.terms ?? { version: TERMS_VERSION, at: new Date().toISOString() } });
        router.replace('/home');
      })
      .catch((e) => setError(loginErrorText(e)));
  }, [api, code, signIn, updateSettings, settings.terms]);

  return (
    <Screen>
      {error || !code ? (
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
