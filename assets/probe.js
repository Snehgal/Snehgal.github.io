/*
 * Attention section: an interactive attention-map viewer.
 *
 * The scene is split into a GRID × GRID set of patches, as a vision
 * transformer would see it. Pointing at a patch shows how strongly that
 * patch (the query) attends to every other patch at the chosen layer.
 *
 * The attention is SYNTHETIC. It is built to show the typical pattern:
 *   early layers  -> a local neighbourhood around the query
 *   later layers  -> wider, concentrating on patches of the same object
 * To show real results instead, replace `attention(q, layer)` with a
 * lookup into exported maps (one GRID*GRID row per query per layer,
 * e.g. a uint8 array), and `drawScene` with the probed image.
 */
(() => {
  "use strict";

  const canvas = document.getElementById("probe-canvas");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const slider = document.getElementById("probe-layer");
  const layerOut = document.getElementById("probe-layer-out");
  const queryOut = document.getElementById("probe-query");
  const announce = document.getElementById("probe-announce");
  const playBtn = document.getElementById("probe-play");

  const GRID = 16;
  const LAYERS = 12;
  const N = GRID * GRID;

  // ---- scene (unit coordinates, y down) ---------------------------------

  const FLOOR_Y = 0.82;
  const RAMP = [[0.05, FLOOR_Y], [0.56, FLOOR_Y], [0.05, 0.45]];
  const BALL = { x: 0.249, y: 0.477, r: 0.095 };       // resting on the ramp's slope
  const CUBE = { x0: 0.60, y0: 0.50, x1: 0.89, y1: FLOOR_Y, o: 0.045 };
  const CUBE_HULL = [
    [CUBE.x0, CUBE.y0], [CUBE.x0 + CUBE.o, CUBE.y0 - CUBE.o],
    [CUBE.x1 + CUBE.o, CUBE.y0 - CUBE.o], [CUBE.x1 + CUBE.o, CUBE.y1 - CUBE.o],
    [CUBE.x1, CUBE.y1], [CUBE.x0, CUBE.y1],
  ];

  const NAMES = ["the wall", "the floor", "the ramp", "the ball", "the block"];
  const WALL = 0, FLOOR = 1, RAMP_ID = 2, BALL_ID = 3, CUBE_ID = 4;

  function inConvex(poly, x, y) {
    let sign = 0;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (c !== 0) {
        if (sign === 0) sign = Math.sign(c);
        else if (Math.sign(c) !== sign) return false;
      }
    }
    return true;
  }

  function segmentAt(x, y) {
    if ((x - BALL.x) ** 2 + (y - BALL.y) ** 2 <= BALL.r ** 2) return BALL_ID;
    if (inConvex(CUBE_HULL, x, y)) return CUBE_ID;
    if (inConvex(RAMP, x, y)) return RAMP_ID;
    return y >= FLOOR_Y ? FLOOR : WALL;
  }

  // label each patch by majority over a 5 × 5 sub-sample (objects win exact ties)
  const seg = new Uint8Array(N);
  for (let py = 0; py < GRID; py++) {
    for (let px = 0; px < GRID; px++) {
      const votes = [0, 0, 0, 0, 0];
      for (let sy = 0; sy < 5; sy++) {
        for (let sx = 0; sx < 5; sx++) {
          votes[segmentAt((px + (sx + 0.5) / 5) / GRID, (py + (sy + 0.5) / 5) / GRID)]++;
        }
      }
      let best = 0;
      for (let k = 1; k < 5; k++) {
        if (votes[k] > votes[best] || (k >= RAMP_ID && votes[k] === votes[best])) best = k;
      }
      seg[py * GRID + px] = best;
    }
  }

  function drawScene(c, S) {
    const wall = c.createLinearGradient(0, 0, 0, FLOOR_Y * S);
    wall.addColorStop(0, "#ece7dd");
    wall.addColorStop(1, "#dbd3c5");
    c.fillStyle = wall;
    c.fillRect(0, 0, S, FLOOR_Y * S);

    const floor = c.createLinearGradient(0, FLOOR_Y * S, 0, S);
    floor.addColorStop(0, "#cbc1af");
    floor.addColorStop(1, "#b7ac98");
    c.fillStyle = floor;
    c.fillRect(0, FLOOR_Y * S, S, S - FLOOR_Y * S);

    // soft contact shadows
    c.fillStyle = "rgba(40, 30, 20, 0.18)";
    c.beginPath();
    c.ellipse(((CUBE.x0 + CUBE.x1) / 2 + 0.03) * S, (FLOOR_Y + 0.012) * S, 0.14 * S, 0.018 * S, 0, 0, 2 * Math.PI);
    c.fill();
    c.beginPath();
    c.ellipse(0.32 * S, (FLOOR_Y + 0.012) * S, 0.27 * S, 0.016 * S, 0, 0, 2 * Math.PI);
    c.fill();

    // ramp
    c.beginPath();
    c.moveTo(RAMP[0][0] * S, RAMP[0][1] * S);
    c.lineTo(RAMP[1][0] * S, RAMP[1][1] * S);
    c.lineTo(RAMP[2][0] * S, RAMP[2][1] * S);
    c.closePath();
    const wood = c.createLinearGradient(0.05 * S, 0.45 * S, 0.3 * S, FLOOR_Y * S);
    wood.addColorStop(0, "#c99a68");
    wood.addColorStop(1, "#a97a4b");
    c.fillStyle = wood;
    c.fill();
    c.strokeStyle = "#8a6239";
    c.lineWidth = Math.max(1, S / 300);
    c.beginPath();
    c.moveTo(RAMP[2][0] * S, RAMP[2][1] * S);
    c.lineTo(RAMP[1][0] * S, RAMP[1][1] * S);
    c.stroke();

    // block: front, top, side
    const { x0, y0, x1, y1, o } = CUBE;
    c.fillStyle = "#3f5c9c";
    c.fillRect(x0 * S, y0 * S, (x1 - x0) * S, (y1 - y0) * S);
    c.fillStyle = "#5c7bbd";
    c.beginPath();
    c.moveTo(x0 * S, y0 * S); c.lineTo((x0 + o) * S, (y0 - o) * S);
    c.lineTo((x1 + o) * S, (y0 - o) * S); c.lineTo(x1 * S, y0 * S);
    c.closePath(); c.fill();
    c.fillStyle = "#2e477c";
    c.beginPath();
    c.moveTo(x1 * S, y0 * S); c.lineTo((x1 + o) * S, (y0 - o) * S);
    c.lineTo((x1 + o) * S, (y1 - o) * S); c.lineTo(x1 * S, y1 * S);
    c.closePath(); c.fill();

    // ball (ochre, so it never reads as the site's accent colour)
    const g = c.createRadialGradient(
      (BALL.x - BALL.r * 0.35) * S, (BALL.y - BALL.r * 0.35) * S, BALL.r * 0.1 * S,
      BALL.x * S, BALL.y * S, BALL.r * S);
    g.addColorStop(0, "#f1d08a");
    g.addColorStop(0.55, "#d9a23a");
    g.addColorStop(1, "#a8761f");
    c.fillStyle = g;
    c.beginPath();
    c.arc(BALL.x * S, BALL.y * S, BALL.r * S, 0, 2 * Math.PI);
    c.fill();
  }

  // ---- synthetic attention ---------------------------------------------

  // deterministic per-(layer, patch) jitter so maps look textured, not perfect
  function jitter(layer, j) {
    let h = (layer * 374761393 + j * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (((h ^ (h >>> 16)) >>> 0) / 4294967296) - 0.5;
  }

  const logits = new Float32Array(N);
  const attn = new Float32Array(N);

  // layer may be fractional (for smooth playback); returns attn scaled to max 1
  function attention(q, layer) {
    const t = (layer - 1) / (LAYERS - 1);
    const sigma = 0.55 + 5 * t * t;           // receptive field, in patches
    const same = 8 * Math.pow(t, 1.3);         // pull towards the query's object
    const lo = Math.floor(layer), hi = Math.min(LAYERS, lo + 1), f = layer - lo;
    const qx = q % GRID, qy = (q / GRID) | 0;
    let max = -Infinity;
    for (let j = 0; j < N; j++) {
      const dx = (j % GRID) - qx, dy = ((j / GRID) | 0) - qy;
      const noise = (1 - f) * jitter(lo, j) + f * jitter(hi, j);
      const l = -(dx * dx + dy * dy) / (2 * sigma * sigma)
        + (seg[j] === seg[q] ? same : 0)
        + 0.45 * noise;
      logits[j] = l;
      if (l > max) max = l;
    }
    let z = 0, top = 0;
    for (let j = 0; j < N; j++) { attn[j] = Math.exp(logits[j] - max); z += attn[j]; }
    for (let j = 0; j < N; j++) { attn[j] /= z; if (attn[j] > top) top = attn[j]; }
    for (let j = 0; j < N; j++) attn[j] = Math.pow(attn[j] / top, 0.85);
    return attn;
  }

  // ---- rendering --------------------------------------------------------

  let S = 0, dpr = 1;
  const sceneCanvas = document.createElement("canvas");
  const dimCanvas = document.createElement("canvas");
  const tintCanvas = document.createElement("canvas");
  dimCanvas.width = dimCanvas.height = tintCanvas.width = tintCanvas.height = GRID;
  const dimCtx = dimCanvas.getContext("2d");
  const tintCtx = tintCanvas.getContext("2d");
  const dimData = dimCtx.createImageData(GRID, GRID);
  const tintData = tintCtx.createImageData(GRID, GRID);

  const darkMQ = window.matchMedia("(prefers-color-scheme: dark)");
  let accent = [192, 57, 27];
  let wash = [24, 20, 16];
  let washStrength = 0.5;

  function hexToRgb(v, fallback) {
    const m = /^#?([0-9a-f]{6})$/i.exec((v || "").trim());
    if (!m) return fallback;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // light theme: a soft dark wash; dark theme: fade unlit patches into the page
  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    accent = hexToRgb(cs.getPropertyValue("--accent"), accent);
    if (darkMQ.matches) {
      wash = hexToRgb(cs.getPropertyValue("--paper"), [20, 19, 18]);
      washStrength = 0.72;
    } else {
      wash = [24, 20, 16];
      washStrength = 0.5;
    }
  }

  function resize() {
    const w = Math.max(1, Math.round(canvas.getBoundingClientRect().width));
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (w === S && d === dpr) return false;
    S = w; dpr = d;
    canvas.width = sceneCanvas.width = Math.round(S * dpr);
    canvas.height = sceneCanvas.height = Math.round(S * dpr);
    const sc = sceneCanvas.getContext("2d");
    sc.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(sc, S);
    return true;
  }

  let query = 0;
  let layer = 1;

  function render() {
    if (!S) return;
    const a = attention(query, layer);
    for (let j = 0; j < N; j++) {
      const k = j * 4;
      dimData.data[k] = wash[0]; dimData.data[k + 1] = wash[1]; dimData.data[k + 2] = wash[2];
      dimData.data[k + 3] = Math.round((1 - a[j]) * washStrength * 255);
      tintData.data[k] = accent[0]; tintData.data[k + 1] = accent[1]; tintData.data[k + 2] = accent[2];
      tintData.data[k + 3] = Math.round(a[j] * 0.12 * 255);
    }
    dimCtx.putImageData(dimData, 0, 0);
    tintCtx.putImageData(tintData, 0, 0);

    // everything below is drawn in device pixels so lines snap to the patch grid
    const W = canvas.width;
    const edge = (i) => Math.round((i * W) / GRID);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    ctx.drawImage(sceneCanvas, 0, 0);
    // one crisp square per patch: the map has one value per patch
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(dimCanvas, 0, 0, W, W);
    ctx.drawImage(tintCanvas, 0, 0, W, W);

    // patch grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < GRID; i++) {
      const p = edge(i) + 0.5;
      ctx.moveTo(p, 0); ctx.lineTo(p, W);
      ctx.moveTo(0, p); ctx.lineTo(W, p);
    }
    ctx.stroke();

    // query patch
    const qx = query % GRID, qy = (query / GRID) | 0;
    const x0 = edge(qx), y0 = edge(qy), x1 = edge(qx + 1), y1 = edge(qy + 1);
    const inset = 1.5 * dpr;
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = "rgba(20, 18, 16, 0.85)";
    ctx.strokeRect(x0 + inset, y0 + inset, x1 - x0 - 2 * inset, y1 - y0 - 2 * inset);
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(x0 + inset, y0 + inset, x1 - x0 - 2 * inset, y1 - y0 - 2 * inset);

    if (queryOut) queryOut.textContent = NAMES[seg[query]];
  }

  function setLayer(v, fromSlider) {
    layer = v;
    const shown = String(Math.round(v));
    if (layerOut && layerOut.textContent !== shown) layerOut.textContent = shown;
    if (slider && !fromSlider && slider.value !== shown) slider.value = shown;
    if (slider) slider.setAttribute("aria-valuetext", `Layer ${shown} of ${LAYERS}`);
    render();
  }

  function setQuery(q) {
    if (q < 0 || q >= N || q === query) return;
    query = q;
    render();
  }

  // ---- playback through the layers ----------------------------------------

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const PLAY_MS = 4200;
  let raf = 0, playStart = -1, interacted = false;

  function stopPlay() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    playStart = -1;
  }

  function step(now) {
    if (playStart < 0) playStart = now;
    const u = Math.min(1, (now - playStart) / PLAY_MS);
    const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    setLayer(1 + eased * (LAYERS - 1), false);
    if (u < 1) raf = requestAnimationFrame(step);
    else { raf = 0; playStart = -1; setLayer(LAYERS, false); }
  }

  function play() {
    stopPlay();
    if (reduceMotion.matches) { setLayer(LAYERS, false); return; }
    raf = requestAnimationFrame(step);
  }

  // ---- input --------------------------------------------------------------

  function patchFromEvent(e) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * GRID);
    const y = Math.floor(((e.clientY - r.top) / r.height) * GRID);
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return -1;
    return y * GRID + x;
  }

  function selectFromEvent(e) {
    const q = patchFromEvent(e);
    if (q >= 0) { interacted = true; setQuery(q); }
  }

  // mouse: follow the pointer; touch and pen: real taps only (click does not
  // fire after a scroll gesture, so swiping past the figure changes nothing)
  canvas.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") selectFromEvent(e); });
  canvas.addEventListener("click", selectFromEvent);

  canvas.addEventListener("keydown", (e) => {
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    interacted = true;
    const x = (query % GRID) + m[0], y = ((query / GRID) | 0) + m[1];
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
    setQuery(y * GRID + x);
    if (announce) {
      const text = `Row ${y + 1}, column ${x + 1}: ${NAMES[seg[query]]}`;
      if (announce.textContent !== text) announce.textContent = text;
    }
  });

  if (slider) {
    slider.addEventListener("input", () => {
      interacted = true;
      stopPlay();
      setLayer(Number(slider.value), true);
    });
  }
  if (playBtn) playBtn.addEventListener("click", () => { interacted = true; play(); });

  // ---- setup ------------------------------------------------------------------

  // start with the query on the block
  query = Math.floor(((CUBE.y0 + CUBE.y1) / 2) * GRID) * GRID + Math.floor(((CUBE.x0 + CUBE.x1) / 2) * GRID);

  // if the layers will play on first view, start at layer 1 so there is no jump back
  const willAutoplay = "IntersectionObserver" in window && !reduceMotion.matches;
  layer = willAutoplay ? 1 : Number(slider ? slider.value : 9);

  readTheme();
  resize();
  setLayer(layer, false);

  const onResize = () => { if (resize()) render(); };
  if ("ResizeObserver" in window) new ResizeObserver(onResize).observe(canvas);
  else window.addEventListener("resize", onResize);

  // re-check sharpness when the window moves between screens of different density
  const watchDpr = () => {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      .addEventListener?.("change", () => { onResize(); watchDpr(); }, { once: true });
  };
  watchDpr();

  darkMQ.addEventListener?.("change", () => { readTheme(); render(); });

  // play once, the first time most of the figure is in view
  if (willAutoplay) {
    const io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      if (e.isIntersecting && e.intersectionRatio >= 0.55) {
        io.disconnect();
        if (!interacted) play();
      }
    }, { threshold: 0.6 });
    io.observe(canvas);
  }
})();
