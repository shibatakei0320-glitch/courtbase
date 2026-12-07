/**
 * 端末内の小さな JSON 保存。iOS/Android はアプリの document フォルダ（swinglab-data/）、Web（開発用の確認）は localStorage。
 * 端末のバックアップから外す（ゲート3 D5）：iOS はフォルダを作るたびに storage/backup.ts で NSURLIsExcludedFromBackupKey を付ける。
 * Android は app.json の allowBackup: false と plugins/withNoBackup.js（dataExtractionRules）でアプリ全体を外す。
 */
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { excludeFromBackup } from './backup';

const PREFIX = 'swinglab.';
const isWeb = Platform.OS === 'web';

function dataDir(): Directory {
  const d = new Directory(Paths.document, 'swinglab-data');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  excludeFromBackup(d.uri);
  return d;
}

const safe = (key: string) => key.replace(/[^a-zA-Z0-9_.-]/g, '_');

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    if (isWeb) {
      const s = globalThis.localStorage?.getItem(PREFIX + key);
      return s ? (JSON.parse(s) as T) : null;
    }
    const f = new File(dataDir(), `${safe(key)}.json`);
    if (!f.exists) return null;
    return JSON.parse(await f.text()) as T;
  } catch {
    return null;
  }
}

/** 書いた大きさ（バイトのおおよそ）を返す */
export async function writeJson(key: string, value: unknown): Promise<number> {
  const s = JSON.stringify(value);
  if (isWeb) {
    globalThis.localStorage?.setItem(PREFIX + key, s);
    return s.length;
  }
  const f = new File(dataDir(), `${safe(key)}.json`);
  if (!f.exists) f.create({ intermediates: true, overwrite: true });
  await f.write(s);
  return s.length;
}

export async function removeKey(key: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.removeItem(PREFIX + key);
    return;
  }
  const f = new File(dataDir(), `${safe(key)}.json`);
  if (f.exists) f.delete();
}

/** 解析のために取り込んだ動画を置くフォルダ（アプリ領域。元の動画は写真アプリのまま） */
export function clipsDir(): Directory | null {
  if (isWeb) return null;
  const d = new Directory(Paths.document, 'swinglab-clips');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  excludeFromBackup(d.uri);
  return d;
}

/** 取り込んだ動画をアプリ領域にコピーして、その URI を返す（Web ではそのまま） */
export async function importClip(uri: string, id: string): Promise<string> {
  const dir = clipsDir();
  if (!dir) return uri;
  const ext = (uri.split('?')[0].match(/\.([a-zA-Z0-9]{2,5})$/)?.[1] ?? 'mp4').toLowerCase();
  const dest = new File(dir, `${safe(id)}.${ext}`);
  if (dest.exists) dest.delete();
  await new File(uri).copy(dest);
  return dest.uri;
}

export function deleteFileUri(uri: string | null | undefined): void {
  if (!uri || isWeb) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // 既に無い
  }
}

export function fileExists(uri: string | null | undefined): boolean {
  if (!uri) return false;
  if (isWeb) return true;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** このアプリの保存データをすべて消す（解析・動画のコピー・設定は残す） */
export function wipeAnalysesStorage(): void {
  if (isWeb) {
    const ls = globalThis.localStorage;
    if (!ls) return;
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && (k.startsWith(`${PREFIX}record-`) || k === `${PREFIX}index` || k === `${PREFIX}outbox`)) keys.push(k);
    }
    keys.forEach((k) => ls.removeItem(k));
    return;
  }
  const d = new Directory(Paths.document, 'swinglab-data');
  if (d.exists) {
    for (const item of d.list()) {
      if (item instanceof File && (item.name.startsWith('record-') || item.name === 'index.json' || item.name === 'outbox.json')) {
        item.delete();
      }
    }
  }
  const c = new Directory(Paths.document, 'swinglab-clips');
  if (c.exists) c.delete();
}

/** ファイルを base64 で読む（静止画の送信用）。読めなければ null */
export async function readBase64(uri: string): Promise<string | null> {
  if (isWeb) return null;
  try {
    return await new File(uri).base64();
  } catch {
    return null;
  }
}
