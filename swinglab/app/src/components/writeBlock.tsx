/** 共有・コメント・取り消しができないときに、ボタンの代わりに出す一言（18歳未満の本人・担当クラスのないスタッフ） */
import { juniorSelf } from '@/copy/ja';
import { missing } from '@/copy/missing';
import type { WriteBlock } from '@/state/app';

import { Notice } from './ui';

export type WriteAction = 'share' | 'comment' | 'revoke';

export function writeBlockText(block: WriteBlock, action: WriteAction): string | null {
  if (block === 'junior') return juniorSelf[action];
  if (block === 'not_coach') return action === 'share' ? missing.notCoach.share : action === 'comment' ? missing.notCoach.comment : null;
  return null;
}

export function WriteBlockedNote({ block, action }: { block: WriteBlock; action: WriteAction }) {
  const text = writeBlockText(block, action);
  return text ? <Notice>{text}</Notice> : null;
}
