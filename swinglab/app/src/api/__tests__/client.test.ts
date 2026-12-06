/**
 * API クライアント（contracts.md 6章・server-api.md）を、fetch を差し替えて確かめる。サーバーは要らない。
 */
import { describe, expect, it, vi } from 'vitest';

import { apiErrorText, loginErrorText } from '../../lib/apiErrors';
import { common, s01 } from '../../copy/ja';
import { missing } from '../../copy/missing';
import { ApiError, codeFromRedirect, createApiClient, errorFromRedirect } from '../client';

type Call = { url: string; init: RequestInit };

function mockFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body === undefined ? '' : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const client = (status: number, body: unknown, token: string | null = 'tok', onUnauthorized?: () => void) => {
  const m = mockFetch(status, body);
  return { ...m, api: createApiClient({ baseUrl: 'https://cb.example/', getToken: () => token, fetchImpl: m.fetchImpl, onUnauthorized }) };
};

describe('リクエストの形', () => {
  it('トークンは Bearer で送り、ログインの交換には付けない', async () => {
    const a = client(200, { token: 't', user: { kind: 'member', id: 'm', name: 'A' } });
    await a.api.exchangeCode('abc');
    expect(a.calls[0].url).toBe('https://cb.example/api/swinglab/auth/exchange');
    expect(a.calls[0].init.method).toBe('POST');
    expect((a.calls[0].init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(String(a.calls[0].init.body))).toEqual({ code: 'abc' });

    const b = client(200, { user: { kind: 'member', id: 'm', name: 'A' } });
    await b.api.me();
    expect((b.calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('一覧のクエリ：box・status・絞り込み・ページ', async () => {
    const a = client(200, { items: [], unreadCount: 0, nextBefore: null });
    const r = await a.api.listShares('inbox', { status: 'unread', memberId: 'm 1', stroke: 'serve', limit: 20, before: 'x' });
    expect(a.calls[0].url).toBe(
      'https://cb.example/api/swinglab/shares?box=inbox&status=unread&memberId=m%201&stroke=serve&limit=20&before=x',
    );
    expect(r.items).toEqual([]);
  });

  it('同意：GET は memberId を任意で、PUT は送った項目だけ', async () => {
    const consent = { memberId: 'c1', minor: true, termsVersion: null, termsAgreedAt: null, receiveFromCoach: false, shareStills: false, guardianConsent: null, canShare: false };
    const a = client(200, { consent });
    await a.api.getConsent('c1');
    await a.api.getConsent();
    expect(a.calls[0].url).toBe('https://cb.example/api/swinglab/me/consent?memberId=c1');
    expect(a.calls[1].url).toBe('https://cb.example/api/swinglab/me/consent');
    const b = client(200, { consent: { ...consent, canShare: true }, revokedShares: 0 });
    const r = await b.api.putConsent({ memberId: 'c1', guardianConsent: true, termsVersion: '2026-12-01' });
    expect(b.calls[0].init.method).toBe('PUT');
    expect(JSON.parse(String(b.calls[0].init.body))).toEqual({ memberId: 'c1', guardianConsent: true, termsVersion: '2026-12-01' });
    expect(r.consent.canShare).toBe(true);
  });

  it('コメント・既読・取り消し・ログアウトのパス', async () => {
    const a = client(200, { id: 'x', createdAt: 'now' });
    await a.api.postComment('s/1', { body: 'hi', t: 0.5, drawing: { color: 'cyan', strokes: [[[0, 0], [1, 1]]] } });
    await a.api.deleteComment('s1', 'c1');
    await a.api.markRead('s1');
    await a.api.deleteShare('s1');
    await a.api.logout();
    expect(a.calls.map((c) => `${c.init.method} ${c.url.replace('https://cb.example', '')}`)).toEqual([
      'POST /api/swinglab/shares/s%2F1/comments',
      'DELETE /api/swinglab/shares/s1/comments/c1',
      'POST /api/swinglab/shares/s1/read',
      'DELETE /api/swinglab/shares/s1',
      'POST /api/swinglab/auth/logout',
    ]);
  });

  it('LINE ログインの開始 URL と、戻りの code / error', () => {
    const a = client(200, {});
    expect(a.api.lineStartUrl()).toBe('https://cb.example/api/swinglab/auth/line/start?redirect=swinglab%3A%2F%2Fauth');
    expect(codeFromRedirect('swinglab://auth?code=a%2Bb&x=1')).toBe('a+b');
    expect(errorFromRedirect('swinglab://auth?error=not_member')).toBe('not_member');
    expect(codeFromRedirect('swinglab://auth?error=line')).toBeNull();
  });
});

describe('エラー', () => {
  it('{ error, message, lockedUntil } を ApiError にする', async () => {
    const a = client(423, { error: 'locked', message: 'ロック中', lockedUntil: '2026-12-06T10:00:00Z' });
    const e = await a.api.staffLogin('a@b', 'x').catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ code: 'locked', status: 423, until: '2026-12-06T10:00:00Z' });
  });

  it('401 unauthorized のときだけ onUnauthorized（ログイン失敗の invalid_credentials では呼ばない）', async () => {
    const cb = vi.fn();
    const a = client(401, { error: 'unauthorized' }, 'tok', cb);
    await a.api.me().catch(() => undefined);
    expect(cb).toHaveBeenCalledTimes(1);
    const b = client(401, { error: 'invalid_credentials' }, null, cb);
    await b.api.staffLogin('a', 'b').catch(() => undefined);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('本文が無いエラーは HTTP の状態から決める', async () => {
    const a = client(404, undefined);
    const e = await a.api.getShare('x').catch((x) => x);
    expect(e.code).toBe('not_found');
  });

  it('通信できないときは network、接続先が無いときは not_configured', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const api = createApiClient({ baseUrl: 'https://cb.example', getToken: () => null, fetchImpl });
    expect((await api.me().catch((x) => x)).code).toBe('network');
    const none = createApiClient({ baseUrl: '', getToken: () => null, fetchImpl });
    expect((await none.me().catch((x) => x)).code).toBe('not_configured');
  });

  it('consent_required（400/403）は同意の案内、その他はサーバーの日本語をそのまま', () => {
    expect(apiErrorText(new ApiError('consent_required', 403, 'x'))).toBe(missing.consent.required);
    expect(apiErrorText(new ApiError('too_large', 413))).toBe(missing.s13.tooLarge);
    expect(apiErrorText(new ApiError('invalid_input', 400, '入力が正しくありません'))).toBe('入力が正しくありません');
    expect(apiErrorText(new ApiError('network', 0))).toBe(common.networkError);
    expect(apiErrorText(new Error('x'))).toBe(common.networkError);
  });

  it('ログインのエラー文', () => {
    expect(loginErrorText(new ApiError('not_member', 400))).toBe(s01.errors.notMember);
    expect(loginErrorText(new ApiError('invalid_credentials', 401))).toBe(s01.errors.badCredentials);
    expect(loginErrorText(new ApiError('locked', 423, '', '2026-12-06T10:00:00Z'))).not.toContain('{');
    expect(loginErrorText(new Error('x'))).toBe(missing.auth.failed);
  });
});
