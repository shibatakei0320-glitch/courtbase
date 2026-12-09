/**
 * S14 受信一覧の絞り込み・並べ方（純粋な関数）。
 */
import type { Stroke } from '../analysis/types';
import type { ShareListItem } from '../api/types';

export type InboxTab = 'unread' | 'waiting' | 'all';
export type InboxFilter = { memberId?: string | null; stroke?: Stroke | null };

export function tabCounts(list: ShareListItem[]): Record<InboxTab, number> {
  return {
    unread: list.filter((s) => s.unread).length,
    waiting: list.filter((s) => s.waiting).length,
    all: list.length,
  };
}

export function filterInbox(list: ShareListItem[], tab: InboxTab, f: InboxFilter = {}): ShareListItem[] {
  return list
    .filter((s) => (tab === 'unread' ? s.unread : tab === 'waiting' ? !!s.waiting : true))
    .filter((s) => !f.memberId || s.memberId === f.memberId)
    .filter((s) => !f.stroke || s.stroke === f.stroke)
    .sort(
      (a, b) =>
        Number(b.unread) - Number(a.unread) ||
        Number(!!b.waiting) - Number(!!a.waiting) ||
        (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt),
    );
}

/** 絞り込みの候補（会員） */
export function memberOptions(list: ShareListItem[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const s of list) if (!seen.has(s.memberId)) seen.set(s.memberId, s.memberName);
  return [...seen].map(([id, name]) => ({ id, name }));
}

/** 「すべて」タブで、未読・返信待ちでないものを「対応済み」として下にまとめる */
export function splitHandled(list: ShareListItem[]): { open: ShareListItem[]; handled: ShareListItem[] } {
  return {
    open: list.filter((s) => s.unread || s.waiting),
    handled: list.filter((s) => !s.unread && !s.waiting),
  };
}
