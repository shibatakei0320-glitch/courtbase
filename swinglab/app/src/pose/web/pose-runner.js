/*
 * SwingLab 姿勢推定ランナー（WebView / ブラウザ共通、依存なしの素の JS）。
 *
 * - グローバル window.MPVision（@mediapipe/tasks-vision の CJS バンドル）を使う。
 * - PoseLandmarker を VIDEO モードで作り、<video> を一定間隔でシークして1コマずつ推定する。
 * - 結果は docs/contracts.md の PoseTrack 形式で返す。人物が見つからないコマは landmarks: [] とする。
 *
 * 外とのやりとり（すべて JSON）:
 *   受信: window.SwingLabPose.handleMessage({ type: 'init', ... }) / ({ type: 'analyze', ... }) / ({ type: 'rally', ... }) / ({ type: 'cancel' })
 *         （RN 側は injectJavaScript で呼ぶ。window / document の 'message' イベントも受け付ける）
 *   送信: window.ReactNativeWebView.postMessage(JSON) があればそこへ。
 *         なければ window.__swinglabOnMessage(msg) を呼び、window.__swinglabLog に積む（ブラウザ単体での検証用）。
 *   メッセージ: ready / init_done / progress / result / rally_progress / rally_result / error / log（src/pose/protocol.ts と対応）
 *
 * 'rally' モード（ラリー分析）: 動画を 30/60fps で1コマずつシークし、window.SwingLabRally（src/rally/web をバンドルしたもの）で
 *   冒頭のコート検出 → コート周りの切り出し（元の解像度）でボール候補 → 約15fps で2人までの骨格、を取り、軽い結果（RallyFrames）だけ返す。
 *   ショットやイベントの計算は RN 側の analyzeRally（src/rally/pipeline.ts）で行う。
 */
(function () {
  'use strict';

  let state = {
    landmarker: null,
    rallyLandmarker: null,
    rallyNumPoses: 0,
    farLandmarker: null,
    fileset: null,
    model: null,
    initPromise: null,
    initConfig: null,
    delegate: null,
    running: false,
    cancelRequested: false,
  };

  function post(msg) {
    let rn = window.ReactNativeWebView;
    if (rn && typeof rn.postMessage === 'function') {
      rn.postMessage(JSON.stringify(msg));
    }
    if (typeof window.__swinglabOnMessage === 'function') {
      try { window.__swinglabOnMessage(msg); } catch (_e) { /* ignore */ }
    }
    let log = (window.__swinglabLog = window.__swinglabLog || []);
    log.push(
      msg.type === 'result'
        ? { type: 'result', requestId: msg.requestId, frames: msg.track.frames.length }
        : msg.type === 'rally_result'
          ? { type: 'rally_result', requestId: msg.requestId, frames: msg.frames.frames.length, stats: msg.frames.stats }
          : msg,
    );
    if (log.length > 200) log.shift();
  }

  function log(message) {
    post({ type: 'log', message: String(message) });
  }

  function errorMessage(e) {
    if (!e) return 'unknown error';
    if (typeof e === 'string') return e;
    return (e.name ? e.name + ': ' : '') + (e.message || String(e));
  }

  // file:// では fetch が使えない WebView があるため、失敗したら XHR で読む
  function loadBinary(url) {
    let viaXhr = function () {
      return new Promise(function (resolve, reject) {
        let xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.responseType = 'arraybuffer';
        xhr.onload = function () {
          // file:// では status が 0 になる
          if ((xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) && xhr.response && xhr.response.byteLength > 0) {
            resolve(xhr.response);
          } else {
            reject(new Error('XHR failed: ' + url + ' status=' + xhr.status));
          }
        };
        xhr.onerror = function () { reject(new Error('XHR error: ' + url)); };
        xhr.send();
      });
    };
    if (/^file:/i.test(url) || typeof fetch !== 'function') return viaXhr();
    return fetch(url)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + url);
        return r.arrayBuffer();
      })
      .catch(viaXhr);
  }

  function blobUrl(buffer, type) {
    return URL.createObjectURL(new Blob([buffer], { type: type }));
  }

  function resolveUrl(u) {
    return new URL(u, window.location.href).href;
  }

  /**
   * config: {
   *   wasmLoaderUrl?: string  (既定 ./vision_wasm_internal.jstxt)
   *   wasmBinaryUrl?: string  (既定 ./vision_wasm_internal.wasm)
   *   modelUrl?: string       (既定 ./model.task)
   *   delegate?: 'GPU' | 'CPU' (既定 GPU、失敗したら CPU)
   *   minPoseDetectionConfidence?, minPosePresenceConfidence?, minTrackingConfidence?: number
   * }
   */
  function init(config) {
    config = config || {};
    if (state.initPromise) return state.initPromise;
    state.initConfig = config;
    state.initPromise = (async function () {
      let t0 = performance.now();
      if (!window.MPVision || !window.MPVision.PoseLandmarker) throw new Error('MPVision bundle is not loaded');
      let loaderUrl = resolveUrl(config.wasmLoaderUrl || './vision_wasm_internal.jstxt');
      let binaryUrl = resolveUrl(config.wasmBinaryUrl || './vision_wasm_internal.wasm');
      let modelUrl = resolveUrl(config.modelUrl || './model.task');
      let loaded = await Promise.all([loadBinary(loaderUrl), loadBinary(binaryUrl), loadBinary(modelUrl)]);
      let fileset = {
        wasmLoaderPath: blobUrl(loaded[0], 'text/javascript'),
        wasmBinaryPath: blobUrl(loaded[1], 'application/wasm'),
      };
      let model = new Uint8Array(loaded[2]);
      state.fileset = fileset;
      state.model = model;
      let tLoaded = performance.now();
      let delegates = config.delegate === 'CPU' ? ['CPU'] : ['GPU', 'CPU'];
      let lastError = null;
      for (let i = 0; i < delegates.length; i++) {
        try {
          state.landmarker = await window.MPVision.PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetBuffer: model, delegate: delegates[i] },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: config.minPoseDetectionConfidence != null ? config.minPoseDetectionConfidence : 0.5,
            minPosePresenceConfidence: config.minPosePresenceConfidence != null ? config.minPosePresenceConfidence : 0.5,
            minTrackingConfidence: config.minTrackingConfidence != null ? config.minTrackingConfidence : 0.5,
            outputSegmentationMasks: false,
          });
          state.delegate = delegates[i];
          break;
        } catch (e) {
          lastError = e;
          log('createFromOptions failed with ' + delegates[i] + ': ' + errorMessage(e));
        }
      }
      if (!state.landmarker) throw lastError || new Error('PoseLandmarker could not be created');
      let info = {
        type: 'init_done',
        delegate: state.delegate,
        tasksVision: (window.SWINGLAB_POSE_BUILD || {}).tasksVision || null,
        modelBytes: model.byteLength,
        loadMs: Math.round(tLoaded - t0),
        initMs: Math.round(performance.now() - t0),
      };
      post(info);
      return info;
    })();
    state.initPromise.catch(function (e) {
      state.initPromise = null;
      post({ type: 'error', stage: 'init', message: errorMessage(e) });
    });
    return state.initPromise;
  }

  function once(target, event, timeoutMs) {
    return new Promise(function (resolve, reject) {
      let timer = null;
      function done(ok, value) {
        target.removeEventListener(event, onEvent);
        target.removeEventListener('error', onError);
        if (timer) clearTimeout(timer);
        if (ok) resolve(value);
        else reject(value);
      }
      function onEvent(ev) { done(true, ev); }
      function onError() {
        let err = target.error;
        done(false, new Error('media error' + (err ? ' code=' + err.code + ' ' + (err.message || '') : '')));
      }
      target.addEventListener(event, onEvent);
      target.addEventListener('error', onError);
      if (timeoutMs) timer = setTimeout(function () { done(false, new Error('timeout waiting for ' + event)); }, timeoutMs);
    });
  }

  function waitPresented(video, timeoutMs) {
    // シーク後のフレームが実際に描画可能になるまで待つ（対応していなければ短く待つ）
    return new Promise(function (resolve) {
      let finished = false;
      function finish() { if (!finished) { finished = true; resolve(); } }
      if (typeof video.requestVideoFrameCallback === 'function') {
        video.requestVideoFrameCallback(function () { finish(); });
        setTimeout(finish, timeoutMs);
      } else {
        setTimeout(finish, 16);
      }
    });
  }

  async function seek(video, t) {
    if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return;
    let p = once(video, 'seeked', 5000);
    video.currentTime = t;
    await p;
    await waitPresented(video, 120);
  }

  async function openVideo(url) {
    let video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.preload = 'auto';
    if (/^https?:/i.test(url)) video.crossOrigin = 'anonymous';
    document.body.appendChild(video);
    let meta = once(video, 'loadeddata', 20000);
    video.src = url;
    video.load();
    await meta;
    if (!isFinite(video.duration)) {
      // MediaRecorder 由来の webm などで duration が Infinity のときの回避
      let fix = once(video, 'durationchange', 5000).catch(function () {});
      video.currentTime = 1e7;
      await fix;
      video.currentTime = 0;
      await once(video, 'seeked', 5000).catch(function () {});
    }
    return video;
  }

  function r(v, digits) {
    let m = Math.pow(10, digits);
    return Math.round(v * m) / m;
  }

  /**
   * opts: {
   *   requestId?: string
   *   videoUrl: string           取り込んだ動画（file:// / blob: / http(s):）
   *   sampleFps?: number         推定の間隔（既定 30）
   *   startTime?: number, endTime?: number   解析区間（秒）
   *   maxFrames?: number         上限（既定 900。超える場合は間隔を広げる）
   *   progressEvery?: number     progress を送る間隔（コマ数、既定 5）
   * }
   */
  async function analyze(opts) {
    let requestId = opts && opts.requestId != null ? String(opts.requestId) : String(Date.now());
    if (state.running) {
      post({ type: 'error', stage: 'analyze', requestId: requestId, message: 'busy' });
      return null;
    }
    state.running = true;
    state.cancelRequested = false;
    let video = null;
    try {
      if (!opts || !opts.videoUrl) throw new Error('videoUrl is required');
      await init(state.initConfig || {});
      // VIDEO モードはタイムスタンプが単調増加である必要がある。動画ごとに作り直さず、オフセットで続ける。
      let tsBase = state.lastTimestampMs != null ? state.lastTimestampMs + 1000 : 0;
      video = await openVideo(opts.videoUrl);
      let duration = video.duration;
      let start = Math.max(0, opts.startTime || 0);
      let end = Math.min(duration, opts.endTime != null ? opts.endTime : duration);
      let fps = opts.sampleFps > 0 ? opts.sampleFps : 30;
      let maxFrames = opts.maxFrames > 0 ? opts.maxFrames : 900;
      let step = 1 / fps;
      let count = Math.floor((end - start) / step + 1e-6) + 1;
      if (count > maxFrames) {
        step = (end - start) / (maxFrames - 1);
        fps = 1 / step;
        count = maxFrames;
      }
      // 動画の末尾ぎりぎりはシークできないことがあるので少し手前まで
      let lastT = Math.max(start, end - 0.001);
      let progressEvery = opts.progressEvery > 0 ? opts.progressEvery : 5;
      let frames = [];
      let detected = 0;
      let t0 = performance.now();
      post({ type: 'progress', requestId: requestId, done: 0, total: count, width: video.videoWidth, height: video.videoHeight, duration: duration });
      for (let i = 0; i < count; i++) {
        if (state.cancelRequested) throw new Error('cancelled');
        let t = Math.min(start + i * step, lastT);
        await seek(video, t);
        let ts = tsBase + Math.round(t * 1000);
        if (state.lastTimestampMs != null && ts <= state.lastTimestampMs) ts = state.lastTimestampMs + 1;
        state.lastTimestampMs = ts;
        let res = state.landmarker.detectForVideo(video, ts);
        let lm = res && res.landmarks && res.landmarks[0];
        let wl = res && res.worldLandmarks && res.worldLandmarks[0];
        let frame = { t: r(t - start, 4), landmarks: [] };
        if (lm && lm.length) {
          detected++;
          frame.landmarks = lm.map(function (p) {
            return { x: r(p.x, 5), y: r(p.y, 5), z: r(p.z, 5), visibility: r(p.visibility != null ? p.visibility : 0, 3) };
          });
          if (wl && wl.length) {
            frame.world = wl.map(function (p) { return { x: r(p.x, 4), y: r(p.y, 4), z: r(p.z, 4) }; });
          }
        }
        frames.push(frame);
        if ((i + 1) % progressEvery === 0 || i === count - 1) {
          post({ type: 'progress', requestId: requestId, done: i + 1, total: count, detected: detected });
        }
      }
      let track = { fps: r(fps, 3), width: video.videoWidth, height: video.videoHeight, frames: frames };
      post({
        type: 'result',
        requestId: requestId,
        track: track,
        stats: {
          detectedFrames: detected,
          totalFrames: frames.length,
          elapsedMs: Math.round(performance.now() - t0),
          delegate: state.delegate,
          duration: duration,
          startTime: start,
        },
      });
      return track;
    } catch (e) {
      post({ type: 'error', stage: 'analyze', requestId: requestId, message: errorMessage(e) });
      return null;
    } finally {
      state.running = false;
      if (video) {
        video.removeAttribute('src');
        video.load();
        video.remove();
      }
    }
  }

  // ---------------- ラリー分析 ----------------

  /** 奥の切り出し用（1人。タイムスタンプが別系統なので分ける） */
  async function farLandmarker() {
    if (state.farLandmarker) return state.farLandmarker;
    let cfg = state.initConfig || {};
    state.farLandmarker = await window.MPVision.PoseLandmarker.createFromOptions(state.fileset, {
      baseOptions: { modelAssetBuffer: state.model, delegate: state.delegate || 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: cfg.minPoseDetectionConfidence != null ? cfg.minPoseDetectionConfidence : 0.5,
      minPosePresenceConfidence: cfg.minPosePresenceConfidence != null ? cfg.minPosePresenceConfidence : 0.5,
      minTrackingConfidence: cfg.minTrackingConfidence != null ? cfg.minTrackingConfidence : 0.5,
      outputSegmentationMasks: false,
    });
    state.farLastTs = null;
    return state.farLandmarker;
  }

  /** 2人まで取る推定器（ラリー用。単体の推定器とはタイムスタンプが別系統なので分ける） */
  async function rallyLandmarker(numPoses) {
    if (state.rallyLandmarker && state.rallyNumPoses === numPoses) return state.rallyLandmarker;
    if (state.rallyLandmarker) {
      try { state.rallyLandmarker.close(); } catch (_e) { /* ignore */ }
      state.rallyLandmarker = null;
    }
    let cfg = state.initConfig || {};
    state.rallyLandmarker = await window.MPVision.PoseLandmarker.createFromOptions(state.fileset, {
      baseOptions: { modelAssetBuffer: state.model, delegate: state.delegate || 'CPU' },
      runningMode: 'VIDEO',
      numPoses: numPoses,
      minPoseDetectionConfidence: cfg.minPoseDetectionConfidence != null ? cfg.minPoseDetectionConfidence : 0.5,
      minPosePresenceConfidence: cfg.minPosePresenceConfidence != null ? cfg.minPosePresenceConfidence : 0.5,
      minTrackingConfidence: cfg.minTrackingConfidence != null ? cfg.minTrackingConfidence : 0.5,
      outputSegmentationMasks: false,
    });
    state.rallyNumPoses = numPoses;
    state.rallyLastTs = null;
    return state.rallyLandmarker;
  }

  /**
   * ラリー用のシーク。シーク後の描画待ち（requestVideoFrameCallback）は、時間切れが5回以上で
   * 来た回数以上になったら以後は待たない（ヘッドレスの Chromium などでは一時停止中に来ないため、
   * 毎コマ 120ms を無駄にする）。来る環境ではこれまでどおり待つ。
   */
  async function seekRally(video, t, st) {
    if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return;
    let p = once(video, 'seeked', 5000);
    video.currentTime = t;
    await p;
    if (st.skipPresent || typeof video.requestVideoFrameCallback !== 'function') return;
    let came = await new Promise(function (resolve) {
      let finished = false;
      video.requestVideoFrameCallback(function () { if (!finished) { finished = true; resolve(true); } });
      setTimeout(function () { if (!finished) { finished = true; resolve(false); } }, 120);
    });
    if (came) st.presented++;
    else if (++st.timeouts >= 5 && st.timeouts >= st.presented) st.skipPresent = true;
  }

  function makeCanvas(w, h) {
    let c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    let ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return { canvas: c, ctx: ctx };
  }

  function grab(cv, video, sx, sy, sw, sh) {
    let w = cv.canvas.width;
    let h = cv.canvas.height;
    cv.ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    let d = cv.ctx.getImageData(0, 0, w, h);
    return { width: w, height: h, data: d.data };
  }

  /**
   * opts: {
   *   requestId?: string
   *   videoUrl: string
   *   fps?: number              シークの間隔（既定 30。60fps の動画なら 60 を推奨）
   *   startTime?, endTime?: number
   *   maxFrames?: number        上限（既定 5400 = 60fps で90秒。超える場合は終わりを詰める）
   *   pose?: boolean            骨格を取るか（既定 true）
   *   config?: object           RallyConfig の上書き（セクション単位、src/rally/config.ts）
   *   progressEvery?: number    rally_progress を送る間隔（コマ数、既定 15）
   * }
   */
  async function analyzeRally(opts) {
    let requestId = opts && opts.requestId != null ? String(opts.requestId) : String(Date.now());
    if (state.running) {
      post({ type: 'error', stage: 'rally', requestId: requestId, message: 'busy' });
      return null;
    }
    state.running = true;
    state.cancelRequested = false;
    let video = null;
    try {
      if (!opts || !opts.videoUrl) throw new Error('videoUrl is required');
      let R = window.SwingLabRally;
      if (!R || !R.RallyFrameProcessor) throw new Error('rally core is not bundled');
      let usePose = opts.pose !== false;
      let config = R.makeRallyConfig(opts.config || {});
      let lm = null;
      if (usePose) {
        await init(state.initConfig || {});
        lm = await rallyLandmarker(config.frames.numPoses);
      }
      video = await openVideo(opts.videoUrl);
      let duration = video.duration;
      let W = video.videoWidth;
      let H = video.videoHeight;
      if (!W || !H) throw new Error('video has no size');
      let start = Math.max(0, opts.startTime || 0);
      let end = Math.min(duration, opts.endTime != null ? opts.endTime : duration);
      let fps = opts.fps > 0 ? opts.fps : 30;
      let step = 1 / fps;
      let maxFrames = opts.maxFrames > 0 ? opts.maxFrames : 5400;
      let count = Math.min(maxFrames, Math.floor((end - start) / step + 1e-6) + 1);
      let lastT = Math.max(start, end - 0.001);
      let progressEvery = opts.progressEvery > 0 ? opts.progressEvery : 15;
      let proc = new R.RallyFrameProcessor({ config: config, videoWidth: W, videoHeight: H });
      let stats = { elapsedMs: 0, msPerFrame: 0, seekMs: 0, ballMs: 0, poseMs: 0, courtMs: 0, delegate: usePose ? state.delegate : null };
      let t0 = performance.now();
      let mark;
      let seekState = { presented: 0, timeouts: 0, skipPresent: false };
      post({ type: 'rally_progress', requestId: requestId, stage: 'court', done: 0, total: count, width: W, height: H, duration: duration });

      // 1) 冒頭の数コマでコート検出（全体を courtWidth に縮小）
      let cs = proc.courtSize();
      let courtCv = makeCanvas(cs.width, cs.height);
      let nCourt = Math.min(config.frames.courtFramesAtStart, count);
      for (let k = 0; k < nCourt; k++) {
        if (state.cancelRequested) throw new Error('cancelled');
        let t = Math.min(start + k * step, lastT);
        mark = performance.now();
        await seekRally(video, t, seekState);
        stats.seekMs += performance.now() - mark;
        mark = performance.now();
        proc.addCourtFrame(t - start, grab(courtCv, video, 0, 0, W, H));
        stats.courtMs += performance.now() - mark;
      }
      mark = performance.now();
      let court = proc.finishCourt();
      stats.courtMs += performance.now() - mark;
      let crop = proc.crop;
      let farCrop = lm && config.frames.farPoseHeight > 0 ? proc.farCrop : null;
      let farLm = farCrop ? await farLandmarker() : null;
      let farCv = farCrop ? makeCanvas(farCrop.dw, farCrop.dh) : null;
      let farTsBase = state.farLastTs != null ? state.farLastTs + 1000 : 0;
      post({
        type: 'rally_progress', requestId: requestId, stage: 'frames', done: 0, total: count,
        court: court ? { confidence: court.confidence, crop: crop, farCrop: farCrop } : null,
      });

      // 2) 毎コマ：切り出し → ボール候補、数コマおきに骨格、数秒ごとにコートの測り直し
      let cropCv = makeCanvas(crop.dw, crop.dh);
      let poseEvery = Math.max(1, Math.round(fps / config.frames.poseFps));
      let recheckEvery = Math.round(config.frames.courtRecheckSec * fps);
      let tsBase = state.rallyLastTs != null ? state.rallyLastTs + 1000 : 0;
      let frames = [];
      let ballFrames = 0;
      for (let k = 0; k < count; k++) {
        if (state.cancelRequested) throw new Error('cancelled');
        let t = Math.min(start + k * step, lastT);
        mark = performance.now();
        await seekRally(video, t, seekState);
        stats.seekMs += performance.now() - mark;
        let poses;
        if (lm && k % poseEvery === 0) {
          mark = performance.now();
          let ts = tsBase + Math.round((t - start) * 1000);
          if (state.rallyLastTs != null && ts <= state.rallyLastTs) ts = state.rallyLastTs + 1;
          state.rallyLastTs = ts;
          let res = lm.detectForVideo(video, ts);
          poses = R.compactPoses((res && res.landmarks) || []);
          if (farLm) {
            // 奥の人：コートの奥の半面だけ切り出して拡大した画像で推定する
            farCv.ctx.drawImage(video, farCrop.sx, farCrop.sy, farCrop.sw, farCrop.sh, 0, 0, farCrop.dw, farCrop.dh);
            let fts = farTsBase + Math.round((t - start) * 1000);
            if (state.farLastTs != null && fts <= state.farLastTs) fts = state.farLastTs + 1;
            state.farLastTs = fts;
            let fres = farLm.detectForVideo(farCv.canvas, fts);
            if (fres && fres.landmarks && fres.landmarks.length) {
              poses = R.mergeFarPoses(poses, fres.landmarks, farCrop, W, H);
            }
          }
          stats.poseMs += performance.now() - mark;
        }
        if (recheckEvery > 0 && k > 0 && k % recheckEvery === 0 && court) {
          mark = performance.now();
          proc.checkCourt(t - start, grab(courtCv, video, 0, 0, W, H));
          stats.courtMs += performance.now() - mark;
        }
        mark = performance.now();
        let f = proc.pushFrame(k, t - start, grab(cropCv, video, crop.sx, crop.sy, crop.sw, crop.sh), poses);
        stats.ballMs += performance.now() - mark;
        if (f) {
          if (f.balls.length) ballFrames++;
          frames.push(f);
        }
        if ((k + 1) % progressEvery === 0 || k === count - 1) {
          post({ type: 'rally_progress', requestId: requestId, stage: 'frames', done: k + 1, total: count, ballFrames: ballFrames });
        }
      }
      // 残りのコマ（ボール検出は 2 コマ遅れ。重複コマの分も）
      for (let last = proc.flush(); last; last = proc.flush()) frames.push(last);
      stats.elapsedMs = Math.round(performance.now() - t0);
      stats.msPerFrame = r(stats.elapsedMs / Math.max(1, count), 2);
      stats.seekMs = Math.round(stats.seekMs);
      stats.ballMs = Math.round(stats.ballMs);
      stats.poseMs = Math.round(stats.poseMs);
      stats.courtMs = Math.round(stats.courtMs);
      if (proc.follow && proc.follow.frames) {
        // 追跡の内訳（ballMs に含まれる）：コートの当て直し・前後のコマの位置合わせ、追えなかったコマ数
        stats.trackMs = Math.round(proc.follow.trackMs);
        stats.warpMs = Math.round(proc.follow.warpMs);
        stats.lostFrames = proc.follow.lost;
        stats.cuts = proc.follow.cuts;
      }
      let out = {
        fps: r(1 / step, 3),
        width: proc.width,
        height: proc.height,
        videoWidth: W,
        videoHeight: H,
        duration: r((count - 1) * step + step, 4),
        startTime: start,
        frames: frames,
        courts: proc.courts,
        courtChecks: proc.courtChecks,
        stats: stats,
      };
      // カメラを追跡したとき：ボールの座標の基準（src/rally/types.ts FollowRef）
      let followRef = proc.followReference ? proc.followReference() : null;
      if (followRef) out.followRef = followRef;
      post({ type: 'rally_result', requestId: requestId, frames: out });
      return out;
    } catch (e) {
      post({ type: 'error', stage: 'rally', requestId: requestId, message: errorMessage(e) });
      return null;
    } finally {
      state.running = false;
      if (video) {
        video.removeAttribute('src');
        video.load();
        video.remove();
      }
    }
  }

  function handleMessage(msg) {
    if (typeof msg === 'string') {
      try { msg = JSON.parse(msg); } catch (_e) { return; }
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'init') return init(msg.config || {});
    if (msg.type === 'analyze') return analyze(msg);
    if (msg.type === 'rally') return analyzeRally(msg);
    if (msg.type === 'cancel') { state.cancelRequested = true; return; }
  }

  function onMessageEvent(ev) {
    if (ev && ev.data != null) handleMessage(ev.data);
  }
  window.addEventListener('message', onMessageEvent);
  document.addEventListener('message', onMessageEvent);

  // 推定器を閉じる（MediaPipe はこのとき利用統計を送ろうとする。net-guard で止まることの検証にも使う）
  function dispose() {
    if (state.landmarker) {
      try { state.landmarker.close(); } catch (e) { log('close failed: ' + errorMessage(e)); }
    }
    if (state.rallyLandmarker) {
      try { state.rallyLandmarker.close(); } catch (e) { log('close failed: ' + errorMessage(e)); }
    }
    if (state.farLandmarker) {
      try { state.farLandmarker.close(); } catch (e) { log('close failed: ' + errorMessage(e)); }
    }
    state.landmarker = null;
    state.rallyLandmarker = null;
    state.farLandmarker = null;
    state.initPromise = null;
  }

  window.SwingLabPose = { init: init, analyze: analyze, analyzeRally: analyzeRally, handleMessage: handleMessage, dispose: dispose, cancel: function () { state.cancelRequested = true; } };
  window.onerror = function (message, source, line) {
    post({ type: 'error', stage: 'page', message: String(message) + ' @' + source + ':' + line });
  };
  post({ type: 'ready', tasksVision: (window.SWINGLAB_POSE_BUILD || {}).tasksVision || null });
})();
