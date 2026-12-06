/**
 * courtbase `/api/swinglab/*` のクライアント（contracts.md 6章）。
 * React Native に依存しない（fetch とトークンの取り出しを外から渡す）ので、サーバーが無くても型チェック・単体テストができる。
 */
import type {
  ApiErrorCode,
  AuthResponse,
  CreateShareRequest,
  CreateShareResponse,
  MembersResponse,
  MeResponse,
  PostCommentRequest,
  PostCommentResponse,
  ShareBox,
  ShareDetailResponse,
  ShareListResponse,
  ShareStatusFilter,
} from './types';

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    public status: number,
    message?: string,
    /** ロック解除の時刻など */
    public until?: string,
  ) {
    super(message ?? code);
  }
}

export type ApiClientOptions = {
  baseUrl: string;
  getToken: () => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
  /** 401 のとき（トークン失効・強制ログアウト）に呼ぶ */
  onUnauthorized?: () => void;
};

const STATUS_CODE: Record<number, ApiErrorCode> = {
  400: 'invalid',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  422: 'invalid',
  423: 'locked',
};

export function createApiClient(opts: ApiClientOptions) {
  const base = opts.baseUrl.replace(/\/+$/, '');
  const doFetch = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    if (!base) throw new ApiError('not_configured', 0);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth) {
      const token = await opts.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ApiError('network', 0, e instanceof Error ? e.message : String(e));
    }
    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (!res.ok) {
      const err = (json ?? {}) as { error?: string; message?: string; until?: string };
      const code = (err.error as ApiErrorCode | undefined) ?? STATUS_CODE[res.status] ?? 'server';
      if (res.status === 401) opts.onUnauthorized?.();
      throw new ApiError(code, res.status, err.message, err.until);
    }
    return json as T;
  }

  const enc = encodeURIComponent;

  return {
    /** 会員の LINE ログインを始める URL（ブラウザで開く） */
    lineStartUrl(redirect = 'swinglab://auth'): string {
      return `${base}/api/swinglab/auth/line/start?redirect=${enc(redirect)}`;
    },
    exchangeCode(code: string) {
      return request<AuthResponse>('POST', '/api/swinglab/auth/exchange', { code }, false);
    },
    staffLogin(email: string, password: string) {
      return request<AuthResponse>('POST', '/api/swinglab/auth/staff', { email, password }, false);
    },
    me() {
      return request<MeResponse>('GET', '/api/swinglab/me');
    },
    createShare(body: CreateShareRequest) {
      return request<CreateShareResponse>('POST', '/api/swinglab/shares', body);
    },
    listShares(box: ShareBox, status: ShareStatusFilter = 'all') {
      return request<ShareListResponse>('GET', `/api/swinglab/shares?box=${enc(box)}&status=${enc(status)}`);
    },
    getShare(id: string) {
      return request<ShareDetailResponse>('GET', `/api/swinglab/shares/${enc(id)}`);
    },
    postComment(id: string, body: PostCommentRequest) {
      return request<PostCommentResponse>('POST', `/api/swinglab/shares/${enc(id)}/comments`, body);
    },
    markRead(id: string) {
      return request<unknown>('POST', `/api/swinglab/shares/${enc(id)}/read`, {});
    },
    deleteShare(id: string) {
      return request<unknown>('DELETE', `/api/swinglab/shares/${enc(id)}`);
    },
    deleteMyData() {
      return request<unknown>('DELETE', '/api/swinglab/me/data');
    },
    /**
     * （想定・契約外）コーチが解析時に選ぶ会員の一覧。担当クラスの在籍者が先頭。サーバー側に無ければ 404 → 画面は「会員を選ばない」だけになる。
     */
    members(q = '') {
      return request<MembersResponse>('GET', `/api/swinglab/members${q ? `?q=${enc(q)}` : ''}`);
    },
    registerPushToken(token: string) {
      return request<unknown>('POST', '/api/swinglab/push-token', { token });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** swinglab://auth?code=... から code を取り出す */
export function codeFromRedirect(url: string): string | null {
  const m = url.match(/[?&]code=([^&#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
