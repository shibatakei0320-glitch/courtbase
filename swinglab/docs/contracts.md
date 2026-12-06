# 部署間の取り決め（インターフェース）

研究部と開発部が並行して作業できるよう、データの形をここで固定する。変更したいときはCEOに申し送る。

## 1. 骨格データ（開発部の姿勢推定が出すもの）
```ts
type PoseFrame = {
  t: number;                 // 秒
  landmarks: { x: number; y: number; z: number; visibility: number }[]; // MediaPipe 33点（画像正規化座標）
  world?: { x: number; y: number; z: number }[];                      // MediaPipe ワールド座標（m, 腰中心）
};
type PoseTrack = { fps: number; width: number; height: number; frames: PoseFrame[] };
```

## 2. 撮影条件
`stroke`: `"serve" | "forehand" | "backhand_one" | "backhand_two"`、`hand`: `"right" | "left"`、`view`: `"side" | "back" | "front"`。

## 3. 指標カタログ（開発部が計算、研究部が判定ルールに使う）
| metric id | 意味 | 単位 | 主な場面 |
|---|---|---|---|
| `front_knee_flexion_max` | 構え〜トロフィー/踏み込みでの前脚の膝の最大屈曲（180°−膝角度） | deg | serve, groundstroke |
| `knee_extension_range` | 最大屈曲から打球までに伸ばした量 | deg | serve |
| `trunk_lateral_tilt_max` | 体幹（両肩中点−両腰中点）の鉛直からの最大側方傾き | deg | serve (back/front view) |
| `trunk_extension_max` | 体幹の後方への最大の反り（side view） | deg | serve |
| `shoulder_abduction_at_impact` | 打球時の利き腕の上腕と体幹のなす角 | deg | serve |
| `elbow_below_shoulder_at_trophy` | トロフィー時に利き肘が肩の線より下がっている量（体幹長比） | ratio | serve |
| `elbow_flexion_at_impact` | 打球時の肘の曲がり（180°−肘角度） | deg | all |
| `wrist_lead_at_impact` | 打球時に手首が肘より遅れている（肘から出る）量（前腕長比、正＝肘先行） | ratio | backhand_one |
| `hip_shoulder_separation_max` | 骨盤と肩の回転角の最大差（ワールド座標の水平面） | deg | all |
| `sequence_order_score` | 骨盤→体幹→上腕→前腕→手 の角速度ピークの順序の正しさ（0〜1） | score | all |
| `sequence_gap_ms` | 隣り合う部位のピーク時刻の差（配列） | ms | all |
| `speed_gain_ratio` | 遠位の部位のピーク速度 / 近位の部位のピーク速度（各段） | ratio | all |
| `arm_dominance_index` | 手首速度に対する体幹回転の寄与の小ささ（腕打ちの度合い、0〜1） | score | all |
| `pose_confidence` | 主要関節の可視度の平均と欠損率から求めた信頼度（0〜1） | score | all |
研究部が別の指標を必要とする場合は、`rules.json` の `metrics` に `"status": "proposed"` で追加し、計算方法を書く。

## 4. 場面（フェーズ）
`ready` / `loading`（溜め・トロフィー）/ `acceleration` / `impact` / `follow_through`。打球の瞬間は「手首の速度が最大の付近」で推定し、ユーザーが手で直せる。

## 5. 判定ルール `swinglab/app/src/analysis/rules.json`
```jsonc
{
  "version": "1.0.0",
  "metrics": [{ "id": "...", "status": "catalog|proposed", "computation": "..." }],
  "rules": [{
    "id": "serve_low_knee_flexion",
    "strokes": ["serve"],
    "views": ["side", "front"],          // 測れる撮影方向
    "category": "injury",               // injury | efficiency
    "bodyRegion": "shoulder",           // shoulder | elbow | wrist | lower_back | knee | hip | whole_chain
    "metric": "front_knee_flexion_max",
    "direction": "below",               // below: 値が小さいと問題 / above: 大きいと問題
    "caution": 15, "alert": 8,          // アプリの目安値（2D推定用）
    "minConfidence": 0.6,
    "evidence": ["elliott2003"],
    "literatureFinding": "論文で示されたこと（数値は論文のまま）",
    "appThresholdRationale": "アプリの目安値をこう置いた理由",
    "coachingCue": "改善の方向（ライティング部が文言化する元）"
  }],
  "references": [{ "id": "elliott2003", "authors": "...", "year": 2003, "title": "...", "journal": "...", "volume": "6", "issue": "1", "pages": "76-87", "doi": "...", "verified": true }]
}
```
判定の結果は `ok`（問題なし）/ `caution`（注意）/ `alert`（要確認）/ `unknown`（測れない・信頼度不足）。
