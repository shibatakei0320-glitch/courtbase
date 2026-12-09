# SwingLab アプリ（Expo / React Native）

テニスのスイング動画をスマホの中で解析し、「怪我につながりやすい動きの傾向」と「運動連鎖の効率」を示すアプリ。
体制・共通ルールは `../COMPANY.md`、データの取り決めは `../docs/contracts.md` を参照。

- Expo SDK 58 / React Native 0.88 / TypeScript / expo-router
- 姿勢推定: `@mediapipe/tasks-vision`（PoseLandmarker、VIDEO モード）を **WebView の中で** 動かす。モデルと WASM はアプリに同梱（実行時にネットへ取りに行かない）
- 解析エンジン: `src/analysis/`（純粋 TypeScript、vitest でテスト）

## 構成

```
app/
  src/app/                 画面（expo-router）。ゲート1は開発用の確認画面 index.tsx だけ
  src/analysis/            解析エンジン（React Native に依存しない）
    types.ts               PoseTrack・条件・rules.json・結果の型（contracts.md と一致）
    smoothing.ts           欠損の線形補間（既定 0.2 秒まで）＋ 2次 Butterworth のゼロ位相ローパス（既定 min(12Hz, 0.4×fps)）
    phases.ts              場面推定（打球＝利き手首の速度最大、サーブのトロフィー＝前膝の最大屈曲 など）
    kinematics.ts          運動連鎖（骨盤→体幹→上腕→前腕→手 の角速度ピーク、順序・間隔・受け渡し・腕打ち度）
    metrics.ts             指標カタログ（contracts.md 3章）＋ rules.json の提案指標
    rules.ts               rules.json の形の確認と判定（ok / caution / alert / unknown）
    engine.ts              入口 analyzeSwing(track, conditions, rules, options)
    defaultRules.ts        研究部の rules.json を読み込む
    rules.json             ※研究部の担当ファイル（開発部は読むだけ）
    __tests__/             vitest。合成骨格データ（fixtures/synth.ts）と実際の MediaPipe 出力の断片
  src/pose/
    web/pose.template.html WebView で開くページのひな形
    web/pose-runner.js     WebView / ブラウザ共通の推定ランナー（依存なしの JS）
    protocol.ts            WebView とのメッセージの型
    poseAssets.ts          同梱アセットを端末のアプリ領域へそろえる・動画の受け渡し
    PoseEstimator.tsx      WebView を隠して置き、estimate(videoUri) で PoseTrack を返す部品
  src/theme.ts             ※デザイン部の担当ファイル
  src/copy/ja.ts           ※ライティング部の担当ファイル
  scripts/
    build-pose-assets.mjs  同梱アセット（assets/pose/）を作る
    verify-pose-web.cjs    pose.html を Chromium（Playwright）で開いて推定を確かめる
  assets/pose/             生成物（git に入れない）
```

### 解析エンジンの使い方

```ts
import { analyzeSwing } from '@/analysis';
import { defaultRules } from '@/analysis/defaultRules';

const result = analyzeSwing(track, { stroke: 'serve', hand: 'right', view: 'side' }, defaultRules, {
  impactFrame: undefined, // ユーザーが打球コマを直したときに指定
});
// result.overall / injuryRisks / efficiency / chain / phases / keyFrames / metrics / confidence
```

- 2D とワールド座標の使い分け: 画像の面に乗る量（真横の膝・体幹の反り、真後ろ／正面の体幹の左右傾き・肩外転・トロフィーの肘の高さ）は 2D。
  奥行きに隠れる量（真横からの肩外転、骨盤と肩の回転差、運動連鎖の角速度、肘の屈曲）は MediaPipe のワールド座標。どちらでも測れなければ `unknown`（`reason` つき）。
- 各指標に `confidence`（関節の可視度・欠損・座標の種類・fps から）を付け、ルールの `minConfidence` 未満は `unknown`（`low_confidence`）。
  全体の `pose_confidence` が 0.4 未満なら判定を出さない（`confidence.suppressed = true`、全ルール `unknown`）。
- 配列の指標（`sequence_gap_ms`、`speed_gain_ratio`）は、ルールに `index` / `aggregate` がなければ悪い側（below → 最小、above → 最大）で判定。
- 人物が見つからないコマは PoseTrack で `landmarks: []` として表す。

### 姿勢推定（WebView）の流れ

1. 起動時に `assets/pose/*`（pose.html、WASM、モデル）をアプリの document フォルダ `swinglab-pose/` にコピー（バージョンが変わったときだけ）
2. WebView が `file://…/swinglab-pose/pose.html` を開く。ページは WASM・モデルを XHR で読み（file:// では fetch が使えない WebView があるため）、PoseLandmarker を作る（GPU → だめなら CPU）
3. 取り込んだ動画を同じフォルダにコピーし、`analyze` メッセージで渡す。ページは `<video>` を `1/sampleFps` 秒ずつシークして `detectForVideo` し、PoseTrack を `postMessage` で返す
4. 解析が終わったら動画のコピーを消す（動画は端末の外に出さない）

メッセージ: RN → WebView は `injectJavaScript` で `SwingLabPose.handleMessage(json)`、WebView → RN は `ready / init_done / progress / result / error / log`（`src/pose/protocol.ts`）。

## セットアップ

```bash
cd swinglab/app
npm install            # postinstall で assets/pose/ を作る（WASM は npm パッケージから、モデルは storage.googleapis.com から）
npm run pose:assets    # 作り直すとき（--force で全部取り直し。POSE_MODEL_VARIANT=lite|full|heavy でモデルを変えられる）
```

- jsdelivr などの CDN は使わない。モデルの取得元は `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_<variant>/float16/latest/…`
- Node の fetch が通らないプロキシ環境では、スクリプトが curl で取り直す
- `npx expo install` が api.expo.dev に届かない環境では `EXPO_OFFLINE=1 npx expo install …`

## 確認コマンド

```bash
npm run typecheck      # npx tsc --noEmit
npm test               # vitest（解析エンジン）
npm run lint           # expo lint
npm run pose:verify -- --video clip.webm [--golden expected_pose_landmarks.prototxt] [--delegate CPU] [--out track.json]
```

`pose:verify` は `assets/pose/pose.html` を Chromium で file:// として開き（`--allow-file-access-from-files` ＝ WebView の `allowFileAccessFromFileURLs` と同じ条件）、動画から PoseTrack が返るかを確かめる。
Playwright は `require('playwright')` で読む（グローバル導入でも可）。Chromium は H.264 を再生できないことがあるので、検証用の動画は webm（VP8/VP9）にする:

```bash
ffmpeg -loop 1 -i person.jpg -t 2 -r 30 -vf "crop=800:600:x='100*t':y=30,format=yuv420p" -c:v libvpx-vp9 clip.webm
```

## 実機で動かす（開発ビルド）

react-native-webview などのネイティブモジュールを使うので、開発ビルド（expo-dev-client）で動かす。

```bash
npx eas-cli@latest login
npx eas-cli@latest build:configure          # 初回のみ（eas.json は用意済み。iOS の bundleIdentifier / Android の package を決めて app.json に入れる）
npx eas-cli@latest build --profile development --platform ios      # または android
npx expo start --dev-client
```

## ビルド・配布（EAS）

```bash
npx eas-cli@latest build --profile preview --platform android      # 社内配布用 APK
npx eas-cli@latest build --profile production --platform all       # ストア提出用
npx eas-cli@latest submit --platform ios                            # App Store Connect へ
npx eas-cli@latest submit --platform android                        # Google Play へ
```

- EAS Build ではインストール後に `eas-build-post-install`（`build-pose-assets.mjs --strict`）が走り、アセットが作れなければビルドを止める
- アプリのサイズ: WASM 約15MB ＋ モデル（full）約9MB が同梱される。小さくしたいときは `POSE_MODEL_VARIANT=lite`（精度は下がる）

## 未確認・今後

- 実機（iOS の WKWebView / Android の WebView）での動作、GPU デリゲートの可否、1 本あたりの処理時間は未確認（ブラウザの Chromium では確認済み）
- 端末の動画の撮影 fps は取得していない。`sampleFps` は利用者の選択（30 / 60）で渡している
- 画面（結果・コマ送り・共有）は次のゲートで企画部・デザイン部・ライティング部の成果物に沿って作る
