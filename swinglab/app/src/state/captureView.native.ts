/** 画面の一部（View）を JPEG（base64）にする（iOS / Android）。作った画像は端末の中だけで、送るのは共有を選んだときだけ */
import type { RefObject } from 'react';
import type { ViewInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';

export type CaptureSize = { width: number; height: number };

export async function captureJpegBase64(ref: RefObject<ViewInstance | null>, size: CaptureSize, quality: number): Promise<string | null> {
  if (!ref.current) return null;
  try {
    const b64 = await captureRef(ref, { format: 'jpg', quality, result: 'base64', width: size.width, height: size.height });
    return b64.replace(/^data:image\/jpeg;base64,/, '');
  } catch {
    return null;
  }
}
