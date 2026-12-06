/** 時刻・日付の表示（純粋な関数） */

/** 0:02.13（0.01秒まで、等幅数字で表示する前提） */
export function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(2).padStart(5, '0')}`;
}

/** 2.13（秒、小数2桁） */
export function formatSec(sec: number, decimals = 2): string {
  return Math.max(0, sec).toFixed(decimals);
}

/** 12/6 */
export function formatMonthDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 2026/12/6 14:05 */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

/** 10分前・3時間前・昨日・12/6 */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (diffMin < 1) return 'たった今';
  if (diffMin < 60) return `${diffMin}分前`;
  if (diffMin < 60 * 24 && d.getDate() === now.getDate()) return `${Math.floor(diffMin / 60)}時間前`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return '昨日';
  return formatMonthDay(iso);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

/** 残り日数（作成から days 日で自動削除） */
export function daysLeft(createdAt: string, days: number, now: Date = new Date()): number {
  const t = new Date(createdAt).getTime();
  return Math.max(0, Math.ceil((t + days * 86400000 - now.getTime()) / 86400000));
}
