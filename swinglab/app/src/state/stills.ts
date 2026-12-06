/**
 * 共有の静止画（注目場面のコマ）を端末内の動画から作る。各 200KB 以下に収まるまで画質を下げる。
 * 作った一時ファイルは読んだらすぐ消す。Web と動画が無いときは作らない（空配列）。
 */
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Platform } from 'react-native';

import type { StillUpload } from '@/api/types';
import { base64Bytes, MAX_STILL_BYTES } from '@/lib/share';
import { deleteFileUri, fileExists, readBase64 } from '@/storage/kv';

const QUALITIES = [0.7, 0.5, 0.35, 0.2];

/** times はトラックの先頭からの秒。動画の時刻は trimStart を足したもの */
export async function makeStills(videoUri: string | null | undefined, trimStart: number, times: number[]): Promise<StillUpload[]> {
  if (Platform.OS === 'web' || !videoUri || !fileExists(videoUri)) return [];
  const out: StillUpload[] = [];
  for (const t of times) {
    for (const quality of QUALITIES) {
      let uri: string | null = null;
      try {
        const r = await VideoThumbnails.getThumbnailAsync(videoUri, { time: Math.round((trimStart + t) * 1000), quality });
        uri = r.uri;
        const b64 = await readBase64(r.uri);
        if (b64 && base64Bytes(b64) <= MAX_STILL_BYTES) {
          out.push({ t, jpegBase64: b64 });
          break;
        }
      } catch {
        break;
      } finally {
        deleteFileUri(uri);
      }
    }
  }
  return out;
}
