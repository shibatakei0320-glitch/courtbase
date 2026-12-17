/**
 * WebView（assets/pose/pose.html ← src/pose/web/pose-runner.js）とのメッセージの形。
 * pose-runner.js 側の送受信と一致させること。
 */
import type { PoseTrack } from '../analysis/types';
import type { RallyConfigInput } from '../rally/config';
import type { RallyFrames } from '../rally/types';
import type { CropRect } from '../rally/web/frameProcessor';

export type PoseInitConfig = {
  wasmLoaderUrl?: string;
  wasmBinaryUrl?: string;
  modelUrl?: string;
  delegate?: 'GPU' | 'CPU';
  minPoseDetectionConfidence?: number;
  minPosePresenceConfidence?: number;
  minTrackingConfidence?: number;
};

export type PoseAnalyzeRequest = {
  requestId: string;
  videoUrl: string;
  /** 推定の間隔（既定 30） */
  sampleFps?: number;
  startTime?: number;
  endTime?: number;
  maxFrames?: number;
  progressEvery?: number;
};

/** ラリー分析（'rally'）の依頼。WebView はボール候補・骨格・コート検出だけ返し、計算は RN 側の analyzeRally で行う */
export type RallyAnalyzeRequest = {
  requestId: string;
  videoUrl: string;
  /** シークの間隔（既定 30。60fps の動画なら 60） */
  fps?: number;
  startTime?: number;
  endTime?: number;
  /** 上限（既定 5400） */
  maxFrames?: number;
  /** 骨格を取るか（既定 true） */
  pose?: boolean;
  /** RallyConfig の上書き（セクション単位） */
  config?: RallyConfigInput;
  progressEvery?: number;
};

/** RN → WebView */
export type ToWebMessage =
  | { type: 'init'; config?: PoseInitConfig }
  | ({ type: 'analyze' } & PoseAnalyzeRequest)
  | ({ type: 'rally' } & RallyAnalyzeRequest)
  | { type: 'cancel' };

export type PoseRunStats = {
  detectedFrames: number;
  totalFrames: number;
  elapsedMs: number;
  delegate: 'GPU' | 'CPU';
  duration: number;
  startTime: number;
};

/** WebView → RN */
export type FromWebMessage =
  | { type: 'ready'; tasksVision: string | null }
  | {
      type: 'init_done';
      delegate: 'GPU' | 'CPU';
      tasksVision: string | null;
      modelBytes: number;
      loadMs: number;
      initMs: number;
    }
  | {
      type: 'progress';
      requestId: string;
      done: number;
      total: number;
      detected?: number;
      width?: number;
      height?: number;
      duration?: number;
    }
  | { type: 'result'; requestId: string; track: PoseTrack; stats: PoseRunStats }
  | {
      type: 'rally_progress';
      requestId: string;
      stage: 'court' | 'frames';
      done: number;
      total: number;
      width?: number;
      height?: number;
      duration?: number;
      /** stage 'frames' の最初の1回だけ。コートが見つからなければ null（手動の4隅で続けられる） */
      court?: { confidence: number; crop: CropRect; farCrop: CropRect | null } | null;
      ballFrames?: number;
    }
  | { type: 'rally_result'; requestId: string; frames: RallyFrames }
  | { type: 'error'; stage: 'init' | 'analyze' | 'rally' | 'page'; requestId?: string; message: string }
  | { type: 'log'; message: string };

export function parseFromWeb(data: string): FromWebMessage | null {
  try {
    const msg = JSON.parse(data) as FromWebMessage;
    return msg && typeof msg === 'object' && typeof msg.type === 'string' ? msg : null;
  } catch {
    return null;
  }
}

/** injectJavaScript に渡す文字列（JSON を文字列リテラルとして埋め込むので任意の内容を安全に渡せる） */
export function toInjectedScript(msg: ToWebMessage): string {
  return `window.SwingLabPose && window.SwingLabPose.handleMessage(${JSON.stringify(JSON.stringify(msg))}); true;`;
}
