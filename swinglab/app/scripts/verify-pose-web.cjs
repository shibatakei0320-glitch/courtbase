#!/usr/bin/env node
/**
 * assets/pose/pose.html（WebView に載せるのと同じページ）を Chromium で file:// として開き、
 * 動画を渡して PoseTrack が返ってくるかを確かめる。
 *
 *   node scripts/verify-pose-web.cjs --video path/to/clip.webm [--video ...] [--fps 30]
 *        [--golden expected_pose_landmarks.prototxt]   # 先頭コマを MediaPipe の正解データと比較
 *        [--out track.json]                             # 最後の動画の PoseTrack を保存
 *        [--delegate CPU|GPU]
 *        [--network-only]                               # 動画なしで「外への通信が0件」だけを確かめる
 *        [--rally-video path/to/rally.webm]             # ラリー分析（'rally' モード）も1回走らせる
 *
 * ラリー分析（品質チェック RA-軽微4・RV9）：ラリーのコアは同じ pose.html（同じ CSP・net-guard）で動くので、
 * 'rally' モードも1回走らせてから外への通信を確かめる。--rally-video が無ければ、ffmpeg があれば
 * 試験用の短い動画（色の模様・2秒・VP8）を一時フォルダに作って使う。ffmpeg も無ければ飛ばして、その旨を出す。
 *
 * 外への通信（ゲート3 D6）：ページの全リクエストを記録し、file: / blob: / data: / about: 以外が1件でもあれば失敗にする。
 * 最後に推定器を閉じ（MediaPipe はこのとき利用統計を送ろうとする）、さらにページの中から外の宛先へ
 * fetch / XHR / sendBeacon / 画像 / WebSocket を試して、どれも外へ出ないことを確かめる。
 *
 * Playwright は `require('playwright')` で読み込む（グローバル導入でも可）。
 * --allow-file-access-from-files は react-native-webview の allowFileAccessFromFileURLs と同じ条件。
 * ※ Chromium は H.264 を再生できないことがあるので、検証用の動画は webm（VP8/VP9）にする。
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

function parseArgs(argv) {
  const out = { videos: [], fps: 30, golden: null, out: null, delegate: undefined, networkOnly: false, rallyVideo: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--video') out.videos.push(argv[++i]);
    else if (a === '--fps') out.fps = Number(argv[++i]);
    else if (a === '--golden') out.golden = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--delegate') out.delegate = argv[++i];
    else if (a === '--network-only') out.networkOnly = true;
    else if (a === '--rally-video') out.rallyVideo = argv[++i];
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
  if (!args.videos.length && !args.networkOnly) throw new Error('--video（または --network-only）を指定してください');

  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  // 外への通信の記録（CSP や net-guard で止まったものは、そもそもリクエストにならない）
  const external = [];
  const LOCAL = /^(file|blob|data|about):/i;
  page.on('request', (req) => {
    if (!LOCAL.test(req.url())) external.push(`${req.method()} ${req.url()}`);
  });
  // 万一外へ出ようとしても、テスト環境から実際には送らない（記録だけは上でとる）
  await context.route(/^(?!file:|blob:|data:|about:)/i, (route) => route.abort());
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

  // ---- ラリー分析（'rally' モード）も1回走らせる ----
  let rallyVideo = args.rallyVideo;
  if (!rallyVideo) {
    const tmp = path.join(os.tmpdir(), `swinglab-rally-verify-${process.pid}.webm`);
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30', '-t', '2', '-c:v', 'libvpx', '-b:v', '1M', tmp]);
    if (r.status === 0 && fs.existsSync(tmp)) rallyVideo = tmp;
    else console.log('- rally モード：ffmpeg で試験用の動画を作れなかったため飛ばしました（--rally-video で動画を指定できます）');
  }
  if (rallyVideo) {
    const t0 = Date.now();
    const frames = await page.evaluate(
      ({ url }) => window.SwingLabPose.analyzeRally({ videoUrl: url, fps: 30, maxFrames: 30, requestId: 'verify-rally' }),
      { url: pathToFileURL(path.resolve(rallyVideo)).href },
    );
    const n = frames && frames.frames ? frames.frames.length : 0;
    if (!n) ok = false;
    console.log(`${n ? '✓' : '✗'} rally モード: ${path.basename(rallyVideo)} frames=${n} courts=${frames && frames.courts ? frames.courts.length : 0} elapsed=${Date.now() - t0}ms`);
    if (!args.rallyVideo) fs.rmSync(rallyVideo, { force: true });
  }

  // ---- 外への通信が0件か（ゲート3 D6） ----
  const probe = await page.evaluate(async () => {
    const r = {};
    window.SwingLabPose.dispose(); // MediaPipe の利用統計のロガーが flush する
    await new Promise((res) => setTimeout(res, 300));
    const target = 'https://odml.pa.googleapis.com/v1/log';
    try {
      await fetch(target, { method: 'POST', body: 'x' });
      r.fetch = 'sent';
    } catch (e) {
      r.fetch = 'blocked';
    }
    try {
      const x = new XMLHttpRequest();
      x.open('POST', target);
      x.send('x');
      r.xhr = 'sent';
    } catch (e) {
      r.xhr = 'blocked';
    }
    r.beacon = navigator.sendBeacon ? (navigator.sendBeacon(target, 'x') ? 'sent' : 'blocked') : 'n/a';
    try {
      new WebSocket('wss://example.com/');
      r.ws = 'sent';
    } catch (e) {
      r.ws = 'blocked';
    }
    r.img = await new Promise((res) => {
      const img = new Image();
      img.onload = () => res('loaded');
      img.onerror = () => res('blocked');
      img.src = 'https://www.google.com/favicon.ico';
      setTimeout(() => res('timeout'), 3000);
    });
    r.csp = !!document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    r.guardLog = (window.__swinglabBlocked || []).map((b) => b.kind + ' ' + b.url);
    return r;
  });
  await page.waitForTimeout(500);
  const probesOk =
    probe.csp && probe.fetch === 'blocked' && probe.xhr === 'blocked' && probe.beacon !== 'sent' && probe.ws === 'blocked' && probe.img !== 'loaded';
  console.log(`${probesOk ? '✓' : '✗'} probes: ${JSON.stringify({ ...probe, guardLog: undefined })}`);
  console.log(`  net-guard が止めた宛先: ${JSON.stringify(probe.guardLog)}`);
  console.log(`${external.length === 0 ? '✓' : '✗'} 外へのリクエスト: ${external.length} 件${external.length ? ' ' + JSON.stringify(external.slice(0, 5)) : ''}`);
  if (external.length || !probesOk) ok = false;
  if (consoleErrors.length) console.log('console errors:', consoleErrors.slice(0, 5));
  await browser.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
