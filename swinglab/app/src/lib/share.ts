/**
 * S13 共有の中身を作る（純粋な関数）。送るのは骨格（間引いたもの）・数値と判定・静止画（最大6枚・各200KB以下）・ひとことだけ。
 * 動画・音声・端末内のファイルの場所は入れない。
 */
import type { AnalysisResult } from '../analysis/types';
import type { CreateSwingShareRequest, StillUpload } from '../api/types';
import type { AnalysisRecord } from '../storage/types';
import { metaCounts } from './present';
import { thinTrack } from './track';

export const MAX_STILLS = 6;
export const MAX_STILL_BYTES = 200 * 1024;
export const MAX_NOTE = 500;
export const MAX_COMMENT = 2000;
/** サーバーの result の制限（server-api.md）：文字列は1つ2,000字まで、入れ子は12段まで */
export const MAX_RESULT_STRING = 2000;
export const MAX_RESULT_DEPTH = 12;

/** JPEG か（SOI FFD8FF で始まり EOI FFD9 で終わる）。想定外の形はサーバーが 400 にする */
export function looksLikeJpeg(b64: string): boolean {
  const s = b64.replace(/[\r\n\s]/g, '');
  if (!s.startsWith('/9j/') || s.length % 4 !== 0) return false;
  try {
    // 最後の2グループ（8文字＝最大6バイト）だけ戻して、末尾の2バイトが FF D9 か
    const tail = atob(s.slice(-8));
    return tail.charCodeAt(tail.length - 2) === 0xff && tail.charCodeAt(tail.length - 1) === 0xd9;
  } catch {
    return false;
  }
}

/** result の中の一番長い文字列と入れ子の深さ（オブジェクト・配列を1段と数える） */
export function resultShape(v: unknown, depth = 0): { maxString: number; depth: number } {
  if (typeof v === 'string') return { maxString: v.length, depth };
  if (v === null || typeof v !== 'object') return { maxString: 0, depth };
  let maxString = 0;
  let d = depth + 1;
  for (const x of Array.isArray(v) ? v : Object.values(v as Record<string, unknown>)) {
    const r = resultShape(x, depth + 1);
    if (r.maxString > maxString) maxString = r.maxString;
    if (r.depth > d) d = r.depth;
  }
  return { maxString, depth: d };
}

/**
 * 送る result：一覧の件数（server は overall.counts.alert / caution で札を出す）を画面と同じ数え方にする。
 * 確かめ待ちのルール（ゲート3 D1）の注意・要確認は「参考」なので alert / caution に数えず reference に入れる。
 */
export function resultForShare(result: AnalysisResult): AnalysisResult {
  const c = metaCounts(result);
  return { ...result, overall: { ...result.overall, counts: c } };
}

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
export function buildShareRequest(record: AnalysisRecord, input: ShareInput): CreateSwingShareRequest {
  if (!input.memberId) throw new ShareValidationError('memberId');
  if (input.stills.length > MAX_STILLS) throw new ShareValidationError('too_many_stills');
  for (const s of input.stills) {
    if (base64Bytes(s.jpegBase64) > MAX_STILL_BYTES) throw new ShareValidationError('still_too_large');
    if (!looksLikeJpeg(s.jpegBase64)) throw new ShareValidationError('still_not_jpeg');
  }
  const result = resultForShare(record.result);
  const shape = resultShape(result);
  if (shape.maxString > MAX_RESULT_STRING || shape.depth > MAX_RESULT_DEPTH) throw new ShareValidationError('result_shape');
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
    result,
    track: thinTrack(record.track),
    stills: input.stills.map((s) => ({ t: Math.round(s.t * 1000) / 1000, jpegBase64: s.jpegBase64 })),
    ...(note ? { note } : {}),
  };
}
