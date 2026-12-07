/**
 * LINE ログイン（PKCE・state）の端末側の手順（server-api.md「LINE ログイン」）。
 *
 *   1. beginLineLogin()：verifier・state を作って SecureStore に置き、start URL に付ける challenge を返す
 *   2. ブラウザから swinglab://auth?code=…&state=… で戻る（openAuthSessionAsync の戻り値、または /auth のディープリンク）
 *   3. completeLineLogin()：state が一致するときだけ { code, codeVerifier } で交換し、verifier・state を消す
 *
 * 同じ code が両方の経路から来ても交換は1回だけ（同じ Promise を返す）。
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { ApiError, type ApiClient } from '../api/client';
import { checkRedirect, createPkce, type CryptoDeps, type PkcePending, type PkceStart } from '../api/pkce';
import type { ApiErrorCode, AuthResponse } from '../api/types';

const KEY = 'swinglab.pkce';
const isWeb = Platform.OS === 'web';

export const cryptoDeps: CryptoDeps = {
  randomBytes: (n) => Crypto.getRandomBytes(n),
  sha256: async (data) => new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data as Uint8Array<ArrayBuffer>)),
};

async function save(p: PkcePending | null): Promise<void> {
  const s = p ? JSON.stringify({ verifier: p.verifier, state: p.state, createdAt: p.createdAt }) : null;
  if (isWeb) {
    if (s) globalThis.sessionStorage?.setItem(KEY, s);
    else globalThis.sessionStorage?.removeItem(KEY);
    return;
  }
  if (s) await SecureStore.setItemAsync(KEY, s);
  else await SecureStore.deleteItemAsync(KEY);
}

async function load(): Promise<PkcePending | null> {
  try {
    const s = isWeb ? (globalThis.sessionStorage?.getItem(KEY) ?? null) : await SecureStore.getItemAsync(KEY);
    return s ? (JSON.parse(s) as PkcePending) : null;
  } catch {
    return null;
  }
}

export async function beginLineLogin(): Promise<PkceStart> {
  const p = await createPkce(cryptoDeps);
  await save(p);
  return p;
}

export async function cancelLineLogin(): Promise<void> {
  await save(null);
}

/** 自分が始めたログインではない戻り（state 不一致・verifier なし・期限切れ）。画面では「ログインできませんでした」 */
export class LoginRedirectRejected extends Error {
  constructor(public why: string) {
    super(`login redirect rejected: ${why}`);
  }
}

const inflight = new Map<string, Promise<AuthResponse>>();

export function completeLineLogin(
  api: Pick<ApiClient, 'exchangeCode'>,
  params: { code?: string | null; state?: string | null; error?: string | null },
): Promise<AuthResponse> {
  const key = params.code ?? '';
  const running = key ? inflight.get(key) : undefined;
  if (running) return running;
  const p = (async () => {
    const outcome = checkRedirect(params, await load());
    if (outcome.kind === 'reject') {
      if (outcome.why === 'expired') await save(null);
      throw new LoginRedirectRejected(outcome.why);
    }
    if (outcome.kind === 'error') {
      await save(null);
      throw new ApiError(outcome.error as ApiErrorCode, 400);
    }
    try {
      return await api.exchangeCode(outcome.code, outcome.verifier);
    } finally {
      // verifier・state は一度使ったら消す（成功でも失敗でも。失敗したらログインをやり直す）
      await save(null);
    }
  })();
  if (key) {
    inflight.set(key, p);
    p.catch(() => undefined).finally(() => setTimeout(() => inflight.delete(key), 60_000));
  }
  return p;
}
