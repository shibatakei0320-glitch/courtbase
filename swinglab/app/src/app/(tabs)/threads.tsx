/** 会員・保護者の「やりとり」：共有した解析とコーチからの返信 */
import { ShareList } from '@/components/shareList';

export default function Threads() {
  return <ShareList box="all" coach={false} />;
}
