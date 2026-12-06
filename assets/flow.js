/*
 * Hero figure: exact marginal flow-matching trajectories.
 *
 * Source  x0 ~ N(0, I)
 * Target  x1 ~ (1/K) Σ_k N(μ_k, s² I), K modes on a ring
 * Path    x_t = (1 − t) x0 + t x1          (linear / rectified-flow interpolant)
 *
 * For this pair the marginal velocity field has a closed form:
 *   σ_t² = (1 − t)² + t² s²
 *   p(k | x_t) ∝ N(x_t ; t μ_k, σ_t² I)
 *   E[x1 | x_t, k] = μ_k + (t s² / σ_t²)(x_t − t μ_k)
 *   E[x0 | x_t, k] = ((1 − t) / σ_t²)(x_t − t μ_k)
 *   v(x_t, t) = Σ_k p(k | x_t) (E[x1 | x_t, k] − E[x0 | x_t, k])
 *
 * Particles are integrated with Euler steps. A path is drawn in the
 * accent colour from the first step at which max_k p(k | x_t) ≥ 0.9.
 *
 * The flow plays once when the figure first comes into view and then
 * rests on the finished picture. Click (or Enter / Space) resamples.
 */
(() => {
  "use strict";

  const canvas = document.getElementById("flow");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");

  const K = 8;            // mixture modes
  const RADIUS = 2.25;    // ring radius (data units)
  const S = 0.16;         // per-mode std
  const N = 240;          // particles
  const STEPS = 200;      // Euler steps from t = 0 to t = 1
  const THRESH = 0.9;     // commitment threshold on max posterior
  const EXTENT = 3.3;     // half-width of the visible data window
  const DRAW_MS = 5200;   // duration of one flow

  const mus = [];
  for (let k = 0; k < K; k++) {
    const a = (2 * Math.PI * k) / K + Math.PI / 8;
    mus.push([RADIUS * Math.cos(a), RADIUS * Math.sin(a)]);
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ---- simulation ----------------------------------------------------

  let paths = null;  // Float32Array per particle: [x0,y0,x1,y1,...] for STEPS+1 points
  let commits;       // Int16Array: first step index with max posterior ≥ THRESH

  function randn() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  const logw = new Float64Array(K);
  const post = new Float64Array(K);

  // returns max posterior; writes velocity into out[0], out[1]
  function velocity(x, y, t, out) {
    const s2 = S * S;
    const vt = (1 - t) * (1 - t) + t * t * s2;
    let maxL = -Infinity;
    for (let k = 0; k < K; k++) {
      const dx = x - t * mus[k][0];
      const dy = y - t * mus[k][1];
      const l = -(dx * dx + dy * dy) / (2 * vt);
      logw[k] = l;
      if (l > maxL) maxL = l;
    }
    let z = 0;
    for (let k = 0; k < K; k++) { post[k] = Math.exp(logw[k] - maxL); z += post[k]; }

    const c1 = (t * s2) / vt;
    const c0 = (1 - t) / vt;
    let vx = 0, vy = 0, pmax = 0;
    for (let k = 0; k < K; k++) {
      const p = post[k] / z;
      if (p > pmax) pmax = p;
      const rx = x - t * mus[k][0];
      const ry = y - t * mus[k][1];
      vx += p * (mus[k][0] + (c1 - c0) * rx);
      vy += p * (mus[k][1] + (c1 - c0) * ry);
    }
    out[0] = vx; out[1] = vy;
    return pmax;
  }

  function simulate() {
    paths = new Array(N);
    commits = new Int16Array(N);
    const v = [0, 0];
    const dt = 1 / STEPS;
    for (let i = 0; i < N; i++) {
      const p = new Float32Array(2 * (STEPS + 1));
      let x = randn(), y = randn();
      let c = -1;
      p[0] = x; p[1] = y;
      for (let s = 0; s < STEPS; s++) {
        const pm = velocity(x, y, s * dt, v);
        if (c < 0 && pm >= THRESH) c = s;
        x += v[0] * dt;
        y += v[1] * dt;
        p[2 * s + 2] = x; p[2 * s + 3] = y;
      }
      paths[i] = p;
      commits[i] = c < 0 ? STEPS : c;
    }
  }

  // ---- drawing -------------------------------------------------------

  let size = 0, dpr = 1, scale = 1;
  let colInk = "#4a4741", colAccent = "#c0391b";

  function readColours() {
    const cs = getComputedStyle(document.documentElement);
    colInk = cs.getPropertyValue("--ink-2").trim() || colInk;
    colAccent = cs.getPropertyValue("--accent").trim() || colAccent;
  }

  // returns true if the backing store changed
  function resize() {
    const w = Math.max(1, Math.round(canvas.getBoundingClientRect().width));
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (w === size && d === dpr) return false;
    size = w; dpr = d;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    scale = size / (2 * EXTENT);
    return true;
  }

  const X = (x) => (x + EXTENT) * scale;
  const Y = (y) => (EXTENT - y) * scale;

  // draw all paths up to step `upto`
  function draw(upto) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    if (!paths) return;
    const last = Math.max(0, Math.min(STEPS, Math.floor(upto)));
    const lw = Math.max(0.6, size / 520);

    // faint mode markers
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = colInk;
    ctx.lineWidth = 1;
    for (let k = 0; k < K; k++) {
      ctx.beginPath();
      ctx.arc(X(mus[k][0]), Y(mus[k][1]), 3 * S * scale, 0, 2 * Math.PI);
      ctx.stroke();
    }

    // uncommitted segments
    ctx.lineWidth = lw;
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = colInk;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const p = paths[i];
      const end = Math.min(last, commits[i]);
      ctx.moveTo(X(p[0]), Y(p[1]));
      for (let s = 1; s <= end; s++) ctx.lineTo(X(p[2 * s]), Y(p[2 * s + 1]));
    }
    ctx.stroke();

    // committed segments
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = colAccent;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const c = commits[i];
      if (last <= c) continue;
      const p = paths[i];
      ctx.moveTo(X(p[2 * c]), Y(p[2 * c + 1]));
      for (let s = c + 1; s <= last; s++) ctx.lineTo(X(p[2 * s]), Y(p[2 * s + 1]));
    }
    ctx.stroke();

    // particle heads
    const r = Math.max(1.1, size / 300);
    for (const committed of [false, true]) {
      ctx.globalAlpha = committed ? 0.95 : 0.7;
      ctx.fillStyle = committed ? colAccent : colInk;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        if ((last > commits[i]) !== committed) continue;
        const p = paths[i];
        const x = X(p[2 * last]), y = Y(p[2 * last + 1]);
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 2 * Math.PI);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---- playback --------------------------------------------------------

  // ease so the early, undecided part of the flow is not rushed
  const ease = (u) => 1 - Math.pow(1 - u, 1.6);

  let raf = 0;
  let playing = false;   // a flow is in progress
  let elapsed = 0;       // ms into the current flow
  let lastNow = -1;
  let progress = 0;      // current step drawn (for redraws)
  let visible = false;

  function tick(now) {
    raf = 0;
    if (lastNow >= 0) elapsed += Math.min(now - lastNow, 100); // don't jump after a stall
    lastNow = now;
    const u = Math.min(1, elapsed / DRAW_MS);
    progress = ease(u) * STEPS;
    draw(progress);
    if (u >= 1) { playing = false; return; }
    schedule();
  }

  function schedule() {
    if (raf || !playing) return;
    if (!visible || document.hidden) { lastNow = -1; return; }
    raf = requestAnimationFrame(tick);
  }

  function play() {
    simulate();
    if (reduceMotion.matches) {
      playing = false;
      progress = STEPS;
      draw(progress);
      return;
    }
    playing = true;
    elapsed = 0;
    lastNow = -1;
    progress = 0;
    schedule();
  }

  // first play when the figure first scrolls into view
  let started = false;
  function onVisible(isVisible) {
    visible = isVisible;
    if (visible && !started) { started = true; play(); return; }
    schedule();
  }

  readColours();
  resize();

  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      onVisible(entries[entries.length - 1].isIntersecting);
    }).observe(canvas);
  } else {
    onVisible(true);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) lastNow = -1;
    schedule();
  });

  // keep the canvas sharp when its size changes
  const redraw = () => { if (resize() && paths) draw(progress); };
  if ("ResizeObserver" in window) new ResizeObserver(redraw).observe(canvas);
  else window.addEventListener("resize", redraw);

  // follow OS theme changes
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    readColours();
    if (paths) draw(progress);
  });

  // replay with a fresh sample
  const replay = () => {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    started = true;
    play();
  };
  canvas.addEventListener("click", replay);
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); replay(); }
  });
})();
