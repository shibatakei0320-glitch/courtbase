/**
 * 合成ラリーから、WebView の 'rally' 解析と同じ手順（RallyFrameProcessor）で RallyFrames を作る。
 * 動画の1コマ＝コートの背景＋ボール（露光中のぶれ）＋ノイズ＋手ブレ。骨格は 15fps で入れる。
 */
import { makeRallyConfig, type RallyConfig } from '../../config';
import type { Camera } from '../../geometry';
import type { PersonPose, RallyFrames, RgbaImage } from '../../types';
import { RallyFrameProcessor } from '../../web/frameProcessor';
import {
  defaultCamera,
  drawBall,
  frameFromPanorama,
  poseToLandmarks,
  renderCourt,
  renderCourtFine,
  renderPanorama,
  rescaleCamera,
  rng,
  rotateCamera,
  shiftedFrame,
  toRgba,
  type Rally,
  type V3,
} from './synthRally';

export type VideoScenario = {
  videoWidth: number;
  videoHeight: number;
  fps: number;
  night?: boolean;
  noise?: number;
  /** 手ブレの大きさ（動画 px、各コマで ±） */
  shakePx?: number;
  /** ボールが写らないコマの割合（隠れ） */
  dropRate?: number;
  /** 露光時間（秒）。夜間は長い */
  exposure?: number;
  /** コマごとの明るさの揺れ（照明のちらつき、±割合） */
  flicker?: number;
  /** 骨格を入れない */
  noPose?: boolean;
  seed?: number;
  config?: RallyConfig;
  camera?: Camera;
  /** カメラの動き（手持ち）。パン・ズームはゆっくりした往復、ゆれは数 Hz の回転 */
  motion?: CameraMotion;
  /** 編集した動画のカット：atSec 以降は別の位置・画角の（止まった）カメラ。motion・shakePx とは併用しない */
  cut?: { atSec: number; camera: Camera };
};

export type CameraMotion = {
  /** 左右のパン：画面の幅に対する片側の量（0.15 で ±15%） */
  panFrac?: number;
  /** ズーム：焦点距離の片側の量（0.1 で ±10%） */
  zoomFrac?: number;
  /** 手持ちのゆれ（度、片側の目安。yaw・pitch・roll に数 Hz の揺れと毎コマの細かい揺れ） */
  shakeDeg?: number;
  /** パンの往復の周期（秒） */
  periodSec?: number;
};

/** 時刻 t のカメラ（基準のカメラを回し、焦点距離を変える） */
export function movingCamera(base: Camera, m: CameraMotion, t: number, width: number, jitter: () => number): Camera {
  const P = m.periodSec ?? 6;
  const pan = (m.panFrac ?? 0) * Math.sin((2 * Math.PI * t) / P);
  const zoom = 1 + (m.zoomFrac ?? 0) * Math.sin((2 * Math.PI * t) / (P * 0.7) + 0.5) * (t < 0.5 ? t / 0.5 : 1);
  const sh = ((m.shakeDeg ?? 0) * Math.PI) / 180;
  const w = (a: number, b: number, c: number) => Math.sin(2 * Math.PI * a * t + b) * c;
  const yaw = Math.atan((pan * width) / base.f) + sh * (w(1.3, 0.2, 0.6) + w(3.7, 1.1, 0.3)) + sh * 0.1 * (jitter() - 0.5);
  const pitch = sh * (w(1.7, 2.0, 0.5) + w(4.3, 0.4, 0.3)) + sh * 0.1 * (jitter() - 0.5);
  const roll = sh * (w(0.9, 0.7, 0.8) + w(2.9, 2.5, 0.3));
  return rotateCamera(base, yaw, pitch, roll, zoom);
}

function crop(img: RgbaImage, sx: number, sy: number, sw: number, sh: number): RgbaImage {
  const data = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) data.set(img.data.subarray(((sy + y) * img.width + sx) * 4, ((sy + y) * img.width + sx + sw) * 4), y * sw * 4);
  return { width: sw, height: sh, data };
}

/** 平均で縮める（コート検出用の縮小。canvas の drawImage 相当） */
export function downscale(img: RgbaImage, w: number): RgbaImage {
  if (w === img.width) return img;
  const s = img.width / w;
  const h = Math.round(img.height / s);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * s);
      const y0 = Math.floor(y * s);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * s));
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * s));
      const acc = [0, 0, 0];
      let n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * img.width + xx) * 4;
          acc[0] += img.data[p];
          acc[1] += img.data[p + 1];
          acc[2] += img.data[p + 2];
          n++;
        }
      const o = (y * w + x) * 4;
      data[o] = acc[0] / n;
      data[o + 1] = acc[1] / n;
      data[o + 2] = acc[2] / n;
      data[o + 3] = 255;
    }
  return { width: w, height: h, data };
}

export function makeRallyFrames(
  rally: Rally,
  sc: VideoScenario,
): { frames: RallyFrames; camera: Camera; config: RallyConfig; msPerFrame: number; follow: RallyFrameProcessor['follow']; cameras: Camera[] } {
  const config = sc.config ?? makeRallyConfig();
  const W = sc.videoWidth;
  const H = sc.videoHeight;
  const cam = sc.camera ?? defaultCamera(W, H);
  const night = !!sc.night;
  const rand = rng(sc.seed ?? 11);
  const shake = sc.shakePx ?? 0;
  const motion = sc.motion;
  const bg = shake || motion ? null : renderCourt(cam, W, H, night);
  const fine = shake && !motion ? renderCourtFine(cam, W, H, night) : null;
  const cutBg = sc.cut ? renderCourt(sc.cut.camera, W, H, night) : null;
  // 動くカメラ：画角の広い 2 倍の細かさのパノラマ（回転・ズームの範囲を覆う）
  let pano: ReturnType<typeof renderPanorama> | null = null;
  if (motion) {
    const k = 2;
    const zoomOut = 1 / (1 - (motion.zoomFrac ?? 0));
    const shakePx = Math.tan((((motion.shakeDeg ?? 0) * 1.6) * Math.PI) / 180) * cam.f;
    const PW = Math.ceil(k * (W * zoomOut + 2 * (motion.panFrac ?? 0) * W * zoomOut + 2 * shakePx * zoomOut + 2 * H * Math.sin((((motion.shakeDeg ?? 0) * 1.1) * Math.PI) / 180) + 40));
    const PH = Math.ceil(k * (H * zoomOut + 2 * shakePx * zoomOut + W * Math.sin((((motion.shakeDeg ?? 0) * 1.1) * Math.PI) / 180) + 40));
    pano = renderPanorama({ ...cam, f: cam.f * k, cx: (PW - 1) / 2, cy: (PH - 1) / 2 }, PW, PH, night);
  }
  const jitter = rng((sc.seed ?? 11) + 1000);
  const camAt = (k: number) => (motion ? movingCamera(cam, motion, k / sc.fps, W, jitter) : cam);
  const proc = new RallyFrameProcessor({ config, videoWidth: W, videoHeight: H });
  const exposure = sc.exposure ?? (night ? 1 / 60 : 1 / 250);
  const nFrames = Math.floor(rally.duration * sc.fps);
  const frameAt = (k: number, withBall: boolean): { img: RgbaImage; dx: number; dy: number; cam: Camera } => {
    if (sc.cut && cutBg && k / sc.fps >= sc.cut.atSec) {
      const c2 = sc.cut.camera;
      const gain = sc.flicker ? 1 + (rand() - 0.5) * 2 * sc.flicker : 1;
      const img = toRgba(cutBg, W, H, { noise: sc.noise ?? 3, gain, rand });
      if (withBall) {
        const t = k / sc.fps;
        const pos: V3[] = [];
        for (let s = 0; s < 5; s++) {
          const p = rally.ballAt(t + (exposure * s) / 4);
          if (p) pos.push(p);
        }
        if (pos.length) drawBall(img, c2, pos, night);
      }
      return { img, dx: 0, dy: 0, cam: c2 };
    }
    if (pano) {
      const ck = camAt(k);
      const gain = sc.flicker ? 1 + (rand() - 0.5) * 2 * sc.flicker : 1;
      const img = frameFromPanorama(pano, ck, W, H, sc.noise ?? 3, gain, rand);
      if (withBall) {
        const t = k / sc.fps;
        const pos: V3[] = [];
        for (let s = 0; s < 5; s++) {
          const p = rally.ballAt(t + (exposure * s) / 4);
          if (p) pos.push(p);
        }
        if (pos.length) drawBall(img, ck, pos, night);
      }
      return { img, dx: 0, dy: 0, cam: ck };
    }
    // 手ブレは 1/4 px 刻み（細かく描いた背景をずらす）
    const dx = shake ? Math.round((rand() - 0.5) * 2 * shake * 4) / 4 : 0;
    const dy = shake ? Math.round((rand() - 0.5) * 2 * shake * 4) / 4 : 0;
    const gain = sc.flicker ? 1 + (rand() - 0.5) * 2 * sc.flicker : 1;
    const img = fine ? shiftedFrame(fine, dx, dy, sc.noise ?? 3, gain, rand) : toRgba(bg!, W, H, { noise: sc.noise ?? 3, gain, rand });
    if (withBall) {
      const t = k / sc.fps;
      const pos: V3[] = [];
      for (let s = 0; s < 5; s++) {
        const p = rally.ballAt(t + (exposure * s) / 4);
        if (p) pos.push(p);
      }
      if (pos.length) drawBall(img, { ...cam, cx: cam.cx + dx, cy: cam.cy + dy }, pos, night);
    }
    return { img, dx, dy, cam: { ...cam, cx: cam.cx + dx, cy: cam.cy + dy } };
  };
  // 1) コート検出（冒頭の数コマ）
  // WebView と同じく、冒頭のコマをコート検出とボール検出の両方に使う
  const cs = proc.courtSize();
  const early = new Map<number, { img: RgbaImage; dx: number; dy: number; cam: Camera }>();
  for (let k = 0; k < config.frames.courtFramesAtStart; k++) {
    const fr = frameAt(k, true);
    early.set(k, fr);
    proc.addCourtFrame(k / sc.fps, downscale(fr.img, cs.width));
  }
  proc.finishCourt();
  // 2) 毎コマ
  const c = proc.crop;
  const out: RallyFrames['frames'] = [];
  const cameras: Camera[] = [];
  const poseEvery = Math.max(1, Math.round(sc.fps / config.frames.poseFps));
  const recheckEvery = Math.round(config.frames.courtRecheckSec * sc.fps);
  const t0 = Date.now();
  for (let k = 0; k < nFrames; k++) {
    const t = k / sc.fps;
    const drop = sc.dropRate ? rand() < sc.dropRate : false;
    const { img, cam: ck } = early.get(k) ?? frameAt(k, !drop);
    cameras.push(rescaleCamera(ck, proc.width / W));
    let poses: PersonPose[] | undefined;
    if (!sc.noPose && k % poseEvery === 0) {
      poses = rally.peopleAt(t).map((p) => poseToLandmarks(ck, p.joints, W, H));
    }
    if (recheckEvery > 0 && k > 0 && k % recheckEvery === 0) proc.checkCourt(t, downscale(img, cs.width));
    let input = crop(img, c.sx, c.sy, c.sw, c.sh);
    if (c.dw !== c.sw) input = downscale(input, c.dw);
    const f = proc.pushFrame(k, t, input, poses);
    if (f) out.push(f);
  }
  const last = proc.flush();
  if (last) out.push(last);
  const msPerFrame = (Date.now() - t0) / Math.max(1, nFrames);
  return {
    frames: {
      fps: sc.fps,
      width: proc.width,
      height: proc.height,
      videoWidth: W,
      videoHeight: H,
      duration: nFrames / sc.fps,
      startTime: 0,
      frames: out,
      courts: proc.courts,
      courtChecks: proc.courtChecks,
      ...(proc.followReference() ? { followRef: proc.followReference()! } : {}),
    },
    camera: rescaleCamera(cam, proc.width / W),
    config,
    msPerFrame,
    follow: proc.follow,
    cameras,
  };
}
