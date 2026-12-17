/**
 * WebView の中で1コマずつ呼ぶ処理（純 TS、DOM を使わない）。pose-runner.js がバンドル（SwingLabRally）を通して使う。
 * 合成データのテストも同じものを使うので、WebView と同じ手順を Node で確かめられる。
 *
 *   1. 冒頭の数コマ：コート検出（courtWidth の全体画像）→ 中央値 → 解析フレームの座標のホモグラフィ
 *   2. ボール検出の切り出し範囲を決める（コート＋余白、上は高い球のために広めに。元の解像度、上限 ballCropMaxWidth）
 *   3. 毎コマ：切り出した RGBA を入れると、1コマ前のボール候補が出る（前後のコマが要るため1コマ遅れ）
 *   4. 数秒ごと：コートの一致率を測り直す（カメラが動いたかの確認）
 *
 * カメラが動く動画（config.frames.followCamera、既定で有効）
 *   - 毎コマ、前のコマのホモグラフィの近くで白線を当て直して H(t) を更新する（courtTrack.ts）。外れたら数コマごとに検出し直す。
 *   - ボール検出は動画の全体で行い、前後のコマを「コートの平面の射影」で今のコマに位置合わせしてから差分をとる。
 *     手持ちのパン・ズーム・ゆれはほぼカメラの回転なので、地面の外（フェンス・空中の球）も同じ射影で合う。
 *   - 候補の座標は、今のコマの座標を基準の座標（冒頭のコート）へ G = H基準 · H(t)⁻¹ で写して返す。
 *     地面の点なら H基準⁻¹ · G = H(t)⁻¹ なので、地上の位置は「そのコマの H(t)」で写したのと同じになる。
 */
import { DEFAULT_RALLY_CONFIG, type RallyConfig } from '../config';
import { combineCourtSamples, detectCourt, lineAgreement } from '../court';
import { detectBalls, lumaOf, yellownessOf, makeEdgeMap, personBoxes, rangeMap, warpMap, type BallSource, type ToAnalysis } from '../ball';
import { boostOnCourtLines, homographyDistance, relativeH, trackCourt, type CourtTrackResult } from '../courtTrack';
import { lumaPyramid, makeRegisterRef, registerFrames, type RegisterRef, type RegisterResult } from '../register';
import { applyH, cameraCenter, cameraFromHomography, mat3Inv, mat3Mul, median, normalizeH, scaleH } from '../geometry';
import type { BallCandidate, CourtCheck, CourtFit, CourtSample, FollowRef, Homography, PersonPose, Pt, RallyFrame, RgbaImage } from '../types';
import { estimateShift, makeStabRef, type StabRef } from './stabilize';
import { COURT } from '../config';

/** 動画から切り出す範囲（動画の px）と、描く大きさ */
export type CropRect = { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number };

export type FrameProcessorOptions = {
  config?: RallyConfig;
  videoWidth: number;
  videoHeight: number;
  /** 追跡の内部の値（開発・確かめ用） */
  debug?: (d: { i: number; reg: { ok: boolean; inliers: number; rms: number } | null; lines: { ok: boolean; agreement: number; h: number; v: number; rms: number }; motionOnly: boolean; ok: boolean; seg: number }) => void;
};

const r4 = (v: number) => Math.round(v * 10000) / 10000;

type RingItem = {
  i: number;
  t: number;
  img: RgbaImage;
  /** 明るさ（ボール検出・位置合わせで共有） */
  lum: Float32Array;
  /** 黄色み（ボール検出、最初に要ったときに作る） */
  yel?: Float32Array;
  /** このコマと同じ画像だったあとのコマ（動画の重複コマ）。このコマを出したあとに球なしで出す */
  dups?: RallyFrame[];
  /** 候補を出し済み */
  emitted?: boolean;
  poses?: PersonPose[];
  shift: Pt;
  /** 追跡したとき：コート → このコマの解析フレームの px */
  H?: Homography;
  ok?: boolean;
  agreement?: number;
  /** 区間（場面の切り替えで増える） */
  seg?: number;
};

/**
 * 追跡の区間。編集した動画のカットや撮る位置の変更で、前のコマとつながらなくなったら新しい区間にする。
 * 区間ごとに基準のコマ（refH）と、カメラの位置（もっともらしさの確かめ用）、コートの検出（samples）を持つ。
 */
type Segment = {
  i: number;
  t: number;
  refH: Homography | null;
  center: [number, number, number] | null;
  /** この区間の冒頭のコート検出（解析フレームの px）と、同じコマの追跡の H */
  samples: { H: Homography; trackH: Homography }[];
};

/** 追跡の統計（確かめ用） */
export type FollowStats = { frames: number; lost: number; motionOnly: number; relocks: number; trackMs: number; warpMs: number; cuts: number };

export class RallyFrameProcessor {
  readonly config: RallyConfig;
  private debug?: FrameProcessorOptions['debug'];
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
  /** edgeMap を作ったコマの H（カメラが動いたら作り直しの代わりに前後のコマから作る） */
  private edgeH: Homography | null = null;
  /** 区間が変わったとき：前の区間の edgeMap（切り替えの直前のコマを出すまで使う） */
  private prevEdge: { seg: number; map: Float32Array; H: Homography | null } | null = null;
  private edgeSeg = 0;
  private dynEdge: Float32Array | null = null;
  /** 背景の縁（明るさの幅）の地図：数コマおきに作り、少し古い方（old）を今のコマへ写して使う */
  private rangeNew: { i: number; seg: number; H: Homography; map: Float32Array } | null = null;
  private rangeOld: { i: number; seg: number; H: Homography; map: Float32Array } | null = null;
  /** 出す順番待ちのコマ（2 コマ遅れ。重複コマの分も入る） */
  private outQ: RallyFrame[] = [];
  /** 止まっている物の抑制：升目ごとの減衰つきの候補の数（区間ごと） */
  private hot = new Map<number, { v: number; i: number }>();
  /** まだ数に入れていない候補の升目（staticDelaySec 遅れで hot に入れる。ゆっくり動く球が自分を消さないように） */
  private hotPending: { i: number; keys: number[] }[] = [];
  private hotSeg = 0;
  /** 追跡：最後に追えた H */
  private lastH: { i: number; H: Homography } | null = null;
  /** 大域的な動き：前のコマの点、直前の動き（次のコマの初期値）、最後に白線で合わせた時刻 */
  private regRef: RegisterRef | null = null;
  private lastMotion: [number, number, number, number] | null = null;
  private lastLinesT = 0;
  private lostRun = 0;
  /** 直近の大域的な動きの残差（場面の切り替えの判定用） */
  private regRms: number[] = [];
  /** 場面が切り替わったらしいが、まだ検出し直せていない */
  private pendingCut = false;
  readonly follow: FollowStats = { frames: 0, lost: 0, motionOnly: 0, relocks: 0, trackMs: 0, warpMs: 0, cuts: 0 };
  /** 前のコマと同じ画像だったコマの数（画面収録・可変フレームレートの動画、シークのずれ） */
  duplicates = 0;
  /**
   * 追跡の区間。区間 0 の refH は追跡で最初に追えたコマの H（解析フレームの px）。コマどうしの動きは追跡の H どうしの比で求め
   * （線の当てはめの癖が打ち消し合う）、絶対の位置合わせは冒頭のコート（courts の結合）に合わせる。
   */
  private segs: Segment[] = [];
  /** 冒頭のコート検出と同じ時刻のコマの追跡の H（基準のコートを合わせるため） */
  private startTracks = new Map<number, Homography>();

  constructor(opts: FrameProcessorOptions) {
    this.config = opts.config ?? DEFAULT_RALLY_CONFIG;
    this.debug = opts.debug;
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
    this.crop = this.court ? (this.following() ? this.fullCrop() : this.courtCrop(this.court)) : this.fullCrop();
    this.farCrop = this.court ? this.farPersonCrop(this.court) : null;
    this.map = this.mapOf(this.crop);
    this.ring = [];
    this.outQ = [];
    this.hot.clear();
    this.hotPending = [];
    this.hotSeg = 0;
    this.stabRef = null;
    this.edgeMap = null;
    this.edgeH = null;
    this.prevEdge = null;
    this.edgeSeg = 0;
    this.rangeNew = null;
    this.rangeOld = null;
    this.lastH = this.court ? { i: -1, H: this.court.H } : null;
    this.startTracks.clear();
    this.regRef = null;
    this.lastMotion = null;
    this.lastLinesT = 0;
    this.lostRun = 0;
    this.regRms = [];
    this.pendingCut = false;
    this.segs = [{ i: 0, t: 0, refH: null, center: this.court ? this.centerOf(this.court.H) : null, samples: [] }];
    return this.court;
  }

  /**
   * 追跡の基準（RallyFrames.followRef）。冒頭のコート検出の各コマを、追跡の動きで基準のコマへ写してから結合する
   * （冒頭の数コマの間にカメラが動いても、基準のコマのコートがずれない）。追跡していなければ null。
   */
  followReference(): FollowRef | null {
    const ref = this.segs[0]?.refH;
    if (!this.following() || !ref) return null;
    const adjusted: CourtSample[] = [];
    this.courts.forEach((s, k) => {
      if (!s.H) return;
      const Hk = this.startTracks.get(k);
      if (!Hk) return;
      const G = relativeH(ref, Hk);
      if (!G) return;
      adjusted.push({ ...s, H: normalizeH(mat3Mul(G, s.H)) });
    });
    const r = adjusted.length ? combineCourtSamples(adjusted, this.config, undefined, { width: this.width, height: this.height }) : null;
    const courtH = r?.fit?.H ?? this.court!.H;
    const q = (H: Homography) => H.map((v) => +v.toPrecision(10));
    const out: FollowRef = { trackH: q(ref), courtH: q(courtH) };
    if (this.segs.length > 1) {
      out.segments = this.segs.map((sg, k) => {
        if (k === 0) return { i: sg.i, t: r4(sg.t), trackH: out.trackH, courtH: out.courtH };
        const rh = sg.refH!;
        const adj: CourtSample[] = [];
        sg.samples.forEach((sm, j) => {
          const G = relativeH(rh, sm.trackH);
          if (G) adj.push({ t: j, H: normalizeH(mat3Mul(G, sm.H)), confidence: 1, matchedLines: 8, reprojErrorPx: 0, lineAgreement: 1 });
        });
        const c = adj.length ? combineCourtSamples(adj, this.config, undefined, { width: this.width, height: this.height }) : null;
        return { i: sg.i, t: r4(sg.t), trackH: q(rh), courtH: q(c?.fit?.H ?? rh) };
      });
    }
    return out;
  }

  /** カメラを追うか（設定が有効で、冒頭のコートが取れたとき） */
  following(): boolean {
    return !!this.config.frames.followCamera && !!this.court;
  }

  /** 今のコートの写り方（追跡していれば最後に追えた H、解析フレームの px） */
  currentH(): Homography | null {
    return this.lastH?.H ?? this.court?.H ?? null;
  }

  /** 途中の測り直し（courtSize の全体画像） */
  checkCourt(t: number, img: RgbaImage): CourtCheck | null {
    const cur = this.currentH();
    if (!this.court || !cur) return null;
    const H = scaleH(cur, img.width / this.width);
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
   * 切り出した画像（crop の dw×dh）を1コマ入れる。前後がそろったコマの結果を返す（2 コマ遅れ。最初のうちは null）。
   * poses はそのコマで姿勢推定をしたときだけ（正規化座標、動画全体に対する）。
   * 前のコマと同じ画像（重複コマ）は検出に使わず、球なしのコマとして出す（前後の差分が消えて球を見落とすため）。
   */
  pushFrame(i: number, t: number, img: RgbaImage, poses?: PersonPose[]): RallyFrame | null {
    const lum = lumaOf(img);
    const last = this.ring[this.ring.length - 1];
    if (last && this.isDuplicate(last.lum, lum)) {
      this.duplicates++;
      const f: RallyFrame = { i, t: r4(t), balls: [] };
      if (poses) f.poses = poses;
      if (last.H) {
        f.camera = { H: last.H.map((v) => +v.toPrecision(9)), ok: !!last.ok, agreement: last.agreement ?? 0 };
        if (last.seg) f.camera.seg = last.seg;
        if (this.lastH && this.lastH.i === last.i) this.lastH = { i, H: this.lastH.H };
      } else if (last.shift.x || last.shift.y) f.shift = [r4(last.shift.x * this.map.s), r4(last.shift.y * this.map.s)];
      (last.dups ??= []).push(f);
      return this.outQ.shift() ?? null;
    }
    let shift: Pt = { x: 0, y: 0 };
    let tracked: { H: Homography; ok: boolean; agreement: number; seg: number } | null = null;
    if (this.following()) {
      tracked = this.trackFrame(i, t, img, poses, lum);
    } else if (this.config.frames.stabilize) {
      if (!this.stabRef) this.stabRef = makeStabRef(img);
      else shift = estimateShift(this.stabRef, img);
    }
    if (tracked && this.edgeMap && tracked.seg !== this.edgeSeg) {
      // 新しい区間：背景の縁の地図を作り直す（前の区間の地図は、切り替えの直前のコマを出すまで残す）
      this.prevEdge = { seg: this.edgeSeg, map: this.edgeMap, H: this.edgeH };
      this.edgeMap = null;
      this.edgeSeg = tracked.seg;
    }
    if (!this.edgeMap) {
      this.edgeMap = makeEdgeMap(img);
      this.edgeH = tracked?.H ?? null;
    }
    if (tracked) {
      const K = Math.max(2, this.config.frames.backgroundEveryFrames);
      if (!this.rangeNew || i - this.rangeNew.i >= K || this.rangeNew.seg !== tracked.seg) {
        const spare = this.rangeOld?.map;
        this.rangeOld = this.rangeNew;
        this.rangeNew = { i, seg: tracked.seg, H: tracked.H, map: rangeMap(img, spare) };
      }
    }
    this.ring.push({ i, t, img, lum, poses, shift, ...(tracked ?? {}) });
    // 2 コマ遅れで出す：ring の後ろから 3 番目（前に 2 コマ、後ろに 2 コマ）
    const k = this.ring.length - 3;
    if (k >= 0) this.emitAt(k);
    while (this.ring.length > 5) this.ring.shift();
    return this.outQ.shift() ?? null;
  }

  /**
   * 前のコマと同じ画像か：変わった画素がほとんどなく（|Δ|>10 が max(12, 画素数×2e-5) 以下）、かつ全体の平均 |Δ| も
   * ごく小さい（0.25 未満）。画面収録の重複コマは平均 0.01〜0.12、本当の次のコマはセンサーの揺らぎで 0.4 以上ある
   * （参考動画で実測）。小さな球だけが動くコマを重複と取り違えないよう、平均の条件も見る。
   */
  private isDuplicate(a: Float32Array, b: Float32Array): boolean {
    if (a.length !== b.length || !a.length) return false;
    const limit = Math.max(12, a.length * 2e-5);
    const sumLimit = 0.25 * a.length;
    let changed = 0;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      if (d > 10 || d < -10) {
        if (++changed > limit) return false;
      }
      sum += d < 0 ? -d : d;
      if (sum > sumLimit) return false;
    }
    return true;
  }

  /** 切り出し画像の px → 解析フレームの px（3×3） */
  private cropToAnalysis(): number[] {
    const m = this.map;
    return [m.s, 0, m.ox, 0, m.s, m.oy, 0, 0, 1];
  }

  private centerOf(H: Homography): [number, number, number] | null {
    const cam = cameraFromHomography(H, this.width, this.height);
    return cam ? cameraCenter(cam) : null;
  }

  /** H（解析フレーム）から求めたカメラの位置が、今の区間の最初の位置から離れすぎていないか */
  private plausibleCamera(H: Homography): boolean {
    const ref = this.segs[this.segs.length - 1]?.center;
    if (!ref) return true;
    const c = this.centerOf(H);
    if (!c) return false;
    return Math.hypot(c[0] - ref[0], c[1] - ref[1], c[2] - ref[2]) <= this.config.court.maxCameraMoveM;
  }

  /** 新しい区間を始める（場面の切り替え・撮る位置の変更のあと、検出し直せたコマ） */
  private startSegment(i: number, t: number, H: Homography, detH: Homography): void {
    this.segs.push({ i, t, refH: H, center: this.centerOf(H), samples: [{ H: detH, trackH: H }] });
    this.follow.cuts++;
    this.pendingCut = false;
    this.lastMotion = null;
  }

  /** 全体の白線からコートを検出し、その近くで当て直す（切り出し画像 → 解析フレームの px）。だめなら null */
  private redetect(img: RgbaImage, toAnalysis: (H: Homography) => Homography): { r: CourtTrackResult; H: Homography; detH: Homography } | null {
    this.follow.relocks++;
    const det = detectCourt(img, this.config);
    if (!det.fit) return null;
    const r = trackCourt(img, det.fit.H, this.config, { searchPx: 4 });
    if (!r.ok) return null;
    return { r, H: toAnalysis(r.H), detH: toAnalysis(det.fit.H) };
  }

  /**
   * 1コマ分のコートの追跡。
   *   1. 前のコマとの大域的な動き（回転・ズーム）を画像の明るさで求め（register.ts）、前の H をその分動かして予測にする
   *   2. 予測の近くで白線を当て直す（courtTrack.ts）。合えばそれを採る（白線で絶対の位置が決まる）
   *   3. 白線が合わない（人で隠れた・画面の外）ときは、大域的な動きだけで続ける（motionOnlyMaxSec まで）
   *   4. どちらもだめなら追えていない（ok: false）。数コマごとに全体から検出し直す
   */
  private trackFrame(i: number, t: number, img: RgbaImage, poses: PersonPose[] | undefined, lum: Float32Array): { H: Homography; ok: boolean; agreement: number; seg: number } {
    const t0 = Date.now();
    this.follow.frames++;
    const cfg = this.config.court;
    const A = this.cropToAnalysis();
    const Ai = mat3Inv(A)!;
    const toCrop = (H: Homography) => normalizeH(mat3Mul(Ai, H));
    const toAnalysis = (H: Homography) => normalizeH(mat3Mul(A, H));
    const last = this.lastH!;
    const chain = last.i === i - 1;
    // 1) 大域的な動き
    const pyr = lumaPyramid(img, lum);
    let reg: RegisterResult | null = null;
    if (this.regRef && chain) {
      const cam = cameraFromHomography(last.H, this.width, this.height);
      const f = (cam ? cam.f : this.width) / this.map.s; // 切り出し画像の px での焦点距離
      reg = registerFrames(this.regRef, pyr, f, this.lastMotion ?? [0, 0, 0, 0]);
      if (!reg.ok && this.lastMotion) reg = registerFrames(this.regRef, pyr, f, [0, 0, 0, 0]);
    }
    // 人（とラケット）の上の点は使わない（カメラが人を追うと、人は画面の中で止まって見えるため動きを小さく見積もる）
    const m = this.map;
    const boxes = personBoxes(poses ?? this.nearestPoses(), this.width, this.height, 0.35).map((b) => ({
      x0: (b.x0 - m.ox) / m.s,
      y0: (b.y0 - m.oy) / m.s,
      x1: (b.x1 - m.ox) / m.s,
      y1: (b.y1 - m.oy) / m.s,
    }));
    this.regRef = makeRegisterRef(pyr, undefined, boxes);
    // 場面の切り替え：前のコマと明るさで合わない（残差が急に大きい・合わせられない）
    const typical = this.regRms.length ? median(this.regRms) : 0;
    const jump = !!reg && (!reg.ok || reg.rms > Math.max(cfg.cutMinRms, cfg.cutRmsRatio * typical));
    if (reg?.ok && !jump) {
      this.regRms.push(reg.rms);
      if (this.regRms.length > 30) this.regRms.shift();
    }
    this.lastMotion = reg?.ok && !jump ? reg.params : null;
    let pred = last.H;
    if (reg?.ok && !jump) pred = toAnalysis(mat3Mul(reg.G, toCrop(last.H)));
    // 2) 白線
    const k = 640 / this.width;
    const regOk = !!reg?.ok && !jump;
    const search = regOk ? Math.max(6, cfg.trackSearchPx / 2) : cfg.trackSearchPx * (this.lostRun ? 1.5 : 1);
    let r = trackCourt(img, toCrop(pred), this.config, { searchPx: search });
    let H = toAnalysis(r.H);
    let ok = r.ok && this.plausibleCamera(H);
    // 白線の当てはめが予測から大きく飛んだら（別の線に乗り移った）採らない
    if (ok && regOk && homographyDistance(pred, H, this.width, this.height) * k > 6) ok = false;
    let motionOnly = false;
    let fresh = false;
    if (!ok && jump) {
      // 3a) 場面が切り替わった：すぐ検出し直し、新しい区間にする（だめなら検出できるまで待つ）
      const d = this.redetect(img, toAnalysis);
      if (d) {
        [r, H, ok] = [d.r, d.H, true];
        this.startSegment(i, t, H, d.detH);
        fresh = true;
      } else this.pendingCut = true;
    }
    if (!ok && !jump && regOk && t - this.lastLinesT <= cfg.motionOnlyMaxSec && this.plausibleCamera(pred)) {
      // 3b) 白線は合わないが、背景の動きで続ける
      H = pred;
      ok = true;
      motionOnly = true;
    }
    if (!ok && !fresh && !jump && this.lostRun % cfg.relockEveryFrames === 0) {
      // 4) 検出し直す（全体の白線から）。カメラの位置が大きく変わっていたら（撮る位置を変えた）新しい区間にする
      const d = this.redetect(img, toAnalysis);
      if (d) {
        [r, H, ok] = [d.r, d.H, true];
        if (this.pendingCut || !this.plausibleCamera(H)) {
          this.startSegment(i, t, H, d.detH);
          fresh = true;
        }
      }
    }
    // 新しい区間の冒頭：数コマおきにコートを検出して合わせる（区間の基準のコート）
    const sg = this.segs.length - 1;
    const cur = this.segs[sg];
    if (ok && !motionOnly && !fresh && sg > 0 && cur.samples.length < cfg.segmentCourtSamples && (i - cur.i) % 3 === 0) {
      const det = detectCourt(img, this.config);
      if (det.fit) cur.samples.push({ H: toAnalysis(det.fit.H), trackH: H });
    }
    this.follow.trackMs += Date.now() - t0;
    this.debug?.({
      i,
      reg: reg ? { ok: reg.ok, inliers: reg.inliers, rms: reg.rms } : null,
      lines: { ok: r.ok, agreement: r.agreement, h: r.hLines, v: r.vLines, rms: r.rmsPx },
      motionOnly,
      ok,
      seg: sg,
    });
    if (ok) {
      if (!motionOnly) this.lastLinesT = t;
      else this.follow.motionOnly++;
      if (!cur.refH) cur.refH = H;
      if (sg === 0 && this.startTracks.size < this.courts.length) this.startTracks.set(i, H);
      this.lastH = { i, H };
      this.lostRun = 0;
      return { H, ok: true, agreement: r.agreement, seg: sg };
    }
    this.lostRun++;
    this.follow.lost++;
    return { H: last.H, ok: false, agreement: r.agreement, seg: sg };
  }

  /**
   * 残りのコマを1つずつ返す（後がないコマは前のコマで代える）。null になるまで呼ぶ。
   */
  flush(): RallyFrame | null {
    if (this.outQ.length) return this.outQ.shift()!;
    // まだ出していないコマ：ring の後ろの 2 つ（ring が短ければその分）
    const pending = this.ring.filter((r) => !r.emitted);
    if (!pending.length) return null;
    this.emitAt(this.ring.indexOf(pending[0]));
    return this.outQ.shift() ?? null;
  }

  /** すべての残りのコマ */
  flushAll(): RallyFrame[] {
    const out: RallyFrame[] = [];
    for (let f = this.flush(); f; f = this.flush()) out.push(f);
    return out;
  }

  /** src のコマを target のコマに位置合わせする射影（target の切り出し px → src の切り出し px）。動かなければ null */
  private alignM(src: RingItem, target: RingItem): number[] | null {
    if (src === target) return null;
    if (src.H && target.H) {
      const G = relativeH(src.H, target.H);
      if (!G) return null;
      const A = this.cropToAnalysis();
      const M = normalizeH(mat3Mul(mat3Inv(A)!, mat3Mul(G, A)));
      // 画面の四隅での動きが 0.05px 未満なら動かさない（固定カメラ）
      const W = target.img.width;
      const Hh = target.img.height;
      let mv = 0;
      for (const [x, y] of [[0, 0], [W - 1, 0], [0, Hh - 1], [W - 1, Hh - 1]]) {
        const q = applyH(M, { x, y });
        mv = Math.max(mv, Math.hypot(q.x - x, q.y - y));
      }
      return mv < 0.05 ? null : M;
    }
    // 手ブレの補正（平行移動）：target の px → src の px
    const d = { x: target.shift.x - src.shift.x, y: target.shift.y - src.shift.y };
    if (Math.abs(d.x) < 0.05 && Math.abs(d.y) < 0.05) return null;
    return [1, 0, -d.x, 0, 1, -d.y, 0, 0, 1];
  }

  /** ring[k] のコマの候補を出して outQ に入れる（そのあとに重複コマも） */
  private emitAt(k: number): void {
    const target = this.ring[k];
    if (!target || target.emitted) return;
    const seg = target.seg ?? 0;
    const same = (r: RingItem | undefined) => (r && (r.seg ?? 0) === seg ? r : undefined);
    // 場面の切り替えをまたぐ前後のコマは使わない（反対側のコマで代える）
    let a = same(this.ring[k - 1]);
    let c = same(this.ring[k + 1]);
    const a2 = a ? same(this.ring[k - 2]) : undefined;
    const c2 = c ? same(this.ring[k + 2]) : undefined;
    if (!a) a = c ?? target;
    if (!c) c = a;
    this.outQ.push(this.emit(a, target, c, a2 ?? null, c2 ?? null));
    target.emitted = true;
    if (target.dups) this.outQ.push(...target.dups);
  }

  private emit(a: RingItem, target: RingItem, c: RingItem, a2: RingItem | null, c2: RingItem | null): RallyFrame {
    const s = this.map.s;
    const following = !!target.H && !!this.court;
    // 候補の座標は基準のコマ（ずれを戻した）の座標で返す。追跡しているときは、今のコマの座標で検出してから G で写す
    const map = following ? this.map : { ox: this.map.ox - target.shift.x * s, oy: this.map.oy - target.shift.y * s, s };
    const t0 = Date.now();
    const useYel = this.config.ball.yellowGain > 0;
    const yelOf = (r: RingItem) => (useYel ? (r.yel ??= yellownessOf(r.img)) : undefined);
    const src = (r: RingItem): BallSource => ({ img: r.img, lum: r.lum, M: this.alignM(r, target), yel: yelOf(r) });
    const sa = src(a);
    const sc = src(c);
    const sa2 = a2 ? src(a2) : null;
    const sc2 = c2 ? src(c2) : null;
    const warped = !!(sa.M || sc.M);
    if (warped) this.follow.warpMs += Date.now() - t0;
    const seg = target.seg ?? 0;
    const old = this.prevEdge && this.prevEdge.seg === seg ? this.prevEdge : null;
    let edge = (old ? old.map : this.edgeMap) ?? undefined;
    const edgeH = old ? old.H : this.edgeH;
    let edgeTolerance: number | undefined;
    const ranges = [this.rangeOld, this.rangeNew].filter((x): x is NonNullable<typeof x> => !!x && x.seg === seg);
    const bgr = ranges.find((x) => x.i < target.i) ?? ranges[0];
    if (following && edgeH && bgr && (warped || homographyDistance(edgeH, target.H!, this.width, this.height) > 1.0)) {
      // カメラが動いた（前後のコマを補間して位置合わせした）：背景の縁は、数コマ前に作った明るさの幅の地図を今のコマへ写して使う。
      // 補間で細い線の山が低くなり差分に残るので、勾配ではなく幅で許し、コートの白線の上はさらに広く許す
      const t1 = Date.now();
      const A = this.cropToAnalysis();
      const Ai = mat3Inv(A)!;
      // 目標のコマの px → 背景の地図のコマの px
      const G = relativeH(bgr.H, target.H!)!;
      const M = normalizeH(mat3Mul(Ai, mat3Mul(G, A)));
      this.dynEdge = warpMap(bgr.map, target.img.width, target.img.height, M, this.dynEdge ?? undefined);
      // 人の上は 0 にする（固定カメラの背景の縁と同じく、動く人の縁で近くの球を消さない。人の中の候補は別に弱める）
      const m = this.map;
      const tw = target.img.width;
      const th = target.img.height;
      for (const b of personBoxes(target.poses ?? this.nearestPoses(), this.width, this.height, this.config.ball.personBoxPad)) {
        const x0 = Math.max(0, Math.floor((b.x0 - m.ox) / m.s));
        const x1 = Math.min(tw - 1, Math.ceil((b.x1 - m.ox) / m.s));
        const y0 = Math.max(0, Math.floor((b.y0 - m.oy) / m.s));
        const y1 = Math.min(th - 1, Math.ceil((b.y1 - m.oy) / m.s));
        for (let y = y0; y <= y1; y++) this.dynEdge.fill(0, y * tw + x0, y * tw + x1 + 1);
      }
      // コートの白線・ネットの白帯の上は幅いっぱいまで許す（補間で細い線の山が低くなるため）
      const Hc = normalizeH(mat3Mul(Ai, target.H!));
      boostOnCourtLines(this.dynEdge, Hc, target.img.width, target.img.height, this.config.ball.warpLineTolerance / this.config.ball.warpTolerance);
      edge = this.dynEdge;
      edgeTolerance = this.config.ball.warpTolerance;
      this.follow.warpMs += Date.now() - t1;
    }
    const persons = target.poses ?? this.nearestPoses();
    const cap = this.config.frames.maxCandidatesPerFrame;
    let balls = detectBalls(
      { cur: { img: target.img, lum: target.lum, yel: yelOf(target) }, prev: sa, next: sc, prev2: sa2, next2: sc2 },
      {
        config: this.config,
        persons,
        toAnalysis: map,
        analysisSize: { width: this.width, height: this.height },
        edgeMap: edge,
        edgeTolerance,
        // 止まっている物を除いてから上限で切るので、多めに出す
        maxCandidates: cap * 3,
      },
    );
    if (following) {
      // 今のコマ → 最初に追えたコマ（＝冒頭のコートの座標）
      const ref = this.segs[seg]?.refH ?? target.H!;
      const G = relativeH(ref, target.H!);
      if (G && homographyDistance(ref, target.H!, this.width, this.height) > 0.02)
        balls = balls.map((b) => {
          const q = applyH(G, b);
          return { ...b, x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 };
        });
    }
    balls = this.suppressStatic(target.i, seg, balls, persons, following ? target : null).slice(0, cap);
    const frame: RallyFrame = { i: target.i, t: r4(target.t), balls };
    if (target.poses) frame.poses = target.poses;
    if (!following && (target.shift.x || target.shift.y)) frame.shift = [r4(target.shift.x * s), r4(target.shift.y * s)];
    if (following) {
      frame.camera = { H: target.H!.map((v) => +v.toPrecision(9)), ok: !!target.ok, agreement: target.agreement ?? 0 };
      if (seg) frame.camera.seg = seg;
    }
    return frame;
  }

  /**
   * 止まっている物（街灯・窓の明かりのちらつき、反射、光る看板）の抑制：基準の座標の小さな升目ごとに、最近の候補の数を
   * 減衰つきで数え（半減期 staticHalfLifeSec）、周り 3×3 の合計が staticHotCount 以上の升目の候補は出さない。
   * 数えるのは人の枠の外の候補だけ（人はよく同じ所に立つ）。消した候補も数え続ける（消えている間に冷めないように）。
   */
  private suppressStatic(i: number, seg: number, balls: BallCandidate[], persons: PersonPose[] | undefined, target: RingItem | null): BallCandidate[] {
    const cfg = this.config.ball;
    if (!(cfg.staticHotCount > 0) || !balls.length) return balls;
    if (seg !== this.hotSeg) {
      this.hot.clear();
      this.hotPending = [];
      this.hotSeg = seg;
    }
    const cell = Math.max(1, cfg.staticCellPx * (this.width / 640));
    const decay = Math.pow(0.5, 1 / Math.max(1, cfg.staticHalfLifeSec * this.fpsGuess(target)));
    const key = (x: number, y: number) => (Math.floor(y / cell) + 4096) * 8192 + (Math.floor(x / cell) + 4096);
    const valueAt = (k: number) => {
      const h = this.hot.get(k);
      return h ? h.v * Math.pow(decay, i - h.i) : 0;
    };
    const heat = (k: number) => {
      let sum = 0;
      for (const d of [0, -8193, -8192, -8191, -1, 1, 8191, 8192, 8193]) sum += valueAt(k + d);
      return sum;
    };
    // staticDelaySec より前のコマの候補だけを数に入れる（球は 0.5 秒もすれば別の所にいる。明かりのちらつきは何秒も同じ所）
    const delay = Math.max(1, Math.round(cfg.staticDelaySec * this.fpsGuess(target)));
    while (this.hotPending.length && this.hotPending[0].i <= i - delay) {
      const p = this.hotPending.shift()!;
      for (const k of p.keys) {
        const h = this.hot.get(k);
        this.hot.set(k, { v: (h ? h.v * Math.pow(decay, p.i - h.i) : 0) + 1, i: p.i });
      }
    }
    const boxes = personBoxes(persons, this.width, this.height, this.config.ball.personBoxPad);
    const inBox = (b: BallCandidate) => boxes.some((q) => b.x >= q.x0 && b.x <= q.x1 && b.y >= q.y0 && b.y <= q.y1);
    const out: BallCandidate[] = [];
    const seen = new Set<number>();
    for (const b of balls) {
      const person = inBox(b);
      const k = key(b.x, b.y);
      if (person || heat(k) < cfg.staticHotCount) out.push(b);
      if (!person) seen.add(k);
    }
    if (seen.size) this.hotPending.push({ i, keys: [...seen] });
    // 古い升目を捨てる（数が増えすぎないように）
    if (this.hot.size > 20000) for (const [k, h] of this.hot) if (h.v * Math.pow(decay, i - h.i) < 0.05) this.hot.delete(k);
    return out;
  }

  /** コマの間隔から fps の目安（ring の時刻から。分からなければ 30） */
  private fpsGuess(_target: RingItem | null): number {
    const r = this.ring;
    if (r.length >= 2) {
      const a = r[r.length - 2];
      const b = r[r.length - 1];
      const dt = (b.t - a.t) / Math.max(1, b.i - a.i);
      if (dt > 1e-4) return 1 / dt;
    }
    return 30;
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
