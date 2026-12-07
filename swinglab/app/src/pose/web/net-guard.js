/*
 * SwingLab：WebView から外への通信を止める（ゲート3 D6。CSP と二重にする）。
 * MediaPipe（@mediapipe/tasks-vision）はタスクを作るたびに利用統計のロガーを作り、
 * 60 秒ごと・close 時に fetch で https://odml.pa.googleapis.com/v1/log へ送る。ここでそれを含む外への fetch / XHR /
 * sendBeacon / WebSocket / EventSource / window.open を止める。ロガーは最初の失敗で自分のタイマーを止める。
 * 許すのは file: / blob: / data: / about: だけ（同じフォルダの WASM・モデル・動画）。
 * 止めた宛先は window.__swinglabBlocked に積む（検証用。宛先の URL だけで中身は持たない）。
 */
(function () {
  'use strict';
  const LOCAL = /^(file|blob|data|about):/i;
  const blocked = (window.__swinglabBlocked = window.__swinglabBlocked || []);

  function abs(u) {
    try {
      return new URL(String(u && u.url ? u.url : u), window.location.href).href;
    } catch (_e) {
      return String(u);
    }
  }
  function isLocal(u) {
    return LOCAL.test(abs(u));
  }
  function note(kind, u) {
    blocked.push({ kind: kind, url: abs(u).slice(0, 200) });
    if (blocked.length > 50) blocked.shift();
  }

  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      if (!isLocal(input)) {
        note('fetch', input);
        return Promise.reject(new TypeError('blocked by SwingLab: network access is disabled'));
      }
      return origFetch(input, init);
    };
  }

  if (typeof XMLHttpRequest === 'function') {
    const origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (!isLocal(url)) {
        note('xhr', url);
        throw new TypeError('blocked by SwingLab: network access is disabled');
      }
      return origOpen.apply(this, arguments);
    };
  }

  if (navigator && typeof navigator.sendBeacon === 'function') {
    navigator.sendBeacon = function (url) {
      note('beacon', url);
      return false;
    };
  }

  ['WebSocket', 'EventSource'].forEach(function (name) {
    if (typeof window[name] !== 'function') return;
    window[name] = function (url) {
      note(name, url);
      throw new TypeError('blocked by SwingLab: network access is disabled');
    };
  });

  window.open = function (url) {
    note('open', url);
    return null;
  };
})();
