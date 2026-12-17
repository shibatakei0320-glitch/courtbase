/**
 * 画面の一部（View）を JPEG にする。Web では作らない（null）。
 * iOS / Android は captureView.native.ts（react-native-view-shot）。Web の書き出しに html2canvas を入れないため、ファイルを分けている。
 */
import type { RefObject } from 'react';
import type { ViewInstance } from 'react-native';

export type CaptureSize = { width: number; height: number };

export async function captureJpegBase64(_ref: RefObject<ViewInstance | null>, _size: CaptureSize, _quality: number): Promise<string | null> {
  return null;
}
