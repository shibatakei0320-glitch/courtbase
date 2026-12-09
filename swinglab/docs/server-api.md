# SwingLab サーバーAPI（courtbase `/api/swinglab/*`）— 開発部

contracts.md §6 の実装説明。すべて JSON。認証は `Authorization: Bearer <token>`。

## 共通
- トークン：32バイトの乱数（base64url）。DB（`SwingAppToken`）には SHA-256 だけ保存。有効期限 30日。
  - スタッフ：無効化・パスワード変更（変更前に発行したトークンは無効）・管理画面の「全端末からログアウト」・仮パスワード発行で失効。
  - 会員：退会（WITHDRAWN）で使えなくなる。
- エラーの形：`{ "error": "<code>", "message": "画面に出せる日本語", ...追加情報 }`

| HTTP | error | 意味 |
|---|---|---|
| 400 | `invalid_input`（`issues: [{path, message}]` つき）/ `invalid_json` / `invalid_code` / `invalid_coach` / `invalid_member` / `invalid_pkce` / `invalid_state` | 入力の誤り |
| 401 | `unauthorized` / `invalid_credentials` | 未ログイン・トークン失効 / メール・パスワード違い |
| 403 | `forbidden` / `must_change_password` / `withdrawn` / `consent_required` / `junior_read_only` / `not_coach` | 権限がない（`junior_read_only`：18歳未満の本人のトークンでの書き込み） |
| 404 | `not_found` | 無い、または見る権限がない（存在を知らせない） |
| 413 | `too_large` | 本文が大きすぎる（共有は 4MB まで） |
| 423 | `locked`（`lockedUntil` つき） | スタッフのログイン5回失敗で15分ロック中 |

## ログイン
### 会員（LINE）
PKCE（RFC 7636、S256 のみ）が必須。アプリは端末内で `code_verifier`（43〜128文字の `[A-Za-z0-9-._~]`、32バイト以上の乱数を base64url にしたもの）を作り、
`code_challenge = BASE64URL(SHA256(code_verifier))`（43文字、`=` なし）を送る。verifier はログインが終わるまで端末内（SecureStore など）にだけ持つ。

1. アプリが端末のブラウザで開く：
   `GET /api/swinglab/auth/line/start?redirect=swinglab://auth&code_challenge=<43文字>&code_challenge_method=S256&state=<任意>`
   - `redirect` は `swinglab:` で始まるもののみ（それ以外は `400 invalid_redirect`）。
   - `code_challenge` がない・形が違う・`code_challenge_method` が `S256` でない → `400 invalid_pkce`。
   - `state`（任意、16〜128文字の `[A-Za-z0-9_-]`）はアプリへ戻すときにそのまま付けて返す。形が違えば `400 invalid_state`。アプリは自分が開始したログインの state と一致するときだけ続ける。
2. 既存の LINE ログイン（`/api/line/login?app=1` → `/api/line/callback`）を通り、アプリへ戻る：
   - 成功：`swinglab://auth?code=<一回限り・5分>&state=<送った state>`
   - 失敗：`swinglab://auth?error=<理由>&state=<送った state>`　`not_member`（LINE が会員につながっていない。アプリからの新規登録はしない）／`withdrawn`／`line`（LINE側のエラー）／`state`（やり直し）／`config`（サーバーに LINE ログイン未設定）
   - サーバー内部：`code_challenge` は署名付き Cookie（10分）で運び、`/api/line/login?app=1` で LINE の state と結びつける。callback は LINE の state が一致したときだけアプリへ返し、challenge をコードの行（`SwingAuthCode.codeChallenge`）に保存する。`?app=1` なしの Web のログインでは、残っているアプリ用 Cookie を消す（Web のログインがアプリへ戻されない）。
3. `POST /api/swinglab/auth/exchange`
```json
{ "code": "…", "codeVerifier": "…" }
```
→ `200`
```json
{ "token": "…", "expiresAt": "2027-01-05T11:14:55.762Z",
  "user": { "kind": "member", "id": "cmx…", "name": "佐藤 健太", "minor": false, "readOnly": false } }
```
- コードは一度しか使えない（2回目は `400 invalid_code`）。`codeVerifier` がない → `400 invalid_input`。
- `codeVerifier` が challenge と合わない → `400 invalid_code`（そのコードは使用済みになる。操作ログ `swinglab.login.pkce_failed`）。
- `minor`：18歳未満の本人。`readOnly`：閲覧のみのアカウント（下の「18歳未満の本人」）。
- 今後の検討：Universal Links／App Links（https の戻り先）にすると横取り自体が起きにくくなる（公開前に会社ドメインが決まってから）。

### コーチ（スタッフ）
`POST /api/swinglab/auth/staff`
```json
{ "email": "coach@example.com", "password": "…" }
```
→ `200 { token, expiresAt, user: { kind: "staff", id, name, role, canCoach } }`
`canCoach`：会員への送付・コメントができるか（オーナーか有効なクラスの担当コーチ）。`false` のスタッフが送付・コメントすると `403 not_coach`。担当クラスの変更で変わるので、アプリは `/me` で読み直す。
管理画面と同じ規則（5回失敗で15分ロック → `423 locked`）。`mustChangePassword` のスタッフは `403 must_change_password`（管理画面で変更してもらう）。

### ログアウト（追加）
`POST /api/swinglab/auth/logout`　本文（任意、4KB まで。超える・形が違う本文は無視）`{ "pushToken": "ExponentPushToken[…]" }` → このトークンを無効化（スタッフは端末の通知登録も消す）。

## 自分
`GET /api/swinglab/me`
```json
{ "user": { "kind": "member", "id": "cmx…", "name": "佐藤 健太", "minor": false, "readOnly": false },
  "children": [{ "id": "cmx…", "name": "鈴木 美咲" }],
  "coaches": [{ "id": "cmx…", "name": "山田 コーチ", "inCharge": true }] }
```
`coaches` は在籍中のオーナーと、有効なクラスの担当コーチだけ（CEO決定 S6。事務・担当クラスのない管理者は出ない）。本人・子どもの在籍クラスの担当（`inCharge: true`）が先頭。`children` は**18歳未満の子だけ**（下の「家族の範囲」）。スタッフは `{ "user": { "kind": "staff", id, name, role, canCoach } }` のみ（`canCoach` はログインの説明を参照）。

`DELETE /api/swinglab/me/data` → 自分の SwingLab のデータをサーバーから全部消す（取り消せない。courtbase の会員の籍は消さない。ログインは残る）
- 会員（保護者）：自分と18歳未満の子どもの共有（骨格・数値・静止画・書き込み・コメントごと）→ `{ ok, deleted: { shares, comments } }`
- コーチ：自分のコメント・書き込み、通知の登録 → `{ ok, deleted: { comments, pushTokens } }`

### 18歳未満の本人（CEO決定 S2／P2、仕様4.5：閲覧のみ）
子ども本人の LINE でログインしたトークン（`user.readOnly: true`）では：
- できる：`GET /me`、`GET /me/consent`、共有の一覧・本体、`POST /shares/:id/read`（既読）、`POST /auth/logout`
- できない（`403 junior_read_only`）：`POST /shares`、`DELETE /shares/:id`、`POST /shares/:id/comments`、`DELETE /shares/:id/comments/:commentId`、`PUT /me/consent`、`DELETE /me/data`
- 共有・コメント・取り消し・データ削除は保護者のアカウントから行う。

### 家族の範囲（CEO決定 S8）
- 保護者が子どもの代わりに共有の作成・同意の確認と変更・取り消し・データ削除・閲覧（一覧・本体・コメント）をできるのは、**18歳未満の子だけ**。
- 保護者とひも付いていても**18歳以上の子は本人の扱い**：保護者の `/me` の `children` に出ず、その子の `memberId` を指定すると共有作成は `403`、同意・本体・取り消し・コメントは `404`。一覧にも出ない。その子の共有の `guardianName` は `null`、コーチからの LINE は本人の LINE だけに送る（保護者に回さない）。
- 18歳の判定は同意と同じ（生年月日〔JST〕から。生年月日がなく保護者がひも付いていれば未成年とみなす）。誕生日を過ぎた時点で自動的に切り替わる。それまでに保護者が共有したものは子どもの持ち物として残り、本人のアカウントで見る・取り消す。
- courtbase 全体の家族機能（欠席連絡・振替予約など、`src/lib/family.ts`）は変えていない。SwingLab だけ `src/lib/swinglab/shares.ts` の `swingFamilyOf` で絞る。

## 共有
### 作る `POST /api/swinglab/shares`
```json
{
  "memberId": "cmx…",
  "coachId": "cmx…",
  "stroke": "serve", "hand": "right", "view": "side",
  "recordedAt": "2026-12-01T10:00:00+09:00",
  "result": { "engineVersion": "…", "overall": { "counts": { "alert": 2, "caution": 1, "ok": 3, "unknown": 0 } }, "confidence": { "level": "medium" } },
  "track": { "fps": 60, "width": 1080, "height": 1920, "frames": [{ "t": 0, "landmarks": [{ "x": 0.5, "y": 0.5, "z": 0, "visibility": 0.9 }] }] },
  "stills": [{ "t": 0.5, "jpegBase64": "/9j/4AAQ…" }],
  "note": "見てください"
}
```
→ `201 { "id": "cmx…" }`
- 会員：`memberId` は自分か18歳未満の子どもだけ（他人・18歳以上の子は `403`）。`coachId` は `/me` の `coaches` の範囲だけ（それ以外は `400 invalid_coach`）。`coachId` を省くと**施設宛て**（見られるのは担当クラスを持つスタッフ＝コーチとオーナーだけ。プッシュは在籍クラスの担当コーチへ）。18歳未満の本人のトークンは `403 junior_read_only`。
- コーチ：`memberId` の会員へ送る（持ち主は会員、作成者＝自分、`coachId`＝自分）。送れるのはオーナーと有効なクラスの担当コーチだけ（CEO決定。範囲外のスタッフは `403 not_coach`）。会員（ジュニアは保護者）の LINE に通知。
- 検証：本文は決めた項目のみ（`video`・`audio` など他の項目があれば `400`）。`stills` は最大6枚・各200KB・JPEG のみ（EXIF などの APP1/APP13 と COM はサーバーで取り除く。セグメントが読めない想定外の形の JPEG は `400`）。`track` は最大900コマ・33点、各コマに決めた項目のみ。`result` は 512KB まで、中の文字列は1つ2,000字まで・入れ子は12段まで（超えると `400`。base64 の動画・音声・画像を入れさせない）。`note` 500字。本文全体 4MB（上限を超えた時点で読むのをやめる）。
- 一覧用の件数（`alert`・`caution`・`reference`）と `result.confidence.level` を取り出して保存。件数は `result.injuryRisks`・`result.efficiency` の判定から数え直す：`caution`/`alert` のうち確かめ待ちのルール（`pendingVerification: true`、項目が無い古い結果は `ruleId` が `serve_trunk_extension`・`serve_trunk_lateral_tilt`）は `reference`（参考）に数える（ゲート3 D1／D12）。判定の配列が無い結果は `result.overall.counts` の `alert`・`caution`・`reference` をそのまま使う。
- 既に保存済みの共有も、マイグレーション `20261207090000_swinglab_reference_count` で同じ数え方で数え直した（判定の配列が無いものはそのまま）。

### 一覧 `GET /api/swinglab/shares?box=inbox|sent|all&status=unread|waiting|all`
任意：`memberId`、`stroke`、`limit`（1〜100、既定50）、`before`（前ページの `nextBefore`）。並びは最終更新の新しい順。
- `box`：会員は inbox＝コーチから届いたもの、sent＝自分（家族）が共有したもの。コーチは inbox＝会員から自分宛て・施設宛て（施設宛ては担当クラスを持つスタッフとオーナーだけ）、sent＝自分が会員に送ったもの。
- `unread`：相手側の新しい書き込み（共有・コメント）を開いていない。`waiting`（返信待ち）：相手が最後に書き、自分がまだ返していない。
```json
{ "items": [{
    "id": "cmx…", "memberId": "cmx…", "memberName": "鈴木 美咲", "guardianName": "佐藤 健太",
    "coach": null, "toFacility": true, "from": "member",
    "stroke": "serve", "hand": "right", "view": "side",
    "recordedAt": "…", "createdAt": "…", "updatedAt": "…",
    "counts": { "alert": 2, "caution": 1, "reference": 1 }, "confidence": "medium",
    "commentCount": 1, "lastComment": { "excerpt": "ありがとうございます", "at": "…", "by": "member" },
    "unread": true, "waiting": true }],
  "unreadCount": 2, "nextBefore": null }
```
`unreadCount` はその箱の未読数（絞り込み・ページに関係なく。バッジ用）。

### 本体 `GET /api/swinglab/shares/:id`
一覧の項目に加えて `note`、`sharedBy`、`createdBy`、`result`、`track`、`stills: [{ id, t, jpegBase64 }]`、
`comments: [{ id, author: { kind, id, name, asGuardian? }, mine, deleted, body, t, drawing, createdAt }]`（削除されたコメントは `deleted: true, body: null`）。
見る権限がなければ `404`。
見られるのは：会員＝本人と18歳未満の子どもの共有。スタッフ＝自分宛て・自分が送ったもの、施設宛ては**担当クラス（有効なクラスの担当）を持つスタッフとオーナーだけ**（CEO決定。事務・担当クラスのない管理者は `404`。管理画面の「SwingLab共有」一覧の件数・日時の表示と管理者の取り消しは従来どおり）。

### 既読 `POST /api/swinglab/shares/:id/read` → `{ ok: true }`（保存期間の起点＝最終更新は動かさない）

### 取り消し `DELETE /api/swinglab/shares/:id` → `{ ok: true }`
持ち主本人・保護者（持ち主が18歳未満のときだけ）と管理者（OWNER/ADMIN、操作ログに `swinglab.share.admin_delete`）だけ。コーチは `403`。静止画・コメントも一緒に消える。会員が取り消すと共有先コーチにプッシュ「◯◯さんの共有が取り消されました」。

## コメント・書き込み
`POST /api/swinglab/shares/:id/comments`
```json
{ "body": "膝をもう少し曲げてみましょう", "t": 0.5, "drawing": { "color": "cyan", "strokes": [[[0.1, 0.2], [0.3, 0.4]]] } }
```
→ `201 { id, createdAt }`。スタッフはオーナーと有効なクラスの担当コーチだけ書ける（範囲外は `403 not_coach`。見る権限がなければ先に `404`。自分のコメントの削除は範囲外になっても可）。`body` 2,000字。`drawing` はコーチのみ（会員は `403`）。座標は 0〜1 の画像正規化座標、`strokes` は最大50本・各2,000点。

`DELETE /api/swinglab/shares/:id/comments/:commentId`（追加）→ 自分のコメントだけ消せる（「削除されました」として残る）。

## 同意（`SwingConsent`、CEO決定）
会員ごとに1行：規約の版と日時、「コーチからの送付を受け取る」、「静止画を共有に含める」、18歳未満は同意した保護者の会員IDと日時。変更の履歴は操作ログ `swinglab.consent.update`（変えた項目と値）。
- 18歳未満：生年月日（JST）から判定。生年月日がなく保護者がひも付いていれば未成年とみなす。
- 記録がないときの既定：受け取りオフ、静止画は成人オン・未成年オフ、保護者の同意なし。

`GET /api/swinglab/me/consent?memberId=<子どものID>`（省略時は自分。家族以外・18歳以上の子は 404。会員のトークンのみ）
```json
{ "consent": { "memberId": "cmx…", "minor": true, "termsVersion": "2026-12", "termsAgreedAt": "…",
  "receiveFromCoach": false, "shareStills": false,
  "guardianConsent": { "guardianId": "cmx…", "at": "…" }, "canShare": true, "updatedAt": "…" } }
```
`PUT /api/swinglab/me/consent`（送った項目だけ変わる。`termsVersion` を送ると同意日時も記録）
```json
{ "memberId": "cmx…", "guardianConsent": true, "termsVersion": "2026-12", "shareStills": false, "receiveFromCoach": true }
```
→ `{ consent, revokedShares }`
- 18歳未満の本人のトークンで変えると `403`（保護者が行う）。
- `guardianConsent` は保護者が18歳未満の子どもの分にだけ付けられる（それ以外は `400`）。`false` にすると、その子の共有をすべて取り消し（サーバーから削除）、受け取りもオフにする。

強制（エラーは `consent_required`）：
| 場面 | 条件 | 結果 |
|---|---|---|
| 会員の共有作成 | 18歳未満で保護者の同意がない | 403 |
| 会員の共有作成 | 静止画の共有に同意していないのに `stills` を含む | 400 |
| コーチ→会員の送付 | 受け取りを許可していない（未成年は保護者の同意も必要） | 403 |
| コーチ→会員の送付 | その会員が静止画に同意していないのに `stills` を含む | 400 |
| コーチのコメント | コーチから送った共有で、会員が受け取りを許可していない | 403 |

会員から共有されたものへのコーチの返信は、会員が相談したものなので受け取り設定に関係なく書ける（LINE 通知も届く）。
`DELETE /me/data` は同意の記録は消さない（同意の証跡として残す）。

## 通知
- `POST /api/swinglab/push-token { "token": "ExponentPushToken[…]" }`（コーチのみ。会員は `403`、会員への通知は LINE）。`DELETE` で同じ本文を送ると解除。
- コーチのコメント／コーチが送った共有 → 会員（本人の LINE、なければ保護者の LINE。保護者へ回すのは18歳未満の子だけ：S8）へ `pushLine`。文は `app/src/copy/ja.ts` の `line` と同じ（courtbase 側は `src/lib/swinglab/copy.ts` に写してある）。本人に LINE がなく保護者に届くときは「お子さまの」版。名前・判定・数値・部位・画像は載せない。リンクは `<APP_URL>/swinglab/open?s=<id>`（中身を出さない案内ページ。「アプリで開く」は `swinglab://shares/<id>`。ストアのURLは `SWINGLAB_APP_STORE_URL`／`SWINGLAB_GOOGLE_PLAY_URL`）。
  - 同じ共有への10分以内の連投は1通。21時〜8時（JST）は送らず、毎日の cron で送り先ごとに `morningDigest` でまとめて送る。
- 会員の共有・コメント → コーチへ Expo Push（`https://exp.host/--/api/v2/push/send`）。宛先は選ばれたコーチ（施設宛てなら在籍クラスの担当コーチ）＋そのスレッドでコメントしたコーチ。`DeviceNotRegistered` のトークンは消す。失敗しても API は成功を返す。
- 操作ログ（`AuditLog`、内容は残さない）：`swinglab.login.*`（`swinglab.login.pkce_failed` を含む）、`swinglab.share.create|delete|admin_delete`、`swinglab.comment.create|delete`、`swinglab.data.delete`、`swinglab.retention.delete`。会員の操作は `staffId` なし・`detail` に `member:<id>`。

## 保存期間（`/api/cron/remind`、毎日）
- 共有：最終更新（共有・コメント）から2年で削除。
- 退会（WITHDRAWN）会員の共有：会員情報の最終更新から30日で削除（退会日の列がないための近似）。
- 期限切れのトークン・ログインコードの掃除。

## 管理画面
`/swinglab-shares`（スクールのメニュー「SwingLab共有」）：件数・日時・宛先・コメント数だけの一覧。中身は出さない。管理者は削除できる（操作ログに残る）。スタッフは自分宛て・施設宛て・自分が送ったものだけ。

## テーブル
`SwingAppToken`、`SwingAuthCode`、`SwingShare`（持ち主 `memberId`、`sharedByMemberId`、`createdByStaffId`、`coachId`、`toFacility`、条件、`result`/`track` JSON、件数・信頼度、既読・最後の書き込み時刻、LINE 通知の印）、`SwingStill`（JPEG bytea）、`SwingComment`、`SwingPushToken`、`SwingConsent`。マイグレーション `prisma/migrations/20261206090000_swinglab`、`20261206120000_swinglab_consent`。

## まだ無いもの
- 静止画の署名付きURL（いまは本体の JSON に base64 で入れて返す）。
