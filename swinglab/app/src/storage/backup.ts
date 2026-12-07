/**
 * 端末のバックアップから外す（ゲート3 D5）。
 *
 * - iOS：modules/swinglab-backup（ネイティブ）で、保存フォルダに NSURLIsExcludedFromBackupKey を付ける。
 *   フォルダに付ければ中のファイルにも効く。フォルダを作り直したら付け直す必要があるので、作るたびに呼ぶ。
 * - Android：app.json の allowBackup: false と plugins/withNoBackup.js（dataExtractionRules）で、アプリ全体を外している。ここでは何もしない。
 * - Expo Go・Web などネイティブ部品が無いときは何もしない（開発用）。
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type BackupModule = {
  excludeFromBackup(uri: string): boolean;
  isExcludedFromBackup(uri: string): boolean;
};

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<BackupModule>('SwingLabBackup') : null;
const done = new Set<string>();

/** フォルダ（またはファイル）の file:// URI をバックアップから外す。外せた・対象外なら true */
export function excludeFromBackup(uri: string): boolean {
  if (Platform.OS !== 'ios') return true;
  if (done.has(uri)) return true;
  if (!native) return false;
  try {
    const ok = native.excludeFromBackup(uri);
    if (ok) done.add(uri);
    return ok;
  } catch {
    return false;
  }
}

/** iOS でネイティブ部品が入っているか（設定画面・検証用） */
export const backupExclusionAvailable = Platform.OS !== 'ios' || native != null;
