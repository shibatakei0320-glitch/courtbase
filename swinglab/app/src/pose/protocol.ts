/**
 * WebView（assets/pose/pose.html ← src/pose/web/pose-runner.js）とのメッセージの形。
 * pose-runner.js 側の送受信と一致させること。
 */
import type { PoseTrack } from '../analysis/types';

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

/** RN → WebView */
export type ToWebMessage =
  | { type: 'init'; config?: PoseInitConfig }
  | ({ type: 'analyze' } & PoseAnalyzeRequest)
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
  | { type: 'error'; stage: 'init' | 'analyze' | 'page'; requestId?: string; message: string }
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
