/**
 * expo-video のプレーヤーの操作。プレーヤーはフックの戻り値なので、画面のコードで直接プロパティを書き換えると
 * React Compiler の規則（react-hooks/immutability）に触れる。ここに集めて呼ぶ。
 */
import type { VideoPlayer } from 'expo-video';

export function seekTo(player: VideoPlayer, sec: number): void {
  try {
    player.currentTime = Math.max(0, sec);
  } catch {
    // 読み込み前
  }
}

export function setRate(player: VideoPlayer, rate: number): void {
  try {
    player.playbackRate = rate;
  } catch {
    // 読み込み前
  }
}

export function setupPlayer(player: VideoPlayer, timeUpdateSec?: number): void {
  player.muted = true;
  player.loop = false;
  if (timeUpdateSec) player.timeUpdateEventInterval = timeUpdateSec;
}
