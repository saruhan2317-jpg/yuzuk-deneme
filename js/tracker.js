// js/tracker.js — hand tracking + finger pose/width (Agent A)
//
// createTracker(opts) -> { detect(source, {timestampMs, mode, finger}), detectAll(...), reset(), close() }
// See CONTRACT.md for the FingerPose shape and the image-space convention
// (un-mirrored source px, +x right, +y down, +z away from the camera).
//
// Everything is loaded from our own vendored files (no remote URLs).

import { HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import * as M from './measure.js?v=202612081300';
import { OneEuroFilter, OneEuroVector } from './filters.js?v=202612081300';

// The WasmFileset is built explicitly (not via FilesetResolver) so the paths are absolute URLs
// derived from this module's location. CSP notes for the host page: MediaPipe injects the loader
// as a same-origin <script> (script-src 'self'), compiles wasm ('wasm-unsafe-eval') and fetches the
// .wasm/.task files (connect-src 'self').

const DEFAULT_WASM = new URL('../vendor/mediapipe/wasm/', import.meta.url);
const DEFAULT_MODEL = new URL('../vendor/mediapipe/hand_landmarker.task', import.meta.url);

/** Resolve a user-supplied path against the page; default to paths relative to this module. */
function resolvePath(p, dflt) {
  if (!p) return dflt.href;
  try {
    return new URL(p, (typeof document !== 'undefined' && document.baseURI) || import.meta.url).href;
  } catch {
    return dflt.href;
  }
}

function sourceSize(src) {
  if (!src) return [0, 0];
  if (typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement) {
    if (src.readyState < 2) return [0, 0];
    return [src.videoWidth, src.videoHeight];
  }
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
    if (!src.complete) return [0, 0];
    return [src.naturalWidth, src.naturalHeight];
  }
  return [src.width | 0, src.height | 0]; // canvas, ImageBitmap, OffscreenCanvas, VideoFrame-ish
}

/**
 * Accepted range of measured/prior width ratio; outside it the measurement is treated as wrong.
 * The prior is only a ±15 % population estimate and is itself biased when MediaPipe's depth is off
 * (e.g. fingers much closer to the camera than the palm), so a very consistent measurement
 * (many agreeing scan lines) is trusted over a wider range than a marginal one.
 */
const PRIOR_ACCEPT = [0.72, 1.38];
const PRIOR_ACCEPT_STRONG = [0.62, 1.55];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ------------------------------------------------------------------------------------------
// width measurement on a rectified strip around the ring position
// ------------------------------------------------------------------------------------------
/** A CPU-backed working canvas for measureWidth(). */
export function createWorkCanvas() {
  const work =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : document.createElement('canvas');
  const ctx = work.getContext('2d', { willReadFrequently: true, alpha: false });
  return { work, ctx };
}

/**
 * Measure the apparent finger width around source point C.
 * The source is drawn (only the needed bounding box) into a small working canvas with a transform
 * that makes the projected finger axis `u` vertical: rows = scan lines perpendicular to `u`,
 * `nRows` of them spread over ±span along the axis, ~`target` working px across the prior width.
 * @param {{work, ctx}} wc   from createWorkCanvas()
 * @param {number[]} u       unit 2D axis direction (source px)
 * @param {number} priorW    prior width (source px) -> sets the search window and the sampling scale
 * @param {number} L2D       projected MCP->PIP length (source px) -> sets the span along the axis
 * @returns {{ok, widthPx, midOffset, slope, midPoint, dir, debug}} widthPx in source px, midOffset
 *   along p = (-u.y, u.x) in px, slope = tan of the in-plane misalignment between u and the finger.
 */
export function measureWidth(wc, source, W, H, C, u, priorW, L2D, target, nRows, debugOut = false) {
  const { work, ctx: wctx } = wc;
  const p = [-u[1], u[0]];
  const sc = clamp(target / priorW, 0.12, 4);
  const halfW = 1.3 * priorW; // source px each side of the centre line
  const span = Math.max(1.5, Math.min(0.15 * L2D, 0.45 * priorW)); // ± along the axis
  const Ww = Math.max(16, Math.ceil(2 * halfW * sc));
  const Hh = nRows;
  const ky = Hh / (2 * span);
  if (work.width !== Ww || work.height !== Hh) {
    work.width = Ww;
    work.height = Hh;
  }
  const cxw = Ww / 2, cyw = Hh / 2;
  const pc = p[0] * C.x + p[1] * C.y, uc = u[0] * C.x + u[1] * C.y;
  wctx.setTransform(1, 0, 0, 1, 0, 0);
  wctx.fillStyle = '#000';
  wctx.fillRect(0, 0, Ww, Hh);
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  wctx.setTransform(sc * p[0], ky * u[0], sc * p[1], ky * u[1], cxw - sc * pc, cyw - ky * uc);
  // only the bounding box of the strip is read from the source
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const a of [-halfW, halfW]) for (const b of [-span, span]) {
    const x = C.x + a * p[0] + b * u[0], y = C.y + a * p[1] + b * u[1];
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  x0 = Math.max(0, Math.floor(x0 - 2)); y0 = Math.max(0, Math.floor(y0 - 2));
  x1 = Math.min(W, Math.ceil(x1 + 2)); y1 = Math.min(H, Math.ceil(y1 + 2));
  if (x1 - x0 < 2 || y1 - y0 < 2) return { ok: false };
  try {
    wctx.drawImage(source, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  } catch {
    return { ok: false };
  }
  wctx.setTransform(1, 0, 0, 1, 0, 0);
  let img;
  try {
    img = wctx.getImageData(0, 0, Ww, Hh);
  } catch {
    return { ok: false }; // tainted canvas (cross-origin source)
  }
  const rowPitch = sc / ky; // one row, in working-x units
  const r = M.measureStrip(img, { cx: cxw, priorW: priorW * sc, rowPitch });
  const toSrc = (col, row) => {
    const a = (col - cxw) / sc, b = (row + 0.5 - cyw) / ky;
    return { x: C.x + a * p[0] + b * u[0], y: C.y + a * p[1] + b * u[1] };
  };
  const debug = {
    lines: r.lines.map((l) => ({
      ok: l.ok,
      a: Number.isFinite(l.left.pos) ? toSrc(l.left.pos, l.row) : null,
      b: Number.isFinite(l.right.pos) ? toSrc(l.right.pos, l.row) : null,
    })),
    valid: r.valid,
    total: r.total,
    strip: debugOut ? img : undefined,
    stripCx: cxw,
    perLine: debugOut
      ? r.lines.map((l) => ({ ok: l.ok, w: +(l.width / sc).toFixed(2), L: l.left, R: l.right }))
      : undefined,
    spread: r.spread,
    contrast: r.contrast,
  };
  if (!r.ok) return { ok: false, debug };
  const midOffset = (r.mid - cxw) / sc;
  const slope = r.slope / rowPitch;
  const dl = Math.hypot(1, slope);
  return {
    ok: true,
    widthPx: r.width / sc,
    midOffset,
    slope,
    // measured finger midline: a point on it and its 2D direction (source px)
    midPoint: { x: C.x + p[0] * midOffset, y: C.y + p[1] * midOffset },
    dir: [(u[0] + slope * p[0]) / dl, (u[1] + slope * p[1]) / dl],
    debug,
  };
}

/**
 * Fail fast, before ~10 MB of wasm + model are downloaded, when the page's Content-Security-Policy
 * forbids compiling WebAssembly (script-src without 'wasm-unsafe-eval' / 'unsafe-eval'). The thrown
 * Error has `code = 'WASM_BLOCKED'` so the UI can show a specific message instead of a network hint.
 */
async function assertWasmAllowed() {
  if (typeof WebAssembly !== 'object') {
    const err = new Error('WebAssembly is not available in this browser');
    err.code = 'WASM_UNAVAILABLE';
    throw err;
  }
  try {
    // smallest valid module: magic + version
    await WebAssembly.compile(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  } catch (e) {
    const err = new Error(`WebAssembly compilation is blocked (Content-Security-Policy needs 'wasm-unsafe-eval'): ${e && e.message}`);
    err.code = 'WASM_BLOCKED';
    err.cause = e;
    throw err;
  }
}

/**
 * @param {object} opts
 * @param {string} [opts.wasmPath]   folder of vision_wasm_internal.{js,wasm}; resolved against the page.
 *                                   Default: ../vendor/mediapipe/wasm relative to THIS module.
 * @param {string} [opts.modelPath]  hand_landmarker.task; default relative to this module.
 * @param {'GPU'|'CPU'} [opts.delegate] force a delegate (default: try GPU, fall back to CPU)
 * @param {('video'|'image')[]} [opts.modes] modes[0] = initial running mode of the single shared MediaPipe
 *                                   task (default 'video'); a second entry also creates a dedicated task
 *                                   for that mode eagerly (default: none, the shared task switches modes)
 * @param {number} [opts.numHands=2]
 * @param {boolean} [opts.debug]     keep the working strip ImageData + per-line data in pose.debug.scan
 */
export async function createTracker(opts = {}) {
  await assertWasmAllowed();
  const wasmBase = resolvePath(opts.wasmPath, DEFAULT_WASM).replace(/\/?$/, '/');
  const modelUrl = resolvePath(opts.modelPath, DEFAULT_MODEL);
  const fileset = {
    wasmLoaderPath: wasmBase + 'vision_wasm_internal.js',
    wasmBinaryPath: wasmBase + 'vision_wasm_internal.wasm',
  };
  const numHands = opts.numHands ?? 2;

  // Fetch the model once and share the bytes between the VIDEO and IMAGE instances.
  // The default model ships as a base64 JS module (hosts that only serve web file types);
  // an explicit opts.modelPath is fetched as a binary .task file.
  let modelBytes;
  if (opts.modelPath) {
    const resp = await fetch(modelUrl);
    if (!resp.ok) throw new Error(`Hand model could not be loaded (${resp.status})`);
    modelBytes = new Uint8Array(await resp.arrayBuffer());
  } else {
    const b64 = (await import('../vendor/mediapipe/hand_landmarker_model.js')).default;
    const bin = atob(b64);
    modelBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) modelBytes[i] = bin.charCodeAt(i);
  }

  async function makeLandmarker(mode, delegate) {
    return HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: modelBytes.slice(), delegate },
      runningMode: mode === 'video' ? 'VIDEO' : 'IMAGE',
      numHands,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }
  async function makeWithFallback(mode) {
    const order = opts.delegate === 'CPU' ? ['CPU'] : opts.delegate === 'GPU' ? ['GPU', 'CPU'] : ['GPU', 'CPU'];
    let lastErr;
    for (const d of order) {
      try {
        const lm = await makeLandmarker(mode, d);
        return { lm, delegate: d };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  }

  // ONE MediaPipe task by default (one wasm graph + one GL context: faster start, less memory on
  // phones). Its runningMode is switched between VIDEO and IMAGE on demand with setOptions(), which
  // for a runningMode-only change rebuilds the graph synchronously (model bytes stay in the wasm FS),
  // so detect() can stay synchronous. Only if a caller keeps alternating modes (e.g. a debug page that
  // runs detectAll(image) next to detect(video) every frame) is a dedicated second task created, in
  // the background. `opts.modes` with two entries creates both eagerly (old behaviour).
  const modes = opts.modes && opts.modes.length ? [...new Set(opts.modes)] : ['video'];
  let primary = await makeWithFallback(modes[0]);
  primary.mode = modes[0];
  /** dedicated instance per mode (only when created explicitly or after frequent switching) */
  const inst = {};
  if (modes.length > 1) {
    for (const m of modes.slice(1)) {
      try {
        inst[m] = await makeWithFallback(m);
        inst[m].mode = m;
      } catch { /* the shared instance will switch modes instead */ }
    }
  }
  let switches = 0;
  let switchWindowStart = 0;
  let spawning = null;
  /** Instance able to run `mode` right now (switching the shared one if needed), or null. */
  function instanceFor(mode) {
    if (inst[mode]) return inst[mode];
    if (primary.mode === mode) return primary;
    // switch the shared task's running mode (synchronous graph rebuild for runningMode-only changes)
    const now = performance.now();
    if (now - switchWindowStart > 5000) { switchWindowStart = now; switches = 0; }
    switches++;
    try {
      const p = primary.lm.setOptions({ runningMode: mode === 'video' ? 'VIDEO' : 'IMAGE' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
      primary.mode = mode;
    } catch (e) {
      // graph rebuild failed (e.g. lost GL context): rebuild the task in the requested mode
      noteError(e);
      recover(primary, mode, true);
      return null;
    }
    if (switches > 6 && !spawning) {
      // caller alternates modes every frame: give the other mode its own task (background)
      const other = mode === 'video' ? 'image' : 'video';
      spawning = makeWithFallback(other)
        .then((it) => {
          it.mode = other;
          inst[other] = it;
        })
        .catch(() => {});
    }
    return primary;
  }

  // Working canvas for the width measurement (CPU-backed, read every frame).
  const wc = createWorkCanvas();

  // ------------------------------------------------------------------------------------------
  // temporal state (video mode)
  // ------------------------------------------------------------------------------------------
  // One Euro parameters (tuned with test/e_run.py synth: sine / step / zoom motion of a real photo).
  // centre: beta is set per frame to CENTER_BETA_W / widthPx, i.e. the speed is measured in finger
  //   widths per second, so the lag/jitter trade-off does not depend on the video resolution
  //   (old fixed beta 0.012 px⁻¹ let the ring trail a fast-moving finger by up to ~2/3 of its width).
  // width: filtered in log space (relative change per second) so a hand moving toward the camera
  //   rescales the ring with little lag (old: 0.35 Hz in px, ~15 % too small/large while zooming).
  const CENTER_BETA_W = 2.2;
  const F = {
    center: new OneEuroVector(2, { minCutoff: 1.0, beta: 0.07, dCutoff: 2.0 }),
    logWidth: new OneEuroFilter({ minCutoff: 0.5, beta: 4.0, dCutoff: 1.0 }),
    axis: new OneEuroVector(3, { minCutoff: 1.0, beta: 0.5, dCutoff: 1.0 }),
    normal: new OneEuroVector(3, { minCutoff: 1.0, beta: 0.5, dCutoff: 1.0 }),
  };
  let state = null;
  function reset() {
    for (const k in F) F[k].reset();
    state = { lastTs: state ? state.lastTs : -Infinity, center: null, hand: null, finger: null, calib: null, misses: 0 };
  }
  reset();

  let recreating = false;
  let recreateTries = 0;
  let closed = false;
  let lastError = null, warned = false;
  const timing = { modelMs: 0, postMs: 0 }; // last detect(): MediaPipe time / our post-processing time
  /**
   * Rebuild a broken MediaPipe task on CPU in the background (GPU context loss, unsupported texture,
   * graph rebuild failure...). The current frame has no result; `recovering` is true meanwhile.
   */
  function recover(it, mode, anyDelegate = false) {
    if (recreating || recreateTries >= 3 || (!anyDelegate && it.delegate !== 'GPU')) return;
    recreating = true;
    recreateTries++;
    makeLandmarker(mode, 'CPU')
      .then((lm) => {
        try { it.lm.close(); } catch { /* ignore */ }
        const nu = { lm, delegate: 'CPU', mode };
        if (it === primary) primary = nu;
        else inst[mode] = nu;
      })
      .catch(() => {})
      .finally(() => { recreating = false; });
  }
  function noteError(e) {
    lastError = e;
    if (!warned) { warned = true; console.warn('[tracker] MediaPipe failed:', e); }
  }
  function runModel(source, mode, ts) {
    if (closed) return null;
    const it = instanceFor(mode);
    if (!it) return null;
    try {
      return mode === 'video' ? it.lm.detectForVideo(source, ts) : it.lm.detect(source);
    } catch (e) {
      noteError(e);
      // A tainted (cross-origin) source is not a GPU problem: a CPU task would fail the same way.
      const tainted = (e && e.name === 'SecurityError') || /tainted|cross-origin/i.test(String(e && e.message));
      if (!tainted) recover(it, it.mode);
      return null;
    }
  }

  // ------------------------------------------------------------------------------------------
  // per-hand pose
  // ------------------------------------------------------------------------------------------
  function buildCandidates(res, W, H) {
    const out = [];
    if (!res || !res.landmarks) return out;
    const hands = res.handedness || res.handednesses || [];
    for (let i = 0; i < res.landmarks.length; i++) {
      const lmN = res.landmarks[i];
      if (!lmN || lmN.length !== 21) continue;
      const cat = (hands[i] && hands[i][0]) || { categoryName: 'Right', score: 0.5 };
      const { pts, pxPerMetre, fitResidualPx } = M.pseudo3D(lmN, res.worldLandmarks && res.worldLandmarks[i], W, H);
      out.push({
        pts,
        pxPerMetre,
        fitResidualPx,
        mpLabel: cat.categoryName,
        handedness: M.anatomicalHandedness(cat.categoryName),
        score: cat.score ?? 0.5,
        palmPx: M.len(M.sub(pts[17], pts[5])),
      });
    }
    return out;
  }

  function computePose(cand, finger, source, W, H, mode) {
    const P = cand.pts;
    const f = M.FINGERS[finger] ? finger : 'ring';
    const isRight = cand.handedness === 'Right';
    const frame = M.fingerFrame(P, f, isRight);
    let C = M.ringCenter(P, f);
    const prior = M.priorWidthPx(P, f);
    const fi = M.FINGERS[f];
    const d2 = [P[fi.pip][0] - P[fi.mcp][0], P[fi.pip][1] - P[fi.mcp][1]];
    const L2D = Math.hypot(d2[0], d2[1]);

    let meas = { ok: false };
    // A finger pointing (almost) straight at the camera has no reliable 2D direction to scan across.
    if (L2D > 0.25 * prior.width && prior.width > 4) {
      let u = [d2[0] / L2D, d2[1] / L2D];
      const Cm = { x: P[fi.mcp][0] + d2[0] * fi.tm, y: P[fi.mcp][1] + d2[1] * fi.tm };
      meas = measureWidth(wc, source, W, H, Cm, u, prior.width, L2D, mode === 'image' ? 56 : 40, mode === 'image' ? 11 : 7, !!opts.debug);
      if (mode === 'image' && meas.ok) {
        // refinement pass: re-centre on the measured midline, re-align with the measured direction,
        // finer sampling
        const p = [-u[1], u[0]];
        const C2 = { x: Cm.x + p[0] * meas.midOffset, y: Cm.y + p[1] * meas.midOffset };
        const ang = Math.atan(meas.slope);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        // slope = d(offset along p)/d(along u): rotate u toward p
        const u2 = [u[0] * ca + p[0] * sa, u[1] * ca + p[1] * sa];
        const m2 = measureWidth(wc, source, W, H, C2, u2, prior.width, L2D, 80, 15, !!opts.debug);
        if (m2.ok) {
          meas = m2;
          u = u2;
        }
      }
      meas.u = u;
    }

    let widthPx, widthSource;
    const ratio = meas.ok ? meas.widthPx / prior.width : NaN;
    // Sanity clamp against the anthropometric prior (see PRIOR_ACCEPT).
    const strong = meas.ok && meas.debug.valid >= 0.6 * meas.debug.total && meas.debug.spread < 0.04;
    const acc = strong ? PRIOR_ACCEPT_STRONG : PRIOR_ACCEPT;
    // few scan lines found both edges and the width is well under the prior: one "edge" is most likely a skin
    // crease or the shading where the finger meets the hand (ring base, web between fingers)
    const weak = meas.ok && meas.debug.valid < 0.5 * meas.debug.total && (ratio < 0.85 || ratio > 1.2);
    if (meas.ok && !weak && ratio > acc[0] && ratio < acc[1]) {
      widthPx = meas.widthPx;
      widthSource = 'edges';
      // lateral re-centring: project the landmark ring position onto the measured finger midline
      // (landmarks are often a few px off the silhouette centre)
      const m = meas.midPoint, d = meas.dir;
      const k = (C.x - m.x) * d[0] + (C.y - m.y) * d[1];
      const Cp = { x: m.x + d[0] * k, y: m.y + d[1] * k };
      const shift = Math.hypot(Cp.x - C.x, Cp.y - C.y);
      if (shift < 0.3 * prior.width) C = Cp;
    } else {
      widthPx = prior.width;
      widthSource = 'ratio';
      // one side reliable (found on most scan lines): hang the ring centre half a prior width from it
      const lines = meas.debug?.lines;
      if (lines && lines.length >= 5 && meas.u) {
        const pp = [-meas.u[1], meas.u[0]];
        const off = (q) => (q.x - C.x) * pp[0] + (q.y - C.y) * pp[1];
        const A = lines.filter((l) => l.a).map((l) => off(l.a)), B = lines.filter((l) => l.b).map((l) => off(l.b));
        const n = lines.length;
        let k = null;
        if (B.length >= 0.7 * n && A.length < 0.5 * n) k = M.median(B) - prior.width / 2;
        else if (A.length >= 0.7 * n && B.length < 0.5 * n) k = M.median(A) + prior.width / 2;
        if (k !== null && Math.abs(k) < 0.35 * prior.width) C = { x: C.x + pp[0] * k, y: C.y + pp[1] * k };
      }
    }

    const landmarks = P.map((q) => ({ x: q[0], y: q[1], z: q[2] }));
    return {
      center: C,
      widthPx,
      widthSource,
      axis: frame.axis,
      normal: frame.normal,
      dorsalFacing: frame.normal[2] < 0,
      handedness: cand.handedness,
      score: cand.score,
      landmarks,
      debug: {
        finger: f,
        priorPx: prior.width,
        priorFromPhalanx: prior.fromPhalanx,
        priorFromPalm: prior.fromPalm,
        measuredPx: meas.ok ? meas.widthPx : null,
        ratioToPrior: ratio,
        mediapipeLabel: cand.mpLabel,
        pxPerMetre: cand.pxPerMetre,
        fitResidualPx: cand.fitResidualPx,
        scan: meas.debug || null,
        scanAxis2D: meas.u || null,
      },
    };
  }

  function pickHand(cands, finger, mode, prefer) {
    if (!cands.length) return null;
    let pool = cands;
    if (prefer) {
      const p = cands.filter((c) => c.handedness === prefer);
      if (p.length) pool = p;
    }
    const fi = M.FINGERS[finger] || M.FINGERS.ring;
    if (mode === 'video' && state.center) {
      // continuity: the hand whose ring position is nearest to the previous one
      let best = null, bd = Infinity;
      for (const c of pool) {
        const a = c.pts[fi.mcp], b = c.pts[fi.pip];
        const d = Math.hypot(a[0] + (b[0] - a[0]) * fi.t - state.center[0], a[1] + (b[1] - a[1]) * fi.t - state.center[1]);
        if (d < bd) { bd = d; best = c; }
      }
      if (best && bd < 1.5 * best.palmPx) return best;
    }
    // otherwise: confident and big (close to the camera)
    return pool.reduce((a, c) => (c.score * Math.sqrt(c.palmPx) > a.score * Math.sqrt(a.palmPx) ? c : a));
  }

  function smooth(pose, ts) {
    // hand / finger switch or big jump => restart filters
    const L = pose.landmarks;
    const palm = Math.hypot(L[17].x - L[5].x, L[17].y - L[5].y);
    const jump = state.center && Math.hypot(pose.center.x - state.center[0], pose.center.y - state.center[1]) > 2 * palm;
    if (state.hand !== pose.handedness || state.finger !== pose.debug.finger || jump || state.misses > 8) {
      for (const k in F) F[k].reset();
      state.calib = null;
    }
    state.hand = pose.handedness;
    state.finger = pose.debug.finger;
    state.misses = 0;

    // Width: if edges failed this frame, use the prior scaled by the recent edges/prior ratio, so
    // the value does not jump between sources.
    let w = pose.widthPx;
    if (pose.widthSource === 'edges') {
      const r = pose.widthPx / pose.debug.priorPx;
      state.calib = state.calib == null ? r : state.calib + 0.1 * (r - state.calib);
    } else if (state.calib != null) {
      w = pose.debug.priorPx * state.calib;
    }
    F.center.beta = CENTER_BETA_W / Math.max(6, w);
    const c = F.center.filter([pose.center.x, pose.center.y], ts);
    const wf = Math.exp(F.logWidth.filter(Math.log(Math.max(1, w)), ts));
    const a = F.axis.filter(pose.axis, ts);
    const n = F.normal.filter(pose.normal, ts);
    const on = M.orthonormalize(a, n);
    state.center = c;
    pose.center = { x: c[0], y: c[1] };
    pose.widthPx = wf;
    pose.axis = on.axis;
    pose.normal = on.normal;
    pose.dorsalFacing = on.normal[2] < 0;
    return pose;
  }

  function prepare(source, o) {
    const mode = o.mode === 'image' ? 'image' : 'video';
    const [W, H] = sourceSize(source);
    if (!W || !H) return null;
    let ts = 0;
    if (mode === 'video') {
      ts = Number.isFinite(o.timestampMs) ? o.timestampMs : performance.now();
      if (ts <= state.lastTs) ts = state.lastTs + 1; // MediaPipe requires strictly increasing timestamps
      state.lastTs = ts;
    }
    const t0 = performance.now();
    const res = runModel(source, mode, ts);
    timing.modelMs = performance.now() - t0;
    return { mode, W, H, ts, cands: buildCandidates(res, W, H) };
  }

  return {
    /** @returns {FingerPose|null} */
    detect(source, o = {}) {
      const r = prepare(source, o);
      if (!r) return null;
      const finger = M.FINGERS[o.finger] ? o.finger : 'ring';
      const cand = pickHand(r.cands, finger, r.mode, o.hand);
      if (!cand) {
        if (r.mode === 'video') state.misses++;
        return null;
      }
      const t1 = performance.now();
      const pose = computePose(cand, finger, source, r.W, r.H, r.mode);
      const out = r.mode === 'video' ? smooth(pose, r.ts) : pose;
      timing.postMs = performance.now() - t1;
      return out;
    },
    /** Unfiltered poses for every detected hand (debug / tests). Always image-style (no smoothing). */
    detectAll(source, o = {}) {
      const r = prepare(source, { ...o, mode: o.mode || 'image' });
      if (!r) return [];
      const finger = M.FINGERS[o.finger] ? o.finger : 'ring';
      return r.cands.map((c) => computePose(c, finger, source, r.W, r.H, r.mode));
    },
    reset,
    close() {
      closed = true;
      const all = new Set([primary, ...Object.values(inst)]);
      for (const it of all) {
        try { it.lm.close(); } catch { /* ignore */ }
      }
      if (spawning) spawning.then(() => { for (const k in inst) { try { inst[k].lm.close(); } catch { /* ignore */ } } });
    },
    /** Timing of the last detect() call in ms: { modelMs (MediaPipe), postMs (pose + width + filters) }. */
    get timing() {
      return { ...timing };
    },
    /** true while a failed GPU task is being rebuilt on CPU: a photo detect() that returned null may be retried. */
    get recovering() {
      return recreating;
    },
    /** Last exception thrown by MediaPipe inside detect() (null if none): detect() returns null then. */
    get lastError() {
      return lastError;
    },
    /** Delegate per MediaPipe task: { shared: 'GPU'|'CPU', [mode]: ... for dedicated tasks }. */
    get delegates() {
      return { shared: primary.delegate, sharedMode: primary.mode, ...Object.fromEntries(Object.entries(inst).map(([k, v]) => [k, v.delegate])) };
    },
  };
}
