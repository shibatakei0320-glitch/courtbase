/*
 * SwingLab 姿勢推定ランナー（WebView / ブラウザ共通、依存なしの素の JS）。
 *
 * - グローバル window.MPVision（@mediapipe/tasks-vision の CJS バンドル）を使う。
 * - PoseLandmarker を VIDEO モードで作り、<video> を一定間隔でシークして1コマずつ推定する。
 * - 結果は docs/contracts.md の PoseTrack 形式で返す。人物が見つからないコマは landmarks: [] とする。
 *
 * 外とのやりとり（すべて JSON）:
 *   受信: window.SwingLabPose.handleMessage({ type: 'init', ... }) / ({ type: 'analyze', ... }) / ({ type: 'cancel' })
 *         （RN 側は injectJavaScript で呼ぶ。window / document の 'message' イベントも受け付ける）
 *   送信: window.ReactNativeWebView.postMessage(JSON) があればそこへ。
 *         なければ window.__swinglabOnMessage(msg) を呼び、window.__swinglabLog に積む（ブラウザ単体での検証用）。
 *   メッセージ: ready / init_done / progress / result / error / log（src/pose/protocol.ts と対応）
 */
(function () {
  'use strict';

  let state = { landmarker: null, initPromise: null, initConfig: null, delegate: null, running: false, cancelRequested: false };

  function post(msg) {
    let rn = window.ReactNativeWebView;
    if (rn && typeof rn.postMessage === 'function') {
      rn.postMessage(JSON.stringify(msg));
    }
    if (typeof window.__swinglabOnMessage === 'function') {
      try { window.__swinglabOnMessage(msg); } catch (_e) { /* ignore */ }
    }
    let log = (window.__swinglabLog = window.__swinglabLog || []);
    log.push(msg.type === 'result' ? { type: 'result', requestId: msg.requestId, frames: msg.track.frames.length } : msg);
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

  function handleMessage(msg) {
    if (typeof msg === 'string') {
      try { msg = JSON.parse(msg); } catch (_e) { return; }
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'init') return init(msg.config || {});
    if (msg.type === 'analyze') return analyze(msg);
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
    state.landmarker = null;
    state.initPromise = null;
  }

  window.SwingLabPose = { init: init, analyze: analyze, handleMessage: handleMessage, dispose: dispose, cancel: function () { state.cancelRequested = true; } };
  window.onerror = function (message, source, line) {
    post({ type: 'error', stage: 'page', message: String(message) + ' @' + source + ':' + line });
  };
  post({ type: 'ready', tasksVision: (window.SWINGLAB_POSE_BUILD || {}).tasksVision || null });
})();
