/**
 * LINE ログインの PKCE（RFC 7636、S256）と state（server-api.md「LINE ログイン」）。
 * 乱数と SHA-256 は差し替えられる形にして、純粋な関数として単体テストする（アプリでは expo-crypto を渡す）。
 */

export type PkcePending = {
  /** 43文字の [A-Za-z0-9-_]（32バイトの乱数を base64url） */
  verifier: string;
  /** 32文字の [A-Za-z0-9-_]（24バイトの乱数を base64url） */
  state: string;
  /** 作った時刻（ms）。古い（10分超）ものは使わない */
  createdAt: number;
};

export type PkceStart = PkcePending & { challenge: string };

export type CryptoDeps = {
  randomBytes: (n: number) => Uint8Array;
  sha256: (data: Uint8Array) => Promise<Uint8Array>;
};

/** サーバーの challenge Cookie（10分）に合わせる */
export const PKCE_MAX_AGE_MS = 10 * 60 * 1000;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url（= なし） */
export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

export function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export async function challengeFor(verifier: string, deps: Pick<CryptoDeps, 'sha256'>): Promise<string> {
  return base64url(await deps.sha256(utf8(verifier)));
}

export async function createPkce(deps: CryptoDeps, now = Date.now()): Promise<PkceStart> {
  const verifier = base64url(deps.randomBytes(32));
  const state = base64url(deps.randomBytes(24));
  return { verifier, state, createdAt: now, challenge: await challengeFor(verifier, deps) };
}

export type RedirectOutcome =
  /** state が一致したコード。exchange に進む */
  | { kind: 'code'; code: string; verifier: string }
  /** state が一致したサーバーからの失敗（not_member など） */
  | { kind: 'error'; error: string }
  /** 自分が始めたログインではない・古い・verifier が無い戻り。捨てる */
  | { kind: 'reject'; why: 'no_pending' | 'expired' | 'state_mismatch' | 'no_code' };

/** swinglab://auth?code=…&state=… を、端末に持っている verifier / state と照らし合わせる */
export function checkRedirect(
  params: { code?: string | null; state?: string | null; error?: string | null },
  pending: PkcePending | null,
  now = Date.now(),
): RedirectOutcome {
  if (!pending || !pending.verifier || !pending.state) return { kind: 'reject', why: 'no_pending' };
  if (now - pending.createdAt > PKCE_MAX_AGE_MS) return { kind: 'reject', why: 'expired' };
  if (!params.state || params.state !== pending.state) return { kind: 'reject', why: 'state_mismatch' };
  if (params.error) return { kind: 'error', error: params.error };
  if (!params.code) return { kind: 'reject', why: 'no_code' };
  return { kind: 'code', code: params.code, verifier: pending.verifier };
}
