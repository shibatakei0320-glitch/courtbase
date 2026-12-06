/** 確認ダイアログ（iOS/Android は Alert、Web は window.confirm） */
import { Alert, Platform } from 'react-native';

import { common } from '@/copy/ja';

export function confirmAsync(title: string, body: string, okText: string = common.ok, destructive = false): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(!!globalThis.confirm?.(`${title}\n\n${body}`));
  return new Promise((resolve) =>
    Alert.alert(title, body, [
      { text: common.cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: okText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}

export function notify(message: string): void {
  if (Platform.OS === 'web') globalThis.alert?.(message);
  else Alert.alert(message);
}
