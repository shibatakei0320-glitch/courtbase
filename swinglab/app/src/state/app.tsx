/**
 * アプリ全体の状態：ログイン（トークン・/me）、設定・同意、新しく解析するときの下書き。
 */
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Conditions } from '@/analysis/types';
import { createApiClient, type ApiClient } from '@/api/client';
import type { ApiUser, MeResponse } from '@/api/types';
import { writeBlockOf, type Role, type WriteBlock } from '@/lib/permissions';
import type { Trim } from '@/lib/trim';
import type { FromRally, Subject } from '@/storage/types';
import { DEFAULT_SETTINGS, getToken, loadSettings, saveSettings, setToken, type Settings } from '@/storage/settings';

export const API_BASE_URL = process.env.EXPO_PUBLIC_COURTBASE_URL ?? '';

export type Draft = {
  videoUri: string;
  duration: number;
  width: number;
  height: number;
  trim: Trim;
  fpsChoice: 30 | 60;
  conditions?: Conditions;
  subject?: Subject;
  /** ラリー分析の1球から来たとき（rally-spec §5）。S05 の初期値と、できた解析から元の球へ戻るため */
  fromRally?: FromRally;
};

export type { Role, WriteBlock };

type AppState = {
  ready: boolean;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  token: string | null;
  me: MeResponse | null;
  role: Role;
  /** 保護者（子どもがいる会員） */
  isGuardian: boolean;
  api: ApiClient;
  /** user（exchange の戻り）を渡すと、/me を待たずに閲覧のみ・18歳未満を反映する */
  signIn: (token: string, user?: ApiUser) => Promise<void>;
  /** 閲覧のみのアカウント（18歳未満の本人。共有・コメント・取り消し・サーバーのデータ削除はできない） */
  readOnly: boolean;
  /** 18歳未満の本人 */
  isMinor: boolean;
  /** スタッフ：会員への送付・コメント・書き込みができるか（オーナーか担当クラスのあるコーチ。サーバーが未対応で無いときは true） */
  canCoach: boolean;
  /**
   * 共有・コメント・取り消しができない理由。null ならできる。
   * 'junior'：18歳未満の本人（閲覧のみ）、'not_coach'：担当クラスのないスタッフ
   */
  writeBlock: WriteBlock;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  /** /me の取得：'loading' 取得中（まだ一度も取れていない）、'ok' 取れた、'error' 失敗（オフラインなど） */
  meStatus: 'loading' | 'ok' | 'error';
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  /** 一覧を読み直すきっかけ */
  dataVersion: number;
  bumpData: () => void;
};

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [token, setTokenState] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meStatus, setMeStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const signOutLocal = useCallback(async () => {
    await setToken(null);
    setTokenState(null);
    setMe(null);
    setMeStatus('loading');
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE_URL,
        getToken: () => getToken(),
        onUnauthorized: () => {
          void signOutLocal();
        },
      }),
    [signOutLocal],
  );

  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    let alive = true;
    (async () => {
      const [s, t] = await Promise.all([loadSettings(), getToken()]);
      if (!alive) return;
      settingsRef.current = s;
      setSettings(s);
      setTokenState(t);
      setMe(t ? (s.me ?? null) : null);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const next: Settings = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    await saveSettings(next);
  }, []);

  const refreshMe = useCallback(async () => {
    if (!token) return;
    setMeStatus((s) => (s === 'ok' ? s : 'loading'));
    try {
      const m = await api.me();
      setMe(m);
      setMeStatus('ok');
      await updateSettings({ me: m, mode: m.user.kind === 'staff' ? 'staff' : 'member' });
    } catch {
      // オフラインなど：最後に取得したものを使う
      setMeStatus((s) => (s === 'ok' ? s : 'error'));
    }
  }, [api, token, updateSettings]);

  useEffect(() => {
    if (token) void Promise.resolve().then(refreshMe);
  }, [token, refreshMe]);

  const signIn = useCallback(async (t: string, user?: ApiUser) => {
    await setToken(t);
    if (user) setMe((prev) => (prev && prev.user.id === user.id ? { ...prev, user } : { user }));
    setTokenState(t);
  }, []);

  const signOut = useCallback(async () => {
    await signOutLocal();
    await updateSettings({ me: null, mode: 'guest' });
  }, [signOutLocal, updateSettings]);

  const role: Role = token && me ? (me.user.kind === 'staff' ? 'staff' : 'member') : 'guest';
  const readOnly = role === 'member' && me?.user.readOnly === true;
  const canCoach = role === 'staff' && me?.user.canCoach !== false;
  const value: AppState = {
    ready,
    settings,
    updateSettings,
    token,
    me: token ? me : null,
    role,
    isGuardian: role === 'member' && !!me?.children?.length,
    readOnly,
    isMinor: role === 'member' && me?.user.minor === true,
    canCoach,
    writeBlock: writeBlockOf(role, me?.user),
    api,
    signIn,
    signOut,
    refreshMe,
    meStatus,
    draft,
    setDraft,
    dataVersion,
    bumpData: () => setDataVersion((v) => v + 1),
  };
  return <Ctx value={value}>{children}</Ctx>;
}

export function useApp(): AppState {
  const v = use(Ctx);
  if (!v) throw new Error('AppProvider がありません');
  return v;
}
