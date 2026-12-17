/* SwingLab ラリー分析 HUD mock renderer (dummy data only; the court is a drawing, not video). */
(function () {
  const L = 23.77, HW = 5.485, SW = 4.115, NET = L / 2, SVC = 6.4;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]); return a.map(x => x / l); };

  // Fixed camera behind the near baseline, a little high (撮影の前提どおり).
  function camera(w, h, o = {}) {
    const c = o.cam || [0, -9.5, 5.5], t = o.target || [0, 12.5, 0];
    const f = norm(sub(t, c)), r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
    const F = (o.f || 0.82) * h * 1.6, cx = w / 2, cy = h * (o.cy || 0.44);
    return (x, y, z = 0) => { const p = sub([x, y, z], c); const zc = dot(p, f); return [cx + F * dot(p, r) / zc, cy - F * dot(p, u) / zc]; };
  }
  const pt = (P, x, y, z) => P(x, y, z).map(v => v.toFixed(1)).join(',');
  const poly = (P, pts) => pts.map(p => pt(P, p[0], p[1], p[2] || 0)).join(' ');
  const line = (P, a, b, extra = '') => { const A = P(...a), B = P(...b); return `<line x1="${A[0].toFixed(1)}" y1="${A[1].toFixed(1)}" x2="${B[0].toFixed(1)}" y2="${B[1].toFixed(1)}" ${extra}/>`; };

  function arc(from, to, apex, n = 40, s0 = 0, s1 = 1) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n;
      out.push([from[0] + (to[0] - from[0]) * s, from[1] + (to[1] - from[1]) * s, from[2] * (1 - s) + to[2] * s + 4 * apex * s * (1 - s)]);
    }
    return out;
  }
  const pathD = (P, pts) => pts.map((p, i) => (i ? 'L' : 'M') + P(...p).map(v => v.toFixed(1)).join(' ')).join('');

  function figure(P, x, y, scale = 1, color = '#3B4A5C', shirt = '#5B6B80') {
    const feet = P(x, y, 0), head = P(x, y, 1.75);
    const hgt = feet[1] - head[1], wd = hgt * 0.28 * scale;
    return `<g><rect x="${(feet[0] - wd / 2).toFixed(1)}" y="${(head[1] + hgt * 0.2).toFixed(1)}" width="${wd.toFixed(1)}" height="${(hgt * 0.42).toFixed(1)}" rx="${(wd / 3).toFixed(1)}" fill="${shirt}"/>` +
      `<rect x="${(feet[0] - wd * 0.36).toFixed(1)}" y="${(head[1] + hgt * 0.58).toFixed(1)}" width="${(wd * 0.72).toFixed(1)}" height="${(hgt * 0.42).toFixed(1)}" rx="${(wd / 4).toFixed(1)}" fill="${color}"/>` +
      `<circle cx="${head[0].toFixed(1)}" cy="${(head[1] + hgt * 0.1).toFixed(1)}" r="${(hgt * 0.1).toFixed(1)}" fill="#D8B48E"/></g>`;
  }

  function scene(w, h, s, camOpt) {
    const P = camera(w, h, camOpt);
    const g = [];
    g.push(`<defs><linearGradient id="sky${s.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0C121A"/><stop offset="1" stop-color="#1F2B38"/></linearGradient></defs>`);
    g.push(`<rect width="${w}" height="${h}" fill="url(#sky${s.id})"/>`);
    // lights in the distance
    [[0.12, 0.1], [0.3, 0.16], [0.7, 0.08], [0.86, 0.18], [0.55, 0.13]].forEach(([a, b]) => g.push(`<circle cx="${a * w}" cy="${b * h}" r="2.2" fill="#F5C26B" opacity=".8"/>`));
    // ground + fence
    const GX = HW + 4, GY0 = -6, GY1 = L + 6;
    g.push(`<polygon points="${poly(P, [[-GX, GY1, 3], [GX, GY1, 3], [GX, GY1, 0], [-GX, GY1, 0]])}" fill="#1E4A6E" opacity=".9"/>`);
    g.push(`<polygon points="${poly(P, [[-GX, GY0], [GX, GY0], [GX, GY1], [-GX, GY1]])}" fill="#2E6B58"/>`);
    g.push(`<polygon points="${poly(P, [[-HW - 1.2, -2.5], [HW + 1.2, -2.5], [HW + 1.2, L + 2.5], [-HW - 1.2, L + 2.5]])}" fill="#2F5C8E"/>`);
    // lines
    const ln = 'stroke="#F2F5F7" stroke-width="1.6" stroke-linecap="round"';
    const ls = [];
    [[-HW, 0, 0, HW, 0, 0], [-HW, L, 0, HW, L, 0], [-HW, 0, 0, -HW, L, 0], [HW, 0, 0, HW, L, 0], [-SW, 0, 0, -SW, L, 0], [SW, 0, 0, SW, L, 0],
     [-SW, NET - SVC, 0, SW, NET - SVC, 0], [-SW, NET + SVC, 0, SW, NET + SVC, 0], [0, NET - SVC, 0, 0, NET + SVC, 0], [0, 0, 0, 0, 0.3, 0], [0, L, 0, 0, L - 0.3, 0]]
      .forEach(a => ls.push(line(P, a.slice(0, 3), a.slice(3), ln)));
    g.push(ls.join(''));
    if (s.deepZoneOnVideo) g.push(`<polygon points="${poly(P, [[-HW, L - 4], [HW, L - 4], [HW, L], [-HW, L]])}" fill="#4FD8E8" opacity=".14"/>`);
    // far player
    g.push(figure(P, s.far ? s.far[0] : -0.6, s.far ? s.far[1] : L + 1.2));
    // net
    g.push(`<polygon points="${poly(P, [[-HW - 0.9, NET, 0], [HW + 0.9, NET, 0], [HW + 0.9, NET, 1.07], [0, NET, 0.914], [-HW - 0.9, NET, 1.07]])}" fill="rgba(10,14,20,.45)"/>`);
    g.push(`<polyline points="${poly(P, [[-HW - 0.9, NET, 1.07], [0, NET, 0.914], [HW + 0.9, NET, 1.07]])}" fill="none" stroke="#F2F5F7" stroke-width="1.6"/>`);
    // trajectory (halo first, then the line — same rule as the skeleton overlay)
    const t = s.traj;
    if (t) {
      const prog = t.progress ?? 1;
      if (t.prev) { const d = pathD(P, arc(t.prev.from, t.prev.to, t.prev.apex)); g.push(`<path d="${d}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-dasharray="3 4"/>`); }
      const segs = t.lost ? [[0, t.lost[0], 'solid'], [t.lost[0], t.lost[1], 'lost'], [t.lost[1], prog, 'solid']] : [[0, prog, 'solid']];
      segs.forEach(([a, b, k]) => {
        const d = pathD(P, arc(t.from, t.to, t.apex, 30, a, b));
        if (k === 'lost') g.push(`<path d="${d}" fill="none" stroke="#C9D1DA" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/>`);
        else g.push(`<path d="${d}" fill="none" stroke="rgba(0,0,0,.6)" stroke-width="7" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#4FD8E8" stroke-width="3" stroke-linecap="round"/>`);
      });
      if (prog >= 1) { const b = P(...t.to); g.push(`<ellipse cx="${b[0].toFixed(1)}" cy="${b[1].toFixed(1)}" rx="7" ry="3" fill="none" stroke="#4FD8E8" stroke-width="2"/>`); }
      const cur = arc(t.from, t.to, t.apex, 1, prog, prog)[0], C = P(...cur);
      const dash = t.lost && prog < t.lost[1] ? ' stroke-dasharray="3 3"' : '';
      g.push(`<circle cx="${C[0].toFixed(1)}" cy="${C[1].toFixed(1)}" r="3.4" fill="#E6F24A"/><circle cx="${C[0].toFixed(1)}" cy="${C[1].toFixed(1)}" r="8" fill="none" stroke="rgba(0,0,0,.6)" stroke-width="4"/><circle cx="${C[0].toFixed(1)}" cy="${C[1].toFixed(1)}" r="8" fill="none" stroke="#FFD400" stroke-width="2"${dash}/>`);
      s._ball = C;
      if (t.labelAt != null) {
        const L1 = P(...arc(t.from, t.to, t.apex, 1, t.labelAt, t.labelAt)[0]);
        const lx = L1[0] + (t.labelDx || 40), ly = L1[1] - (t.labelDy || 34);
        g.push(`<polyline points="${L1[0].toFixed(1)},${L1[1].toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${(lx + (t.labelDx < 0 ? -10 : 10)).toFixed(1)},${ly.toFixed(1)}" fill="none" stroke="rgba(0,0,0,.6)" stroke-width="4"/><polyline points="${L1[0].toFixed(1)},${L1[1].toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${(lx + (t.labelDx < 0 ? -10 : 10)).toFixed(1)},${ly.toFixed(1)}" fill="none" stroke="#4FD8E8" stroke-width="1.5"/>`);
        s._label = [lx + (t.labelDx < 0 ? -10 : 10), ly, t.labelDx < 0];
      }
    }
    // near player (drawn last, closest to camera)
    g.push(figure(P, s.near ? s.near[0] : 2.4, s.near ? s.near[1] : -1.0, 1, '#2B3442', '#4A5D78'));
    return g.join('');
  }

  // Mini court (far side on top). Player's shots land on the far half.
  function miniCourt(s, w = 44, h = 92, id = '') {
    const X = x => ((x + HW) / (2 * HW)) * w, Y = y => h - (y / L) * h;
    const p = [];
    p.push(`<defs><pattern id="hat${id}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="rgba(79,216,232,.22)"/><line x1="0" y1="0" x2="0" y2="5" stroke="#4FD8E8" stroke-width="1.6"/></pattern></defs>`);
    p.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="#16283B" stroke="#E6EBEF" stroke-width="1.2"/>`);
    p.push(`<rect x="0" y="0" width="${w}" height="${(4 / L * h).toFixed(1)}" fill="url(#hat${id})"/>`);
    const st = 'stroke="#E6EBEF" stroke-width="1"';
    p.push(`<line x1="${X(-SW)}" y1="0" x2="${X(-SW)}" y2="${h}" ${st}/><line x1="${X(SW)}" y1="0" x2="${X(SW)}" y2="${h}" ${st}/>`);
    p.push(`<line x1="${X(-SW)}" y1="${Y(NET + SVC)}" x2="${X(SW)}" y2="${Y(NET + SVC)}" ${st}/><line x1="${X(-SW)}" y1="${Y(NET - SVC)}" x2="${X(SW)}" y2="${Y(NET - SVC)}" ${st}/>`);
    p.push(`<line x1="${X(0)}" y1="${Y(NET + SVC)}" x2="${X(0)}" y2="${Y(NET - SVC)}" ${st}/>`);
    p.push(`<line x1="-4" y1="${h / 2}" x2="${w + 4}" y2="${h / 2}" stroke="#FFFFFF" stroke-width="2"/>`);
    (s.landings || []).forEach(d => {
      if (d.cur) p.push(`<circle cx="${X(d.x).toFixed(1)}" cy="${Y(d.y).toFixed(1)}" r="4.2" fill="none" stroke="#FFD400" stroke-width="2.2"/>`);
      else p.push(`<circle cx="${X(d.x).toFixed(1)}" cy="${Y(d.y).toFixed(1)}" r="2.4" fill="#FFFFFF"/>`);
    });
    return `<svg width="${w + 8}" height="${h}" viewBox="-4 0 ${w + 8} ${h}" aria-hidden="true">${p.join('')}</svg>`;
  }

  const legend = id => `<div class="legend">
    <span><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="4.5" fill="none" stroke="#FFD400" stroke-width="2.2"/></svg>今の球</span>
    <span><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="2.6" fill="#fff"/></svg>前の球</span>
    <span><svg viewBox="0 0 14 14"><defs><pattern id="lh${id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="rgba(79,216,232,.22)"/><line x1="0" y1="0" x2="0" y2="4" stroke="#4FD8E8" stroke-width="1.4"/></pattern></defs><rect x="1" y="3" width="12" height="8" fill="url(#lh${id})" stroke="#4FD8E8"/></svg>深い球</span></div>`;

  const two = n => String(n).padStart(2, '0');

  function render(el, s) {
    const land = el.classList.contains('landscape');
    const w = land ? 844 : 390, h = land ? 390 : 219;
    const sp = s.speed == null
      ? `<div class="v none"><span class="n">—</span></div>`
      : `<div class="v"><span class="ap">約</span><span class="n">${s.speed}</span><span class="u">km/h</span></div>`;
    const maxV = 130, bh = land ? 44 : 62;
    const bars = s.last5.map(b => `<div class="${b.cur ? 'cur' : ''}">${b.v == null && !b.miss ? `<span class="val"></span><i class="bar future"></i>` : b.v == null ? `<span class="val n none">—</span><i class="bar none"></i>` : `<span class="val n">${b.v}</span><i class="bar" style="height:${Math.round(b.v / maxV * bh)}px"></i>`}<span class="ix">${two(b.n)}</span></div>`).join('');
    const on = Math.round(s.deep.hit / s.deep.total * 10);
    const speedSR = s.speed == null ? '球速は推定できませんでした' : `推定平均球速 約${s.speed}キロ`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${s.n}球目、${speedSR}、${s.shot || 'ショットの種類は判定できませんでした'}、${s.course || 'コースは判定できませんでした'}。深い球 ${s.deep.total}球中${s.deep.hit}球。`);
    el.innerHTML = `
      <div class="hud-video"><svg class="scene" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">${scene(w, h, s, land ? { f: 0.62, cy: 0.5 } : undefined)}</svg></div>
      <div class="hud-top">
        <div class="brand"><b>ラリー分析</b><small>SwingLab</small></div>
        <div class="idx"><span class="lb">何球目</span><div class="v"><span class="n">${two(s.n)}</span></div></div>
        <div><span class="lb">推定 平均球速</span>${sp}</div>
        <div><span class="lb">ショット</span><div class="v ${s.shot && s.shot.length > 4 ? 'sm' : ''} ${s.shot ? '' : 'none'}">${s.shot || '—'}</div></div>
        <div><span class="lb">コース</span><div class="v ${s.course && s.course.length > 4 ? 'sm' : ''} ${s.course ? '' : 'none'}">${s.course || '—'}</div></div>
      </div>
      <div class="hud-bot">
        <section class="deep"><h4>深い球</h4><div class="pct n">${Math.round(s.deep.hit / s.deep.total * 100)}<small>%</small></div>
          <div class="seg10">${Array.from({ length: 10 }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</div>
          <div class="cap">ベースラインから4m以内<br><b class="num">${s.deep.hit} / ${s.deep.total} 球</b></div></section>
        <section><h4>直近5球 <small>推定 km/h</small></h4><div class="bars">${bars}</div></section>
        <section><h4>着地点</h4><div class="land">${miniCourt(s, land ? 40 : 40, land ? 70 : 86, s.id)}${legend(s.id)}</div></section>
      </div>`;
    const video = el.querySelector('.hud-video');
    // in portrait the bands sit outside the video: shift video below the top band
    if (!land) { el.insertBefore(el.querySelector('.hud-top'), video); }
    if (s._label) {
      const k = land ? 1 : video.clientWidth / w; const [x0, y0, left] = s._label; const x = x0 * k, y = y0 * k; const tg = document.createElement('div'); tg.className = 'tagv'; tg.textContent = s.label;
      video.appendChild(tg); const r = tg.getBoundingClientRect();
      tg.style.left = (left ? x - r.width : x) + 'px'; tg.style.top = (y - 11) + 'px';
    }
    if (s.serve) video.insertAdjacentHTML('beforeend', `<div class="serve"><div class="h"><b>相手のサーブ</b>推定</div><div class="sp"><span class="ap">約</span><span class="n">${s.serve.speed}</span><span class="u">km/h</span></div><div class="ft">打点→最初のバウンド<b>${s.serve.t.toFixed(2)} s</b></div></div>`);
    if (s.speed == null && s.reason) video.insertAdjacentHTML('beforeend', `<div class="nospeed"><b>球速：推定できませんでした</b>${s.reason}</div>`);
  }

  // ---- dummy states ----
  const prevLand = [{ x: 2.6, y: 21.4 }, { x: -1.2, y: 17.0 }];
  const S = {
    A: { id: 'A', n: 3, speed: 65, shot: 'フォア', course: 'クロス', label: 'フォア · クロス',
      traj: { from: [2.2, -0.6, 1.0], to: [-3.3, 21.3, 0], apex: 1.7, progress: 0.62, labelAt: 0.3, labelDx: -46, labelDy: 30 },
      deep: { hit: 2, total: 3 }, last5: [{ n: 1, v: 40 }, { n: 2, v: 85 }, { n: 3, v: 65, cur: true }, { n: 4 }, { n: 5 }],
      landings: [...prevLand, { x: -3.3, y: 21.3, cur: true }], near: [2.6, -1.1], far: [1.8, L + 1.6] },
    B: { id: 'B', n: 1, speed: 40, shot: 'リターン', course: 'クロス', label: 'リターン',
      traj: { from: [-2.2, -0.4, 0.9], to: [2.4, 18.6, 0], apex: 2.6, progress: 0.42, labelAt: 0.3, labelDx: -56, labelDy: 30 },
      serve: { speed: 95, t: 0.70 }, deep: { hit: 0, total: 1 }, last5: [{ n: 1, v: 40, cur: true }, { n: 2 }, { n: 3 }, { n: 4 }, { n: 5 }],
      landings: [{ x: 2.4, y: 18.6, cur: true }], near: [-2.0, -0.9], far: [0.6, L + 0.9] },
    C: { id: 'C', n: 4, speed: null, shot: '片手バック', course: 'ストレート', label: '片手バック · ストレート',
      reason: 'ボールを見失った区間があります', deepZoneOnVideo: false,
      traj: { from: [-2.6, -0.3, 0.9], to: [-3.6, 20.4, 0], apex: 1.8, progress: 0.8, lost: [0.28, 0.56], labelAt: 0.16, labelDx: 46, labelDy: 30 },
      deep: { hit: 3, total: 4 }, last5: [{ n: 1, v: 40 }, { n: 2, v: 85 }, { n: 3, v: 65 }, { n: 4, cur: true, miss: true }, { n: 5 }],
      landings: [...prevLand, { x: -3.3, y: 21.3 }, { x: -3.6, y: 20.4, cur: true }], near: [-2.9, -0.8], far: [-2.4, L + 1.4] },
  };
  window.Rally = { render, states: S, miniCourt, camera, scene, L, HW };
  document.querySelectorAll('[data-hud]').forEach(el => render(el, Object.assign({}, S[el.dataset.hud], el.dataset.id ? { id: el.dataset.id } : {})));
})();
