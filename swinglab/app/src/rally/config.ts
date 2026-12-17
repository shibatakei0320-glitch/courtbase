/**
 * ラリー分析の設定値。
 *
 * 出典の書き方
 * - 【ITF】ルールで決まっている寸法。
 * - 【研究部§n】docs/rally-evidence.md §9「開発部への推奨パラメータ」（rallyParamsVersion 0.1.0-research）。
 *   どれも論文の値ではなく「アプリ目安・暫定」。β と合成データで見直す。
 * - 【企画部§n】docs/rally-spec.md の数値定義（【仮置き】を含む）。
 * - 【開発部】合成データで動きを確かめるために開発部が置いた値（根拠なし、要見直し）。
 * px の値は特に断りがなければ「解析フレーム 640px 幅」に正規化した値。
 */

/** 【ITF】コート寸法（m）。原点はネットの中央の真下、x は撮影者から見て右が正、y は相手側が正（自分の側が負）。 */
export const COURT = {
  length: 23.77,
  halfLength: 11.885,
  doublesWidth: 10.97,
  doublesHalfWidth: 5.485,
  singlesWidth: 8.23,
  singlesHalfWidth: 4.115,
  /** ネットからサービスラインまで */
  serviceLineFromNet: 6.4,
  /** ネットの高さ（中央） */
  netHeightCenter: 0.914,
} as const;

export const RALLY_ENGINE_VERSION = 'rally-0.3.0';
export const RALLY_PARAMS_VERSION = '0.1.0-research';

export type FpsDependent = { fps30: number; fps60: number };

export type RallyConfig = {
  // ---- フレーム取得（WebView） ----
  frames: {
    /** 解析フレーム（座標の基準・姿勢推定の座標の換算）の幅（px）【開発部】 */
    analysisWidth: number;
    /** ボール検出の切り出しの最大幅（px）。コートの範囲を元の解像度で切り出し、これを超えるときだけ縮める【研究部§2.3-3】 */
    ballCropMaxWidth: number;
    /** 差分画像を max-pool で縮める倍率（1 で縮めない）【研究部§2.3-3】 */
    ballPool: number;
    /** コート検出に使うフレームの幅（px）。遠くの線は細いので大きめ【開発部】 */
    courtWidth: number;
    /** 姿勢推定の間隔（fps）【開発部】 */
    poseFps: number;
    /** 姿勢推定で探す人数（手前・奥）【開発部】 */
    numPoses: number;
    /** 奥の人だけ切り出して拡大する高さ（px、目安 256）。0 で奥の切り出しをしない。参照動画では奥の人が取れず姿勢推定の時間が約1.6倍になったため既定は 0【開発部】 */
    farPoseHeight: number;
    /** 冒頭でコート検出に使うフレーム数（中央値をとる）【開発部】 */
    courtFramesAtStart: number;
    /** 途中でコートの一致率を測り直す間隔（秒）【研究部§3.3「数秒ごと」】 */
    courtRecheckSec: number;
    /** 1フレームあたりの候補点の上限【開発部】 */
    maxCandidatesPerFrame: number;
    /** 手ブレの補正（平行移動、コマの間まで）。followCamera が有効なときは使わない【開発部】 */
    stabilize: boolean;
    /**
     * カメラが動いてもコートを追い続ける（毎コマ、前のコマのホモグラフィの近くで白線を当て直す）。
     * 有効なら、ボール検出は動画の全体（ballCropMaxWidth まで縮小）で行い、前後のコマをコートの平面で位置合わせしてから差分をとる【開発部】
     */
    followCamera: boolean;
    /** カメラが動くとき、背景の縁の地図を何コマおきに作るか（少し古い地図を今のコマへ写して使う）【開発部】 */
    backgroundEveryFrames: number;
  };
  // ---- コート検出 ----
  court: {
    /** 白線とみなす最低の明るさ（0〜255）【開発部】 */
    minLuma: number;
    /** 線の画素が両隣より明るい差【開発部】 */
    minContrast: number;
    /** 線の太さの半分の目安（px、courtWidth=960 のとき）【開発部】 */
    lineHalfWidthPx: number;
    /** 彩度がこれより大きい画素は白線でない（0〜1）【開発部】 */
    maxSaturation: number;
    /**
     * 白線の画素の塊（8 近傍）がこれより小さい・短い（外接矩形の長い辺、px、960 幅）ものは捨てる。0 で無効。
     * 日の当たった芝・砂の粒を白線と取り違えないため（実動画 IMG_4367 で較正）【開発部】
     */
    minComponentPx: number;
    minComponentSpanPx: number;
    /** 小さな塊を消すのは、周り（16px 升目の 3×3、960 幅）の小さな塊の画素の割合がこれ以上の所だけ【開発部】 */
    speckleDensity: number;
    /** Hough の候補直線の数の上限（横・縦それぞれ）【開発部】 */
    maxLinesPerGroup: number;
    /** 直線として採る最低の画素数（courtWidth に対する比）【開発部】 */
    minLineVotesRatio: number;
    /** 当てはめの当たり判定の距離（px、960 幅）【開発部】 */
    hitTolerancePx: number;
    /** 合格：見えているモデル線と白線の一致率【研究部§9 court.autoDetect.minLineAgreement】 */
    minLineAgreement: number;
    /** 合格：再投影誤差の中央値（px、640 幅）【研究部§9 maxMedianReprojErrorPx】 */
    maxMedianReprojErrorPx: number;
    /** 一致率がこれを下回った区間はカメラが動いたとみなして外す【研究部§9 cameraMovedAgreementBelow】 */
    cameraMovedAgreementBelow: number;
    /** 一致した線がこれ未満なら失敗【開発部】 */
    minMatchedLines: number;
    /** ボール候補を残す範囲：コートの外側の余白（m）【研究部§2.3-1「コート＋周囲3m」】 */
    ballRegionMarginM: number;
    /** 追跡：見えているモデル線の上で白線が当てはめの近くにあった割合の下限（これ未満は「追えていない」）【開発部】 */
    trackMinAgreement: number;
    /** 追跡：前のコマの予測からの探索の幅（px、640 幅）【開発部】 */
    trackSearchPx: number;
    /** 追跡が外れている間、何コマごとにコートを検出し直すか【開発部】 */
    relockEveryFrames: number;
    /** 追跡・再検出の結果から求めたカメラの位置が、最初の位置からこれ（m）より離れたら外れとみなす【開発部】 */
    maxCameraMoveM: number;
    /** 白線が合わないとき、画像の大域的な動きだけで追い続けてよい時間（秒）。超えたら「追えていない」【開発部】 */
    motionOnlyMaxSec: number;
    /** 追えないコマがこの数以上続いた区間だけを camera_moved として外す【開発部】 */
    lostMinFrames: number;
    /**
     * 場面の切り替え（編集した動画のカット）の判定：前のコマとの明るさの合わせの残差（0〜255）が
     * これ以上で、かつ直近の中央値の cutRmsRatio 倍以上なら切り替えとみなし、コートを検出し直して新しい区間にする【開発部】
     */
    cutMinRms: number;
    cutRmsRatio: number;
    /** 新しい区間の冒頭で、コートの検出を何コマ分合わせるか（3コマおき）【開発部】 */
    segmentCourtSamples: number;
  };
  // ---- ボール候補 ----
  ball: {
    /** コマ全体の明るさをそろえてから差分をとる（照明のちらつき対策）【研究部§9 normalizeFrameBrightness】 */
    normalizeBrightness: boolean;
    /** フレーム差分の閾値（輝度、0〜255）【開発部】 */
    diffThreshold: number;
    /**
     * 黄色み（(R+G)/2 − B）の増加も球の手がかりにする係数（0 で使わない）。増加 × これ を明るさの増加と同じ尺度で比べる。
     * 低い位置のカメラで空・白い壁の前を飛ぶ球（明るさは前後より下がる）のため（実動画 IMG_4367 のトス）【開発部】
     */
    yellowGain: number;
    /** 黄色みの手がかりを使う画素の、今のコマの黄色みの下限（芝・暗い木の葉の揺れを拾わない）【開発部】 */
    yellowMinLevel: number;
    /** 黄色みの手がかりを使うのは、コマの平均の明るさがこれ以上（昼）のときだけ【開発部】 */
    yellowMinSceneLuma: number;
    /** 背景の縁でのずれの許容（px）。差分の閾値に「前のコマの勾配 × これ」を足す【開発部】 */
    edgeTolerancePx: number;
    /** カメラが動いて前後のコマを位置合わせしたとき：差分の閾値に「前後のコマの 3×3 の明るさの幅 × これ」を足す【開発部】 */
    warpTolerance: number;
    /** 同じく、コートの白線・ネットの白帯の上での係数【開発部】 */
    warpLineTolerance: number;
    /** 黄緑の色相の範囲（度）【開発部】 */
    hueMin: number;
    hueMax: number;
    /** 黄緑とみなす最低の彩度（0〜1）【開発部】 */
    minSaturation: number;
    /** 夜間の照明で白っぽく写るボールも候補にする【研究部§2.3-4「夜間は条件をゆるめる」】 */
    allowWhitish: boolean;
    /** 白っぽいボールとみなす最低の明るさ【開発部】 */
    whitishMinLuma: number;
    /** 候補の面積（px、640 幅）【開発部】 */
    minArea: number;
    maxArea: number;
    /** 細長さ（長辺/短辺）の上限。ブラーの帯は長さ方向を許す【研究部§2.3-4】 */
    maxElongation: number;
    /** 人物（骨格の範囲）の中の候補に掛ける係数【研究部§2.3-4「低い重み」】 */
    insidePersonWeight: number;
    /** 骨格の外接矩形を広げる比率【開発部】 */
    personBoxPad: number;
    /**
     * 止まっている物（街灯・窓の明かりのちらつき・反射）の抑制：基準の座標の升目（px、640 幅）ごとに最近の候補を
     * 減衰つき（半減期 秒）で数え、周り 3×3 の合計がこれ以上の所の候補は出さない。0 で使わない【研究部§2.2-5・開発部】
     */
    staticCellPx: number;
    staticHalfLifeSec: number;
    staticHotCount: number;
    /** 候補を升目の数に入れるまでの遅れ（秒）。ゆっくり動く球が自分の通った跡で消えないように */
    staticDelaySec: number;
  };
  // ---- 追跡 ----
  track: {
    /** 予測位置からの許容距離（px、640 幅）【開発部】 */
    gatePx: number;
    /** 1フレーム欠けるごとにゲートを広げる量（px）【開発部】 */
    gateGrowPx: number;
    /** 欠けをつなぐ・補間する最大フレーム数【研究部§9 maxGapFrames】 */
    maxGapFrames: FpsDependent;
    /** 軌跡として残す最小の点数【開発部】 */
    minTrackPoints: number;
    /** 動かない候補（照明など）を除く：全体の移動量の下限（px）【開発部】 */
    minTravelPx: number;
    /** 外れ値とみなす残差（px）【開発部】 */
    outlierPx: number;
    /** 新しい軌跡を始める候補の最低スコア【開発部】 */
    minStartScore: number;
    /**
     * 止まっている物（照明・反射など）の候補を除く：基準の座標の升目（px、640 幅）の周り 3×3 に、
     * 候補の出たコマの staticMinFraction 以上（かつ staticMinFrames 以上。30fps のコマ数、fps に比例）で候補が出た所は使わない。
     * 奥の打球の前後は球が画面でほとんど動かず 10 コマ以上同じ所に出るので、下限は 1 秒分にする【開発部】
     */
    staticCellPx: number;
    staticMinFraction: number;
    staticMinFrames: number;
    /** 軌跡のつなぎ：折れ（打球・バウンド）をまたいでつなぐ欠けの最大のコマ数（30fps 換算ではなくコマ数）。これより長い欠けは一続きの飛行だけ【開発部】 */
    linkKinkMaxGapFrames: number;
  };
  // ---- 打球・バウンド ----
  events: {
    /** 折れの検出：前後それぞれ何点で速度を当てはめるか【開発部】 */
    fitPoints: number;
    /** 打球とみなす速度の変化（px/s、640 幅）【開発部】 */
    minHitKickPxPerSec: number;
    /** バウンドとみなす、画面上の縦速度の上向きの変化（px/s、640 幅。縦の成分で判定）【開発部】 */
    minBounceKickPxPerSec: number;
    /** 打球の近くにあるべき手首までの距離（肩〜足首の長さに対する比）【開発部】 */
    wristNearRatio: number;
    /** バウンドの位置がコートの外にどれだけはみ出してよいか（m）【開発部】 */
    bounceCourtMarginM: number;
    /** 打球どうしの最小間隔（秒）【開発部】 */
    minHitIntervalSec: number;
    /**
     * 手前の「下→上の折れ」がこの時間（秒）以内に続き、間に奥の打球がなければ、前の折れは手前のバウンド（打つ前に跳ねた）。
     * 打球なら球は相手コートまで行って戻るので、次の手前の折れまで 1 秒以上かかる【開発部】
     */
    nearBounceBeforeHitSec: number;
    /** 手前の折れ（打球・バウンド）からこの時間（秒）以内の奥の打球は採らない（球が奥の人に届くまでの最短の目安）【開発部】 */
    farAfterNearMinSec: number;
    /** 奥の打球の折れは、奥のベースラインの上この高さ（m、画面上の換算）より下にあるはず【開発部】 */
    farHitMaxHeightM: number;
    /** 追跡の欠け（隠れ・小さすぎ）をまたいで折れ（バウンド）を探す最大の長さ（秒）。前後の放物線の交わりで求める【開発部】 */
    gapKinkMaxSec: number;
    /** 奥の打球の画像の点を地面に写した位置が、ネットよりこれ（m）以上手前なら奥の打球にしない（空中の球は奥に写るため）【開発部】 */
    farHitNearMarginM: number;
  };
  // ---- 球速 ----
  speed: {
    /** 打球〜バウンドの間に見えた（補間でない）点の数の下限【研究部§9 minTrackedPoints】 */
    minTrackedPoints: FpsDependent;
    /** 期待のコマ数に対する見えたコマの割合の下限【研究部§9】 */
    minTrackedFraction: number;
    /** 軌跡への当てはめの残差 RMS の上限（px、640 幅）【研究部§9】 */
    maxFitResidualRmsPx: number;
    /** バウンド位置の不確かさ（1σ）の上限（m）【研究部§9】 */
    maxBounceSigmaM: number;
    /** 打った位置の不確かさ（1σ）の上限（m）【研究部§9】 */
    maxHitPosSigmaM: number;
    /** 時間の不確かさ（1σ ÷ 時間）の上限【CEO指示 2026-12-17：10% を超えたら null】 */
    maxTimeRelError: number;
    /** 距離と時間を合わせた相対誤差（1σ）の上限【研究部§9 maxRelativeError1Sigma_withSubframe】 */
    maxRelativeError: number;
    /** 相対誤差がこれ以下なら speedConfidence 'high'（それ以外で上限内は 'medium'）【開発部】 */
    highConfidenceRelError: number;
    /** 打った位置〜バウンドの距離の範囲（m）【研究部§9 distanceRangeM】 */
    distanceRangeM: [number, number];
    /** 妥当範囲（km/h、平均の速さ）。外は null【研究部§9 plausibleAvgKmh】 */
    plausibleKmh: { groundstroke: [number, number]; serve: [number, number]; unknown: [number, number] };
    /** 打った位置の不確かさ（1σ、m）：手前＝両足首の中点、奥＝人の枠の下端【研究部§4.2】 */
    hitPosSigmaNearM: number;
    hitPosSigmaFarM: number;
    /**
     * 打った位置の不確かさの下限を、足元の画素あたりの地上距離から出すときの画素数（640 幅）。足首が見えたとき・枠の下端のとき。
     * 撮影ガイドより低い位置のカメラ（実動画 IMG_4366/4367）では奥の 1px が 0.5m を超え、固定の 1m では甘いため【開発部】
     */
    hitFootSigmaPx: number;
    hitBoxSigmaPx: number;
    /** バウンド位置の不確かさの下限（px、画面上の 1σ）【開発部】 */
    bounceMinSigmaPx: number;
    /**
     * 打球・バウンドの時刻の不確かさ（1σ）の下限（コマ）。当てはめの残差だけでは小さく出すぎるため
     * （合成データで真の時刻とのずれが 30fps で最大 0.85 コマ、残差からの σ は 0.1 コマ）【品質チェック RA-3・開発部（合成で較正）】
     */
    minTimeSigmaFrames: number;
    /**
     * 球速を出す打球・バウンドの信頼度の下限（0〜1）。合成データの正しい打球は 0.75 以上、
     * 実データで取り違えた「打球」は 0.49【品質チェック RA-4・開発部（合成で較正）】
     */
    minHitConfidence: number;
    minBounceConfidence: number;
  };
  // ---- 深い球・コース・種類 ----
  depth: {
    /** 深い球：相手のベースラインからこの距離（m）以内【CEO決定・研究部§6.2（アプリの定義）】 */
    deepWithinFromBaselineM: number;
    /** ベースラインの外のこの距離（m）までは深い球に含める【企画部§4.4・研究部§9】 */
    includeBeyondBaselineM: number;
    /** ラインの内外この距離（m）は near_line（イン・アウトを判定しない）【企画部§4.4 仮置き】 */
    nearLineM: number;
    /** 着地点の不確かさ（1σ、m）がこれを超える球は、深い球・コースを出さない【開発部】 */
    maxBounceSigmaM: number;
    /** 着地点そのもの（参考の表示を含む）を出す不確かさ（1σ、m）の上限【開発部】 */
    maxLandingSigmaM: number;
  };
  course: {
    /** センター：着地点の |x| がシングルス幅の 1/3 の半分未満（m）【企画部§4.3・研究部§9】 */
    centreBandHalfWidthM: number;
    /** 打った位置の |x| がこれ未満で左右の帯に落ちたらコースを出さない（m）【企画部§4.3 仮置き】 */
    centreHitHalfWidthM: number;
  };
  shotType: {
    /** 両手打ちとみなす両手首の距離（肩幅に対する比）【研究部§9】 */
    twoHandedWristRatio: number;
    /** 打点の前後何コマを見るか（30fps のコマ）【研究部§9 impactWindowFrames】 */
    impactWindowFrames: number;
    /** 肩・肘・手首の信頼度の平均の下限【研究部§9】 */
    minUpperLimbConfidence: number;
    /** サーブとみなす打った位置：ベースラインからの距離（m、内側）【開発部】 */
    serveBaselineWithinM: number;
    /**
     * サーブの条件（トス）：打つ前 tossWindowSec 秒の球が、打点から横に「打った人の体の大きさ × tossMaxSpreadBody」より
     * 離れていたら、遠くから来た球（スマッシュ等）なのでサーブにしない（品質部の実動画 IMG_4366 の指摘）【開発部】
     */
    tossWindowSec: number;
    tossMaxSpreadBody: number;
  };
  rally: {
    /** ボールがこの時間（秒）見えなければラリーを区切る【企画部§4.1 仮置き】 */
    gapSec: number;
    /**
     * 打ってから「最初のバウンド」までの時間の上限（秒）。超えたバウンドは別の球として結び付けない
     * （研究部§5.2 の「15〜20m を 1.5〜2.0秒」より長いロブまで含める）【品質チェック RA-1・開発部】
     */
    maxFlightSec: number;
  };
  /** ラリーごとの品質（品質チェック RA-2・CEO 決定 2026-12-17） */
  quality: {
    /**
     * 同じラリーの中で、同じ側の打球が相手の打球を挟まずに続く組の割合がこれを超えたら、そのラリーは
     * 「打球の検出が確かでない」として何球目・打球数・球速を出さない【CEO決定 初期値 25%・β で較正】
     */
    maxSameSideRatio: number;
  };
  summary: {
    /** 直近何球【企画部§4.6】 */
    recentCount: number;
    /** 平均球速を出す最少の球数【企画部§4.7 仮置き・研究部§9】 */
    minSpeedShotsForAverage: number;
  };
  /** 利き手（S21 の値） */
  hand: 'right' | 'left';
};

export const DEFAULT_RALLY_CONFIG: RallyConfig = {
  frames: {
    analysisWidth: 640,
    ballCropMaxWidth: 1280,
    ballPool: 2,
    courtWidth: 960,
    poseFps: 15,
    numPoses: 2,
    farPoseHeight: 0,
    courtFramesAtStart: 5,
    courtRecheckSec: 3,
    maxCandidatesPerFrame: 8,
    stabilize: true,
    followCamera: true,
    backgroundEveryFrames: 8,
  },
  court: {
    minLuma: 110,
    minContrast: 16,
    lineHalfWidthPx: 4,
    maxSaturation: 0.4,
    minComponentPx: 12,
    minComponentSpanPx: 10,
    speckleDensity: 0.03,
    maxLinesPerGroup: 10,
    minLineVotesRatio: 0.03,
    hitTolerancePx: 2.5,
    minLineAgreement: 0.6,
    maxMedianReprojErrorPx: 3.0,
    cameraMovedAgreementBelow: 0.4,
    minMatchedLines: 4,
    ballRegionMarginM: 3,
    trackMinAgreement: 0.35,
    trackSearchPx: 12,
    relockEveryFrames: 8,
    maxCameraMoveM: 3,
    lostMinFrames: 2,
    motionOnlyMaxSec: 4,
    cutMinRms: 15,
    cutRmsRatio: 4,
    segmentCourtSamples: 5,
  },
  ball: {
    normalizeBrightness: true,
    diffThreshold: 12,
    yellowGain: 0.5,
    yellowMinLevel: 40,
    yellowMinSceneLuma: 90,
    edgeTolerancePx: 0.35,
    warpTolerance: 0.45,
    warpLineTolerance: 1.0,
    hueMin: 45,
    hueMax: 95,
    minSaturation: 0.22,
    allowWhitish: true,
    whitishMinLuma: 170,
    minArea: 1,
    maxArea: 220,
    maxElongation: 6,
    insidePersonWeight: 0.3,
    personBoxPad: 0.15,
    staticCellPx: 3,
    staticHalfLifeSec: 3,
    staticHotCount: 5,
    staticDelaySec: 1,
  },
  track: {
    gatePx: 30,
    gateGrowPx: 12,
    maxGapFrames: { fps30: 2, fps60: 3 },
    minTrackPoints: 4,
    minTravelPx: 10,
    outlierPx: 5,
    minStartScore: 0.25,
    staticCellPx: 3,
    staticMinFraction: 0.08,
    staticMinFrames: 30,
    linkKinkMaxGapFrames: 12,
  },
  events: {
    fitPoints: 4,
    minHitKickPxPerSec: 150,
    minBounceKickPxPerSec: 50,
    wristNearRatio: 0.6,
    bounceCourtMarginM: 3,
    minHitIntervalSec: 0.4,
    nearBounceBeforeHitSec: 1.1,
    farAfterNearMinSec: 0.45,
    farHitMaxHeightM: 4,
    gapKinkMaxSec: 0.4,
    farHitNearMarginM: 0.5,
  },
  speed: {
    minTrackedPoints: { fps30: 8, fps60: 12 },
    minTrackedFraction: 0.6,
    maxFitResidualRmsPx: 2.5,
    maxBounceSigmaM: 0.75,
    maxHitPosSigmaM: 1.0,
    maxTimeRelError: 0.1,
    maxRelativeError: 0.08,
    highConfidenceRelError: 0.04,
    distanceRangeM: [5, 30],
    plausibleKmh: { groundstroke: [20, 160], serve: [30, 230], unknown: [20, 230] },
    hitPosSigmaNearM: 0.5,
    hitPosSigmaFarM: 1.0,
    hitFootSigmaPx: 1,
    hitBoxSigmaPx: 1.5,
    bounceMinSigmaPx: 0.5,
    minTimeSigmaFrames: 0.5,
    minHitConfidence: 0.5,
    minBounceConfidence: 0.5,
  },
  depth: {
    deepWithinFromBaselineM: 4.0,
    includeBeyondBaselineM: 0.3,
    nearLineM: 0.3,
    maxBounceSigmaM: 0.75,
    maxLandingSigmaM: 1.0,
  },
  course: {
    centreBandHalfWidthM: COURT.singlesWidth / 6,
    centreHitHalfWidthM: 0.5,
  },
  shotType: {
    twoHandedWristRatio: 0.6,
    impactWindowFrames: 3,
    minUpperLimbConfidence: 0.5,
    serveBaselineWithinM: 1.5,
    tossWindowSec: 0.8,
    tossMaxSpreadBody: 1.5,
  },
  rally: { gapSec: 2, maxFlightSec: 3 },
  quality: { maxSameSideRatio: 0.25 },
  summary: { recentCount: 5, minSpeedShotsForAverage: 3 },
  hand: 'right',
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type RallyConfigInput = DeepPartial<RallyConfig>;

/** 既定値に一部だけ上書きした設定を作る（1段目のセクション単位でマージ） */
export function makeRallyConfig(over: RallyConfigInput = {}): RallyConfig {
  const out = JSON.parse(JSON.stringify(DEFAULT_RALLY_CONFIG)) as RallyConfig;
  for (const key of Object.keys(over) as (keyof RallyConfig)[]) {
    const section = over[key];
    if (section && typeof section === 'object' && !Array.isArray(section)) Object.assign(out[key] as object, section);
    else if (section !== undefined) (out as Record<string, unknown>)[key] = section;
  }
  return out;
}

/** fps に応じた値（30fps と 60fps の間は線形） */
export function byFps(v: FpsDependent, fps: number): number {
  if (fps <= 30) return v.fps30;
  if (fps >= 60) return v.fps60;
  return Math.round(v.fps30 + ((v.fps60 - v.fps30) * (fps - 30)) / 30);
}
