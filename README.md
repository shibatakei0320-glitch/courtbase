# PICKLELAND（pickleland-tnc）

ピックルボール施設の **会員向け予約サイト＋管理画面**。CourtBase（pickleland）を発展させた新プロジェクトです。

| URL | 内容 |
|---|---|
| `/` | トップ（ヒーロー・直近スケジュール・はじめての方へ・料金・アクセス） |
| `/schedule` `/schedule/[id]` | 空き状況・予約 |
| `/plans` | 料金プラン（月額＝自動課金、回数券＝都度決済） |
| `/signup` `/login` `/forgot-password` | 会員登録・ログイン・パスワード再設定 |
| `/my` | マイページ（予約・キャンセル・オンライン決済・チケット残・LINE連携・通知設定） |
| `/admin/*` | 管理画面（スケジュール・予約・会員・売上・マスタ・スタッフ・通知履歴・操作ログ・設定） |

## 主な仕様
- 予約時の支払い: 月額会員＝無料 / チケットが足りれば消費 / それ以外は未払い（マイページからオンライン決済 or 当日受付）
- 会員キャンセルは期限（設定値）まで。チケットは返却、オンライン支払済みは「要返金」として管理画面に表示
- 窓口登録済み会員は、同じメールアドレスで会員登録（またはパスワード再設定）するとWebアカウントに紐づく
- 通知（予約・キャンセル・中止・前日リマインド・決済完了）をメール／LINEで送信。結果は「通知履歴」に記録

## 環境変数
| 変数 | 必須 | 用途 |
|---|---|---|
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | ✓ | PostgreSQL（Vercel×Neon 連携で自動設定） |
| `SMTP_URL` / `MAIL_FROM` | 推奨 | メール送信（例: Resend 無料枠 `smtps://resend:APIキー@smtp.resend.com:465`） |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | 任意 | オンライン決済。Webhook URL: `/api/stripe/webhook`（イベント: checkout.session.completed, invoice.paid, customer.subscription.*）。Stripe のカスタマーポータルを有効化しておく |
| `LINE_CHANNEL_ACCESS_TOKEN` / `LINE_CHANNEL_SECRET` / `NEXT_PUBLIC_LINE_ADD_URL` | 任意 | LINE公式アカウント通知。Webhook URL: `/api/line/webhook` |
| `CRON_SECRET` | 推奨 | 前日リマインド（Vercel Cron が毎日18:00 JSTに `/api/cron/reminders` を呼ぶ） |
| `APP_URL` | 任意 | 独自ドメイン時の公開URL |

未設定の機能は自動で「準備中」表示になり、サイトは動作します。

## ローカル開発
```bash
npm install && npx prisma migrate deploy
SEED_DEMO=1 npm run db:seed   # 管理: owner@example.com / ChangeMe123、会員: member1@example.com / Member1234
npm run dev
```

## 公開（無料: Vercel Hobby + Neon Free）
1. Vercel で本リポジトリを Import → Project Name `pickleland-tnc` → Create Project
2. Storage → Neon（Free）を作成して Connect → Redeploy
3. `/admin/setup` で最初のオーナーを登録 → `/admin/settings` で施設名・運営会社名・住所などを設定
