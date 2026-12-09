/**
 * S04 切り出し範囲の決まり（0.5〜4秒【product-spec 仮置き】）と、S06 撮り直し案内の判定（純粋な関数）。
 */
import type { AnalysisResult, ConfidenceNote } from '../analysis/types';

export const TRIM_MIN_SEC = 0.5;
export const TRIM_MAX_SEC = 4;
/** 初期値は先頭3秒 */
export const TRIM_DEFAULT_SEC = 3;

export type Trim = { start: number; end: number };

export function defaultTrim(duration: number): Trim {
  return { start: 0, end: Math.min(duration, TRIM_DEFAULT_SEC) };
}

/**
 * つまみを動かしたときの範囲。動かした側を優先し、長さが 0.5〜4 秒に収まるようにもう一方を押す。
 * 動画が 0.5 秒より短いときは全体。
 */
export function moveTrim(trim: Trim, handle: 'start' | 'end', to: number, duration: number): Trim {
  if (duration <= TRIM_MIN_SEC) return { start: 0, end: duration };
  const x = Math.min(duration, Math.max(0, to));
  let { start, end } = trim;
  if (handle === 'start') {
    start = Math.min(x, duration - TRIM_MIN_SEC);
    if (end - start < TRIM_MIN_SEC) end = start + TRIM_MIN_SEC;
    if (end - start > TRIM_MAX_SEC) end = start + TRIM_MAX_SEC;
  } else {
    end = Math.max(x, TRIM_MIN_SEC);
    if (end - start < TRIM_MIN_SEC) start = end - TRIM_MIN_SEC;
    if (end - start > TRIM_MAX_SEC) start = end - TRIM_MAX_SEC;
  }
  return { start: round3(Math.max(0, start)), end: round3(Math.min(duration, end)) };
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export function trimValid(trim: Trim, duration: number): boolean {
  const len = trim.end - trim.start;
  if (duration <= TRIM_MIN_SEC) return len > 0;
  return len >= TRIM_MIN_SEC - 1e-6 && len <= TRIM_MAX_SEC + 1e-6 && trim.start >= 0 && trim.end <= duration + 1e-6;
}

/** 推定に使うコマの間隔（端末の fps は取れないので利用者の選択。処理時間のため 60 で頭打ち） */
export function sampleFpsFor(choice: 30 | 60): number {
  return choice >= 60 ? 60 : 30;
}

// ───────── 撮り直し案内（ja.ts retake のキー） ─────────

export type RetakeKey =
  | 'notFullBody'
  | 'dark'
  | 'viewMismatch'
  | 'cameraMoving'
  | 'multiplePeople'
  | 'impactUnclear'
  | 'lowFps'
  | 'noPerson'
  | 'clothing';

/** 解析エラー（AnalysisError.code）または、信頼度不足で判定を出さなかった結果から案内を選ぶ */
export function retakeReasons(input: { errorCode?: string; result?: Pick<AnalysisResult, 'confidence'> }): RetakeKey[] {
  if (input.errorCode === 'no_person' || input.errorCode === 'empty_track') return ['noPerson', 'notFullBody'];
  if (input.errorCode === 'phase_not_found') return ['notFullBody', 'cameraMoving'];
  const notes: ConfidenceNote[] = input.result?.confidence.notes ?? [];
  const out: RetakeKey[] = [];
  if (notes.includes('many_missing_frames')) out.push('notFullBody');
  if (notes.includes('low_visibility')) out.push('dark', 'clothing');
  if (notes.includes('low_fps')) out.push('lowFps');
  if (!out.length) out.push('notFullBody', 'dark');
  return out;
}
