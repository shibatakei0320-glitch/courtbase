/**
 * 「SwingLabのデータを削除」で消す端末の保存キー（純粋な関数。単体テストあり）。
 * 解析（record-*・index・outbox）とラリー分析（rally-*・rally-index）に加え、共有のキャッシュ（share-<id>・shares-<box>・share-badges）も消す（CEO 決定）。
 * 設定（settings）・ログイン（SecureStore の token）は消さない。
 */
export function isWipedKey(key: string): boolean {
  const k = key.endsWith('.json') ? key.slice(0, -'.json'.length) : key;
  return k.startsWith('record-') || k.startsWith('rally-') || k === 'index' || k === 'outbox' || k.startsWith('share-') || k.startsWith('shares-');
}
