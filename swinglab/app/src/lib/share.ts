/**
 * S13 共有の中身を作る（純粋な関数）。送るのは骨格（間引いたもの）・数値と判定・静止画（最大6枚・各200KB以下）・ひとことだけ。
 * 動画・音声・端末内のファイルの場所は入れない。
 */
import type { AnalysisResult } from '../analysis/types';
import type { CreateShareRequest, StillUpload } from '../api/types';
import type { AnalysisRecord } from '../storage/types';
import { thinTrack } from './track';

export const MAX_STILLS = 6;
export const MAX_STILL_BYTES = 200 * 1024;
export const MAX_NOTE = 500;
export const MAX_COMMENT = 2000;

/** base64 の文字列から元のバイト数 */
export function base64Bytes(b64: string): number {
  const s = b64.replace(/[\r\n\s]/g, '');
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  return Math.floor((s.length * 3) / 4) - pad;
}

/** 静止画にするコマ（秒、トラックの先頭から）：注目場面 → 打球 → 溜めの終わり の順に、最大6枚 */
export function stillCandidates(result: Pick<AnalysisResult, 'keyFrames'>, max = MAX_STILLS): number[] {
  const order = result.keyFrames
    .slice()
    .sort((a, b) => {
      const rank = (k: (typeof result.keyFrames)[number]) =>
        k.level === 'alert' ? 0 : k.level === 'caution' ? 1 : k.kinds.includes('impact') ? 2 : 3;
      return rank(a) - rank(b) || a.frame - b.frame;
    })
    .map((k) => k.t);
  return [...new Set(order)].slice(0, max).sort((a, b) => a - b);
}

export type ShareInput = {
  memberId: string;
  coachId?: string;
  stills: StillUpload[];
  note?: string;
};

export class ShareValidationError extends Error {}

/** 共有の本文。入力の決まりを満たさないときは ShareValidationError */
export function buildShareRequest(record: AnalysisRecord, input: ShareInput): CreateShareRequest {
  if (!input.memberId) throw new ShareValidationError('memberId');
  if (input.stills.length > MAX_STILLS) throw new ShareValidationError('too_many_stills');
  for (const s of input.stills) {
    if (base64Bytes(s.jpegBase64) > MAX_STILL_BYTES) throw new ShareValidationError('still_too_large');
  }
  const note = input.note?.trim();
  if (note && note.length > MAX_NOTE) throw new ShareValidationError('note_too_long');
  const { stroke, hand, view } = record.conditions;
  return {
    memberId: input.memberId,
    ...(input.coachId ? { coachId: input.coachId } : {}),
    stroke,
    hand,
    view,
    recordedAt: record.recordedAt,
    result: record.result,
    track: thinTrack(record.track),
    stills: input.stills.map((s) => ({ t: Math.round(s.t * 1000) / 1000, jpegBase64: s.jpegBase64 })),
    ...(note ? { note } : {}),
  };
}
