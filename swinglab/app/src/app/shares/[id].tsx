/** LINE 通知の「アプリで開く」（swinglab://shares/<id>）→ スレッドへ */
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function ShareLink() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: '/thread/[id]', params: { id } }} />;
}
