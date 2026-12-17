/**
 * WebView 用バンドルの入口（scripts/build-pose-assets.mjs が rolldown で IIFE にして pose.html に埋め込む）。
 * pose-runner.js の 'rally' モードが window.SwingLabRally を通して使う。
 */
import { DEFAULT_RALLY_CONFIG, makeRallyConfig, RALLY_ENGINE_VERSION } from '../config';
import { compactPoses, mergeFarPoses, RallyFrameProcessor } from './frameProcessor';

const SwingLabRally = {
  version: RALLY_ENGINE_VERSION,
  RallyFrameProcessor,
  compactPoses,
  mergeFarPoses,
  makeRallyConfig,
  DEFAULT_RALLY_CONFIG,
};

(globalThis as unknown as { SwingLabRally?: typeof SwingLabRally }).SwingLabRally = SwingLabRally;
