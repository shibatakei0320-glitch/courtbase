#!/usr/bin/env node
/**
 * assets/pose/pose.html（WebView に載せるのと同じページ）を Chromium で file:// として開き、
 * 動画を渡して PoseTrack が返ってくるかを確かめる。
 *
 *   node scripts/verify-pose-web.cjs --video path/to/clip.webm [--video ...] [--fps 30]
 *        [--golden expected_pose_landmarks.prototxt]   # 先頭コマを MediaPipe の正解データと比較
 *        [--out track.json]                             # 最後の動画の PoseTrack を保存
 *        [--delegate CPU|GPU]
 *
 * Playwright は `require('playwright')` で読み込む（グローバル導入でも可）。
 * --allow-file-access-from-files は react-native-webview の allowFileAccessFromFileURLs と同じ条件。
 * ※ Chromium は H.264 を再生できないことがあるので、検証用の動画は webm（VP8/VP9）にする。
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function parseArgs(argv) {
  const out = { videos: [], fps: 30, golden: null, out: null, delegate: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--video') out.videos.push(argv[++i]);
    else if (a === '--fps') out.fps = Number(argv[++i]);
    else if (a === '--golden') out.golden = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--delegate') out.delegate = argv[++i];
  }
  return out;
}

function parsePrototxt(text) {
  const pts = [];
  const re = /landmark\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const get = (k) => {
      const mm = new RegExp(`\\b${k}:\\s*([-\\d.eE]+)`).exec(m[1]);
      return mm ? Number(mm[1]) : NaN;
    };
    pts.push({ x: get('x'), y: get('y'), z: get('z'), visibility: get('visibility') });
  }
  return pts;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const html = path.resolve(__dirname, '..', 'assets', 'pose', 'pose.html');
  if (!fs.existsSync(html)) throw new Error('assets/pose/pose.html がありません。npm run pose:assets を先に実行してください。');
  if (!args.videos.length) throw new Error('--video を指定してください');

  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction(() => window.SwingLabPose && (window.__swinglabLog || []).some((m) => m.type === 'ready'));
  const initInfo = await page.evaluate((delegate) => window.SwingLabPose.init({ delegate }), args.delegate);
  console.log('init:', JSON.stringify(initInfo));

  let ok = true;
  let lastTrack = null;
  for (const v of args.videos) {
    const url = pathToFileURL(path.resolve(v)).href;
    const t0 = Date.now();
    const track = await page.evaluate(
      ({ url, fps }) => window.SwingLabPose.analyze({ videoUrl: url, sampleFps: fps, requestId: 'verify' }),
      { url, fps: args.fps },
    );
    const log = await page.evaluate(() => window.__swinglabLog.filter((m) => m.type === 'error' || m.type === 'log'));
    if (!track) {
      ok = false;
      console.log(`✗ ${v}: 結果なし`, JSON.stringify(log));
      continue;
    }
    lastTrack = track;
    const detected = track.frames.filter((f) => f.landmarks.length === 33).length;
    const withWorld = track.frames.filter((f) => f.world && f.world.length === 33).length;
    const ts = track.frames.map((f) => f.t);
    const monotonic = ts.every((t, i) => i === 0 || t > ts[i - 1]);
    const meanVis =
      track.frames.flatMap((f) => f.landmarks.map((p) => p.visibility)).reduce((a, b) => a + b, 0) /
      Math.max(1, detected * 33);
    console.log(
      `${detected > 0 && monotonic ? '✓' : '✗'} ${path.basename(v)}: ${track.width}x${track.height} fps=${track.fps} ` +
        `frames=${track.frames.length} detected=${detected} world=${withWorld} meanVisibility=${meanVis.toFixed(3)} ` +
        `monotonicT=${monotonic} elapsed=${Date.now() - t0}ms`,
    );
    const nose = track.frames.filter((f) => f.landmarks.length).map((f) => [f.t, f.landmarks[0].x, f.landmarks[0].y]);
    if (nose.length) {
      const pick = [nose[0], nose[Math.floor(nose.length / 2)], nose[nose.length - 1]];
      console.log('  nose (t, x, y):', pick.map((p) => p.map((n) => n.toFixed(3)).join(', ')).join(' | '));
    }
    if (detected === 0 || !monotonic) ok = false;
    if (log.length) console.log('  page log:', JSON.stringify(log.slice(-5)));
  }

  if (args.golden && lastTrack) {
    const expected = parsePrototxt(fs.readFileSync(args.golden, 'utf8'));
    const first = lastTrack.frames.find((f) => f.landmarks.length === 33);
    if (!first || expected.length !== 33) {
      ok = false;
      console.log('✗ golden: 比較できません', expected.length);
    } else {
      // 縦横比を保ったまま画素に戻して比較（画像の幅に対する誤差）
      const errs = expected.map((e, i) =>
        Math.hypot(e.x - first.landmarks[i].x, (e.y - first.landmarks[i].y) * (lastTrack.height / lastTrack.width)),
      );
      const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
      const max = Math.max(...errs);
      const pass = mean < 0.02;
      if (!pass) ok = false;
      console.log(`${pass ? '✓' : '✗'} golden: 平均誤差 ${(mean * 100).toFixed(2)}% / 最大 ${(max * 100).toFixed(2)}%（画像幅比）`);
    }
  }

  if (args.out && lastTrack) fs.writeFileSync(args.out, JSON.stringify(lastTrack));
  if (consoleErrors.length) console.log('console errors:', consoleErrors.slice(0, 5));
  await browser.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
