// js/custom-ring.js — "Kendi yüzüğünü dene": pure image functions for a customer's ring picture (Agent L).
// Everything works on ImageData-like objects { width, height, data: Uint8ClampedArray RGBA } so it is unit-testable
// without a DOM. No network, no libraries.
//
//   computeMatte(img, { sensitivity, ops, shadows }) -> { alpha: Uint8Array, width, height, bg, stats, holes }
//       Background estimated from the image border (robust quadratic colour model: handles white / grey / gradient /
//       vignetted product shots), soft drop shadows treated as background, edge-aware flood fill from the border only
//       (interior whites enclosed by metal survive), enclosed background-coloured smooth regions (the hole of the band)
//       removed, soft feathered edge, speckles dropped. `ops` = refinement taps/strokes (see applyOps).
//   makeCutout(img, matte) -> { width, height, data, box }   straight alpha, colour decontaminated (no background
//       halo), RGB pushed into transparent texels (no dark fringe under bilinear / mip filtering), cropped to the ring.
//   analyzeCutout(cut) -> { view, beta, roll, cx, cy, ... }   automatic fit guess (principal axes, band hole)
//   measureRing(cut, frame) -> { cx, cy, rImg, bandPx, headHalfPx, headTopPx, headBotPx }  in a given ring frame
//   ringColorStats(cut) -> { metal, stone }                   for "Katalogda benzerini bul"
//
// Ring frame in the picture (pixel units, y down): e1 = (cos r, sin r) runs across the finger (the band's long
// direction), e2 = (sin r, -cos r) points "up" towards the head/stone. a = (p - c)·e1, v = (p - c)·e2.

export const WORK_MAX = 1024;    // decoded picture long side
export const MATTE_MAX = 768;    // matte / cut-out working long side

/* ------------------------------------------------------------------ small helpers */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
function median(arr) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}
// linear opponent colour space (0..255 scale): L luminance, A red-green, B yellow-blue
const toL = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const toA = (r, g) => (r - g) * 0.85;
const toB = (r, g, b) => ((r + g) * 0.5 - b) * 0.85;

/** Downscale an ImageData-like to long side <= max (box filter). Returns the same object if small enough. */
export function downscale(img, max = MATTE_MAX) {
  const { width: W, height: H } = img;
  const k = Math.max(W, H) / max;
  if (k <= 1) return img;
  const w = Math.max(1, Math.round(W / k)), h = Math.max(1, Math.round(H / k));
  const out = new Uint8ClampedArray(w * h * 4);
  const src = img.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * W + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) { r += src[i]; g += src[i + 1]; b += src[i + 2]; a += src[i + 3]; n++; }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n;
    }
  }
  return { width: w, height: h, data: out };
}

/* ------------------------------------------------------------------ background model */
// Robust least-squares fit of a quadratic colour surface c(x, y) = k0 + k1 x + k2 y + k3 x² + k4 y² + k5 xy per RGB
// channel on the border band (Tukey reweighting rejects the ring where it touches the border).
function solve6(M, v) {
  // Gaussian elimination with partial pivoting on a 6x6 (M row-major, copied)
  const n = 6, A = M.slice(), b = v.slice();
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > Math.abs(A[p * n + c])) p = r;
    if (Math.abs(A[p * n + c]) < 1e-9) { A[c * n + c] += 1e-6; p = c; }
    if (p !== c) { for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / A[c * n + c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k];
    x[r] = s / A[r * n + r];
  }
  return x;
}

export function fitBackground(img) {
  const { width: W, height: H, data } = img;
  const bw = Math.max(2, Math.round(Math.min(W, H) * 0.02));
  const step = Math.max(1, Math.floor((2 * (W + H) * bw) / 5000));
  const xs = [], ys = [], cs = [];
  let k = 0;
  for (let y = 0; y < H; y++) {
    const edgeRow = y < bw || y >= H - bw;
    for (let x = 0; x < W; x++) {
      if (!edgeRow && x >= bw && x < W - bw) { x = W - bw - 1; continue; }
      if ((k++ % step) !== 0) continue;
      const i = (y * W + x) * 4;
      xs.push((x / (W - 1)) * 2 - 1); ys.push((y / (H - 1)) * 2 - 1);
      cs.push(data[i], data[i + 1], data[i + 2]);
    }
  }
  const n = xs.length;
  const w = new Float64Array(n).fill(1);
  let coef = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
  let sigma = 10;
  const res = new Float64Array(n);
  const f = new Float64Array(6);
  for (let it = 0; it < 5; it++) {
    const M = new Array(36).fill(0), V = [new Array(6).fill(0), new Array(6).fill(0), new Array(6).fill(0)];
    for (let s = 0; s < n; s++) {
      const ws = w[s]; if (ws <= 0) continue;
      const x = xs[s], y = ys[s];
      f[0] = 1; f[1] = x; f[2] = y; f[3] = x * x; f[4] = y * y; f[5] = x * y;
      for (let a = 0; a < 6; a++) {
        const fa = f[a] * ws;
        for (let b = 0; b < 6; b++) M[a * 6 + b] += fa * f[b];
        V[0][a] += fa * cs[s * 3]; V[1][a] += fa * cs[s * 3 + 1]; V[2][a] += fa * cs[s * 3 + 2];
      }
    }
    // mild ridge on the quadratic terms keeps the fit sane when only part of the border is usable
    for (let a = 1; a < 6; a++) M[a * 6 + a] += n * 1e-4 * (a >= 3 ? 4 : 1);
    coef = V.map((v) => solve6(M, v));
    for (let s = 0; s < n; s++) {
      const x = xs[s], y = ys[s];
      let d2 = 0;
      for (let c = 0; c < 3; c++) {
        const k6 = coef[c];
        const m = k6[0] + k6[1] * x + k6[2] * y + k6[3] * x * x + k6[4] * y * y + k6[5] * x * y;
        const e = cs[s * 3 + c] - m;
        d2 += e * e;
      }
      res[s] = Math.sqrt(d2 / 3);
    }
    sigma = Math.max(1.0, 1.4826 * median(res));
    const cT = 4.685 * Math.max(sigma, 2.5);
    for (let s = 0; s < n; s++) { const u = res[s] / cT; w[s] = u < 1 ? (1 - u * u) ** 2 : 0; }
  }
  let inl = 0; for (let s = 0; s < n; s++) if (res[s] < 3 * Math.max(sigma, 2.5)) inl++;
  return { coef, sigma, inlierFrac: inl / Math.max(1, n), W, H };
}
function bgAt(bg, x, y, out) {
  const nx = (x / (bg.W - 1)) * 2 - 1, ny = (y / (bg.H - 1)) * 2 - 1;
  for (let c = 0; c < 3; c++) {
    const k = bg.coef[c];
    out[c] = k[0] + k[1] * nx + k[2] * ny + k[3] * nx * nx + k[4] * ny * ny + k[5] * nx * ny;
  }
  return out;
}

/* ------------------------------------------------------------------ morphology / fills */
function dilate(mask, W, H, r) {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let cnt = 0;
    const row = y * W;
    for (let x = 0; x < Math.min(r, W); x++) cnt += mask[row + x];
    for (let x = 0; x < W; x++) {
      if (x + r < W) cnt += mask[row + x + r];
      if (x - r - 1 >= 0) cnt -= mask[row + x - r - 1];
      tmp[row + x] = cnt > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < W; x++) {
    let cnt = 0;
    for (let y = 0; y < Math.min(r, H); y++) cnt += tmp[y * W + x];
    for (let y = 0; y < H; y++) {
      if (y + r < H) cnt += tmp[(y + r) * W + x];
      if (y - r - 1 >= 0) cnt -= tmp[(y - r - 1) * W + x];
      out[y * W + x] = cnt > 0 ? 1 : 0;
    }
  }
  return out;
}

/** Connected components (4-conn) of mask==1. Returns { labels: Int32Array (0 = none), comps: [{area, minx,...}] } */
function components(mask, W, H, extra) {
  const labels = new Int32Array(W * H);
  const comps = [];
  const q = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || labels[s]) continue;
    const id = comps.length + 1;
    const c = { id, area: 0, minx: W, miny: H, maxx: 0, maxy: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, border: false, e0: 0, e1: 0 };
    let qh = 0, qt = 0;
    q[qt++] = s; labels[s] = id;
    while (qh < qt) {
      const i = q[qh++];
      const x = i % W, y = (i - x) / W;
      c.area++; c.sx += x; c.sy += y; c.sxx += x * x; c.syy += y * y; c.sxy += x * y;
      if (x < c.minx) c.minx = x; if (x > c.maxx) c.maxx = x; if (y < c.miny) c.miny = y; if (y > c.maxy) c.maxy = y;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) c.border = true;
      if (extra) { c.e0 += extra[0][i]; c.e1 += extra[1][i]; }
      if (x > 0 && mask[i - 1] && !labels[i - 1]) { labels[i - 1] = id; q[qt++] = i - 1; }
      if (x < W - 1 && mask[i + 1] && !labels[i + 1]) { labels[i + 1] = id; q[qt++] = i + 1; }
      if (y > 0 && mask[i - W] && !labels[i - W]) { labels[i - W] = id; q[qt++] = i - W; }
      if (y < H - 1 && mask[i + W] && !labels[i + W]) { labels[i + W] = id; q[qt++] = i + W; }
    }
    comps.push(c);
  }
  return { labels, comps };
}
function shapeOf(c) {
  const n = Math.max(1, c.area), mx = c.sx / n, my = c.sy / n;
  const cxx = c.sxx / n - mx * mx, cyy = c.syy / n - my * my, cxy = c.sxy / n - mx * my;
  const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
  const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  // for a filled ellipse var = (semi-axis)²/4
  return { cx: mx, cy: my, major: 4 * Math.sqrt(l1), minor: 4 * Math.sqrt(l2), angle: ang, area: c.area };
}

/* ------------------------------------------------------------------ matte */
/** Core segmentation: background region (flood fill from the border + band hole) for a sensitivity. */
function segment(pre, sens, shadows) {
  const { W, H, d0, ds, grad, gradMed, bg } = pre;
  const N = W * H;
  const mul = Math.pow(2, (sens - 0.5) * 1.8);
  const T = Math.max(11, 2.6 * Math.max(bg.sigma, 1.8) + 7) * mul;
  const G = Math.max(16, 4.5 * gradMed + 10) * Math.pow(mul, 0.7);
  const Gsh = G * 0.55;     // shadows are smooth

  // effective distance to the background: shadows (darker, same chromaticity, smooth) count as background
  const dEff = new Float32Array(N);
  for (let i = 0; i < N; i++) dEff[i] = shadows && grad[i] < Gsh ? Math.min(d0[i], ds[i]) : d0[i];

  // barrier = clearly-not-background or a strong edge, closed by r so thin outline gaps do not leak
  const r = Math.max(1, Math.round(Math.max(W, H) * 0.004));
  const obj = new Uint8Array(N);
  for (let i = 0; i < N; i++) obj[i] = dEff[i] > T || grad[i] > G ? 1 : 0;
  const objD = dilate(obj, W, H, r);

  // flood fill from the border through non-barrier pixels
  const B0 = new Uint8Array(N);
  const q = new Int32Array(N);
  let qt = 0;
  const seed = (i) => { if (!objD[i] && !B0[i]) { B0[i] = 1; q[qt++] = i; } };
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
  let qh = 0;
  while (qh < qt) {
    const i = q[qh++], x = i % W;
    if (x > 0) seed(i - 1);
    if (x < W - 1) seed(i + 1);
    if (i >= W) seed(i - W);
    if (i < N - W) seed(i + W);
  }

  // enclosed smooth background-coloured regions = the hole of the band (or gaps between prongs)
  const cand = new Uint8Array(N);
  for (let i = 0; i < N; i++) cand[i] = !objD[i] && !B0[i] ? 1 : 0;
  const cc = components(cand, W, H, [dEff, grad]);
  const holes = [];
  const minHole = Math.max(30, N * 0.0012);
  for (const c of cc.comps) {
    if (c.area < minHole) continue;
    const md = c.e0 / c.area, mg = c.e1 / c.area;
    if (!(md < 0.5 * T && mg < 0.45 * G && mg > 0.35 * gradMed - 1)) continue;
    const sh = shapeOf(c);
    if (bg.sigma > 12) {
      // strongly varying background (wood, fabric): a hole must look like the background texture and be a compact ellipse
      const fill = sh.area / Math.max(1, Math.PI / 4 * sh.major * sh.minor);
      if (mg > 2 * gradMed + 2 || fill < 0.8) continue;
    }
    holes.push({ ...sh, id: c.id, mg, md });
  }
  // second chance for the hole: smooth, background-chroma, enclosed regions whose brightness differs from the
  // interpolated background (light hotspot behind the ring, darker inner shadow)
  {
    const { L, A, B, bgRGB } = pre;
    const loose = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (B0[i] || cc.labels[i] && holes.some((h) => h.id === cc.labels[i])) continue;
      if (grad[i] > G * 0.35) continue;
      const r = bgRGB[i * 3], g = bgRGB[i * 3 + 1], b = bgRGB[i * 3 + 2];
      const bl = toL(r, g, b), rho = L[i] / Math.max(bl, 1);
      const ca = A[i] - rho * toA(r, g), cb = B[i] - rho * toB(r, g, b);
      if (Math.sqrt(ca * ca + cb * cb) < T * 0.6 && rho > 0.75 && rho < 1.3) loose[i] = 1;
    }
    const er = dilate(objD.map((v, i) => (v && !loose[i] ? 1 : 0)), W, H, 1);
    for (let i = 0; i < N; i++) if (er[i]) loose[i] = 0;
    const lc = components(loose, W, H, [grad, d0]);
    for (const c of lc.comps) {
      if (c.border || c.area < Math.max(minHole * 3, N * 0.004)) continue;
      // must be enclosed by the ring: not adjacent to the flood-filled outside
      let touches = false;
      for (let y = c.miny; y <= c.maxy && !touches; y++) for (let x = c.minx; x <= c.maxx; x++) {
        const i = y * W + x;
        if (lc.labels[i] !== c.id) continue;
        if ((x > 0 && B0[i - 1]) || (x < W - 1 && B0[i + 1]) || (y > 0 && B0[i - W]) || (y < H - 1 && B0[i + W])) { touches = true; break; }
      }
      if (touches || c.e0 / c.area > G * 0.18 || c.e0 / c.area < 0.35 * gradMed - 1 || bg.sigma > 12) continue;
      const id = -1 - holes.length;
      holes.push({ ...shapeOf(c), id, loose: true });
      for (let y = c.miny; y <= c.maxy; y++) for (let x = c.minx; x <= c.maxx; x++) { const i = y * W + x; if (lc.labels[i] === c.id) B0[i] = 1; }
    }
  }
  if (holes.length) {
    const keepIds = new Set(holes.map((h) => h.id));
    for (let i = 0; i < N; i++) if (cc.labels[i] && keepIds.has(cc.labels[i])) B0[i] = 1;
  }

  // geodesic regrow (undo the closing) into background-like pixels, r+1 steps
  const Bm = B0.slice();
  let front = [];
  for (let i = 0; i < N; i++) if (Bm[i]) {
    const x = i % W;
    if ((x > 0 && !Bm[i - 1]) || (x < W - 1 && !Bm[i + 1]) || (i >= W && !Bm[i - W]) || (i < N - W && !Bm[i + W])) front.push(i);
  }
  for (let step = 0; step <= r + 1 && front.length; step++) {
    const next = [];
    for (const i of front) {
      const x = i % W;
      if (x > 0 && !Bm[i - 1] && dEff[i - 1] < T) { Bm[i - 1] = 1; next.push(i - 1); }
      if (x < W - 1 && !Bm[i + 1] && dEff[i + 1] < T) { Bm[i + 1] = 1; next.push(i + 1); }
      if (i >= W && !Bm[i - W] && dEff[i - W] < T) { Bm[i - W] = 1; next.push(i - W); }
      if (i < N - W && !Bm[i + W] && dEff[i + W] < T) { Bm[i + W] = 1; next.push(i + W); }
    }
    front = next;
  }
  return { B0, Bm, dEff, T, G, holes, r };
}

/**
 * @param img ImageData-like (use downscale(img, MATTE_MAX) first)
 * @param opts.sensitivity 0..1 (0.5 default) — higher removes more (treats more colours as background)
 * @param opts.ops refinement ops [{ mode:'remove'|'keep', x, y (0..1 of the image), r (0..1 of the long side), wand:boolean }]
 * @param opts.shadows treat soft drop shadows as background (default true)
 * @param opts.cache object reused between calls with the same image (speeds up slider / tap re-runs)
 */
export function computeMatte(img, opts = {}) {
  const { width: W, height: H } = img;
  const N = W * H;
  const sens = clamp(opts.sensitivity ?? 0.5, 0, 1);
  const shadows = opts.shadows !== false;
  const cache = opts.cache && opts.cache.img === img ? opts.cache : null;
  let pre = cache?.pre;
  if (!pre) pre = prepare(img);
  if (opts.cache) { opts.cache.img = img; opts.cache.pre = pre; }
  const { bg } = pre;
  const { Bm, dEff, T, G, holes } = segment(pre, sens, shadows);

  // alpha: 255 inside; soft ramp on background pixels touching the object (antialiased / feathered edge)
  const alpha = new Uint8Array(N);
  const fg = new Uint8Array(N);
  for (let i = 0; i < N; i++) fg[i] = Bm[i] ? 0 : 1;
  const near = dilate(fg, W, H, 1);
  for (let i = 0; i < N; i++) {
    if (fg[i]) alpha[i] = 255;
    else if (near[i]) alpha[i] = Math.round(255 * smooth(0.45 * T, 1.0 * T, dEff[i]));
  }
  // object pixels on the silhouette are usually mixed with the background: alpha ≈ d(C, Bg) / d(F, Bg), with F the
  // nearest pixels two steps further inside
  {
    const d0 = pre.d0;
    const bgN = dilate(Bm, W, H, 1);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      if (!fg[i] || !bgN[i]) continue;
      let ref = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const j = i + dy * W + dx;
        if (fg[j] && !bgN[j] && d0[j] > ref) ref = d0[j];
      }
      if (ref < T * 1.5) continue;            // low-contrast object (white on white): keep opaque
      alpha[i] = Math.round(255 * clamp(d0[i] / ref * 1.15, 0.15, 1));
    }
  }

  // e-commerce screenshots: drop card borders / badges / buttons, keep the main object, recover near-white metal
  const main = opts.isolate === false ? null : isolateMain(alpha, pre, img, T, G, dEff);

  applyOps(alpha, pre, img, opts.ops || [], T, G);


  // drop speckles: keep components that are a real part of the ring
  const solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) solid[i] = alpha[i] >= 128 ? 1 : 0;
  const sc = components(solid, W, H);
  let largest = 0;
  for (const c of sc.comps) largest = Math.max(largest, c.area);
  const minKeep = Math.max(N * 0.00025, largest * 0.02);
  const drop = new Uint8Array(sc.comps.length + 1);
  for (const c of sc.comps) if (c.area < minKeep) drop[c.id] = 1;
  // soft pixels next to dropped speckles go too
  for (let i = 0; i < N; i++) if (sc.labels[i] && drop[sc.labels[i]]) alpha[i] = 0;
  if (largest) {
    const keepSolid = new Uint8Array(N);
    for (let i = 0; i < N; i++) keepSolid[i] = alpha[i] >= 128 ? 1 : 0;
    const halo = dilate(keepSolid, W, H, 2);
    for (let i = 0; i < N; i++) if (!halo[i]) alpha[i] = 0;
  }

  // statistics for the failure tips
  let area = 0, borderFg = 0, borderN = 0;
  for (let i = 0; i < N; i++) if (alpha[i] >= 128) area++;
  const onBorder = (i) => { borderN++; if (alpha[i] >= 128) borderFg++; };
  for (let x = 0; x < W; x++) { onBorder(x); onBorder((H - 1) * W + x); }
  for (let y = 1; y < H - 1; y++) { onBorder(y * W); onBorder(y * W + W - 1); }
  const fgFrac = area / N, borderTouch = borderFg / Math.max(1, borderN);
  const textured = bg.sigma > 16 || bg.inlierFrac < 0.6;
  const stats = {
    T, G, gradMed: pre.gradMed, holeInfo: holes.map((h) => [Math.round(h.area), +(h.mg || 0).toFixed(1), !!h.loose]), sigma: bg.sigma, inlierFrac: bg.inlierFrac, fgFrac, borderTouch, holes: holes.length, textured,
    busy: borderTouch > 0.3 || fgFrac > 0.7 || (textured && fgFrac > 0.45),
    tiny: fgFrac < 0.004,
    main,
  };
  return { alpha, width: W, height: H, bg, bgRGB: pre.bgRGB, stats, holes };
}

/* ------------------------------------------------------------------ main object (shop screenshots) */
function erode(mask, W, H, r) {
  const inv = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) inv[i] = mask[i] ? 0 : 1;
  const d = dilate(inv, W, H, r);
  for (let i = 0; i < W * H; i++) d[i] = d[i] ? 0 : 1;
  return d;
}
/** Chamfer (3-4) distance to the nearest 0 pixel, in px. */
function distIn(mask, W, H) {
  const N = W * H, d = new Float32Array(N);
  const BIG = 1e9;
  for (let i = 0; i < N; i++) d[i] = mask[i] ? BIG : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!d[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 3); else v = Math.min(v, 3);
    if (y > 0) { v = Math.min(v, d[i - W] + 3); if (x > 0) v = Math.min(v, d[i - W - 1] + 4); if (x < W - 1) v = Math.min(v, d[i - W + 1] + 4); } else v = Math.min(v, 3);
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; if (!d[i]) continue;
    let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + 3); else v = Math.min(v, 3);
    if (y < H - 1) { v = Math.min(v, d[i + W] + 3); if (x < W - 1) v = Math.min(v, d[i + W + 1] + 4); if (x > 0) v = Math.min(v, d[i + W - 1] + 4); } else v = Math.min(v, 3);
    d[i] = v;
  }
  for (let i = 0; i < N; i++) d[i] /= 3;
  return d;
}
/** Convex hull (monotone chain) of the mask's row extremes, rasterised. */
function hullMask(mask, W, H) {
  const pts = [];
  for (let y = 0; y < H; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < W; x++) if (mask[y * W + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) { pts.push([a, y]); if (b !== a) pts.push([b, y]); }
  }
  const out = new Uint8Array(W * H);
  if (pts.length < 3) return out;
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let k = pts.length - 1; k >= 0; k--) { const p = pts[k]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  let y0 = H, y1 = -1;
  for (const p of hull) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (let y = y0; y <= y1; y++) {
    let xa = W, xb = -1;
    for (let k = 0; k < hull.length; k++) {
      const p = hull[k], q = hull[(k + 1) % hull.length];
      if ((p[1] <= y && q[1] >= y) || (q[1] <= y && p[1] >= y)) {
        if (p[1] === q[1]) { xa = Math.min(xa, p[0], q[0]); xb = Math.max(xb, p[0], q[0]); }
        else { const x = p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]); xa = Math.min(xa, x); xb = Math.max(xb, x); }
      }
    }
    for (let x = Math.max(0, Math.ceil(xa)); x <= Math.min(W - 1, Math.floor(xb)); x++) out[y * W + x] = 1;
  }
  return out;
}

/**
 * Keep only the ring in a shop screenshot / product card: remove long thin straight lines (card borders, dividers),
 * components touching the picture border (badges, buttons, neighbouring cards), and anything away from the main
 * object; then, on clean light backgrounds, recover near-white metal (band on a light-grey card) from weak edges:
 * closed weak-edge barrier, flood from outside the object's hull, thin enclosed regions = metal, the wide one = hoop.
 * Works in place on alpha. Returns a small report (or null when nothing was done).
 */
function isolateMain(alpha, pre, img, T, G, dEff) {
  const { width: W, height: H } = img;
  const N = W * H, S = Math.max(W, H);
  const solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) solid[i] = alpha[i] >= 128 ? 1 : 0;
  // (a) long straight lines: pixels on a vertical run >= 45% of H that is thin horizontally (and vice versa)
  // UI frame lines are 1–3 px and run across most of the picture; a ring's band (even a thin one seen from the top)
  // is thicker and shorter than that
  const thin = Math.max(3, Math.round(S * 0.008));
  const line = new Uint8Array(N);
  const runV = Math.round(H * 0.45), runH = Math.round(W * 0.45);
  for (let x = 0; x < W; x++) {
    let y = 0;
    while (y < H) {
      if (!solid[y * W + x]) { y++; continue; }
      let e = y; while (e < H && solid[e * W + x]) e++;
      if (e - y >= runV) for (let k = y; k < e; k++) line[k * W + x] |= 1;
      y = e;
    }
  }
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      if (!solid[y * W + x]) { x++; continue; }
      let e = x; while (e < W && solid[y * W + e]) e++;
      if (e - x >= runH) for (let k = x; k < e; k++) line[y * W + k] |= 2;
      x = e;
    }
  }
  let nLine = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, l = line[i];
    if (!l) continue;
    // thickness across the run
    let ok = false;
    if (l & 1) { let a = x, b = x; while (a > 0 && solid[i - (x - a) - 1]) a--; while (b < W - 1 && solid[i + (b - x) + 1]) b++; ok = b - a + 1 <= thin; }
    if (!ok && (l & 2)) { let a = y, b = y; while (a > 0 && solid[(a - 1) * W + x]) a--; while (b < H - 1 && solid[(b + 1) * W + x]) b++; ok = b - a + 1 <= thin; }
    if (ok) { line[i] = 4; nLine++; }
  }
  if (nLine) {
    const lm = new Uint8Array(N);
    for (let i = 0; i < N; i++) lm[i] = line[i] === 4 ? 1 : 0;
    const lmD = dilate(lm, W, H, 1);
    for (let i = 0; i < N; i++) if (lmD[i]) { solid[i] = 0; alpha[i] = 0; }
  }
  // (b, c) group nearby pieces (pavé stones, prongs) and pick the main object
  const rl = Math.max(2, Math.round(S * 0.012));
  const grp = components(dilate(solid, W, H, rl), W, H);
  const gs = grp.comps.map((c) => ({ id: c.id, n: 0, sx: 0, sy: 0, minx: W, miny: H, maxx: -1, maxy: -1, border: false, sat: 0 }));
  const d = img.data;
  for (let i = 0; i < N; i++) {
    if (!solid[i]) continue;
    const g = gs[grp.labels[i] - 1]; if (!g) continue;
    const x = i % W, y = (i - x) / W;
    g.n++; g.sx += x; g.sy += y;
    if (x < g.minx) g.minx = x; if (x > g.maxx) g.maxx = x; if (y < g.miny) g.miny = y; if (y > g.maxy) g.maxy = y;
    if (x <= 1 || y <= 1 || x >= W - 2 || y >= H - 2) g.border = true;
    const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, gg, b);
    g.sat += mx ? (mx - Math.min(r, gg, b)) / mx : 0;
  }
  const diag = Math.hypot(W, H);
  let best = null, bestScore = 0;
  for (const g of gs) {
    if (!g.n) continue;
    g.cx = g.sx / g.n; g.cy = g.sy / g.n; g.sat /= g.n;
    const bw = g.maxx - g.minx + 1, bh = g.maxy - g.miny + 1;
    g.thinLine = Math.min(bw, bh) <= thin * 1.5 && Math.max(bw, bh) > S * 0.15;
    const dc = Math.hypot(g.cx - W / 2, g.cy - H / 2) / (0.5 * diag);
    let score = g.n * (1 - 0.75 * Math.min(1, dc));
    if (g.border) score *= 0.15;
    if (g.thinLine) score *= 0.05;
    if (score > bestScore) { bestScore = score; best = g; }
  }
  if (!best || best.n < N * 0.002) return null;
  // a main object that fills / crosses the whole frame (close-up photo): nothing to isolate
  if (best.border && (best.maxx - best.minx > W * 0.9 || best.maxy - best.miny > H * 0.9)) return { skipped: 'fullframe', lines: nLine };
  const mw = best.maxx - best.minx + 1, mh = best.maxy - best.miny + 1;
  const ex = Math.max(mw, mh) * 0.08;
  const keep = new Uint8Array(gs.length + 1);
  keep[best.id] = 1;
  let dropped = 0;
  for (const g of gs) {
    if (!g.n || g === best) continue;
    const overlaps = g.maxx >= best.minx - ex && g.minx <= best.maxx + ex && g.maxy >= best.miny - ex && g.miny <= best.maxy + ex;
    const ok = overlaps && !g.thinLine && !(g.border && !best.border) && !(g.sat > 0.35 && g.n < best.n * 0.2 && !(g.minx >= best.minx && g.maxx <= best.maxx && g.miny >= best.miny && g.maxy <= best.maxy)) && g.n >= best.n * 0.003;
    if (ok) keep[g.id] = 1; else dropped++;
  }
  const lab = grp.labels;
  for (let i = 0; i < N; i++) if (alpha[i] && (!lab[i] || !keep[lab[i]])) alpha[i] = 0;
  const report = { lines: nLine, dropped, box: [best.minx, best.miny, mw, mh] };

  // (d) recover near-white metal on clean light backgrounds (bright band on a light-grey card)
  const bg = pre.bg;
  const bgL = toL(bg.coef[0][0], bg.coef[1][0], bg.coef[2][0]);
  // only for screenshots of shop pages / product cards (frame lines or border-touching UI were found): on plain
  // product photos the regular matte is already good and the weak-edge barrier would add contact shadows
  if (bg.sigma > 6 || bg.inlierFrac < 0.6 || bgL < 185 || !(nLine > 0 || dropped > 0)) return report;
  const objM = new Uint8Array(N);
  for (let i = 0; i < N; i++) objM[i] = alpha[i] >= 128 ? 1 : 0;
  const hull = dilate(hullMask(objM, W, H), W, H, Math.max(4, Math.round(Math.max(mw, mh) * 0.05)));
  const Tl = Math.max(4.5, T * 0.5), Gl = Math.max(6, G * 0.45);
  const bar = new Uint8Array(N);
  // broad-scale contrast: a thin faint line (the band's edge) loses most of it, a soft shadow keeps it
  const d0b = blur3(blur3(blur3(pre.d0, W, H), W, H), W, H);
  for (let i = 0; i < N; i++) {
    if (!hull[i]) continue;
    // soft contact shadow (darker, neutral, smooth, broad) is not metal; metal's grey reflections come with edges
    const shadowLike = pre.ds[i] < Tl * 1.5 && pre.grad[i] < Gl * 1.5 && d0b[i] > 0.7 * pre.d0[i];
    bar[i] = objM[i] || pre.grad[i] > Gl || (pre.d0[i] > Tl && !shadowLike) ? 1 : 0;
  }
  const rc = Math.max(2, Math.round(Math.max(mw, mh) * 0.025));
  const closed = erode(dilate(bar, W, H, rc), W, H, rc);
  for (let i = 0; i < N; i++) if (!hull[i]) closed[i] = 0;
  // flood from outside the hull through non-barrier pixels
  const out = new Uint8Array(N), q = new Int32Array(N);
  let qt = 0;
  for (let i = 0; i < N; i++) if (!hull[i]) { out[i] = 1; }
  for (let i = 0; i < N; i++) {
    if (out[i] || closed[i]) continue;
    const x = i % W;
    if ((x > 0 && out[i - 1]) || (x < W - 1 && out[i + 1]) || (i >= W && out[i - W]) || (i < N - W && out[i + W]) || x === 0 || x === W - 1 || i < W || i >= N - W) { out[i] = 1; q[qt++] = i; }
  }
  let qh = 0;
  while (qh < qt) {
    const i = q[qh++], x = i % W;
    const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1];
    for (const j of nb) if (j >= 0 && !out[j] && !closed[j]) { out[j] = 1; q[qt++] = j; }
  }
  // undo the closing on the outside: regrow the outside into closed-but-background-like pixels
  {
    let front = [];
    for (let i = 0; i < N; i++) if (out[i] && hull[i]) front.push(i);
    for (let step = 0; step <= rc + 1 && front.length; step++) {
      const next = [];
      for (const i of front) {
        const x = i % W;
        const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1];
        for (const j of nb) if (j >= 0 && !out[j] && !bar[j]) { out[j] = 1; closed[j] = 0; next.push(j); }
      }
      front = next;
    }
  }
  // enclosed regions: thin ones are metal (band face between its edges, gaps between stones), wide ones are the hoop
  const encl = new Uint8Array(N);
  for (let i = 0; i < N; i++) encl[i] = !out[i] && !closed[i] ? 1 : 0;
  const ec = components(encl, W, H);
  const dist = distIn(encl, W, H);
  const maxR = new Float32Array(ec.comps.length + 1);
  for (let i = 0; i < N; i++) if (ec.labels[i] && dist[i] > maxR[ec.labels[i]]) maxR[ec.labels[i]] = dist[i];
  const thrR = Math.max(3, Math.max(mw, mh) * 0.05);
  const fillC = new Uint8Array(ec.comps.length + 1);
  let filled = 0, holesN = 0;
  let hullArea = 0;
  for (let i = 0; i < N; i++) hullArea += hull[i];
  for (const c of ec.comps) {
    // the real hoop opening is wide (a good part of the ring's width) and large; anything else enclosed is metal
    const isHoop = maxR[c.id] > thrR && c.maxx - c.minx + 1 >= mw * 0.3 && c.area >= hullArea * 0.04;
    if (!isHoop) { fillC[c.id] = 1; filled += c.area; } else holesN++;
  }
  // a wide hole (the hoop) may leak into the band face through a gap in the band's faint inner edge: the hoop proper
  // is the morphological opening of the region; thin strips hanging off it are metal
  let hoopCore = null;
  if (holesN) {
    const wide = new Uint8Array(N);
    for (let i = 0; i < N; i++) wide[i] = ec.labels[i] && !fillC[ec.labels[i]] ? 1 : 0;
    const ro = Math.max(2, Math.round(thrR * 0.75));
    // disc opening via chamfer distances (a square one would leave the hoop's elliptic rim behind as "metal")
    const dw = distIn(wide, W, H);
    const notCore = new Uint8Array(N);
    for (let i = 0; i < N; i++) notCore[i] = dw[i] >= ro ? 0 : 1;
    const dc = distIn(notCore, W, H);
    hoopCore = new Uint8Array(N);
    for (let i = 0; i < N; i++) hoopCore[i] = dc[i] <= ro + 1.5 ? 1 : 0;
    for (let i = 0; i < N; i++) if (wide[i] && !hoopCore[i]) { fillC[ec.labels[i]] = fillC[ec.labels[i]] || 2; }
  }
  // background next to the object (outside + hoop): the weak-edge rim there stays as computed by the matte
  const bgSide = new Uint8Array(N);
  for (let i = 0; i < N; i++) bgSide[i] = out[i] || (ec.labels[i] && !fillC[ec.labels[i]]) || (hoopCore && hoopCore[i] && ec.labels[i] && fillC[ec.labels[i]] === 2) ? 1 : 0;
  const nearBg = dilate(bgSide, W, H, 2);
  let added = 0;
  for (let i = 0; i < N; i++) {
    if (alpha[i] >= 128) continue;
    const l = ec.labels[i];
    // weak-edge / closing pixels count only inside the object (not the faint outer rim next to the outside)
    const fillIt = (closed[i] && !nearBg[i]) || (l && (fillC[l] === 1 || (fillC[l] === 2 && !hoopCore[i])));
    if (fillIt) { alpha[i] = 255; added++; }
  }
  return { ...report, added, filled, hoops: holesN, rc };
}

function blur3(s, W, H) {
  const N = W * H, t = new Float32Array(N), o = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    t[i] = (s[x > 0 ? i - 1 : i] + s[i] + s[x < W - 1 ? i + 1 : i]) / 3;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    o[i] = (t[y > 0 ? i - W : i] + t[i] + t[y < H - 1 ? i + W : i]) / 3;
  }
  return o;
}

function prepare(img) {
  const { width: W, height: H, data } = img;
  const N = W * H;
  const bg = fitBackground(img);
  // 3x3 box-blurred colour (JPEG noise)
  const r0 = new Float32Array(N), g0 = new Float32Array(N), b0 = new Float32Array(N);
  for (let i = 0, p = 0; i < N; i++, p += 4) { r0[i] = data[p]; g0[i] = data[p + 1]; b0[i] = data[p + 2]; }
  const Rb = blur3(r0, W, H), Gb = blur3(g0, W, H), Bb = blur3(b0, W, H);
  const L = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N);
  for (let i = 0; i < N; i++) { L[i] = toL(Rb[i], Gb[i], Bb[i]); A[i] = toA(Rb[i], Gb[i]); B[i] = toB(Rb[i], Gb[i], Bb[i]); }
  const grad = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const xm = x > 0 ? i - 1 : i, xp = x < W - 1 ? i + 1 : i, ym = y > 0 ? i - W : i, yp = y < H - 1 ? i + W : i;
    const gl = (L[xp] - L[xm]) * 0.5, hl = (L[yp] - L[ym]) * 0.5;
    const ga = (A[xp] - A[xm]) * 0.5, ha = (A[yp] - A[ym]) * 0.5;
    const gb = (B[xp] - B[xm]) * 0.5, hb = (B[yp] - B[ym]) * 0.5;
    grad[i] = Math.sqrt(gl * gl + hl * hl + 0.6 * (ga * ga + ha * ha + gb * gb + hb * hb)) * 2;
  }
  // typical border gradient (texture level of the background)
  const gs = [];
  const step = Math.max(1, Math.floor((2 * (W + H)) / 1500));
  for (let x = 0; x < W; x += step) { gs.push(grad[W + x] || 0, grad[(H - 2) * W + x] || 0); }
  for (let y = 0; y < H; y += step) { gs.push(grad[y * W + 1] || 0, grad[y * W + W - 2] || 0); }
  const gradMed = median(gs);
  // pass 1: global (border) model
  const bgRGB = new Float32Array(N * 3);
  const m = [0, 0, 0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    bgAt(bg, x, y, m);
    bgRGB[i * 3] = m[0]; bgRGB[i * 3 + 1] = m[1]; bgRGB[i * 3 + 2] = m[2];
  }
  const pre = { W, H, bg, L, A, B, Rb, Gb, Bb, grad, gradMed, bgRGB, d0: new Float32Array(N), ds: new Float32Array(N) };
  distances(pre);
  // pass 2: local background = push-pull interpolation of the pixels pass 1 found to be background (handles
  // vignettes, radial light falloff and gradients a quadratic cannot follow; the hole gets the colour around it)
  // iterate: each pass gets closer to the ring, so the interpolated background under/around it gets better
  let lastN = -1;
  for (let it = 0; it < 3; it++) {
    const fill = segment(pre, 0.5, true).B0;
    let nFill = 0;
    for (let i = 0; i < N; i++) nFill += fill[i];
    if (nFill < N * 0.05 || nFill <= lastN * 1.002) break;
    lastN = nFill;
    const core = new Uint8Array(N);
    for (let i = 0; i < N; i++) core[i] = fill[i] ? 0 : 1;
    const grown = dilate(core, W, H, 2);
    const tmp = { width: W, height: H, data: new Uint8ClampedArray(N * 4) };
    for (let i = 0; i < N; i++) {
      tmp.data[i * 4] = Rb[i]; tmp.data[i * 4 + 1] = Gb[i]; tmp.data[i * 4 + 2] = Bb[i];
      tmp.data[i * 4 + 3] = grown[i] ? 0 : 255;
    }
    pushPullFill(tmp, 128);
    for (let i = 0; i < N; i++) { bgRGB[i * 3] = tmp.data[i * 4]; bgRGB[i * 3 + 1] = tmp.data[i * 4 + 1]; bgRGB[i * 3 + 2] = tmp.data[i * 4 + 2]; }
    distances(pre);
  }
  return pre;
}

function distances(pre) {
  const { L, A, B, bgRGB, d0, ds } = pre;
  const N = L.length;
  for (let i = 0; i < N; i++) {
    const r = bgRGB[i * 3], g = bgRGB[i * 3 + 1], b = bgRGB[i * 3 + 2];
    const bl = toL(r, g, b), ba = toA(r, g), bb = toB(r, g, b);
    const dl = L[i] - bl, da = A[i] - ba, db = B[i] - bb;
    d0[i] = Math.sqrt(dl * dl * 0.7 + da * da + db * db);
    // shadow: darker than the background, same chromaticity
    const rho = L[i] / Math.max(bl, 1);
    if (rho < 1.02 && rho > 0.32) {
      const ca = A[i] - rho * ba, cb = B[i] - rho * bb;
      ds[i] = Math.sqrt(ca * ca + cb * cb) * 1.25 + Math.max(0, 1 - rho) * 16;
    } else ds[i] = 1e9;
  }
}

/** Refinement: tap = magic wand (connected similar colour, bounded) + brush disk; stroke points = brush only. */
export function applyOps(alpha, pre, img, ops, T, G) {
  if (!ops.length) return;
  const { width: W, height: H } = img;
  const N = W * H;
  const { L, A, B, grad } = pre;
  const S = Math.max(W, H);
  const seen = new Uint8Array(N);
  const q = new Int32Array(N);
  for (const op of ops) {
    const sx = clamp(Math.round(op.x * (W - 1)), 0, W - 1), sy = clamp(Math.round(op.y * (H - 1)), 0, H - 1);
    const val = op.mode === 'keep' ? 255 : 0;
    const rr = Math.max(1, op.r * S);
    // disk
    const x0 = Math.max(0, Math.floor(sx - rr)), x1 = Math.min(W - 1, Math.ceil(sx + rr));
    const y0 = Math.max(0, Math.floor(sy - rr)), y1 = Math.min(H - 1, Math.ceil(sy + rr));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dd = Math.hypot(x - sx, y - sy);
      if (dd <= rr) {
        const i = y * W + x;
        const edge = clamp(rr - dd, 0, 1);   // 1 px soft brush edge
        alpha[i] = val ? Math.max(alpha[i], Math.round(255 * edge)) : Math.min(alpha[i], Math.round(255 * (1 - edge)));
      }
    }
    if (!op.wand) continue;
    // wand: similar colour to the seed, not across strong edges, within a bounded radius
    const s0 = sy * W + sx;
    const sl = L[s0], sa = A[s0], sb = B[s0];
    const Tw = Math.max(14, T * 0.9);
    const maxR = S * 0.35;
    seen.fill(0);
    let qh = 0, qt = 0;
    q[qt++] = s0; seen[s0] = 1;
    while (qh < qt) {
      const i = q[qh++], x = i % W, y = (i - x) / W;
      alpha[i] = val;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) {
        if (j < 0 || seen[j]) continue;
        seen[j] = 1;
        const jx = j % W, jy = (j - jx) / W;
        if (Math.hypot(jx - sx, jy - sy) > maxR) continue;
        if (grad[j] > G * 1.3) continue;
        const dl = L[j] - sl, da = A[j] - sa, db = B[j] - sb;
        if (Math.sqrt(dl * dl * 0.7 + da * da + db * db) < Tw) q[qt++] = j;
      }
    }
  }
}

/* ------------------------------------------------------------------ cut-out */
/** Straight-alpha, decontaminated, push-pull filled, cropped cut-out. */
export function makeCutout(img, matte, marginFrac = 0.04) {
  const { width: W, height: H, data } = img;
  const { alpha, bgRGB } = matte;
  let minx = W, miny = H, maxx = -1, maxy = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (alpha[y * W + x] > 20) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
  }
  if (maxx < 0) { minx = 0; miny = 0; maxx = W - 1; maxy = H - 1; }
  const m = Math.round(Math.max(maxx - minx, maxy - miny) * marginFrac) + 2;
  const bx = Math.max(0, minx - m), by = Math.max(0, miny - m);
  const bw = Math.min(W, maxx + m + 1) - bx, bh = Math.min(H, maxy + m + 1) - by;
  const out = new Uint8ClampedArray(bw * bh * 4);
  const mc = [0, 0, 0];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const si = (y + by) * W + (x + bx), so = si * 4, o = (y * bw + x) * 4;
    const a = alpha[si] / 255;
    let r = data[so], g = data[so + 1], b = data[so + 2];
    if (a > 0 && a < 1) {
      // colour decontamination: C = aF + (1-a)Bg  ->  F = (C - (1-a)Bg) / a  (limited so noise does not explode)
      mc[0] = bgRGB[si * 3]; mc[1] = bgRGB[si * 3 + 1]; mc[2] = bgRGB[si * 3 + 2];
      const ia = 1 / Math.max(a, 0.25);
      r = clamp((r - (1 - a) * mc[0]) * ia, 0, 255);
      g = clamp((g - (1 - a) * mc[1]) * ia, 0, 255);
      b = clamp((b - (1 - a) * mc[2]) * ia, 0, 255);
    }
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = alpha[si];
  }
  const cut = { width: bw, height: bh, data: out, box: { x: bx, y: by, w: bw, h: bh, srcW: W, srcH: H } };
  pushPullFill(cut);
  return cut;
}

/** Fill the RGB of (nearly) transparent texels from their opaque neighbourhood (pyramid push-pull). In place. */
export function pushPullFill(img, thr = 8) {
  const { width: W, height: H, data } = img;
  const levels = [];
  let w = W, h = H;
  let c = new Float32Array(W * H * 3), wt = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const a = data[i * 4 + 3] > thr ? data[i * 4 + 3] / 255 : 0;
    wt[i] = a; c[i * 3] = data[i * 4] * a; c[i * 3 + 1] = data[i * 4 + 1] * a; c[i * 3 + 2] = data[i * 4 + 2] * a;
  }
  levels.push({ w, h, c, wt });
  while (w > 1 || h > 1) {
    const nw = Math.max(1, (w + 1) >> 1), nh = Math.max(1, (h + 1) >> 1);
    const nc = new Float32Array(nw * nh * 3), nwt = new Float32Array(nw * nh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, j = (y >> 1) * nw + (x >> 1);
      nwt[j] += wt[i]; nc[j * 3] += c[i * 3]; nc[j * 3 + 1] += c[i * 3 + 1]; nc[j * 3 + 2] += c[i * 3 + 2];
    }
    // normalise to "premultiplied average" with weight clamped to 1
    for (let j = 0; j < nw * nh; j++) {
      const s = nwt[j];
      if (s > 1) { nc[j * 3] /= s; nc[j * 3 + 1] /= s; nc[j * 3 + 2] /= s; nwt[j] = 1; }
    }
    w = nw; h = nh; c = nc; wt = nwt;
    levels.push({ w, h, c, wt });
  }
  // pull: fill missing weight from the (bilinearly sampled) coarser level, so filled areas are smooth, not blocky
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l], U = levels[l + 1];
    const uc = (j, k) => U.c[j * 3 + k] / (U.wt[j] || 1e-6);
    for (let y = 0; y < L.h; y++) {
      const fy = clamp((y + 0.5) / 2 - 0.5, 0, U.h - 1), y0 = Math.floor(fy), y1 = Math.min(U.h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < L.w; x++) {
        const i = y * L.w + x;
        const miss = 1 - Math.min(1, L.wt[i]);
        if (miss <= 0) continue;
        const fx = clamp((x + 0.5) / 2 - 0.5, 0, U.w - 1), x0 = Math.floor(fx), x1 = Math.min(U.w - 1, x0 + 1), tx = fx - x0;
        const j00 = y0 * U.w + x0, j01 = y0 * U.w + x1, j10 = y1 * U.w + x0, j11 = y1 * U.w + x1;
        for (let k = 0; k < 3; k++) {
          const v = (uc(j00, k) * (1 - tx) + uc(j01, k) * tx) * (1 - ty) + (uc(j10, k) * (1 - tx) + uc(j11, k) * tx) * ty;
          L.c[i * 3 + k] += miss * v;
        }
        L.wt[i] += miss;
      }
    }
  }
  const top = levels[0];
  for (let i = 0; i < W * H; i++) {
    if (data[i * 4 + 3] > thr) continue;
    const s = top.wt[i] || 1;
    data[i * 4] = top.c[i * 3] / s; data[i * 4 + 1] = top.c[i * 3 + 1] / s; data[i * 4 + 2] = top.c[i * 3 + 2] / s;
  }
  return img;
}

/* ------------------------------------------------------------------ shape analysis */
function maskOf(cut, thr = 128) {
  const N = cut.width * cut.height, m = new Uint8Array(N);
  for (let i = 0; i < N; i++) m[i] = cut.data[i * 4 + 3] >= thr ? 1 : 0;
  return m;
}
const normDeg = (d) => { d = ((d + 180) % 360 + 360) % 360 - 180; return d; };

/**
 * Which way is "up" (towards the head / stone)? roll is known modulo 180°. Votes: (1) the sparkle centroid (stones
 * = dense bright / high-contrast texels) lies on the head side, (2) the silhouette reaches further on the head side,
 * (3) prior: product shots show the head at the top of the picture. Returns roll (deg), possibly turned by 180°.
 */
function headSide(cut, m, roll, cx, cy) {
  const W = cut.width, H = cut.height, d = cut.data;
  const r = roll * Math.PI / 180, e2x = Math.sin(r), e2y = -Math.cos(r);
  let up = 0, dn = 0, sw = 0, sv = 0, vs = 0, n = 0;
  const Lm = (i) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!m[i]) continue;
    const v = (x - cx) * e2x + (y - cy) * e2y;
    if (v > up) up = v; if (-v > dn) dn = -v;
    // local contrast (sparkle): |Laplacian| of luminance
    const lap = Math.abs(4 * Lm(i) - Lm(i - 1) - Lm(i + 1) - Lm(i - W) - Lm(i + W));
    const w = lap > 60 ? lap : 0;
    sw += w; sv += w * v; vs += v; n++;
  }
  const ext = Math.max(up, dn, 1);
  let vote = 0;
  if (sw > 0 && n) {
    const sc = (sv / sw - vs / n) / ext;       // sparkle centroid relative to the mass centroid, in silhouette units
    vote += clamp(sc * 6, -1.5, 1.5);
  }
  vote += clamp((up - dn) / ext * 4, -1, 1);
  // prior: e2 pointing up in the picture (roll near 0) unless the evidence says otherwise
  vote += 0.35 * Math.cos(r);
  return vote < 0 ? normDeg(roll + 180) : roll;
}


/**
 * Silhouette profile of a ring without a visible hole, in the frame of its long axis. Fits the lower outline over the
 * shoulders as c - b·sqrt(1 - t²) (the far arc of a flat hoop ellipse). Returns roll (head up), centre, k = b / A
 * (≈ cos β of the photo camera), or null when the outline does not look like a hoop.
 */
function hoopFromProfile(m, W, H, fg) {
  let roll = normDeg(fg.angle * 180 / Math.PI);
  if (roll > 90) roll -= 180; if (roll < -90) roll += 180;
  if (fg.major / Math.max(1, fg.minor) < 1.8) return null;
  const tryRoll = (rollDeg) => {
    const r = rollDeg * Math.PI / 180, e1x = Math.cos(r), e1y = Math.sin(r), e2x = Math.sin(r), e2y = -Math.cos(r);
    const NB = 64; let aMin = 1e9, aMax = -1e9;
    const pts = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!m[y * W + x]) continue;
      const dx = x - fg.cx, dy = y - fg.cy, a = dx * e1x + dy * e1y, v = dx * e2x + dy * e2y;
      pts.push(a, v); if (a < aMin) aMin = a; if (a > aMax) aMax = a;
    }
    const A = (aMax - aMin) / 2, ac = (aMin + aMax) / 2;
    const vMin = new Float32Array(NB).fill(1e9), vMax = new Float32Array(NB).fill(-1e9);
    for (let k = 0; k < pts.length; k += 2) {
      const b = clamp(Math.floor(((pts[k] - ac + A) / (2 * A)) * NB), 0, NB - 1);
      if (pts[k + 1] < vMin[b]) vMin[b] = pts[k + 1]; if (pts[k + 1] > vMax[b]) vMax[b] = pts[k + 1];
    }
    // least squares vMin = c - b·s over the shoulders (outside a typical head)
    let n = 0, ss = 0, sv = 0, sss = 0, ssv = 0;
    for (let b = 0; b < NB; b++) {
      const t = Math.abs(((b + 0.5) / NB) * 2 - 1);
      if (t < 0.4 || t > 0.8 || vMin[b] > 1e8) continue;
      const s = Math.sqrt(1 - t * t);
      n++; ss += s; sv += vMin[b]; sss += s * s; ssv += s * vMin[b];
    }
    if (n < 8) return null;
    const den = n * sss - ss * ss;
    const slope = den > 1e-6 ? (n * ssv - ss * sv) / den : 0;
    // head side: the top reaches further than the bottom
    let up = -1e9, dn = 1e9; for (let b = 0; b < NB; b++) { if (vMax[b] > up) up = vMax[b]; if (vMin[b] < dn) dn = vMin[b]; }
    return { k: -slope / Math.max(1, A), A, ac, e1x, e1y, up, dn };
  };
  const res = tryRoll(roll);
  if (!res) return null;
  // the head must be on the "up" side (it reaches clearly further than the band outline below)
  const cx = fg.cx + res.ac * res.e1x, cy = fg.cy + res.ac * res.e1y;
  return { roll, cx, cy, k: res.k };
}

/**
 * Far half of the hoop (inner surface, engravings, hoop opening) of a near side-on shot, in cut-out pixels:
 * 1 = would be behind the finger when worn (not drawn on the finger). Uses the fitted ellipse: everything below the
 * near arc's band strip, inside the hoop's span. Null when the analysis did not ask for it (an.hideFar).
 */
export function farMask(cut, an) {
  if (!an || !an.hideFar || an.view === 'top') return null;
  const W = cut.width, H = cut.height, out = new Uint8Array(W * H);
  const r = an.roll * Math.PI / 180, e1x = Math.cos(r), e1y = Math.sin(r), e2x = Math.sin(r), e2y = -Math.cos(r);
  const be = an.beta * Math.PI / 180, cb = Math.cos(be), sb = Math.sin(be), R = an.rImg;
  // under the head, keep only sparkly (stone / pavé) pixels: the inner hoop surface behind it is smooth metal
  const hh = an.headHalfPx || 0, drop = an.headDropPx || 0;
  const sparkle = hh > 0 && drop > 0 ? sparkleMask(cut, 3, 14) : null;
  const seeds = [];
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (cut.data[i * 4 + 3] < 20) continue;
    const dx = x - an.cx, dy = y - an.cy, a = dx * e1x + dy * e1y, v = dx * e2x + dy * e2y;
    if (Math.abs(a) >= R) continue;
    const lo = cb * Math.sqrt(R * R - a * a) - 0.5 * an.bandPx * sb - 0.1 * an.bandPx;
    if (v >= lo) continue;
    out[i] = 1; n++;
    // the head's lower part stays (it is in front of the interior): sparkly pixels in the head zone, kept below
    // only where they hang from the band (flood fill from the band's lower edge)
    if (sparkle && sparkle[i] && Math.abs(a) < hh && v > lo - drop * Math.sqrt(1 - (a / hh) * (a / hh))) {
      out[i] = 2;
      if (v > lo - 3) seeds.push(i);
    }
  }
  while (seeds.length) {
    const i = seeds.pop();
    if (out[i] !== 2) continue;
    out[i] = 0; n--;
    const x = i % W, y = (i - x) / W;
    if (x > 0) seeds.push(i - 1); if (x < W - 1) seeds.push(i + 1);
    if (y > 0) seeds.push(i - W); if (y < H - 1) seeds.push(i + W);
  }
  for (let i = 0; i < W * H; i++) if (out[i] === 2) out[i] = 1;
  return n ? out : null;
}

/**
 * 1 where the picture is "sparkly" (local luminance spread over a (2r+1)² window above thr, then grown by r and
 * closed): faceted stones and pavé, as opposed to smooth polished metal.
 */
export function sparkleMask(cut, r, thr) {
  const W = cut.width, H = cut.height, d = cut.data, W1 = W + 1;
  const S = new Float64Array(W1 * (H + 1)), Q = new Float64Array(W1 * (H + 1));
  for (let y = 0; y < H; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const L = d[i + 3] < 20 ? 0 : 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      rs += L; rq += L * L;
      S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + rs; Q[(y + 1) * W1 + x + 1] = Q[y * W1 + x + 1] + rq;
    }
  }
  const box = (A, x0, y0, x1, y1) => A[y1 * W1 + x1] - A[y0 * W1 + x1] - A[y1 * W1 + x0] + A[y0 * W1 + x0];
  const raw = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (d[(y * W + x) * 4 + 3] < 20) continue;
    const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
    const n = (x1 - x0) * (y1 - y0), m = box(S, x0, y0, x1, y1) / n, v = box(Q, x0, y0, x1, y1) / n - m * m;
    if (Math.sqrt(Math.max(0, v)) > thr) raw[y * W + x] = 1;
  }
  // close: grow by r, then shrink by r
  const grow = (m, k) => {
    const o = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!m[y * W + x]) continue;
      for (let yy = Math.max(0, y - k); yy <= Math.min(H - 1, y + k); yy++)
        for (let xx = Math.max(0, x - k); xx <= Math.min(W - 1, x + k); xx++) o[yy * W + xx] = 1;
    }
    return o;
  };
  const shrink = (m, k) => {
    const inv = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) inv[i] = m[i] ? 0 : 1;
    const g = grow(inv, k);
    for (let i = 0; i < W * H; i++) g[i] = g[i] ? 0 : 1;
    return g;
  };
  return shrink(grow(raw, r), r);
}

/** Automatic fit guess. */
export function analyzeCutout(cut) {
  const W = cut.width, H = cut.height;
  const m = maskOf(cut);
  const fgc = components(m, W, H);
  let tot = { area: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 };
  for (const c of fgc.comps) for (const k of Object.keys(tot)) tot[k] += c[k];
  const fg = shapeOf(tot);
  // holes: transparent components that do not touch the crop border
  const inv = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) inv[i] = m[i] ? 0 : 1;
  const hc = components(inv, W, H);
  let hole = null;
  for (const c of hc.comps) {
    if (c.border || c.area < fg.area * 0.015) continue;
    const s = shapeOf(c);
    if (!hole || s.area > hole.area) hole = s;
  }
  const elong = fg.major / Math.max(1, fg.minor);
  let view, roll, beta, cx, cy, prof = null, profMode = false;
  if (hole && hole.area > fg.area * 0.04) {
    view = 'angled';
    cx = hole.cx; cy = hole.cy;
    roll = hole.angle * 180 / Math.PI;           // hole major axis = across the finger
    roll = normDeg(roll);
    if (roll > 90) roll -= 180; if (roll < -90) roll += 180;
    roll = headSide(cut, m, roll, cx, cy);
    beta = clamp(Math.acos(clamp(hole.minor / Math.max(1, hole.major), 0.05, 0.98)) * 180 / Math.PI, 15, 80);
  } else if ((prof = hoopFromProfile(m, W, H, fg)) && prof.k > 0.2) {
    // no measurable hole, but the outline bows like a hoop seen nearly side-on (near arc up into the head, far arc
    // bulging down): an angled shot whose interior / far half must be hidden on the finger
    view = 'angled';
    roll = prof.roll; cx = prof.cx; cy = prof.cy;
    beta = clamp(Math.acos(clamp(prof.k, 0.05, 0.6)) * 180 / Math.PI, 50, 84);
    profMode = true;
  } else {
    view = elong > 1.45 ? 'top' : 'angled';
    cx = fg.cx; cy = fg.cy;
    roll = normDeg(fg.angle * 180 / Math.PI);
    if (roll > 90) roll -= 180; if (roll < -90) roll += 180;
    beta = view === 'top' ? 90 : 35;
    if (view === 'angled') {
      roll = headSide(cut, m, roll, cx, cy);
    }
  }
  const frame = { view, roll, beta, cx, cy, flip: false, prof: profMode };
  const meas = measureRing(cut, frame, m);
  // side-on hoop: the head (stone, halo) also hangs below the near band, in front of the hidden interior. The outline
  // cannot separate it from the inner hoop surface, so assume the head is about as deep below the band's top edge as
  // it rises above it, limited to the gap down to the far arc.
  // any angled shot: on the finger only the head's arc is shown (the wrapped band replaces the rest), so the
  // other arc, the inner surface (engravings) and left-over bits below the band are hidden as well
  const hideFar = view === 'angled';
  let headDropPx = 0;
  if (hideFar && meas.headHalfPx > 0) {
    const cbb = Math.cos(beta * Math.PI / 180), sbb = Math.sin(beta * Math.PI / 180);
    const bandH = meas.bandPx * sbb, nearTop = meas.rImg * cbb + 0.5 * bandH, nearLo = nearTop - bandH;
    const farHi = -meas.rImg * cbb + 0.5 * bandH;
    const rise = Math.max(0, meas.headTopPx - nearTop);
    // never less than most of the head's half width: what is actually kept below the band is decided per pixel
    // (sparkly stone vs smooth inner metal) in farMask, so a generous zone is safe
    headDropPx = clamp(Math.max(0.95 * rise - bandH, 0.6 * meas.headHalfPx), 0, 0.85 * Math.max(0, nearLo - farHi));
  }
  return {
    ...frame, ...meas, headDropPx, elong, hideFar,
    hole: hole ? { cx: hole.cx, cy: hole.cy, major: hole.major, minor: hole.minor, angle: hole.angle * 180 / Math.PI } : null,
    fg: { cx: fg.cx, cy: fg.cy, major: fg.major, minor: fg.minor, angle: fg.angle * 180 / Math.PI, area: fg.area },
  };
}

/**
 * Measure the ring in a given frame (roll in degrees, view 'top'|'angled', beta in degrees, provisional centre).
 * Returns the refined centre (band centre line / hoop centre), half span rImg, band width bandPx (along the finger,
 * image px), head half-width headHalfPx (0 = no head) and head extents above / below the band centre (px).
 */
export function measureRing(cut, frame, mask) {
  const W = cut.width, H = cut.height;
  const m = mask || maskOf(cut);
  const r = frame.roll * Math.PI / 180;
  const e1x = Math.cos(r), e1y = Math.sin(r), e2x = Math.sin(r), e2y = -Math.cos(r);
  let aMin = 1e9, aMax = -1e9;
  const pts = [];
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    if (!m[y * W + x]) continue;
    const dx = x - frame.cx, dy = y - frame.cy;
    const a = dx * e1x + dy * e1y, v = dx * e2x + dy * e2y;
    pts.push(a, v);
    if (a < aMin) aMin = a; if (a > aMax) aMax = a;
  }
  if (!pts.length) return { cx: frame.cx, cy: frame.cy, rImg: Math.max(W, H) / 2, bandPx: 10, headHalfPx: 0, headTopPx: 0, headBotPx: 0 };
  const ac = (aMin + aMax) / 2, rImg = Math.max(2, (aMax - aMin) / 2);
  const NB = 96;
  const vMax = new Float32Array(NB).fill(-1e9), vMin = new Float32Array(NB).fill(1e9);
  const bins = Array.from({ length: NB }, () => []);
  for (let k = 0; k < pts.length; k += 2) {
    const a = pts[k] - ac, v = pts[k + 1];
    const b = clamp(Math.floor(((a + rImg) / (2 * rImg)) * NB), 0, NB - 1);
    if (v > vMax[b]) vMax[b] = v; if (v < vMin[b]) vMin[b] = v;
    bins[b].push(v);
  }
  const binA = (b) => ((b + 0.5) / NB) * 2 * rImg - rImg;
  // first run from the top (band thickness at the top arc)
  const topRun = (b) => {
    const vs = bins[b];
    if (!vs.length) return 0;
    vs.sort((p, q) => q - p);
    let run = 0, last = vs[0];
    for (const v of vs) { if (last - v > 1.6) break; run = vs[0] - v; last = v; }
    return run + 1;
  };
  const beta = (frame.view === 'top' ? 90 : frame.beta) * Math.PI / 180;
  const cosb = Math.cos(beta), sinb = Math.max(0.2, Math.sin(beta));
  let vc = 0, bandPx;
  if (frame.prof && frame.view !== 'top') {
    // hoop seen nearly side-on without a hole: the outline over the shoulders spans both arcs,
    // top = vc + b·s + w/2, bottom = vc - b·s - w/2 (b = rImg·cosβ, s = sqrt(1 - t²))
    const ws = [], cs = [];
    for (let b = 0; b < NB; b++) {
      const a = binA(b), t = Math.abs(a) / rImg;
      if (t < 0.5 || t > 0.9 || vMax[b] < vMin[b]) continue;
      const s = Math.sqrt(Math.max(0, 1 - t * t));
      ws.push(vMax[b] - vMin[b] - 2 * rImg * cosb * s); cs.push(vMax[b] - rImg * cosb * s);
    }
    // the far-arc fit overestimates b a little (its outer edge), which eats the band width: keep a typical minimum
    // (band ≈ 0.15 of the hoop radius) and hang the strip from the measured top outline of the near arc
    bandPx = Math.max(ws.length ? median(ws) : 0, rImg * 0.15) / sinb;
    vc = (cs.length ? median(cs) : 0) - 0.5 * bandPx * sinb;
  } else if (frame.view === 'top' || cosb < 0.26) {
    const mids = [], th = [];
    for (let b = 0; b < NB; b++) {
      const t = Math.abs(binA(b)) / rImg;
      if (t < 0.55 || t > 0.9 || vMax[b] < vMin[b]) continue;
      mids.push((vMax[b] + vMin[b]) / 2); th.push(vMax[b] - vMin[b] + 1);
    }
    vc = mids.length ? median(mids) : 0;
    bandPx = th.length ? median(th) : rImg * 0.25;
  } else {
    const runs = [], offs = [];
    for (let b = 0; b < NB; b++) {
      const a = binA(b), t = Math.abs(a) / rImg;
      if (t < 0.25 || t > 0.78 || !bins[b].length) continue;
      // vertical run of a sloped arc is longer than the band: correct by the ellipse slope
      const slope = cosb * Math.abs(a) / Math.max(1e-3, Math.sqrt(rImg * rImg - a * a));
      runs.push(topRun(b) / Math.sqrt(1 + slope * slope));
    }
    // columns crossing a wide head / halo give long runs: use the lower quartile (band-only columns)
    runs.sort((x, y) => x - y);
    const run = runs.length ? runs[Math.floor(runs.length * 0.25)] : rImg * 0.2;
    // run ≈ radial thickness·cosβ·(curvature) + w·sinβ ; radial thickness ≈ 0.12 r
    const wsin = Math.max(run * 0.35, run - 0.12 * rImg * cosb);
    bandPx = wsin / sinb;
    for (let b = 0; b < NB; b++) {
      const a = binA(b), t = Math.abs(a) / rImg;
      if (t < 0.45 || t > 0.85 || vMax[b] < -1e8) continue;
      offs.push(vMax[b] - Math.sqrt(Math.max(0, rImg * rImg - a * a)) * cosb - 0.5 * bandPx * sinb);
    }
    vc = offs.length ? median(offs) : 0;
  }
  bandPx = clamp(bandPx, 2, rImg * (frame.view === 'top' ? 1.2 : 0.5));
  // head: central columns reaching clearly above (or, in a top view, below) the band
  const isTop = frame.view === 'top' || (cosb < 0.26 && !frame.prof);
  const bandTop = (a) => Math.sqrt(Math.max(0, rImg * rImg - a * a)) * cosb + 0.5 * bandPx * sinb;
  const bandBot = (a) => (isTop ? -0.5 * bandPx : -1e9);
  let headHalf = 0, headTop = 0, headBot = 0;
  const c0 = Math.floor(NB / 2);
  const hThr = isTop ? Math.max(1.5, 0.28 * bandPx) : Math.max(2, 0.6 * bandPx);
  const isHead = (b) => vMax[b] > -1e8 && (vMax[b] - vc - bandTop(binA(b)) > hThr ||
    (isTop && (bandBot(binA(b)) - (vMin[b] - vc)) > hThr));
  let lo = -1, hi = -1;
  for (let d = 0; d < NB / 2; d++) {
    const okL = isHead(c0 - 1 - d), okR = isHead(c0 + d);
    if (d < 3 || okL || okR) {
      if (okL) { lo = c0 - 1 - d; if (hi < 0) hi = c0 - 1 - d; }
      if (okR) { hi = Math.max(hi, c0 + d); if (lo < 0) lo = c0 + d; }
      if (!okL && !okR && d >= 3) break;
    } else break;
  }
  if (lo >= 0 && hi >= 0) {
    headHalf = Math.max(Math.abs(binA(lo)), Math.abs(binA(hi))) + rImg / NB;
    for (let b = lo; b <= hi; b++) {
      if (vMax[b] > -1e8) headTop = Math.max(headTop, vMax[b] - vc);
      if (vMin[b] < 1e8) headBot = Math.max(headBot, vc - vMin[b]);
    }
  }
  const cx = frame.cx + ac * e1x + vc * e2x, cy = frame.cy + ac * e1y + vc * e2y;
  return { cx, cy, rImg, bandPx, headHalfPx: headHalf, headTopPx: headTop, headBotPx: headBot };
}

/* ------------------------------------------------------------------ colour statistics (catalogue suggestions) */
export function ringColorStats(cut) {
  const { width: W, height: H, data } = cut;
  let n = 0, metalN = 0, mr = 0, mg = 0, mb = 0, stoneN = 0, sr = 0, sg = 0, sb = 0, whiteN = 0;
  for (let i = 0; i < W * H; i++) {
    if (data[i * 4 + 3] < 200) continue;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    n++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
    const hue = hueOf(r, g, b);
    if (mx > 235 && sat < 0.08) whiteN++;
    // metals: yellow/orange hues, modest saturation, or neutral greys
    const warm = hue >= 15 && hue <= 60;
    if ((warm && sat < 0.6) || sat < 0.12) { metalN++; mr += r; mg += g; mb += b; }
    else if (sat > 0.3 && mx > 40) { stoneN++; sr += r; sg += g; sb += b; }
  }
  if (!n) return { metal: 'yellow-gold', stone: null };
  mr /= Math.max(1, metalN); mg /= Math.max(1, metalN); mb /= Math.max(1, metalN);
  const warmth = (mr - mb) / Math.max(1, (mr + mg + mb) / 3), pink = (mr - mg) / Math.max(1, (mr + mg + mb) / 3);
  let metal = 'white-gold';
  if (warmth > 0.22) metal = pink > 0.17 && (mg - mb) / Math.max(1, mr) < 0.22 ? 'rose-gold' : 'yellow-gold';
  else if (warmth > 0.12) metal = pink > 0.1 ? 'rose-gold' : 'yellow-gold';
  let stone = null;
  if (stoneN > n * 0.03) {
    sr /= stoneN; sg /= stoneN; sb /= stoneN;
    stone = { kind: 'colored', hue: hueOf(sr, sg, sb), rgb: [sr, sg, sb], frac: stoneN / n };
  } else if (whiteN > n * 0.025) stone = { kind: 'diamond', frac: whiteN / n };
  return { metal, stone, metalRgb: [mr, mg, mb] };
}
function hueOf(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  let h;
  if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}
