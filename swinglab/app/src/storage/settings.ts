/**
 * 端末内の設定（同意・撮り方ガイドの表示・前回の条件）とログインのトークン。
 * トークンは expo-secure-store（iOS キーチェーン / Android Keystore）。Web（開発用の確認）だけ localStorage。
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Conditions } from '../analysis/types';
import type { MeResponse } from '../api/types';
import { readJson, writeJson } from './kv';

export const TERMS_VERSION = '2026-12-01';

export type ChildConsent = { use: boolean; receive: boolean; stills: boolean };

export type Settings = {
  terms?: { version: string; at: string };
  guideSeen: boolean;
  guideDontShow: boolean;
  /** ラリーの撮影ガイド（S20）を一度見た・「次から表示しない」 */
  rallyGuideSeen?: boolean;
  /** ラリーの利き手の前回の値 */
  lastRallyHand?: 'right' | 'left';
  shareFeature: boolean;
  receiveFromCoach: boolean;
  includeStills: boolean;
  coachPush: boolean;
  children: Record<string, ChildConsent>;
  lastConditions?: Conditions;
  /** 使い方：'guest' はログインせずに使う */
  mode?: 'guest' | 'member' | 'staff';
  /** 最後に取得した /me（オフラインでも名前を出すため） */
  me?: MeResponse | null;
};

export const DEFAULT_SETTINGS: Settings = {
  guideSeen: false,
  guideDontShow: false,
  shareFeature: true,
  receiveFromCoach: false,
  includeStills: true,
  coachPush: true,
  children: {},
};

/** ジュニア（子ども）は静止画の共有を既定オフ（product-spec S16） */
export const DEFAULT_CHILD_CONSENT: ChildConsent = { use: false, receive: false, stills: false };

export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await readJson<Partial<Settings>>('settings')) ?? {}) };
}
export async function saveSettings(s: Settings): Promise<void> {
  await writeJson('settings', s);
}

const TOKEN_KEY = 'swinglab.token';
const isWeb = Platform.OS === 'web';

export async function getToken(): Promise<string | null> {
  if (isWeb) return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
  return SecureStore.getItemAsync(TOKEN_KEY);
}
export async function setToken(token: string | null): Promise<void> {
  if (isWeb) {
    if (token) globalThis.localStorage?.setItem(TOKEN_KEY, token);
    else globalThis.localStorage?.removeItem(TOKEN_KEY);
    return;
  }
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}
