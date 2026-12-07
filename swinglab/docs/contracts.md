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

## 6. サーバーAPI（courtbase `/api/swinglab/*`、JSON、ゲート2で固定）
認証はアプリ用のトークン（`Authorization: Bearer <token>`）。トークンは DB に SHA-256 のみ保存（既存のセッションと同じ考え方）。
- 会員: `GET /api/swinglab/auth/line/start?redirect=swinglab://auth&code_challenge=<S256>&code_challenge_method=S256&state=<任意>` → 既存の LINE ログイン → `swinglab://auth?code=<一回限り・5分>&state=<送った state>` → `POST /api/swinglab/auth/exchange {code, codeVerifier}` → `{token, user: {kind, id, name, minor, readOnly}}`
  PKCE は必須（ゲート3 S1）。challenge なし・S256 以外は 400 `invalid_pkce`。verifier 違いは 400 `invalid_code`（コードは使用済みになる）。
- コーチ（スタッフ）: `POST /api/swinglab/auth/staff {email, password}` → `{token, user}`（既存の5回失敗ロックを使う）
- `GET /api/swinglab/me` → `{ user: { kind: "member"|"staff", id, name, minor?, readOnly? /* 会員 */, role?, canCoach? /* スタッフ：送付・コメントができるか */ }, children?: [{id,name}] /* 18歳未満の子だけ */, coaches?: [{id,name}] }`
- 家族の範囲（CEO決定 S8）：保護者が代わりに共有の作成・同意の変更・取り消し・削除・閲覧をできるのは18歳未満の子だけ。保護者とひも付いていても18歳以上の子は本人の扱い（保護者からは共有作成 403、同意・本体・取り消し・コメントは 404、一覧に出ない、`guardianName` は null、LINE は本人だけ）。
- 18歳未満の本人のトークン（`readOnly: true`、ゲート3 S2/P2）は閲覧のみ：一覧・本体・既読・同意の確認・ログアウトは可。共有の作成・取り消し、コメントの作成・削除、同意の変更、データ削除は 403 `junior_read_only`（保護者のアカウントで行う）。
- `/me` の `coaches` と共有の `coachId` は、在籍中のオーナーと有効なクラスの担当コーチだけ（CEO決定 S6。範囲外の `coachId` は 400 `invalid_coach`）。スタッフからの送付（コーチ→会員）とコメントも同じ範囲だけで、範囲外のスタッフは 403 `not_coach`（管理画面の一覧・管理者の取り消しは従来どおり）。
- 施設宛て（`coachId` なし）の共有を見られるのは、担当クラスを持つスタッフ（コーチ）とオーナーだけ（CEO決定）。管理画面の件数・日時の一覧と管理者の取り消しは従来どおり。
- `POST /api/swinglab/shares` 本文 `{ memberId, coachId?, stroke, hand, view, recordedAt, result /* 解析結果JSON */, track /* 間引いたPoseTrack */, stills: [{ t, jpegBase64 }] /* 最大6枚・各200KB以下 */, note? }` → `{ id }`
  ※ 動画・音声は受け付けない。会員は自分か18歳未満の子（保護者→子）の memberId だけ。
- `GET /api/swinglab/shares?box=inbox|sent|all&status=unread|waiting|all` → 一覧（判定の件数 `counts: {alert, caution, reference}`、ストローク、日時、未読）。件数はサーバーが `result.injuryRisks`/`efficiency` から数え直し、確かめ待ちのルールの注意・要確認は `reference`（古い結果は ruleId で判断：D12）。本体の `counts` も同じ
- `GET /api/swinglab/shares/:id` → 本体＋コメント＋書き込み
- `POST /api/swinglab/shares/:id/comments { body, t?, drawing? /* {color:"magenta"|"cyan"|"lime", strokes:[[x,y]...] 正規化座標} */ }`
- `POST /api/swinglab/shares/:id/read`
- `DELETE /api/swinglab/shares/:id`（共有した本人・保護者・管理者）／ `DELETE /api/swinglab/me/data`（自分のSwingLabデータを全部消す）
- 通知: コーチのコメント → 会員（保護者）へ LINE（既存の lineTo/pushLine、名前・判定・数値を載せない）。会員の共有・返信 → コーチへアプリのプッシュ（Expo Push、トークンは `POST /api/swinglab/push-token`）。
- 保存期間: 最終更新から2年で自動削除（既存の cron に追加）。
- 同意（CEO決定）: `GET /api/swinglab/me/consent?memberId=`（省略時は自分。保護者は子どもの分も）→ `{ consent: { memberId, minor, termsVersion, termsAgreedAt, receiveFromCoach, shareStills, guardianConsent: {guardianId, at} | null, canShare, updatedAt } }`
  `PUT /api/swinglab/me/consent { memberId?, termsVersion?, receiveFromCoach?, shareStills?, guardianConsent? }` → `{ consent, revokedShares }`。18歳未満の設定は保護者だけが変えられ、`guardianConsent` は保護者が子どもの分に付ける（false で子どもの共有をすべて取り消す）。記録がないときの既定：受け取りオフ、静止画は成人オン・未成年オフ。
  強制: 会員の共有で18歳未満かつ保護者の同意なし → 403 `consent_required`、静止画の共有に同意なしで `stills` を含む → 400 `consent_required`。コーチ→会員の送付、およびコーチから送った共有へのコメントは、受け取りを許可していない会員には 403 `consent_required`（会員から共有されたものへの返信は受け取り設定に関係なく書ける）。
