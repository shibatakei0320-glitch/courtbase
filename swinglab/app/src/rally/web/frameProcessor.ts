/**
 * WebView の中で1コマずつ呼ぶ処理（純 TS、DOM を使わない）。pose-runner.js がバンドル（SwingLabRally）を通して使う。
 * 合成データのテストも同じものを使うので、WebView と同じ手順を Node で確かめられる。
 *
 *   1. 冒頭の数コマ：コート検出（courtWidth の全体画像）→ 中央値 → 解析フレームの座標のホモグラフィ
 *   2. ボール検出の切り出し範囲を決める（コート＋余白、上は高い球のために広めに。元の解像度、上限 ballCropMaxWidth）
 *   3. 毎コマ：切り出した RGBA を入れると、1コマ前のボール候補が出る（前後のコマが要るため1コマ遅れ）
 *   4. 数秒ごと：コートの一致率を測り直す（カメラが動いたかの確認）
 */
import { DEFAULT_RALLY_CONFIG, type RallyConfig } from '../config';
import { combineCourtSamples, detectCourt, lineAgreement } from '../court';
import { detectBallCandidates, makeEdgeMap, type ToAnalysis } from '../ball';
import { applyH, scaleH } from '../geometry';
import type { CourtCheck, CourtFit, CourtSample, PersonPose, Pt, RallyFrame, RgbaImage } from '../types';
import { estimateShift, makeStabRef, shiftImage, type StabRef } from './stabilize';
import { COURT } from '../config';

/** 動画から切り出す範囲（動画の px）と、描く大きさ */
export type CropRect = { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number };

export type FrameProcessorOptions = {
  config?: RallyConfig;
  videoWidth: number;
  videoHeight: number;
};

const r4 = (v: number) => Math.round(v * 10000) / 10000;

type RingItem = { i: number; t: number; img: RgbaImage; poses?: PersonPose[]; shift: Pt };

export class RallyFrameProcessor {
  readonly config: RallyConfig;
  readonly videoWidth: number;
  readonly videoHeight: number;
  /** 解析フレームの大きさ */
  readonly width: number;
  readonly height: number;
  readonly courts: CourtSample[] = [];
  readonly courtChecks: CourtCheck[] = [];
  court: CourtFit | null = null;
  crop: CropRect;
  /**
   * 奥の人を探す切り出し（動画の px、描く大きさは高さ farPoseHeight 以上に拡大）。コートがなければ null。
   * 640px の全体画像では奥の人が小さく、骨格がほとんど取れないため、ここだけ別に推定する。
   */
  farCrop: CropRect | null = null;
  private map: ToAnalysis;
  private ring: RingItem[] = [];
  private stabRef: StabRef | null = null;
  private edgeMap: Float32Array | null = null;

  constructor(opts: FrameProcessorOptions) {
    this.config = opts.config ?? DEFAULT_RALLY_CONFIG;
    this.videoWidth = opts.videoWidth;
    this.videoHeight = opts.videoHeight;
    this.width = this.config.frames.analysisWidth;
    this.height = Math.round((this.width * opts.videoHeight) / opts.videoWidth);
    this.crop = this.fullCrop();
    this.map = this.mapOf(this.crop);
  }

  /** コート検出用の画像の大きさ（courtWidth、動画より大きくしない） */
  courtSize(): { width: number; height: number } {
    const w = Math.min(this.config.frames.courtWidth, this.videoWidth);
    return { width: w, height: Math.round((w * this.videoHeight) / this.videoWidth) };
  }

  /** 冒頭のコート検出（1コマ分）。結果は解析フレームの座標で持つ */
  addCourtFrame(t: number, img: RgbaImage): CourtSample {
    const r = detectCourt(img, this.config);
    const fit = r.fit ?? null;
    const s = this.width / img.width;
    const sample: CourtSample = {
      t: r4(t),
      H: fit ? scaleH(fit.H, s).map((v) => +v.toPrecision(10)) : null,
      confidence: fit?.confidence ?? r.rejected?.confidence ?? 0,
      matchedLines: fit?.matchedLines ?? r.rejected?.matchedLines ?? 0,
      reprojErrorPx: fit?.reprojErrorPx ?? r.rejected?.reprojErrorPx ?? 0,
      lineAgreement: fit?.lineAgreement ?? r.rejected?.lineAgreement ?? 0,
      ...(r.reason ? { reason: r.reason } : {}),
    };
    this.courts.push(sample);
    return sample;
  }

  /** 冒頭の検出を締めて、ボール検出の切り出し範囲を決める */
  finishCourt(): CourtFit | null {
    const r = combineCourtSamples(this.courts, this.config, undefined, { width: this.width, height: this.height });
    this.court = r.fit;
    this.crop = this.court ? this.courtCrop(this.court) : this.fullCrop();
    this.farCrop = this.court ? this.farPersonCrop(this.court) : null;
    this.map = this.mapOf(this.crop);
    this.ring = [];
    this.stabRef = null;
    this.edgeMap = null;
    return this.court;
  }

  /** 途中の測り直し（courtSize の全体画像） */
  checkCourt(t: number, img: RgbaImage): CourtCheck | null {
    if (!this.court) return null;
    const H = scaleH(this.court.H, img.width / this.width);
    const c = { t: r4(t), lineAgreement: r4(lineAgreement(img, H, this.config)) };
    this.courtChecks.push(c);
    return c;
  }

  private fullCrop(): CropRect {
    const dw = Math.min(this.videoWidth, this.config.frames.ballCropMaxWidth);
    return { sx: 0, sy: 0, sw: this.videoWidth, sh: this.videoHeight, dw, dh: Math.round((dw * this.videoHeight) / this.videoWidth) };
  }

  /** コート＋余白（左右・手前）と、奥のベースラインより上に画面の 35%（高い球・サーブのトス） */
  private courtCrop(fit: CourtFit): CropRect {
    const m = this.config.court.ballRegionMarginM;
    const X = COURT.doublesHalfWidth + m;
    const pts = [
      applyH(fit.H, { x: -X, y: -COURT.halfLength - m }),
      applyH(fit.H, { x: X, y: -COURT.halfLength - m }),
      applyH(fit.H, { x: -X, y: COURT.halfLength + m }),
      applyH(fit.H, { x: X, y: COURT.halfLength + m }),
    ];
    const v = this.videoWidth / this.width;
    let x0 = Math.min(...pts.map((p) => p.x));
    let x1 = Math.max(...pts.map((p) => p.x));
    let y0 = Math.min(...pts.map((p) => p.y)) - this.height * 0.35;
    let y1 = Math.max(...pts.map((p) => p.y));
    x0 = Math.max(0, Math.floor(x0 * v));
    x1 = Math.min(this.videoWidth, Math.ceil(x1 * v));
    y0 = Math.max(0, Math.floor(y0 * v));
    y1 = Math.min(this.videoHeight, Math.ceil(y1 * v));
    if (x1 - x0 < 32 || y1 - y0 < 32) return this.fullCrop();
    const sw = x1 - x0;
    const sh = y1 - y0;
    const dw = Math.min(sw, this.config.frames.ballCropMaxWidth);
    return { sx: x0, sy: y0, sw, sh, dw, dh: Math.max(1, Math.round((dw * sh) / sw)) };
  }

  /** 奥の半面（ネット〜ベースラインの 3m 後ろ、左右はダブルス＋3m）と、その上に人の高さ分 */
  private farPersonCrop(fit: CourtFit): CropRect | null {
    const X = COURT.doublesHalfWidth + 3;
    const Y = COURT.halfLength + 3;
    const q = [
      applyH(fit.H, { x: -X, y: 0 }),
      applyH(fit.H, { x: X, y: 0 }),
      applyH(fit.H, { x: -X, y: Y }),
      applyH(fit.H, { x: X, y: Y }),
    ];
    const v = this.videoWidth / this.width;
    // 奥のベースラインでの 1m あたりの px（人の高さ 2.3m 分を上に足す）
    const b0 = applyH(fit.H, { x: -COURT.singlesHalfWidth, y: COURT.halfLength });
    const b1 = applyH(fit.H, { x: COURT.singlesHalfWidth, y: COURT.halfLength });
    const pxPerM = Math.hypot(b1.x - b0.x, b1.y - b0.y) / COURT.singlesWidth;
    let x0 = Math.min(...q.map((p) => p.x));
    let x1 = Math.max(...q.map((p) => p.x));
    let y0 = Math.min(...q.map((p) => p.y)) - pxPerM * 2.3;
    let y1 = Math.max(...q.map((p) => p.y));
    x0 = Math.max(0, Math.floor(x0 * v));
    x1 = Math.min(this.videoWidth, Math.ceil(x1 * v));
    y0 = Math.max(0, Math.floor(y0 * v));
    y1 = Math.min(this.videoHeight, Math.ceil(y1 * v));
    if (x1 - x0 < 16 || y1 - y0 < 8) return null;
    const sw = x1 - x0;
    const sh = y1 - y0;
    // 人が 100px 以上に写るよう拡大（上限は幅 1280）
    const k = Math.min(1280 / sw, Math.max(1, this.config.frames.farPoseHeight / sh));
    return { sx: x0, sy: y0, sw, sh, dw: Math.round(sw * k), dh: Math.round(sh * k) };
  }

  /** 切り出し画像の画素番号 → 解析フレームの画素番号（画素 i の中心が i） */
  private mapOf(c: CropRect): ToAnalysis {
    const v = this.width / this.videoWidth; // 動画 px → 解析 px
    const k = c.sw / c.dw; // 切り出し画像 px → 動画 px
    return { ox: (c.sx + 0.5 * k) * v - 0.5, oy: (c.sy + 0.5 * k) * v - 0.5, s: k * v };
  }

  /**
   * 切り出した画像（crop の dw×dh）を1コマ入れる。前後がそろった1コマ前の結果を返す（最初は null）。
   * poses はそのコマで姿勢推定をしたときだけ（正規化座標、動画全体に対する）。
   */
  pushFrame(i: number, t: number, img: RgbaImage, poses?: PersonPose[]): RallyFrame | null {
    let shift: Pt = { x: 0, y: 0 };
    if (this.config.frames.stabilize) {
      if (!this.stabRef) this.stabRef = makeStabRef(img);
      else shift = estimateShift(this.stabRef, img);
    }
    if (!this.edgeMap) this.edgeMap = makeEdgeMap(img);
    this.ring.push({ i, t, img, poses, shift });
    if (this.ring.length > 3) this.ring.shift();
    if (this.ring.length < 2) return null;
    if (this.ring.length === 2) {
      // 最初のコマは前がないので、次のコマを前の代わりに使う
      return this.emit(this.ring[1], this.ring[0], this.ring[1]);
    }
    return this.emit(this.ring[0], this.ring[1], this.ring[2]);
  }

  /** 最後のコマ（後がないので前を後の代わりに使う） */
  flush(): RallyFrame | null {
    if (this.ring.length < 2) return null;
    const n = this.ring.length;
    const last = this.ring[n - 1];
    const prev = this.ring[n - 2];
    this.ring = [];
    return this.emit(prev, last, prev);
  }

  private align(src: RingItem, target: RingItem): RgbaImage {
    const d = { x: target.shift.x - src.shift.x, y: target.shift.y - src.shift.y };
    if (Math.abs(d.x) < 0.05 && Math.abs(d.y) < 0.05) return src.img;
    return shiftImage(src.img, d);
  }

  private emit(a: RingItem, target: RingItem, c: RingItem): RallyFrame {
    const s = this.map.s;
    // 候補の座標は基準のコマ（ずれを戻した）の座標で返す
    const map = { ox: this.map.ox - target.shift.x * s, oy: this.map.oy - target.shift.y * s, s };
    const balls = detectBallCandidates(this.align(a, target), target.img, this.align(c, target), {
      config: this.config,
      persons: target.poses ?? this.nearestPoses(),
      toAnalysis: map,
      analysisSize: { width: this.width, height: this.height },
      edgeMap: this.edgeMap ?? undefined,
    });
    const frame: RallyFrame = { i: target.i, t: r4(target.t), balls };
    if (target.poses) frame.poses = target.poses;
    if (target.shift.x || target.shift.y) frame.shift = [r4(target.shift.x * s), r4(target.shift.y * s)];
    return frame;
  }

  private nearestPoses(): PersonPose[] | undefined {
    for (let k = this.ring.length - 1; k >= 0; k--) if (this.ring[k].poses) return this.ring[k].poses;
    return undefined;
  }
}

/**
 * 奥の切り出しで取った骨格（切り出しの正規化座標）を動画全体の正規化座標に直し、全体画像の骨格に足す。
 * - 足首の中点が切り出しの中にない骨格は捨てる（手前の人の上半身が切り出しに入って取れたもの）
 * - 全体画像ですでに同じ人（枠が重なる）が取れていれば足さない
 */
export function mergeFarPoses(
  full: PersonPose[],
  far: { x: number; y: number; z?: number; visibility?: number }[][],
  crop: CropRect,
  videoWidth: number,
  videoHeight: number,
): PersonPose[] {
  const out = full.slice();
  const box = (p: { x: number; y: number }[]) => {
    const xs = p.map((q) => q.x);
    const ys = p.map((q) => q.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  for (const lm of far) {
    if (lm.length < 33) continue;
    const ay = (lm[27].y + lm[28].y) / 2;
    const ax = (lm[27].x + lm[28].x) / 2;
    if (!(ay > 0 && ay < 1.02 && ax > 0 && ax < 1)) continue;
    const mapped = lm.map((p) => ({
      x: (crop.sx + p.x * crop.sw) / videoWidth,
      y: (crop.sy + p.y * crop.sh) / videoHeight,
      z: 0,
      visibility: p.visibility ?? 0,
    }));
    const b = box(mapped);
    const area = Math.max(1e-9, (b.x1 - b.x0) * (b.y1 - b.y0));
    const dup = out.some((o) => {
      if (o.length < 33) return false;
      const c = box(o);
      const ix = Math.max(0, Math.min(b.x1, c.x1) - Math.max(b.x0, c.x0));
      const iy = Math.max(0, Math.min(b.y1, c.y1) - Math.max(b.y0, c.y0));
      return (ix * iy) / area > 0.3;
    });
    if (!dup) out.push(compactPoses([mapped])[0]);
  }
  return out;
}

/** 骨格を軽くする（RN に送る量を減らす）：小数4桁・visibility 2桁 */
export function compactPoses(poses: { x: number; y: number; z?: number; visibility?: number }[][]): PersonPose[] {
  return poses.map((lm) => lm.map((p) => ({ x: r4(p.x), y: r4(p.y), z: 0, visibility: Math.round((p.visibility ?? 0) * 100) / 100 })));
}
