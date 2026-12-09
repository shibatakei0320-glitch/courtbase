/**
 * 解析エンジンの型。PoseTrack / 撮影条件 / rules.json の形は swinglab/docs/contracts.md に合わせる。
 */

// ---- 1. 骨格データ（contracts.md 1章） ----
export type Landmark = { x: number; y: number; z: number; visibility: number };
export type WorldLandmark = { x: number; y: number; z: number };
export type PoseFrame = {
  /** 秒 */
  t: number;
  /** MediaPipe 33点（画像正規化座標）。人物が見つからなかったコマは空配列。 */
  landmarks: Landmark[];
  /** MediaPipe ワールド座標（m、腰中心、y は下向き） */
  world?: WorldLandmark[];
};
export type PoseTrack = { fps: number; width: number; height: number; frames: PoseFrame[] };

// ---- 2. 撮影条件 ----
export type Stroke = 'serve' | 'forehand' | 'backhand_one' | 'backhand_two';
export type Hand = 'right' | 'left';
export type View = 'side' | 'back' | 'front';
export type Conditions = { stroke: Stroke; hand: Hand; view: View };

// ---- 3. 指標 ----
export const CATALOG_METRIC_IDS = [
  'front_knee_flexion_max',
  'knee_extension_range',
  'trunk_lateral_tilt_max',
  'trunk_extension_max',
  'shoulder_abduction_at_impact',
  'elbow_below_shoulder_at_trophy',
  'elbow_flexion_at_impact',
  'wrist_lead_at_impact',
  'hip_shoulder_separation_max',
  'sequence_order_score',
  'sequence_gap_ms',
  'speed_gain_ratio',
  'arm_dominance_index',
  'pose_confidence',
] as const;
export type CatalogMetricId = (typeof CATALOG_METRIC_IDS)[number];

/** rules.json で研究部が "proposed" として足した指標のうち、エンジンが計算できるもの */
export const PROPOSED_METRIC_IDS = [
  'wrist_flexion_at_impact',
  'trunk_peak_to_impact_ms',
  'trunk_extension_world_max',
  'trunk_lateral_tilt_world_max',
] as const;
export type ProposedMetricId = (typeof PROPOSED_METRIC_IDS)[number];

export type MetricId = CatalogMetricId | ProposedMetricId;
export type MetricUnit = 'deg' | 'ratio' | 'score' | 'ms';

/** 測れなかった理由（文言化はライティング部。ここではコードだけ） */
export type UnknownReason =
  | 'view_not_supported' // この撮影方向では測れない
  | 'no_world_landmarks' // 3D（ワールド座標）がない
  | 'missing_landmarks' // 必要な関節が欠けている
  | 'phase_not_found' // 打球・トロフィー等の場面が決められない
  | 'low_fps' // コマ数が足りない
  | 'not_implemented'; // エンジンが計算方法を持っていない

export type MetricSource = '2d' | 'world';

export type MetricValue = {
  id: MetricId | string;
  unit: MetricUnit;
  /** 測れたとき number（配列の指標は number[]）、測れないとき null */
  value: number | number[] | null;
  status: 'measured' | 'unknown';
  reason?: UnknownReason;
  /** 2D 画像角度か、ワールド座標（3D推定）か */
  source?: MetricSource;
  /** 値を読んだコマ（注目フレーム） */
  frame?: number;
  t?: number;
  /** 0〜1。関節の可視度・欠損・撮影方向・fps から求めた、この値の信頼度 */
  confidence: number;
  /** 補助情報（グラフ表示や検証用） */
  details?: Record<string, number | number[] | string | null>;
};

// ---- 4. 場面 ----
export type PhaseId = 'ready' | 'loading' | 'acceleration' | 'impact' | 'follow_through';
export type PhaseRange = { id: PhaseId; startFrame: number; endFrame: number; startT: number; endT: number };
export type Phases = {
  ranges: PhaseRange[];
  /** 打球（手首速度が最大の付近、またはユーザー指定） */
  impactFrame: number;
  /** サーブ: トロフィー / ストローク: バックスイングの終わり */
  loadingEndFrame: number;
  loadingStartFrame: number;
  impactSource: 'auto' | 'manual';
  /** 打球推定に使った手首速度（m/s か 体幹長/s） */
  wristSpeed: number[];
  wristSpeedUnit: 'm/s' | 'trunk/s';
};

// ---- 5. rules.json ----
export type Level = 'ok' | 'caution' | 'alert' | 'unknown';
export type RuleCategory = 'injury' | 'efficiency';
export type BodyRegion = 'shoulder' | 'elbow' | 'wrist' | 'lower_back' | 'knee' | 'hip' | 'whole_chain';

export type RuleMetricDef = {
  id: string;
  status: 'catalog' | 'proposed';
  computation?: string;
  unit?: string;
  [key: string]: unknown;
};

export type Rule = {
  id: string;
  strokes: Stroke[];
  views: View[];
  category: RuleCategory;
  bodyRegion: BodyRegion;
  metric: string;
  direction: 'below' | 'above';
  caution: number;
  alert: number;
  minConfidence: number;
  evidence: string[];
  literatureFinding: string;
  appThresholdRationale: string;
  coachingCue: string;
  /**
   * （任意・エンジン側の拡張）配列の指標をどう1つの値にするか。
   * 省略時は「悪い側」: below → 最小値、above → 最大値。
   */
  aggregate?: 'min' | 'max' | 'mean';
  /** （任意・エンジン側の拡張）配列の指標の何番目を使うか（0始まり）。aggregate より優先。 */
  index?: number;
  /**
   * 研究部が判定を止めているルール（rules.json 1.1.0〜）。あるときは撮影方向に関係なく
   * reason: 'not_implemented'（判定停止中）にする。plannedMetric などは再開時の予定。
   */
  suspended?: { reason: string; plannedMetric?: string; plannedViews?: View[]; plannedMinConfidence?: number };
  /**
   * （任意）実機での確かめが終わるまで「問題なし」を出さないルール（ゲート3 D1）。
   * true（またはオブジェクト）なら、目安内は unknown（pendingVerification）、目安超えは判定を出すが画面では「参考」。
   * 省略時はエンジンの既定（OK_WITHHELD_RULE_IDS）に従う。false を明示すると解除。
   */
  okSuppressed?: boolean | { reason?: string; [key: string]: unknown };
  [key: string]: unknown;
};

export type Reference = {
  id: string;
  authors: string;
  year: number;
  title: string;
  journal: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  verified: boolean;
  [key: string]: unknown;
};

export type RulesFile = {
  version: string;
  note?: string;
  metrics: RuleMetricDef[];
  rules: Rule[];
  references: Reference[];
};

// ---- 結果 ----
export type RuleJudgement = {
  ruleId: string;
  category: RuleCategory;
  bodyRegion: BodyRegion;
  metric: string;
  level: Level;
  /** 判定に使った値（配列の指標は集約後） */
  value: number | null;
  unit?: MetricUnit;
  direction: 'below' | 'above';
  caution: number;
  alert: number;
  confidence: number;
  minConfidence: number;
  /** level が unknown のときの理由（pendingVerification で unknown にしたときは付けない） */
  reason?: UnknownReason | 'low_confidence' | 'global_low_confidence';
  /**
   * 実機での確かめ待ちのルール（ゲート3 D1、Rule.okSuppressed）。true のとき:
   * 目安内でも level は 'ok' にせず 'unknown'（確認中）、目安超えの caution / alert は画面で「参考」にする。
   * エンジン 0.2.0 以降は必ず入る。古い結果（無い）は画面側で ruleId から判断する。
   */
  pendingVerification?: boolean;
  frame?: number;
  t?: number;
  evidence: string[];
  literatureFinding: string;
  appThresholdRationale: string;
  coachingCue: string;
};

export type ChainSegmentId = 'pelvis' | 'trunk' | 'upper_arm' | 'forearm' | 'hand';
export type ChainSegment = {
  id: ChainSegmentId;
  /** ピークの時刻（秒、トラック先頭から）。測れないとき null */
  peakT: number | null;
  peakFrame: number | null;
  /** ピーク角速度（deg/s） */
  peakSpeed: number | null;
};
export type ChainResult = {
  status: 'measured' | 'unknown';
  reason?: UnknownReason;
  /** 近位→遠位の順（pelvis, trunk, upper_arm, forearm, hand） */
  segments: ChainSegment[];
  orderScore: number | null;
  gapsMs: number[] | null;
  gainRatios: number[] | null;
  armDominance: number | null;
  /** 角速度の時系列（deg/s、各コマ）。グラフ用 */
  series: Record<ChainSegmentId, number[]> | null;
  /** ピーク探索に使った区間 */
  window: { startFrame: number; endFrame: number } | null;
};

export type KeyFrameKind =
  | 'loading_end' // サーブはトロフィー、ストロークはバックスイングの終わり
  | 'impact'
  | 'metric'; // ある指標の値を読んだコマ

export type KeyFrame = {
  frame: number;
  t: number;
  kinds: KeyFrameKind[];
  /** このコマで値を読んだ指標 */
  metrics: string[];
  /** このコマで caution / alert になったルール */
  ruleIds: string[];
  level: Level;
};

export type ConfidenceNote =
  | 'low_fps' // 60fps 未満
  | 'many_missing_frames' // 人物が見つからないコマが多い
  | 'low_visibility' // 主要関節の可視度が低い
  | 'no_world_landmarks'
  | 'short_track'
  | 'impact_manual';

export type AnalysisConfidence = {
  /** = pose_confidence */
  score: number;
  level: 'high' | 'medium' | 'low';
  meanVisibility: number;
  missingRate: number;
  fps: number;
  notes: ConfidenceNote[];
  /** true のとき全体の信頼度が足りず、判定を出していない（全ルール unknown） */
  suppressed: boolean;
};

export type AnalysisResult = {
  engineVersion: string;
  rulesVersion: string;
  conditions: Conditions;
  overall: {
    /** 怪我リスクと効率をあわせた一番重い判定 */
    level: Level;
    injuryLevel: Level;
    efficiencyLevel: Level;
    counts: Record<Level, number>;
  };
  /** 並び順: alert → caution → ok → unknown */
  injuryRisks: RuleJudgement[];
  efficiency: RuleJudgement[];
  chain: ChainResult;
  phases: Phases;
  keyFrames: KeyFrame[];
  metrics: Record<string, MetricValue>;
  confidence: AnalysisConfidence;
};

export type AnalyzeOptions = {
  /** ユーザーが手で直した打球コマ */
  impactFrame?: number;
  /** ローパスの遮断周波数（Hz）。既定 min(12, 0.4×fps) */
  cutoffHz?: number;
  /** これ未満の可視度の点は欠損として扱う（既定 0.3） */
  minVisibility?: number;
  /** 欠損を線形補間する最大の長さ（秒、既定 0.2） */
  maxGapSec?: number;
  /** pose_confidence がこれ未満なら判定を出さない（既定 0.4） */
  minGlobalConfidence?: number;
};
