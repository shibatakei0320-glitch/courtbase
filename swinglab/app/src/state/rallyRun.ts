/**
 * ラリー分析の下書きと、解析の途中の値（WebView から返ったフレーム）を画面の間で受け渡す（端末のメモリの中だけ）。
 * 四隅タップ（S23）から戻ったときに、WebView をもう一度動かさずに続きを計算するため（rally-spec S23）。
 * 保存はしない（中止・アプリの終了で消える）。
 */
import type { Hand } from '@/analysis/types';
import type { CourtCorners, RallyFrames } from '@/rally';
import type { Subject } from '@/storage/types';

export type RallyDraft = {
  videoUri: string;
  duration: number;
  width: number;
  height: number;
  fps: number | null;
  range: { start: number; end: number };
  hand: Hand;
  subject: Subject;
};

export type RallyRun = {
  id: string;
  draft: RallyDraft;
  /** アプリ領域にコピーした動画 */
  clipUri: string | null;
  frames: RallyFrames | null;
  /** 四隅タップの結果（正規化座標） */
  manualCorners: CourtCorners | null;
};

let draft: RallyDraft | null = null;
let run: RallyRun | null = null;

export const rallyDraft = {
  get: () => draft,
  set: (d: RallyDraft | null) => {
    draft = d;
  },
};

export const rallyRun = {
  get: () => run,
  set: (r: RallyRun | null) => {
    run = r;
  },
  patch: (p: Partial<RallyRun>) => {
    if (run) run = { ...run, ...p };
  },
};
