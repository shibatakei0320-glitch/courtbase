/**
 * 姿勢推定エンジン（WebView 内の MediaPipe Pose Landmarker）を React Native から使うための部品。
 *
 *   const ref = useRef<PoseEstimatorHandle>(null);
 *   <PoseEstimator ref={ref} onStatus={...} onProgress={...} />
 *   const { track } = await ref.current!.estimate(videoUri, { sampleFps: 60 });
 *   // ラリー分析：WebView でボール候補・骨格・コートを取り、RN 側の analyzeRally で計算する
 *   const frames = await ref.current!.estimateRally(videoUri, { fps: 30 });
 *   const result = analyzeRally(frames);   // src/rally
 *
 * WebView は画面には見せない（1px・透明）。動画はアプリ領域にコピーしてから WebView に渡し、終わったら消す。
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import type { PoseTrack } from '../analysis/types';
import type { RallyFrames } from '../rally/types';
import { isLocalPoseUrl } from './network';
import { clearStagedVideos, preparePoseRuntime, stageVideo, type PoseRuntime } from './poseAssets';
import {
  parseFromWeb,
  toInjectedScript,
  type FromWebMessage,
  type PoseInitConfig,
  type PoseRunStats,
  type RallyAnalyzeRequest,
  type ToWebMessage,
} from './protocol';

export type PoseEstimatorStatus = 'preparing' | 'loading_model' | 'ready' | 'busy' | 'error';

export type EstimateOptions = {
  sampleFps?: number;
  startTime?: number;
  endTime?: number;
  maxFrames?: number;
};

export type EstimateResult = { track: PoseTrack; stats: PoseRunStats };

export type EstimateRallyOptions = Omit<RallyAnalyzeRequest, 'requestId' | 'videoUrl'>;

export type RallyProgress = Extract<FromWebMessage, { type: 'rally_progress' }>;

export type PoseEstimatorHandle = {
  estimate(videoUri: string, opts?: EstimateOptions): Promise<EstimateResult>;
  /** ラリー分析の前半（WebView 側）。返り値を src/rally の analyzeRally に渡す */
  estimateRally(videoUri: string, opts?: EstimateRallyOptions): Promise<RallyFrames>;
  cancel(): void;
  status: PoseEstimatorStatus;
};

type Props = {
  ref?: Ref<PoseEstimatorHandle>;
  config?: PoseInitConfig;
  onStatus?: (status: PoseEstimatorStatus, detail?: string) => void;
  onProgress?: (done: number, total: number) => void;
  /** ラリー分析の進み具合（コート検出の結果も最初に1回来る） */
  onRallyProgress?: (p: RallyProgress) => void;
  /** 開発用: WebView 内のログ */
  onLog?: (message: string) => void;
};

// react-native-webview 14 の型は既定の型引数が undefined のため props が never になる。object を明示する。
const TypedWebView = WebView<object>;
type WebViewInstance = InstanceType<typeof TypedWebView>;

type Pending = { resolve: (r: EstimateResult) => void; reject: (e: Error) => void };
type RallyPending = { resolve: (r: RallyFrames) => void; reject: (e: Error) => void };

export function PoseEstimator({ ref, config, onStatus, onProgress, onRallyProgress, onLog }: Props) {
  const webRef = useRef<WebViewInstance>(null);
  const [runtime, setRuntime] = useState<PoseRuntime | null>(null);
  const [status, setStatusState] = useState<PoseEstimatorStatus>('preparing');
  const pending = useRef(new Map<string, Pending>());
  const rallyPending = useRef(new Map<string, RallyPending>());
  const readyWaiters = useRef<{ resolve: () => void; reject: (e: Error) => void }[]>([]);
  const statusRef = useRef(status);

  const setStatus = useCallback(
    (s: PoseEstimatorStatus, detail?: string) => {
      statusRef.current = s;
      setStatusState(s);
      onStatus?.(s, detail);
    },
    [onStatus],
  );

  const fail = useCallback(
    (message: string) => {
      setStatus('error', message);
      for (const w of readyWaiters.current) w.reject(new Error(message));
      readyWaiters.current = [];
    },
    [setStatus],
  );

  useEffect(() => {
    let alive = true;
    preparePoseRuntime()
      .then((rt) => {
        if (!alive) return;
        setRuntime(rt);
        setStatus('loading_model');
      })
      .catch((e: unknown) => alive && fail(`assets: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [fail, setStatus]);

  const send = useCallback((msg: ToWebMessage) => {
    webRef.current?.injectJavaScript(toInjectedScript(msg));
  }, []);

  const waitReady = useCallback(() => {
    if (statusRef.current === 'ready' || statusRef.current === 'busy') return Promise.resolve();
    if (statusRef.current === 'error') return Promise.reject(new Error('pose estimator is in error state'));
    return new Promise<void>((resolve, reject) => readyWaiters.current.push({ resolve, reject }));
  }, []);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      const msg: FromWebMessage | null = parseFromWeb(e.nativeEvent.data);
      if (!msg) return;
      switch (msg.type) {
        case 'ready':
          send({ type: 'init', config });
          break;
        case 'init_done':
          setStatus('ready', `${msg.delegate} ${msg.initMs}ms`);
          for (const w of readyWaiters.current) w.resolve();
          readyWaiters.current = [];
          break;
        case 'progress':
          onProgress?.(msg.done, msg.total);
          break;
        case 'result': {
          const p = pending.current.get(msg.requestId);
          pending.current.delete(msg.requestId);
          setStatus('ready');
          p?.resolve({ track: msg.track, stats: msg.stats });
          break;
        }
        case 'rally_progress':
          onRallyProgress?.(msg);
          break;
        case 'rally_result': {
          const p = rallyPending.current.get(msg.requestId);
          rallyPending.current.delete(msg.requestId);
          setStatus('ready');
          p?.resolve(msg.frames);
          break;
        }
        case 'error': {
          if (msg.stage === 'init') {
            fail(msg.message);
          } else if (msg.requestId) {
            const p = pending.current.get(msg.requestId) ?? rallyPending.current.get(msg.requestId);
            pending.current.delete(msg.requestId);
            rallyPending.current.delete(msg.requestId);
            setStatus('ready');
            p?.reject(new Error(msg.message));
          } else {
            onLog?.(`error: ${msg.message}`);
          }
          break;
        }
        case 'log':
          onLog?.(msg.message);
          break;
      }
    },
    [config, fail, onLog, onProgress, onRallyProgress, send, setStatus],
  );

  const estimate = useCallback(
    async (videoUri: string, opts: EstimateOptions = {}): Promise<EstimateResult> => {
      await waitReady();
      if (statusRef.current === 'busy') throw new Error('busy');
      const videoUrl = await stageVideo(videoUri);
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setStatus('busy');
      try {
        return await new Promise<EstimateResult>((resolve, reject) => {
          pending.current.set(requestId, { resolve, reject });
          send({ type: 'analyze', requestId, videoUrl, ...opts });
        });
      } finally {
        clearStagedVideos();
      }
    },
    [send, setStatus, waitReady],
  );

  const estimateRally = useCallback(
    async (videoUri: string, opts: EstimateRallyOptions = {}): Promise<RallyFrames> => {
      await waitReady();
      if (statusRef.current === 'busy') throw new Error('busy');
      const videoUrl = await stageVideo(videoUri);
      const requestId = `rally-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setStatus('busy');
      try {
        return await new Promise<RallyFrames>((resolve, reject) => {
          rallyPending.current.set(requestId, { resolve, reject });
          send({ type: 'rally', requestId, videoUrl, ...opts });
        });
      } finally {
        clearStagedVideos();
      }
    },
    [send, setStatus, waitReady],
  );

  const cancel = useCallback(() => send({ type: 'cancel' }), [send]);

  useImperativeHandle(ref, () => ({ estimate, estimateRally, cancel, status }), [estimate, estimateRally, cancel, status]);

  if (!runtime) return null;
  return (
    <View style={styles.hidden} pointerEvents="none">
      <TypedWebView
        ref={webRef}
        source={{ uri: runtime.htmlUri }}
        // 外への通信・移動はすべて止める（ゲート3 D6）。通信はページ側の CSP と net-guard.js で止め、
        // 移動はここで止める。react-native-webview は originWhitelist に合わない URL を Linking.openURL で
        // ブラウザ等へ渡してしまうので、whitelist は '*' のままにし、判定は onShouldStartLoadWithRequest で行う
        // （false を返すと、どこにも渡さずに止まる）。
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(req) => isLocalPoseUrl(req.url)}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mixedContentMode="never"
        javaScriptEnabled
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        allowingReadAccessToURL={runtime.dirUri}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        webviewDebuggingEnabled={__DEV__}
        onMessage={onMessage}
        onError={(e) => fail(`webview: ${e.nativeEvent.description}`)}
        onContentProcessDidTerminate={() => {
          // iOS でメモリ不足などで WebView が落ちたとき: 途中の解析は失敗にして読み込み直す
          for (const p of pending.current.values()) p.reject(new Error('webview terminated'));
          for (const p of rallyPending.current.values()) p.reject(new Error('webview terminated'));
          pending.current.clear();
          rallyPending.current.clear();
          setStatus('loading_model');
          webRef.current?.reload();
        }}
        onRenderProcessGone={() => fail('webview render process gone')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: 0, top: 0 },
});
