/**
 * ラリー分析の型。名前は企画部の仕様が決まったら合わせて調整する（まずは素直な設計）。
 *
 * 座標系
 * - 画像座標（px）：「解析フレーム」（ボール検出に使う縮小フレーム、RallyFrames.width × height）の画素。
 *   姿勢推定の骨格は正規化座標（0〜1）のまま受け取り、使うときに width / height を掛ける。
 * - コート座標（m）：原点はネットの中央、x は撮影者から見て右が正、y は奥（相手側）が正。
 *   手前のベースラインが y = -11.885、奥のベースラインが y = +11.885。地面が z = 0。
 */
import type { Landmark } from '../analysis/types';

export type Pt = { x: number; y: number };
/** 3×3 の射影変換（行優先 9 要素）。コート座標（m）→ 画像座標（px） */
export type Homography = number[];

/** RGBA の画像（canvas の ImageData と同じ並び） */
export type RgbaImage = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };

// ---------------- コート ----------------
export type CourtCorners = {
  /** 手前（撮影者側）のベースラインの左端・右端（シングルスサイドラインとの交点） */
  nearLeft: Pt;
  nearRight: Pt;
  /** 奥のベースラインの左端・右端 */
  farLeft: Pt;
  farRight: Pt;
};

export type CourtFailReason =
  | 'too_few_line_pixels' // 白線らしい画素が少ない（暗い・コートが映っていない）
  | 'too_few_lines' // 直線が足りない
  | 'no_model_fit' // コートの形に当てはまる組み合わせがない
  | 'low_confidence' // 当てはまりが悪い
  | 'unstable' // フレームごとの結果がばらつく（カメラが動いている）
  | 'invalid_corners'; // 手動の四隅が不正

export type CourtFit = {
  /** コート座標 → 解析フレームの画像座標 */
  H: Homography;
  /** 画像座標 → コート座標 */
  Hinv: Homography;
  /** 0〜1 */
  confidence: number;
  /** 一致したコートの線の数（最大 9：ベースライン2・サービスライン2・サイドライン4・センターサービスライン1） */
  matchedLines: number;
  /** 一致した線ごとの、当てはめた白線とモデル線のずれの中央値（px、640 幅に換算） */
  reprojErrorPx: number;
  /** 見えているモデル線の上で白線が見つかった割合（0〜1） */
  lineAgreement: number;
  /** 四隅の画像座標（画面に重ねて確かめる用） */
  corners: CourtCorners;
  source: 'auto' | 'manual';
  /** 何フレームの中央値か */
  framesUsed?: number;
};

export type CourtResult =
  | { fit: CourtFit; reason?: undefined; rejected?: undefined }
  /** rejected：条件に届かなかった一番よい当てはめ（確かめ用、使わない） */
  | { fit: null; reason: CourtFailReason; rejected?: CourtFit };

// ---------------- ボール ----------------
export type BallCandidate = {
  /** 解析フレームの画像座標（px、塊の重心） */
  x: number;
  y: number;
  /** 塊の画素数 */
  area: number;
  /** 0〜1。色・動き・形・人物の外かどうかから */
  score: number;
};

/** 姿勢推定の1人分（MediaPipe 33点、正規化座標） */
export type PersonPose = Landmark[];

/** WebView から返る1フレーム分（軽い結果だけ） */
export type RallyFrame = {
  /** フレーム番号（0 始まり、解析の fps で数えたもの） */
  i: number;
  /** 秒（解析区間の始まりから） */
  t: number;
  /** ボールの候補点（スコアの高い順） */
  balls: BallCandidate[];
  /** 姿勢推定をしたフレームだけ入る（最大 numPoses 人、順番は不定） */
  poses?: PersonPose[];
  /** 手ブレの補正量（解析フレームの px、基準のコマからのずれ）。balls はずれを戻した基準の座標 */
  shift?: [number, number];
  /**
   * コートの追跡の結果（config.frames.followCamera のとき）。このときの balls は、このコマの座標を
   * 基準の座標（RallyFrames.followRef）へ G = trackH · H⁻¹ で写したもの。poses はこのコマの座標のまま。
   */
  camera?: FrameCamera;
};

/**
 * 追跡の基準。ボールの座標は「最初に追えたコマ」の画像座標で、コマ t の点 p は G = trackH · H(t)⁻¹ で写してある。
 * コートの絶対の位置合わせ（courtH）は、冒頭の検出（courts）を追跡の動きで基準のコマに写してから結合したもの。
 */
export type FollowRef = {
  /** 基準のコマの、追跡の H（コート座標 → 解析フレームの px） */
  trackH: Homography;
  /** 基準のコマの、冒頭の検出から合わせたコート（analyzeRally はこれをコートとして使う） */
  courtH: Homography;
  /**
   * 場面の切り替え（カット・撮る位置の変更）で区間が分かれたときだけ。区間ごとの基準（最初の区間は trackH・courtH と同じ）。
   * 区間 k のコマ（FrameCamera.seg === k）の球・骨格は、その区間の基準のコマの座標
   */
  segments?: { i: number; t: number; trackH: Homography; courtH: Homography }[];
};

/** そのコマのコートの追跡の結果 */
export type FrameCamera = {
  /** 追跡の H（コート座標 → このコマの解析フレームの px）。追えなかったコマは最後に追えたもの */
  H: Homography;
  /** 追えたか（白線の一致・残差・カメラの位置の条件） */
  ok: boolean;
  /** 見えているモデル線の上で白線が当てはめの近くにあった割合（0〜1） */
  agreement: number;
  /** 区間の番号（場面の切り替えで増える。0 のときは省く）。FollowRef.segments の添字 */
  seg?: number;
};

/** WebView でのコート検出の結果（フレームごと） */
export type CourtSample = {
  t: number;
  /** コート座標 → 解析フレームの画像座標。失敗したら null */
  H: Homography | null;
  confidence: number;
  matchedLines: number;
  reprojErrorPx: number;
  lineAgreement: number;
  reason?: CourtFailReason;
};

/** 途中の測り直し：基準のコートが今のフレームの白線とどれだけ一致するか */
export type CourtCheck = { t: number; lineAgreement: number };

export type RallyRunStats = {
  elapsedMs: number;
  /** フレームあたりの平均（ms） */
  msPerFrame: number;
  seekMs: number;
  ballMs: number;
  poseMs: number;
  courtMs: number;
  delegate: 'GPU' | 'CPU' | null;
  /** カメラを追跡したとき（ballMs の内訳）：コートの当て直し・前後のコマの位置合わせ（ms）、追えなかったコマ数 */
  trackMs?: number;
  warpMs?: number;
  lostFrames?: number;
  /** 場面の切り替え（カット）を見つけて区間を分けた数 */
  cuts?: number;
};

/** WebView の 'rally' 解析の結果 */
export type RallyFrames = {
  fps: number;
  /** 解析フレームの大きさ（px） */
  width: number;
  height: number;
  videoWidth: number;
  videoHeight: number;
  duration: number;
  startTime: number;
  frames: RallyFrame[];
  /** 冒頭のコート検出（フレームごと） */
  courts: CourtSample[];
  /** 途中の測り直し（カメラが動いたかの確認） */
  courtChecks: CourtCheck[];
  /** カメラを追跡したとき：ボールの座標の基準（RallyFrameProcessor.followReference()） */
  followRef?: FollowRef;
  stats?: RallyRunStats;
};

// ---------------- 追跡 ----------------
export type TrackPoint = {
  frame: number;
  t: number;
  x: number;
  y: number;
  /** 候補の点か、欠けを補間した点か */
  interpolated: boolean;
  score: number;
};

export type BallTrack = {
  /** フレームごとの位置（見つからないフレームは null） */
  points: (TrackPoint | null)[];
  /** つないだ軌跡の切れ目の数など、確かめ用 */
  segments: { start: number; end: number; score: number }[];
};

// ---------------- 打球・バウンド ----------------
/** 画面の手前（撮影者側）か奥か。手前＝自分（self）、奥＝相手（opponent） */
export type Side = 'near' | 'far';

export type HitEvent = {
  kind: 'hit';
  /** いちばん近いフレーム */
  frame: number;
  /** 前後の軌跡の当てはめの交点から求めた時刻（秒、コマの間も取る） */
  t: number;
  /** 時刻の不確かさ（1σ、秒） */
  tSigma: number;
  image: Pt;
  side: Side;
  /** 0〜1 */
  confidence: number;
  /** 打った人の骨格（打球に一番近い姿勢推定のフレーム）。無ければ null */
  pose: PersonPose | null;
  /** 手首とボールの距離（肩〜足首の長さに対する比）。骨格がなければ null */
  wristDistRatio: number | null;
};

export type BounceEvent = {
  kind: 'bounce';
  frame: number;
  t: number;
  tSigma: number;
  image: Pt;
  /** コート上の位置（m）。バウンドは地面なのでホモグラフィで写してよい。コートが無ければ null */
  court: Pt | null;
  /** 位置の不確かさ（1σ、m） */
  sigmaM: number | null;
  /** 前後の当てはめの残差 RMS（px、640 幅） */
  residualPx: number;
  confidence: number;
};

export type RallyEvent = HitEvent | BounceEvent;

// ---------------- 球ごとの数値（rally-spec.md §6.2 の shots の形） ----------------
export type ShotStroke = 'serve' | 'forehand' | 'backhand_one' | 'backhand_two';
export type ShotBy = 'self' | 'opponent';
export type Course = 'cross' | 'straight' | 'center';
export type InCourt = 'in' | 'near_line' | 'out' | 'net';
export type SpeedConfidence = 'high' | 'medium' | 'low';

/** 出せない理由（rally-spec.md §6.2 missing[].reason。末尾の 3 つはエンジンが足したもの） */
export type MissingReason =
  | 'bounce_not_seen'
  | 'out_of_frame'
  | 'hit_unclear'
  | 'volley'
  | 'camera_moved'
  | 'low_confidence'
  | 'flight_too_short'
  | 'type_unclear'
  | 'center_hit'
  | 'no_court'
  | 'few_track_points'
  | 'out_of_range'
  /** 最初のバウンドが打った人の相手側のコートに落ちていない（受ける側のコートの条件。品質チェック RA-1） */
  | 'net'
  /** 打球の検出が確かでないラリー（同じ側の打球が相手を挟まずに続く割合が上限を超えた。品質チェック RA-2） */
  | 'rally_unreliable';

export type MissingField = 'speedKmh' | 'course' | 'deep' | 'type' | 'bounce' | 'hitPos' | 'inCourt';

export type Shot = {
  /** 動画の中の通し番号（相手の打球も含む、1 始まり） */
  seq: number;
  /** 何番目のラリーか（1 始まり） */
  rally: number;
  /** ラリーの中の順番（相手のサーブ＝1、自分のリターン＝2…） */
  orderInRally: number;
  by: ShotBy;
  /** 何球目（自分の打球だけの通し番号。相手は null）【企画部§4.1】 */
  playerShotNo: number | null;
  /** 打球の時刻（秒、コマの間も取る） */
  t: number;
  /** 最初のバウンドの時刻。見えなければ null */
  bounceT: number | null;
  /** 打ってから最初のバウンドまで（秒） */
  flightSec: number | null;
  /** 自分の打球は種類、相手の打球は 'serve' か null だけ */
  type: ShotStroke | null;
  /** 相手のサーブの直後の自分の打球 */
  isReturn: boolean;
  /** 打った位置（m、手前＝両足首の中点、奥＝人の枠の下端の中央を地面に写した点） */
  hitPos: Pt | null;
  /** 最初のバウンドの位置（m） */
  bounce: Pt | null;
  /** 推定の平均球速（km/h、整数）＝ hitPos→bounce の地上距離 ÷ flightSec */
  speedKmh: number | null;
  speedConfidence: SpeedConfidence | null;
  /** 自分の打球（サーブを除く）だけ */
  course: Course | null;
  /** 自分の打球（サーブを除く、相手コートに落ちた球）だけ */
  deep: boolean | null;
  inCourt: InCourt | null;
  missing: { field: MissingField; reason: MissingReason }[];
  /**
   * 打球の検出が確かでないラリーの球（RallySegment.quality === 'low'）。何球目・種類・球速・コース・深い球は出さず、
   * 着地点（bounce・inCourt）だけを「参考」として出す。前の版の記録には無い（＝確か）
   */
  lowQuality?: boolean;
  /** エンジンの内部の値（確かめ用・画面の重ね描き用。共有には送らない） */
  detail: ShotDetail;
};

export type ShotDetail = {
  side: Side;
  hitFrame: number;
  hitImage: Pt;
  bounceImage: Pt | null;
  distanceM: number | null;
  hitSigmaM: number | null;
  bounceSigmaM: number | null;
  /** 時間の不確かさ（1σ、秒） */
  flightSigmaSec: number | null;
  /** 距離と時間を合わせた相対誤差（1σ） */
  relError: number | null;
  /** 打球〜バウンドの間で見えた（補間でない）点の数と、期待のコマ数 */
  trackedPoints: number;
  expectedPoints: number;
  /** 0〜1 */
  hitConfidence: number;
  bounceConfidence: number | null;
  typeConfidence: number | null;
  /** 球速を除いた生の値（妥当範囲・誤差の条件で null にする前の値、km/h） */
  rawSpeedKmh: number | null;
};

/** rally-spec.md §6.2 の summary の形＋直近5球 */
export type RallySummary = {
  selfShots: number;
  selfShotsByType: { serve: number; forehand: number; backhand_one: number; backhand_two: number; other: number };
  opponentShots: number;
  rallyCount: number;
  /** いちばん長いラリーの球数（相手の打球を含む） */
  longestRally: number;
  /** 自分の打球の球速。avgKmh は measured が minSpeedShotsForAverage 未満なら null */
  speed: { avgKmh: number | null; maxKmh: number | null; maxShotSeq: number | null; measured: number; total: number };
  /** 種類ごとの平均球速（出せた球が minSpeedShotsForAverage 未満の種類は null） */
  speedByType: Partial<Record<ShotStroke, number | null>>;
  /** 深い球 count / of（of が 0 なら ratio は null） */
  deep: { count: number; of: number; ratio: number | null };
  course: { cross: number; straight: number; center: number; unknown: number };
  opponentServeAvgKmh: number | null;
  opponentServeMeasured: number;
  /** 直近の自分の打球（古い順、最大 recentCount）。「—」の球も入る */
  recent: { seq: number; playerShotNo: number; speedKmh: number | null }[];
  /**
   * 打球の検出が確かでないラリー（quality 'low'）の数と、その中で着地点だけ参考に出せる球の数。
   * ここまでの数（selfShots・speed・deep・course・recent など）には、そのラリーの球を入れない
   */
  lowQuality: { rallies: number; landings: number };
};

export type RallySegment = {
  index: number;
  start: number;
  end: number;
  shotCount: number;
  /**
   * ラリーの品質（品質チェック RA-2・CEO 決定）。'low'＝同じ側の打球が相手を挟まずに続く割合が
   * config.quality.maxSameSideRatio を超えた（打球の見落とし・取り違えが多い）。前の版の記録には無い（＝'ok'）
   */
  quality?: 'ok' | 'low';
  /** 同じ側が続いた組 ÷ 隣り合う打球の組（打球が1つなら 0） */
  sameSideRatio?: number;
};

/** エンジンの出力。画面側（UI）はこれに profile・video などを足して rally-spec.md §6.2 の RallyAnalysis にする */
export type RallyEngineResult = {
  engineVersion: string;
  court: {
    result: CourtResult;
    /** 四隅（正規化座標、手前左→手前右→奥右→奥左）。rally-spec.md §6.2 court.corners */
    corners: [number, number][] | null;
    /** コートを追えなかった（カメラが大きく動いた・白線が見えない）区間。この区間の球は数値を出さない */
    excludedRanges: { start: number; end: number; reason: 'camera_moved' }[];
  };
  rallies: RallySegment[];
  shots: Shot[];
  summary: RallySummary;
  /** 以下は画面の重ね描き・確かめ用 */
  track: BallTrack;
  events: RallyEvent[];
  /** 解析フレームの大きさと fps */
  width: number;
  height: number;
  fps: number;
  /**
   * カメラの動き（コートを毎コマ追跡したときだけ）。track・events・detail の画像座標は「基準の座標」
   * （冒頭のコートの写り方）なので、再生中のコマに重ねるときは frameImagePoint で直す。
   */
  camera?: CameraTrack;
};

export type CameraTrack = {
  /** コマごとの、コート座標 → そのコマの解析フレームの px（時刻順） */
  frames: { t: number; H: Homography; ok: boolean }[];
  /** 基準のコートからのいちばん大きいずれ（px、解析フレーム）。0 に近ければカメラは止まっていた */
  maxMovePx: number;
  /** 追えなかった時間の合計（秒） */
  lostSec: number;
  /**
   * 場面の切り替えで区間が分かれたときだけ：区間の始まりの時刻と、その区間の「基準の座標」のコート
   * （区間ごとに別に解析する。frameImagePoint はこれを使う）
   */
  segments?: { start: number; courtH: Homography }[];
};
