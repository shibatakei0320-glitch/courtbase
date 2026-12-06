# SwingLab サーバーAPI（courtbase `/api/swinglab/*`）— 開発部

contracts.md §6 の実装説明。すべて JSON。認証は `Authorization: Bearer <token>`。

## 共通
- トークン：32バイトの乱数（base64url）。DB（`SwingAppToken`）には SHA-256 だけ保存。有効期限 30日。
  - スタッフ：無効化・パスワード変更（変更前に発行したトークンは無効）・管理画面の「全端末からログアウト」・仮パスワード発行で失効。
  - 会員：退会（WITHDRAWN）で使えなくなる。
- エラーの形：`{ "error": "<code>", "message": "画面に出せる日本語", ...追加情報 }`

| HTTP | error | 意味 |
|---|---|---|
| 400 | `invalid_input`（`issues: [{path, message}]` つき）/ `invalid_json` / `invalid_code` / `invalid_coach` / `invalid_member` | 入力の誤り |
| 401 | `unauthorized` / `invalid_credentials` | 未ログイン・トークン失効 / メール・パスワード違い |
| 403 | `forbidden` / `must_change_password` / `withdrawn` | 権限がない |
| 404 | `not_found` | 無い、または見る権限がない（存在を知らせない） |
| 413 | `too_large` | 本文が大きすぎる（共有は 4MB まで） |
| 423 | `locked`（`lockedUntil` つき） | スタッフのログイン5回失敗で15分ロック中 |

## ログイン
### 会員（LINE）
1. アプリが端末のブラウザで開く：`GET /api/swinglab/auth/line/start?redirect=swinglab://auth`
   （`redirect` は `swinglab:` で始まるもののみ。それ以外は 400）
2. 既存の LINE ログイン（`/api/line/login` → `/api/line/callback`）を通り、アプリへ戻る：
   - 成功：`swinglab://auth?code=<一回限り・5分>`
   - 失敗：`swinglab://auth?error=<理由>`　`not_member`（LINE が会員につながっていない。アプリからの新規登録はしない）／`withdrawn`／`line`（LINE側のエラー）／`state`（やり直し）／`config`（サーバーに LINE ログイン未設定）
3. `POST /api/swinglab/auth/exchange`
```json
{ "code": "…" }
```
→ `200`
```json
{ "token": "…", "expiresAt": "2027-01-05T11:14:55.762Z", "user": { "kind": "member", "id": "cmx…", "name": "佐藤 健太" } }
```
コードは一度しか使えない（2回目は `400 invalid_code`）。

### コーチ（スタッフ）
`POST /api/swinglab/auth/staff`
```json
{ "email": "coach@example.com", "password": "…" }
```
→ `200 { token, expiresAt, user: { kind: "staff", id, name, role } }`
管理画面と同じ規則（5回失敗で15分ロック → `423 locked`）。`mustChangePassword` のスタッフは `403 must_change_password`（管理画面で変更してもらう）。

### ログアウト（追加）
`POST /api/swinglab/auth/logout`　本文（任意）`{ "pushToken": "ExponentPushToken[…]" }` → このトークンを無効化（スタッフは端末の通知登録も消す）。

## 自分
`GET /api/swinglab/me`
```json
{ "user": { "kind": "member", "id": "cmx…", "name": "佐藤 健太" },
  "children": [{ "id": "cmx…", "name": "鈴木 美咲" }],
  "coaches": [{ "id": "cmx…", "name": "山田 コーチ", "inCharge": true }] }
```
`coaches` は在籍中のスタッフ。本人・子どもの在籍クラスの担当（`inCharge: true`）が先頭。スタッフは `{ "user": { "kind": "staff", id, name, role } }` のみ。

`DELETE /api/swinglab/me/data` → 自分の SwingLab のデータをサーバーから全部消す（取り消せない。courtbase の会員の籍は消さない。ログインは残る）
- 会員（保護者）：自分と子どもの共有（骨格・数値・静止画・書き込み・コメントごと）→ `{ ok, deleted: { shares, comments } }`
- コーチ：自分のコメント・書き込み、通知の登録 → `{ ok, deleted: { comments, pushTokens } }`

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
- 会員：`memberId` は自分か子どもだけ（他人は `403`）。`coachId` を省くと**施設宛て**（在籍中のスタッフ全員が見られる。プッシュは在籍クラスの担当コーチへ）。
- コーチ：`memberId` の会員へ送る（持ち主は会員、作成者＝自分、`coachId`＝自分）。会員（ジュニアは保護者）の LINE に通知。
- 検証：本文は決めた項目のみ（`video`・`audio` など他の項目があれば `400`）。`stills` は最大6枚・各200KB・JPEG のみ（EXIF などの APP1/APP13 はサーバーで取り除く）。`track` は最大900コマ・33点、各コマに決めた項目のみ。`result` は 512KB まで。`note` 500字。本文全体 4MB。
- `result.overall.counts.alert/caution` と `result.confidence.level` を一覧用に取り出して保存。

### 一覧 `GET /api/swinglab/shares?box=inbox|sent|all&status=unread|waiting|all`
任意：`memberId`、`stroke`、`limit`（1〜100、既定50）、`before`（前ページの `nextBefore`）。並びは最終更新の新しい順。
- `box`：会員は inbox＝コーチから届いたもの、sent＝自分（家族）が共有したもの。コーチは inbox＝会員から自分宛て・施設宛て、sent＝自分が会員に送ったもの。
- `unread`：相手側の新しい書き込み（共有・コメント）を開いていない。`waiting`（返信待ち）：相手が最後に書き、自分がまだ返していない。
```json
{ "items": [{
    "id": "cmx…", "memberId": "cmx…", "memberName": "鈴木 美咲", "guardianName": "佐藤 健太",
    "coach": null, "toFacility": true, "from": "member",
    "stroke": "serve", "hand": "right", "view": "side",
    "recordedAt": "…", "createdAt": "…", "updatedAt": "…",
    "counts": { "alert": 2, "caution": 1 }, "confidence": "medium",
    "commentCount": 1, "lastComment": { "excerpt": "ありがとうございます", "at": "…", "by": "member" },
    "unread": true, "waiting": true }],
  "unreadCount": 2, "nextBefore": null }
```
`unreadCount` はその箱の未読数（絞り込み・ページに関係なく。バッジ用）。

### 本体 `GET /api/swinglab/shares/:id`
一覧の項目に加えて `note`、`sharedBy`、`createdBy`、`result`、`track`、`stills: [{ id, t, jpegBase64 }]`、
`comments: [{ id, author: { kind, id, name, asGuardian? }, mine, deleted, body, t, drawing, createdAt }]`（削除されたコメントは `deleted: true, body: null`）。
見る権限がなければ `404`。

### 既読 `POST /api/swinglab/shares/:id/read` → `{ ok: true }`（保存期間の起点＝最終更新は動かさない）

### 取り消し `DELETE /api/swinglab/shares/:id` → `{ ok: true }`
持ち主の家族（本人・保護者）と管理者（OWNER/ADMIN、操作ログに `swinglab.share.admin_delete`）だけ。コーチは `403`。静止画・コメントも一緒に消える。会員が取り消すと共有先コーチにプッシュ「◯◯さんの共有が取り消されました」。

## コメント・書き込み
`POST /api/swinglab/shares/:id/comments`
```json
{ "body": "膝をもう少し曲げてみましょう", "t": 0.5, "drawing": { "color": "cyan", "strokes": [[[0.1, 0.2], [0.3, 0.4]]] } }
```
→ `201 { id, createdAt }`。`body` 2,000字。`drawing` はコーチのみ（会員は `403`）。座標は 0〜1 の画像正規化座標、`strokes` は最大50本・各2,000点。

`DELETE /api/swinglab/shares/:id/comments/:commentId`（追加）→ 自分のコメントだけ消せる（「削除されました」として残る）。

## 通知
- `POST /api/swinglab/push-token { "token": "ExponentPushToken[…]" }`（コーチのみ。会員は `403`、会員への通知は LINE）。`DELETE` で同じ本文を送ると解除。
- コーチのコメント／コーチが送った共有 → 会員（本人の LINE、なければ保護者の LINE）へ `pushLine`。文は `app/src/copy/ja.ts` の `line` と同じ（courtbase 側は `src/lib/swinglab/copy.ts` に写してある）。本人に LINE がなく保護者に届くときは「お子さまの」版。名前・判定・数値・部位・画像は載せない。リンクは `<APP_URL>/swinglab/open?s=<id>`（中身を出さない案内ページ。「アプリで開く」は `swinglab://shares/<id>`。ストアのURLは `SWINGLAB_APP_STORE_URL`／`SWINGLAB_GOOGLE_PLAY_URL`）。
  - 同じ共有への10分以内の連投は1通。21時〜8時（JST）は送らず、毎日の cron で送り先ごとに `morningDigest` でまとめて送る。
- 会員の共有・コメント → コーチへ Expo Push（`https://exp.host/--/api/v2/push/send`）。宛先は選ばれたコーチ（施設宛てなら在籍クラスの担当コーチ）＋そのスレッドでコメントしたコーチ。`DeviceNotRegistered` のトークンは消す。失敗しても API は成功を返す。
- 操作ログ（`AuditLog`、内容は残さない）：`swinglab.login.*`、`swinglab.share.create|delete|admin_delete`、`swinglab.comment.create|delete`、`swinglab.data.delete`、`swinglab.retention.delete`。会員の操作は `staffId` なし・`detail` に `member:<id>`。

## 保存期間（`/api/cron/remind`、毎日）
- 共有：最終更新（共有・コメント）から2年で削除。
- 退会（WITHDRAWN）会員の共有：会員情報の最終更新から30日で削除（退会日の列がないための近似）。
- 期限切れのトークン・ログインコードの掃除。

## 管理画面
`/swinglab-shares`（スクールのメニュー「SwingLab共有」）：件数・日時・宛先・コメント数だけの一覧。中身は出さない。管理者は削除できる（操作ログに残る）。スタッフは自分宛て・施設宛て・自分が送ったものだけ。

## テーブル
`SwingAppToken`、`SwingAuthCode`、`SwingShare`（持ち主 `memberId`、`sharedByMemberId`、`createdByStaffId`、`coachId`、`toFacility`、条件、`result`/`track` JSON、件数・信頼度、既読・最後の書き込み時刻、LINE 通知の印）、`SwingStill`（JPEG bytea）、`SwingComment`、`SwingPushToken`。マイグレーション `prisma/migrations/20261206090000_swinglab`。

## まだ無いもの（contracts.md に無いため未実装）
- 同意の記録（規約の版・「コーチからの受け取り」・「静止画の共有」・保護者の子ども同意）。いまはコーチ→会員の送付を受け取り設定で止められない。
- 静止画の署名付きURL（いまは本体の JSON に base64 で入れて返す）。
