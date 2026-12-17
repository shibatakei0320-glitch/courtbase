/**
 * 端末内に保存する解析（結果 JSON と骨格）。動画は端末内のアプリ領域にコピーしたものだけを指す（外には送らない）。
 */
import type { AnalysisResult, Conditions, Hand, PoseTrack, Stroke } from '../analysis/types';

/** 誰のスイングか */
export type Subject =
  | { kind: 'self'; memberId?: string; name?: string }
  | { kind: 'child'; memberId: string; name: string }
  /** コーチの端末：会員を選んだ解析（30日で自動削除） */
  | { kind: 'member'; memberId: string; name: string; junior?: boolean }
  /** コーチの端末：会員を選ばない（その場で見るだけ） */
  | { kind: 'none' };

/** ラリー分析の1球から作ったスイング解析のつながり（rally-spec §5） */
export type FromRally = { rallyId: string; shotSeq: number; playerShotNo: number; recordedAt: string; stroke: Stroke | null; hand: Hand };

export type LocalShare = { id: string; at: string; toName?: string; revoked?: boolean };

/** 一覧に出す要約（index.json） */
export type AnalysisMeta = {
  id: string;
  createdAt: string;
  recordedAt: string;
  subject: Subject;
  /** 'coach' の端末で作ったもの（会員の解析は30日で消す） */
  device: 'member' | 'coach' | 'guest';
  conditions: Conditions;
  /** reference：確かめ待ちのルールの注意・要確認（ゲート3 D1、画面では「参考」）。古い一覧には無い */
  counts: { alert: number; caution: number; ok: number; unknown: number; reference?: number };
  confidenceLevel: 'high' | 'medium' | 'low' | 'none';
  shares: LocalShare[];
  hasReply?: boolean;
  /** 本体（record-<id>.json）のおおよその大きさ */
  bytes?: number;
};

export type AnalysisRecord = AnalysisMeta & {
  /** 切り出しの範囲（元動画の秒） */
  trim: { start: number; end: number };
  /** アプリ領域にコピーした動画（file://）。消えていることがある */
  videoUri?: string | null;
  /** 打球を自動推定したときのコマ（元に戻すため） */
  autoImpactFrame: number;
  result: AnalysisResult;
  /** 端末に保存した骨格（座標を丸めたもの） */
  track: PoseTrack;
  /** ラリー分析の1球から作ったとき */
  fromRally?: FromRally;
};

/** 送信待ちの共有（通信できなかったとき） */
export type OutboxItem = { id: string; recordId: string; createdAt: string; body: unknown; kind?: 'swing' | 'rally' };

export const COACH_RETENTION_DAYS = 30;
