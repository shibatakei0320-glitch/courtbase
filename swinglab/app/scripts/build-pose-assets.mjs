#!/usr/bin/env node
/**
 * 姿勢推定（MediaPipe Pose Landmarker）用の同梱アセットを作る。
 *
 *   assets/pose/pose.html                  … WebView で開くページ（vision_bundle + ラリー解析コア + pose-runner を1枚に埋め込み。
 *                                            ラリー解析コアは src/rally/web/entry.ts を rolldown で IIFE にしたもの）
 *   assets/pose/vision_wasm_internal.jstxt … WASM ローダー（node_modules/@mediapipe/tasks-vision の .js をコピー。
 *                                            Metro が JS として束ねないよう拡張子を変えてアセット扱いにする）
 *   assets/pose/vision_wasm_internal.wasm  … WASM 本体（同上、約15MB）
 *   assets/pose/model.task                 … モデル pose_landmarker_<variant>.task（storage.googleapis.com から取得）
 *   assets/pose/manifest.json              … 取得したバージョンなどの記録
 *
 * いずれも git には入れない（.gitignore 済み）。`npm install` の postinstall と
 * EAS Build の `eas-build-post-install` から呼ばれる。
 *
 * 使い方:
 *   node scripts/build-pose-assets.mjs            # 足りないものだけ作る
 *   node scripts/build-pose-assets.mjs --force    # 全部作り直す
 *   node scripts/build-pose-assets.mjs --strict   # 失敗したら exit 1（EAS 用）
 *   POSE_MODEL_VARIANT=lite|full|heavy            # モデルの種類（既定 full）
 *   POSE_MODEL_URL=...                            # モデルの取得元を上書き
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'assets', 'pose');
const pkgDir = join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const strict = args.has('--strict') || process.env.EAS_BUILD === 'true';

const variant = process.env.POSE_MODEL_VARIANT || 'full';
if (!['lite', 'full', 'heavy'].includes(variant)) fail(`POSE_MODEL_VARIANT が不正です: ${variant}`);
const modelFile = `pose_landmarker_${variant}.task`;
const modelUrl =
  process.env.POSE_MODEL_URL ||
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${variant}/float16/latest/${modelFile}`;

function log(msg) {
  console.log(`[pose-assets] ${msg}`);
}
function fail(msg) {
  console.error(`[pose-assets] ${msg}`);
  if (strict) process.exit(1);
  console.error('[pose-assets] 続行します（--strict なら失敗扱い）。後で `npm run pose:assets` を実行してください。');
  process.exit(0);
}

async function download(url, dest) {
  const tmp = `${dest}.part`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  } catch (e) {
    // Node の fetch は HTTPS_PROXY を見ないため、プロキシ環境では curl に任せる
    log(`fetch に失敗（${e.message}）。curl で再試行します`);
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', tmp, url], { stdio: 'inherit' });
  }
  renameSync(tmp, dest);
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * ラリー解析コア（src/rally/web/entry.ts → window.SwingLabRally）を1本の IIFE にする。
 * rolldown は vitest（vite）経由で入っているものを使う。見つからなければラリー解析なしで続ける。
 */
async function bundleRallyCore() {
  try {
    const { build } = await import('rolldown');
    const res = await build({
      input: join(root, 'src', 'rally', 'web', 'entry.ts'),
      platform: 'browser',
      write: false,
      output: { format: 'iife', minify: true },
    });
    return res.output[0].code.replace(/<\/script/gi, '<\\/script');
  } catch (e) {
    log(`warning: ラリー解析コアを作れませんでした（${e.message}）。'rally' モードは使えません`);
    return 'window.SwingLabRally = null;';
  }
}

async function main() {
  if (!existsSync(pkgDir)) fail('@mediapipe/tasks-vision が見つかりません。先に npm install してください。');
  mkdirSync(outDir, { recursive: true });

  // 1) WASM（npm パッケージに同梱されているものをコピー。jsdelivr は使わない）
  for (const [name, outName] of [
    ['vision_wasm_internal.js', 'vision_wasm_internal.jstxt'],
    ['vision_wasm_internal.wasm', 'vision_wasm_internal.wasm'],
  ]) {
    const src = join(pkgDir, 'wasm', name);
    const dest = join(outDir, outName);
    if (force || !existsSync(dest) || statSync(dest).size !== statSync(src).size) {
      copyFileSync(src, dest);
      log(`copied ${outName}`);
    }
  }

  // 2) HTML（vision_bundle.cjs と pose-runner.js をインライン化。file:// では ES module が読めないため）
  const template = readFileSync(join(root, 'src', 'pose', 'web', 'pose.template.html'), 'utf8');
  const bundle = readFileSync(join(pkgDir, 'vision_bundle.cjs'), 'utf8')
    .replace(/\/\/# sourceMappingURL=.*$/m, '')
    .replace(/<\/script/gi, '<\\/script');
  const runner = readFileSync(join(root, 'src', 'pose', 'web', 'pose-runner.js'), 'utf8').replace(
    /<\/script/gi,
    '<\\/script',
  );
  // MediaPipe の利用統計の宛先を消す（ゲート3 D6）。実行時は net-guard.js と CSP でも止めるので、ここは三重目の保険。
  // 宛先が見つからない（tasks-vision の版が変わった）ときは警告だけ出す（net-guard と CSP は効く）。
  const TELEMETRY_URL = 'https://odml.pa.googleapis.com/v1/log';
  const telemetryHits = bundle.split(TELEMETRY_URL).length - 1;
  const patchedBundle = bundle.split(TELEMETRY_URL).join('about:blank#swinglab-telemetry-disabled');
  if (telemetryHits === 0) log('warning: MediaPipe の利用統計の宛先が見つかりませんでした（net-guard と CSP で止めます）');
  else log(`disabled MediaPipe telemetry endpoint (${telemetryHits} place)`);
  if (/odml\.pa\.googleapis\.com/.test(patchedBundle)) log('warning: odml.pa.googleapis.com がまだ残っています');
  const guard = readFileSync(join(root, 'src', 'pose', 'web', 'net-guard.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
  const version = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
  const rallyCore = await bundleRallyCore();
  const wrapped = `(function(){var module={exports:{}};var exports=module.exports;\n${patchedBundle}\n;window.MPVision=module.exports;})();`;
  const html = template
    .replace('/*__TASKS_VISION_VERSION__*/', JSON.stringify(version))
    .replace('/*__MODEL_FILE__*/', JSON.stringify(modelFile))
    .replace('/*__NET_GUARD__*/', () => guard)
    .replace('/*__VISION_BUNDLE__*/', () => wrapped)
    .replace('/*__RALLY_CORE__*/', () => rallyCore)
    .replace('/*__POSE_RUNNER__*/', () => runner);
  writeFileSync(join(outDir, 'pose.html'), html);
  log(`wrote pose.html (tasks-vision ${version}, rally core ${(rallyCore.length / 1024).toFixed(0)} KB, ${(html.length / 1024).toFixed(0)} KB)`);

  // 3) モデル（アプリからは固定名 model.task で require する）
  const modelDest = join(outDir, 'model.task');
  const manifestPath = join(outDir, 'manifest.json');
  const prev = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  if (force || !existsSync(modelDest) || prev.modelUrl !== modelUrl) {
    log(`downloading ${modelUrl}`);
    try {
      await download(modelUrl, modelDest);
    } catch (e) {
      fail(`モデルの取得に失敗しました: ${e.message}`);
    }
  }
  const size = statSync(modelDest).size;
  if (size < 1_000_000) fail(`モデルのサイズが小さすぎます（${size} bytes）。--force で取り直してください。`);
  const hash = sha256(modelDest);
  log(`model ${modelFile} ${(size / 1e6).toFixed(1)} MB sha256=${hash.slice(0, 16)}…`);

  writeFileSync(
    manifestPath,
    JSON.stringify(
      { tasksVision: version, model: modelFile, modelUrl, modelSha256: hash, telemetryDisabled: telemetryHits > 0, builtAt: new Date().toISOString() },
      null,
      2,
    ),
  );
  log('done');
}

main().catch((e) => fail(e.stack || String(e)));
