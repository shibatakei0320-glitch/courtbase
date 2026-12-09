/** 起動時の振り分け：規約に同意していなければ S01、していればホーム（ログインなしでも端末内の解析は使える） */
import { Redirect } from 'expo-router';

import { Loading } from '@/components/ui';
import { useApp } from '@/state/app';

export default function Index() {
  const { ready, settings, role } = useApp();
  if (!ready) return <Loading />;
  if (!settings.terms) return <Redirect href="/welcome" />;
  return <Redirect href={role === 'staff' ? '/inbox' : '/home'} />;
}
