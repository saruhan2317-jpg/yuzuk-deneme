// js/sizing.js — automatic ring-size ESTIMATE from a reference object of known size (Agent G).
//
// A single RGB camera cannot know absolute size, so the customer lays a reference of known size in the
// same plane as the hand (flat on a table, beside the hand): a coin (circle, ellipse when tilted) or an
// ID-1 card (bank / ID card, quadrilateral). The reference gives millimetres per pixel; the tracker's
// sub-pixel edge measurement gives the finger width in pixels; anthropometric ratios turn that width
// into an inner ring circumference -> Turkish size (circumference = 40 + size).
//
// Everything here is plain JS on ImageData-like objects ({data, width, height}), no DOM, so it can be
// unit-tested (test/g_sizing_test.html). The only canvas-dependent step (finger width at several
// positions) uses measureWidth()/createWorkCanvas() from js/tracker.js, INJECTED by the caller, so this
// module does not import the MediaPipe bundle.
//
// Public API
//   REFERENCES, referenceList()
//   detectReference(imageData, { ref | refId, landmarks, maxDim }) -> RefResult
//   detectCoin(imageData, opts), detectCard(imageData, opts)
//   fitEllipse(points), homography(src4, dst4), applyH(H, p)
//   fingerWidthMm(ref, a, b, { imageW, imageH }) -> { mm, mmRaw, heightCorr, zMm }
//   estimateRingSize({ widthMm, knuckleMm, finger, sigmaRel }) -> SizeEstimate
//   aggregateSamples(samples) -> { circumferenceMm, spreadMm, n }
//   measureFingerProfile(source, W, H, pose, { finger, measureWidth, workCanvas, image }) -> profile
//   analyzeFrame({ imageData, source, pose, ref, finger, measureWidth, workCanvas }) -> FrameAnalysis
//   createSizer({ refId, finger, mode, measureWidth, createWorkCanvas, targetSamples }) -> sizer
//   sizeEquivalents(circumferenceMm) -> { tr, eu, us, diameterMm }
//
// All results are ESTIMATES; the UI must say so and advise confirming with a physical ring sizer.

import { FINGERS } from './measure.js';

/* ======================================================================================= references
 * Dimensions (verified 2026-12):
 *  - Turkish coins (current "Tedavül" series), Hazine ve Maliye Bakanlığı / Darphane bulletin
 *    https://ms.hmb.gov.tr/uploads/sites/7/2026/04/Tedavul_2025_Para_Web_Bulten-eace520ccd598816.pdf
 *    1 TL 26.15 mm, 50 Kr 23.85 mm, 25 Kr 20.50 mm, 5 TL 28.15 mm (also 10 Kr 18.50, 5 Kr 17.50, 1 Kr 16.50).
 *  - Euro coins, ECB "Common sides": https://www.ecb.europa.eu/euro/coins/common
 *    1 € 23.25 mm (thickness 2.33), 2 € 25.75 mm (thickness 2.20).
 *  - ID-1 card, ISO/IEC 7810: 85.60 × 53.98 mm, thickness 0.76 mm, corner radius 2.88–3.48 mm
 *    https://en.wikipedia.org/wiki/ISO/IEC_7810
 * Turkish coin thicknesses are not in the bulletin; ~2 mm is used (approximate; it only enters the
 * <0.5 % height-above-table correction).
 */
export const REFERENCES = {
  card: { id: 'card', kind: 'card', label: 'Banka / kimlik kartı', short: 'Kart', widthMm: 85.6, heightMm: 53.98, thicknessMm: 0.76 },
  'try-1': { id: 'try-1', kind: 'coin', label: '1 Türk Lirası', short: '1 TL', diameterMm: 26.15, thicknessMm: 1.9 },
  'try-50k': { id: 'try-50k', kind: 'coin', label: '50 Kuruş', short: '50 Kr', diameterMm: 23.85, thicknessMm: 1.9 },
  'try-25k': { id: 'try-25k', kind: 'coin', label: '25 Kuruş', short: '25 Kr', diameterMm: 20.5, thicknessMm: 1.6 },
  'try-5': { id: 'try-5', kind: 'coin', label: '5 Türk Lirası', short: '5 TL', diameterMm: 28.15, thicknessMm: 2.0 },
  'eur-1': { id: 'eur-1', kind: 'coin', label: '1 Euro', short: '1 €', diameterMm: 23.25, thicknessMm: 2.33 },
  'eur-2': { id: 'eur-2', kind: 'coin', label: '2 Euro', short: '2 €', diameterMm: 25.75, thicknessMm: 2.2 },
};
export const referenceList = () => Object.values(REFERENCES);

/* ======================================================================================= constants
 * ESTIMATES, documented so they can be revisited:
 *
 * K_SEAT: inner ring circumference / finger breadth (width seen from above) at the ring seat.
 *   A finger's cross-section is wider than deep, so C < π·W. Greiner (1991), "Hand Anthropometry of U.S.
 *   Army Personnel", NATICK/TR-92/011 (https://apps.dtic.mil/sti/pdfs/ADA244533.pdf,
 *   https://www.ece.uvic.ca/~bctill/papers/mocap/Greiner_1992.pdf), joint means F / M:
 *     thumb IP  breadth 20.6 / 24.0, circumference 63.0 / 72.3 mm -> 3.06 / 3.01
 *     index PIP breadth 19.9 / 23.0, circumference 61.2 / 68.4 mm -> 3.08 / 2.97
 *     middle PIP breadth 19.3 / 22.5, circumference 61.3 / 69.6 mm -> 3.18 / 3.09
 *   mean ≈ 3.07. The soft-tissue ring seat is a little rounder than a joint (-> towards π), while a
 *   finger resting on a table flattens slightly (-> lower); 3.08 is used. Person-to-person scatter of
 *   that ratio is the dominant error of ANY width-only method: Greiner's circumference-from-breadths
 *   regressions have SEE 2.2–2.8 mm (≈ 4 % ≈ 2–3 Turkish sizes); part of that is tape-measurement
 *   error, so K_SIGMA_REL = 3.5 % is used.
 * K_KNUCKLE: circumference / breadth at the PIP knuckle (same Greiner means, 3.07) and KNUCKLE_SQUEEZE:
 *   a ring is pushed over the knuckle, soft tissue compresses a few % (estimate 4 %).
 * KNUCKLE_BLEND: jewellers size between base and knuckle when the knuckle is larger: halfway (estimate),
 *   and the knuckle may add at most KNUCKLE_MAX_ADD_MM.
 */
export const K_SEAT = 3.08;
export const K_KNUCKLE = 3.07;
export const K_SIGMA_REL = 0.035;
export const KNUCKLE_SQUEEZE = 0.96;
export const KNUCKLE_BLEND = 0.5;
export const KNUCKLE_MAX_ADD_MM = 2.5;
/** Assumed horizontal field of view of the long image side (phone main camera / webcam ≈ 60–70°). Only
 *  used to estimate the camera distance for the small finger-height correction. */
export const ASSUMED_FOV_DEG = 66;
/** Edge height of a finger lying on a table, as a fraction of its width (widest point ≈ mid-depth). */
const FINGER_EDGE_HEIGHT = 0.42;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hyp = Math.hypot;

export function median(arr) {
  const n = arr.length;
  if (!n) return NaN;
  const s = Float64Array.from(arr).sort();
  return n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}
export function mad(arr, m = median(arr)) {
  return median(arr.map((v) => Math.abs(v - m)));
}

/* ======================================================================================= image prep */
/**
 * Downscaled 3-channel (Y, U, V-ish) float image, area-averaged, then lightly blurred.
 * @returns {{w,h,s, ch:[Float32Array x3]}}  s = downscale factor (ds px = full px * s)
 */
export function prepImage(img, maxDim = 640) {
  const W = img.width, H = img.height, d = img.data;
  const s = Math.min(1, maxDim / Math.max(W, H));
  const w = Math.max(4, Math.round(W * s)), h = Math.max(4, Math.round(H * s));
  const n = w * h;
  const Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n), cnt = new Float32Array(n);
  const sx = w / W, sy = h / H;
  for (let y = 0; y < H; y++) {
    const yy = Math.min(h - 1, (y * sy) | 0) * w;
    let i = y * W * 4;
    for (let x = 0; x < W; x++, i += 4) {
      const k = yy + Math.min(w - 1, (x * sx) | 0);
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const yl = 0.299 * r + 0.587 * g + 0.114 * b;
      Y[k] += yl; U[k] += (b - yl) * 0.7; V[k] += (r - yl) * 0.9; cnt[k]++;
    }
  }
  for (let k = 0; k < n; k++) { const c = cnt[k] || 1; Y[k] /= c; U[k] /= c; V[k] /= c; }
  const ch = [blur5(Y, w, h), blur5(U, w, h), blur5(V, w, h)];
  return { w, h, s: w / W, sy: h / H, ch };
}

function blur5(src, w, h) {
  // separable [1 4 6 4 1]/16
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      const a = src[o + Math.max(0, x - 2)], b = src[o + Math.max(0, x - 1)], c = src[o + x];
      const dd = src[o + Math.min(w - 1, x + 1)], e = src[o + Math.min(w - 1, x + 2)];
      tmp[o + x] = (a + 4 * b + 6 * c + 4 * dd + e) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 2) * w, y1 = Math.max(0, y - 1) * w, y2 = y * w, y3 = Math.min(h - 1, y + 1) * w, y4 = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x++) out[y2 + x] = (tmp[y0 + x] + 4 * tmp[y1 + x] + 6 * tmp[y2 + x] + 4 * tmp[y3 + x] + tmp[y4 + x]) / 16;
  }
  return out;
}

/** Sobel on the 3 channels; per pixel the channel with the largest gradient wins. Thinned edge list. */
export function edgeMap(P, mask = null, { kMed = 2.5, kTop = 0.1, minThr = 4 } = {}) {
  const { w, h, ch } = P;
  const n = w * h;
  const gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    const a = ch[c];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const k = y * w + x;
        const tl = a[k - w - 1], t = a[k - w], tr = a[k - w + 1], l = a[k - 1], r = a[k + 1], bl = a[k + w - 1], b = a[k + w], br = a[k + w + 1];
        const X = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const Yv = (bl + 2 * b + br) - (tl + 2 * t + tr);
        const m = X * X + Yv * Yv;
        if (m > mag[k]) { mag[k] = m; gx[k] = X; gy[k] = Yv; }
      }
    }
  }
  // magnitude (sqrt) + histogram for an adaptive threshold
  const hist = new Uint32Array(1024);
  let cntAll = 0;
  for (let k = 0; k < n; k++) {
    const m = Math.sqrt(mag[k]) / 4; // Sobel gain 4 -> ≈ intensity step per px
    mag[k] = m;
    if (mask && mask[k]) continue;
    hist[Math.min(1023, m | 0)]++; cntAll++;
  }
  const pct = (q) => { let acc = 0; const target = q * cntAll; for (let i = 0; i < 1024; i++) { acc += hist[i]; if (acc >= target) return i + 0.5; } return 1023; };
  const thr = Math.max(minThr, kMed * pct(0.5), kTop * pct(0.995));
  // non-maximum suppression along the gradient (4 directions)
  const ex = [], ey = [], edx = [], edy = [], em = [];
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const k = y * w + x, m = mag[k];
      if (m < thr || (mask && mask[k])) continue;
      const X = gx[k], Yv = gy[k];
      const ax = Math.abs(X), ay = Math.abs(Yv);
      let o;
      if (ay < 0.414 * ax) o = 1; else if (ax < 0.414 * ay) o = w; else o = (X * Yv > 0) ? w + 1 : w - 1;
      if (m < mag[k - o] || m < mag[k + o]) continue;
      const L = Math.sqrt(X * X + Yv * Yv) || 1;
      ex.push(x); ey.push(y); edx.push(X / L); edy.push(Yv / L); em.push(m);
    }
  }
  return { w, h, mag, thr, n: ex.length, x: Int16Array.from(ex), y: Int16Array.from(ey), dx: Float32Array.from(edx), dy: Float32Array.from(edy), m: Float32Array.from(em) };
}

/* ======================================================================================= hand mask */
/** Landmarks (full-res px) -> a few helpful scalars. */
export function handGeometry(landmarks) {
  if (!landmarks || landmarks.length < 21) return null;
  const L = landmarks;
  const palmPx = hyp(L[17].x - L[5].x, L[17].y - L[5].y);
  const palmLen = hyp(L[9].x - L[0].x, L[9].y - L[0].y);
  return { palmPx, palmLen };
}

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17], [0, 9], [0, 13], [1, 5], [2, 5]];

/**
 * Binary mask (downscaled grid) of the hand + forearm: capsules around every bone, palm polygon, and a
 * capsule from the wrist away from the fingers (forearm / sleeve). Radius ~0.6 finger widths + pad.
 */
export function handMask(landmarks, w, h, s, padPx = 3, mask = new Uint8Array(w * h)) {
  const geo = handGeometry(landmarks);
  if (!geo) return mask;
  const L = landmarks.map((p) => ({ x: p.x * s, y: p.y * s }));
  const fw = geo.palmPx * s * 0.28; // ≈ finger width (palm ≈ 62 mm, finger ≈ 17-18 mm)
  const rad = 0.72 * fw + padPx;
  const caps = BONES.map(([a, b]) => [L[a], L[b], rad]);
  // fingertips: the landmark sits ~under the nail; the round tip extends beyond it
  for (const [a, b] of [[3, 4], [7, 8], [11, 12], [15, 16], [19, 20]]) {
    const dx = L[b].x - L[a].x, dy = L[b].y - L[a].y, dl = hyp(dx, dy) || 1;
    caps.push([L[b], { x: L[b].x + dx / dl * 0.7 * fw, y: L[b].y + dy / dl * 0.7 * fw }, rad]);
  }
  // forearm: from wrist, opposite to the middle-finger MCP, 1.6 palm lengths, wider
  const v = { x: L[0].x - L[9].x, y: L[0].y - L[9].y }, vl = hyp(v.x, v.y) || 1;
  const fore = { x: L[0].x + v.x / vl * geo.palmLen * s * 1.6, y: L[0].y + v.y / vl * geo.palmLen * s * 1.6 };
  caps.push([L[0], fore, geo.palmPx * s * 0.55 + padPx]);
  for (const [a, b, r] of caps) {
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)), x1 = Math.min(w - 1, Math.ceil(Math.max(a.x, b.x) + r));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)), y1 = Math.min(h - 1, Math.ceil(Math.max(a.y, b.y) + r));
    const dx = b.x - a.x, dy = b.y - a.y, dd = dx * dx + dy * dy || 1, r2 = r * r;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / dd, 0, 1);
      const qx = a.x + t * dx - x, qy = a.y + t * dy - y;
      if (qx * qx + qy * qy <= r2) mask[y * w + x] = 1;
    }
  }
  // palm polygon 0-1-5-9-13-17
  fillPoly(mask, w, h, [0, 1, 2, 5, 9, 13, 17].map((i) => L[i]));
  return mask;
}

function fillPoly(mask, w, h, pts) {
  let y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(h - 1, Math.ceil(y1));
  for (let y = y0; y <= y1; y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(w - 1, Math.floor(xs[i + 1])); x++) mask[y * w + x] = 1;
    }
  }
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Mask of the measured hand plus any other detected hands (o.otherHands: landmark arrays). */
function buildMask(o, P) {
  if (!o.landmarks && !(o.otherHands && o.otherHands.length)) return null;
  let m = new Uint8Array(P.w * P.h);
  for (const L of [o.landmarks, ...(o.otherHands || [])]) if (L) m = handMask(L, P.w, P.h, P.s, 2, m);
  return m;
}

/* ======================================================================================= full-res sampling */
/** Bilinear [Y,U,V] sample of the full-res ImageData. */
function sampleYUV(img, x, y, out) {
  const W = img.width, H = img.height, d = img.data;
  if (x < 0 || y < 0 || x > W - 1.001 || y > H - 1.001) { out[0] = out[1] = out[2] = NaN; return out; }
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  const r = d[i00] * w00 + d[i10] * w10 + d[i01] * w01 + d[i11] * w11;
  const g = d[i00 + 1] * w00 + d[i10 + 1] * w10 + d[i01 + 1] * w01 + d[i11 + 1] * w11;
  const b = d[i00 + 2] * w00 + d[i10 + 2] * w10 + d[i01 + 2] * w01 + d[i11 + 2] * w11;
  const yl = 0.299 * r + 0.587 * g + 0.114 * b;
  out[0] = yl; out[1] = (b - yl) * 0.7; out[2] = (r - yl) * 0.9;
  return out;
}

/**
 * Sub-pixel edge along a ray p(t) = o + t·u, t in [t0, t1]. Colour-derivative magnitude profile,
 * smoothed; picks the OUTERMOST (largest t) local peak whose strength ≥ `rel` × the profile max
 * (outer rim of a coin wins over its relief / bimetal core), refined by a parabola.
 * @returns {{t, strength}|null}
 */
export function rayEdge(img, o, u, t0, t1, step = 0.5, rel = 0.5, outermost = true) {
  const n = Math.max(5, Math.ceil((t1 - t0) / step) + 1);
  const cs = [], c = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * step;
    sampleYUV(img, o.x + u[0] * t, o.y + u[1] * t, c);
    if (Number.isNaN(c[0])) return null;
    cs.push([c[0], c[1], c[2]]);
  }
  // derivative over 2 steps (1 px) of the colour vector
  const dv = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    const a = cs[i - 1], b = cs[i + 1];
    dv[i] = hyp(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (2 * step);
  }
  const sm = new Float32Array(n);
  for (let i = 2; i < n - 2; i++) sm[i] = (dv[i - 1] + 2 * dv[i] + dv[i + 1]) / 4;
  let mx = 0;
  for (let i = 2; i < n - 2; i++) mx = Math.max(mx, sm[i]);
  if (mx < 3) return null;
  let best = -1;
  if (outermost) {
    // half-width of a peak (samples above half its height): soft shadow / penumbra edges are wider than
    // the coin's own edge, so an outer peak must also be about as sharp as the strongest one
    const hw = (i) => { const hh = sm[i] / 2; let a = i, b = i; while (a > 2 && sm[a - 1] > hh) a--; while (b < n - 3 && sm[b + 1] > hh) b++; return b - a + 1; };
    let im = 2;
    for (let i = 2; i < n - 2; i++) if (sm[i] > sm[im]) im = i;
    const wMax = hw(im) * 1.6 + 1;
    for (let i = n - 3; i >= im; i--) {
      if (sm[i] >= rel * mx && sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1] && (i === im || hw(i) <= wMax)) { best = i; break; }
    }
  } else {
    for (let i = 2; i < n - 2; i++) if (sm[i] === mx) { best = i; break; }
  }
  if (best < 0) return null;
  const a = sm[best - 1], b = sm[best], cc = sm[best + 1];
  const den = a - 2 * b + cc;
  const off = den < 0 ? clamp(0.5 * (a - cc) / den, -0.5, 0.5) : 0;
  return { t: t0 + (best + off) * step, strength: b, max: mx };
}

/* ======================================================================================= ellipse fit */
/**
 * Least-squares conic A x² + B xy + C y² + D x + E y = 1 on centred, scaled coordinates, with
 * iterative outlier rejection (geometric residual ≈ algebraic / |∇|).
 * @param {{x,y}[]} pts
 * @returns {{cx, cy, a, b, angle, rms, inliers: boolean[], nIn}|null}  a ≥ b semi-axes (px), angle of a
 */
export function fitEllipse(pts, iters = 3, kSigma = 3) {
  if (pts.length < 6) return null;
  let use = pts.map(() => true);
  let res = null;
  for (let it = 0; it <= iters; it++) {
    const sel = pts.filter((_, i) => use[i]);
    if (sel.length < 6) return res;
    let mx = 0, my = 0;
    for (const p of sel) { mx += p.x; my += p.y; }
    mx /= sel.length; my /= sel.length;
    let sc = 0;
    for (const p of sel) sc += hyp(p.x - mx, p.y - my);
    sc = sc / sel.length || 1;
    // normal equations 5x5
    const M = Array.from({ length: 5 }, () => new Float64Array(5)), v = new Float64Array(5);
    for (const p of sel) {
      const x = (p.x - mx) / sc, y = (p.y - my) / sc;
      const r = [x * x, x * y, y * y, x, y];
      for (let i = 0; i < 5; i++) { v[i] += r[i]; for (let j = 0; j < 5; j++) M[i][j] += r[i] * r[j]; }
    }
    const sol = solve(M, v);
    if (!sol) return res;
    const [A, B, C, D, E] = sol;
    const geo = conicToEllipse(A, B, C, D, E, -1);
    if (!geo) return res;
    // back to pixels
    const e = { cx: geo.cx * sc + mx, cy: geo.cy * sc + my, a: geo.a * sc, b: geo.b * sc, angle: geo.angle };
    // residuals: distance approximation
    const resid = pts.map((p) => ellipseResidual(e, p));
    const inR = resid.filter((_, i) => use[i]);
    const sig = Math.max(0.4, 1.4826 * median(inR.map(Math.abs)));
    const rms = Math.sqrt(inR.reduce((s2, r) => s2 + r * r, 0) / inR.length);
    res = { ...e, rms, sigma: sig, inliers: use.slice(), nIn: inR.length };
    if (it === iters) break;
    const nu = resid.map((r) => Math.abs(r) <= kSigma * sig);
    if (nu.every((x, i) => x === use[i])) break;
    use = nu;
  }
  return res;
}

/** Signed approximate distance from p to ellipse e (px): (|q| - 1)·r(θ) in the ellipse frame. */
export function ellipseResidual(e, p) {
  const c = Math.cos(e.angle), s = Math.sin(e.angle);
  const dx = p.x - e.cx, dy = p.y - e.cy;
  const u = (dx * c + dy * s) / e.a, v = (-dx * s + dy * c) / e.b;
  const q = hyp(u, v) || 1e-9;
  const rho = hyp(dx, dy);
  return rho - rho / q;
}

function conicToEllipse(A, B, C, D, E, F) {
  // A x² + B xy + C y² + D x + E y + F = 0
  const den = B * B - 4 * A * C;
  if (!(den < 0)) return null;
  const cx = (2 * C * D - B * E) / den, cy = (2 * A * E - B * D) / den;
  const Fc = A * cx * cx + B * cx * cy + C * cy * cy + D * cx + E * cy + F;
  const angle = 0.5 * Math.atan2(B, A - C);
  const c = Math.cos(angle), s = Math.sin(angle);
  const Ap = A * c * c + B * c * s + C * s * s, Cp = A * s * s - B * c * s + C * c * c;
  const a2 = -Fc / Ap, b2 = -Fc / Cp;
  if (!(a2 > 0 && b2 > 0)) return null;
  let a = Math.sqrt(a2), b = Math.sqrt(b2), ang = angle;
  if (b > a) { [a, b] = [b, a]; ang += Math.PI / 2; }
  return { cx, cy, a, b, angle: ang };
}

/** Gaussian elimination with partial pivoting. */
function solve(M, v) {
  const n = v.length;
  const A = M.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((r, i) => r[n] / r[i]);
}

/* ======================================================================================= homography */
/** 3x3 homography (row-major, h33 = 1) mapping src[i] -> dst[i] (4 point pairs, {x,y}). */
export function homography(src, dst) {
  const M = [], v = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], X = dst[i].x, Y = dst[i].y;
    M.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); v.push(X);
    M.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); v.push(Y);
  }
  const h = solve(M.map((r) => Float64Array.from(r)), Float64Array.from(v));
  return h ? [...h, 1] : null;
}
export function applyH(H, p) {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/* ======================================================================================= coin */
/** Plausible distance between the index (5) and pinky (17) MCP joint centres of an adult, mm (estimate:
 *  hand breadth ≈ 75–95 mm minus about one finger width). A reference whose size implies a palm outside
 *  this range is the wrong object (or the wrong coin was chosen). */
export const PALM_MM = [48, 82];

/** Colour distance between the inner disc of ellipse e and a YUV colour (skin check). */
function discColourDist(img, e, yuv) {
  const c = [0, 0, 0], acc = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < 40; i++) {
    const th = (i / 40) * 2 * Math.PI, rr = 0.25 + 0.35 * ((i * 7) % 5) / 4;
    const ux = Math.cos(th) * e.a * rr, uy = Math.sin(th) * e.b * rr;
    sampleYUV(img, e.cx + ux * Math.cos(e.angle) - uy * Math.sin(e.angle), e.cy + ux * Math.sin(e.angle) + uy * Math.cos(e.angle), c);
    if (Number.isNaN(c[0])) continue;
    acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++;
  }
  if (!n) return Infinity;
  // chroma weighted more than brightness (shading changes brightness)
  return hyp((acc[0] / n - yuv[0]) * 0.35, (acc[1] / n - yuv[1]) * 1.4, (acc[2] / n - yuv[2]) * 1.4);
}

/** Mean YUV of the finger skin around the ring position (between the measured edges). */
export function skinColour(img, a, b) {
  const c = [0, 0, 0], acc = [0, 0, 0];
  let n = 0;
  for (let f = 0.25; f <= 0.75; f += 0.05) {
    sampleYUV(img, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, c);
    if (Number.isNaN(c[0])) continue;
    acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++;
  }
  return n ? acc.map((v) => v / n) : null;
}
function expectedPxPerMm(landmarks) {
  const g = handGeometry(landmarks);
  // index MCP (5) -> pinky MCP (17) joint centres ≈ 62 mm in adults (js/measure.js WIDTH_PRIOR notes)
  return g ? g.palmPx / 62 : null;
}

/**
 * Coin detector: gradient Hough for centres, radial histogram for the radius, ray-cast sub-pixel rim
 * points at full resolution, robust ellipse fit (major axis = true diameter under tilt).
 * @param {ImageData} img
 * @param {{ref, landmarks?, maxDim?, P?, E?, mask?}} o
 */
export function detectCoin(img, o = {}) {
  const ref = o.ref || REFERENCES['try-1'];
  const D = ref.diameterMm;
  const W = img.width, H = img.height;
  const ppm = expectedPxPerMm(o.landmarks);
  // radius range (full-res px)
  let rMinF, rMaxF;
  if (ppm) { rMinF = 0.5 * D * ppm * 0.6; rMaxF = 0.5 * D * ppm * 1.7; }
  else { rMinF = Math.min(W, H) * 0.015; rMaxF = Math.min(W, H) * 0.3; }
  // working resolution: keep the coin ≥ ~14 px radius when possible
  const maxDim = o.maxDim || clamp(Math.round(Math.max(W, H) * Math.min(1, 16 / Math.max(4, rMinF))), 320, 900);
  const P = o.P || prepImage(img, maxDim);
  const s = P.s;
  const mask = o.mask || buildMask(o, P);
  const E = o.E || edgeMap(P, mask);
  const rMin = Math.max(4, Math.floor(rMinF * s)), rMax = Math.max(rMin + 3, Math.ceil(rMaxF * s));
  const { w, h } = P;
  if (E.n < 20) return { ok: false, reason: 'no-edges' };

  // 1) centre votes
  const acc = new Float32Array(w * h);
  for (let i = 0; i < E.n; i++) {
    const x = E.x[i], y = E.y[i], dx = E.dx[i], dy = E.dy[i];
    const wt = Math.min(3, E.m[i] / E.thr);
    for (let sg = -1; sg <= 1; sg += 2) {
      for (let r = rMin; r <= rMax; r++) {
        const cx = (x + sg * dx * r + 0.5) | 0, cy = (y + sg * dy * r + 0.5) | 0;
        if (cx < 0 || cy < 0 || cx >= w || cy >= h) break;
        acc[cy * w + cx] += wt;
      }
    }
  }
  const accS = blur5(acc, w, h);
  // 2) peaks
  const peaks = [];
  const win = Math.max(2, Math.round(rMin * 0.5));
  let amax = 0;
  for (let k = 0; k < accS.length; k++) amax = Math.max(amax, accS[k]);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x, v = accS[k];
    if (v < 0.15 * amax || v < 2) continue;
    if (mask && mask[k]) continue;
    if (v < accS[k - 1] || v < accS[k + 1] || v < accS[k - w] || v < accS[k + w]) continue;
    peaks.push({ x, y, v });
  }
  peaks.sort((a, b) => b.v - a.v);
  const cands = [];
  for (const p of peaks) {
    if (cands.length >= 10) break;
    if (cands.some((c) => hyp(c.x - p.x, c.y - p.y) < win)) continue;
    cands.push(p);
  }

  // 3) radius per candidate
  const scored = [];
  for (const c of cands) {
    const rr = radiusFor(E, c, rMin, Math.ceil(rMax * 1.6));
    if (!rr) continue;
    scored.push({ ...c, ...rr });
  }
  scored.sort((a, b) => b.score - a.score);
  let best = null;
  const tried = [];
  for (const c of scored.slice(0, 6)) {
    if (c.coverage < 0.3) continue;
    const ref1 = refineCoin(img, c.x / s, c.y / s, c.r / s, o.landmarks, mask, P);
    tried.push({ x: c.x / s, y: c.y / s, r: c.r / s, score: c.score, coverage: c.coverage, fit: ref1 && { ...ref1, inliers: undefined } });
    if (!ref1 || !ref1.ok) continue;
    const e = ref1.ellipse;
    // plausibility against the hand size
    let palmMm = null, sizeOk = true;
    if (ppm) {
      const pxPerMm = (2 * e.a) / D;
      palmMm = (ppm * 62) / pxPerMm;
      sizeOk = palmMm > PALM_MM[0] && palmMm < PALM_MM[1];
    }
    const skinLike = o.skin ? discColourDist(img, ref1.ellipse, o.skin) < 16 : false;
    const q = Math.min(1, ref1.inlierFrac * 1.4) * (ref1.octants / 8) * (0.5 + 0.5 * c.coverage) * (sizeOk ? 1 : 0.2) * (ref1.ringLike || skinLike ? 0.1 : 1);
    if (!best || q > best.q) best = { c, ref1, q, palmMm, sizeOk, skinLike };
  }
  if (!best) return { ok: false, reason: cands.length ? 'no-circle' : 'no-candidates', debug: { cands: scored.slice(0, 5), tried, s } };
  const e = best.ref1.ellipse;
  const tilt = Math.acos(clamp(e.b / e.a, 0, 1));
  const out = {
    ok: best.sizeOk && !best.ref1.ringLike && !best.skinLike,
    kind: 'coin',
    ref,
    reason: !best.sizeOk ? 'size-mismatch' : best.ref1.ringLike ? 'ring-like' : best.skinLike ? 'skin-like' : null,
    ellipse: { cx: e.cx, cy: e.cy, a: e.a, b: e.b, angle: e.angle },
    center: { x: e.cx, y: e.cy },
    diameterPx: 2 * e.a,
    mmPerPx: D / (2 * e.a),
    tiltDeg: (tilt * 180) / Math.PI,
    palmMm: best.palmMm,
    quality: {
      coverage: best.c.coverage,
      inlierFrac: best.ref1.inlierFrac,
      rmsPx: e.rms,
      relErr: estimateRefRelErr(e, best.ref1),
    },
    debug: { cands: scored.slice(0, 5), tried, s, points: best.ref1.points },
  };
  return out;
}

/** Relative 1σ error of the coin scale: rim-point scatter averaged over the inliers + small floor. */
function estimateRefRelErr(e, r) {
  const n = Math.max(6, r.nIn || 6);
  const se = (e.sigma || e.rms) / Math.sqrt(n / 4); // neighbouring rays are correlated: effective n/4
  return Math.sqrt((se / e.a) ** 2 + 0.004 ** 2); // 0.4 % floor (edge-definition bias, coin wear)
}

function radiusFor(E, c, rLo, rHi) {
  const bins = new Float32Array(Math.ceil(rHi * 2) + 4);
  const angBins = 72;
  const R2max = rHi * rHi;
  for (let i = 0; i < E.n; i++) {
    const dx = E.x[i] - c.x, dy = E.y[i] - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > R2max) continue;
    const d = Math.sqrt(d2);
    if (d < rLo) continue;
    const radial = Math.abs((E.dx[i] * dx + E.dy[i] * dy) / d);
    if (radial < 0.9) continue;
    bins[Math.round(d * 2)] += 1;
  }
  // smoothed perimeter-normalised support
  let bestR = 0, bestS = 0;
  const sup = new Float32Array(bins.length);
  for (let k = 2; k < bins.length - 2; k++) {
    const r = k / 2;
    if (r < rLo) continue;
    sup[k] = (bins[k - 1] + bins[k] + bins[k + 1] + 0.5 * (bins[k - 2] + bins[k + 2])) / (2 * Math.PI * r);
    if (sup[k] > bestS) { bestS = sup[k]; bestR = r; }
  }
  if (!bestR) return null;
  // prefer an enclosing concentric circle (coin rim around a bimetal core / relief ring)
  let r = bestR, S = bestS;
  for (let k = Math.ceil(bestR * 1.15 * 2); k < sup.length - 2; k++) {
    if (sup[k] >= 0.55 * bestS && sup[k] >= sup[k - 1] && sup[k] >= sup[k + 1] && k / 2 <= bestR * 1.7) { r = k / 2; S = sup[k]; }
  }
  // angular coverage at r
  const filled = new Uint8Array(angBins);
  for (let i = 0; i < E.n; i++) {
    const dx = E.x[i] - c.x, dy = E.y[i] - c.y;
    const d = hyp(dx, dy);
    if (Math.abs(d - r) > Math.max(1.5, 0.14 * r)) continue; // tolerant: a tilted coin is an ellipse
    if (Math.abs((E.dx[i] * dx + E.dy[i] * dy) / (d || 1)) < 0.75) continue;
    let a = Math.atan2(dy, dx); if (a < 0) a += 2 * Math.PI;
    filled[Math.min(angBins - 1, (a / (2 * Math.PI) * angBins) | 0)] = 1;
  }
  const coverage = filled.reduce((s2, v) => s2 + v, 0) / angBins;
  return { r, support: S, coverage, score: Math.min(1, S) * coverage };
}

/**
 * All edge peaks along a ray (colour-derivative magnitude, smoothed), sub-pixel, with strength and
 * half-width. @returns {{t, s, w}[] | null} (null: ray leaves the image)
 */
export function rayPeaks(img, o, u, t0, t1, step = 0.5, minRel = 0.2) {
  const n = Math.max(7, Math.ceil((t1 - t0) / step) + 1);
  const c = [0, 0, 0], prev = [0, 0, 0];
  const cs = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    sampleYUV(img, o.x + u[0] * (t0 + i * step), o.y + u[1] * (t0 + i * step), c);
    if (Number.isNaN(c[0])) return null;
    cs[i * 3] = c[0]; cs[i * 3 + 1] = c[1]; cs[i * 3 + 2] = c[2];
  }
  void prev;
  const dv = new Float32Array(n), sm = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    const a = (i - 1) * 3, b = (i + 1) * 3;
    dv[i] = hyp(cs[b] - cs[a], cs[b + 1] - cs[a + 1], cs[b + 2] - cs[a + 2]) / (2 * step);
  }
  let mx = 0;
  for (let i = 2; i < n - 2; i++) { sm[i] = (dv[i - 1] + 2 * dv[i] + dv[i + 1]) / 4; mx = Math.max(mx, sm[i]); }
  const out = [];
  out.noise = median(Array.from(sm.subarray(2, n - 2)));
  out.Y = (t) => { const i = clamp(Math.round((t - t0) / step), 0, n - 1); return cs[i * 3]; };
  if (mx < 2.5) return out;
  for (let i = 2; i < n - 2; i++) {
    if (sm[i] < minRel * mx || sm[i] < 2.5 || sm[i] < sm[i - 1] || sm[i] < sm[i + 1]) continue;
    const hh = sm[i] / 2; let a = i, b = i;
    while (a > 1 && sm[a - 1] > hh) a--;
    while (b < n - 2 && sm[b + 1] > hh) b++;
    const den = sm[i - 1] - 2 * sm[i] + sm[i + 1];
    const off = den < 0 ? clamp(0.5 * (sm[i - 1] - sm[i + 1]) / den, -0.5, 0.5) : 0;
    out.push({ t: t0 + (i + off) * step, s: sm[i], w: (b - a + 1) * step, rel: sm[i] / mx });
  }
  return out;
}

/**
 * A cast shadow shows up along a ray as a narrow DARK valley right outside the coin: coin -> darker
 * band -> table. Its outer edge (shadow -> table) is not the coin; drop it.
 */
function dropShadowEdges(pk, r) {
  if (pk.length < 2 || !pk.Y) return pk;
  const Y = pk.Y, keep = [];
  for (let j = 0; j < pk.length; j++) {
    const b = pk[j];
    let shadow = false;
    for (let i = j - 1; i >= 0; i--) {
      const a = pk[i], gap = b.t - a.t;
      if (gap > 0.18 * r) break;
      if (gap < Math.max(2.5, 0.05 * r)) continue; // a thin dark rim bevel is part of the coin
      let v = 0, nv = 0;
      for (let t = a.t + 0.25 * gap; t <= b.t - 0.25 * gap + 1e-6; t += 0.5) { v += Y(t); nv++; }
      v /= Math.max(1, nv);
      const yin = Y(a.t - 1.5 - a.w), yout = Y(b.t + 1.5 + b.w);
      if (v < 0.86 * Math.min(yin, yout) && Math.min(yin, yout) - v > 8) { shadow = true; break; }
    }
    if (!shadow) keep.push(b);
  }
  keep.Y = pk.Y; keep.noise = pk.noise;
  return keep;
}

/**
 * Rim refinement at full resolution.
 *  pass 1: rays from the Hough centre over [0.62, 1.38]·r; every ray lists all its edge peaks. The
 *    coin's outline is the contour that is CONCENTRIC (same normalised radius on most rays); wood grain,
 *    cloth texture or an offset shadow are not. Among the normalised-radius modes with ray coverage
 *    ≥ 55 % the OUTERMOST one wins (outer rim beats a bimetal core / relief ring), unless it is much
 *    softer than the strongest mode (penumbra of a shadow).
 *  pass 2: rays from the fitted ellipse centre, ±7 % around the ellipse, peak nearest to it (strength
 *    weighted); refit with outlier rejection.
 */
function refineCoin(img, cx, cy, r, landmarks, mask, P) {
  const N = 120;
  const inMask = (x, y) => {
    if (!mask) return false;
    const mx = Math.round(x * P.s), my = Math.round(y * P.s);
    return mx >= 0 && my >= 0 && mx < P.w && my < P.h && mask[my * P.w + mx] === 1;
  };
  // ---- pass 1
  const LO = 0.62, HI = 1.38, BIN = 0.01;
  const nb = Math.round((HI - LO) / BIN) + 1;
  const rays = [];
  for (let i = 0; i < N; i++) {
    const th = (i / N) * 2 * Math.PI, u = [Math.cos(th), Math.sin(th)];
    const pk = rayPeaks(img, { x: cx, y: cy }, u, r * LO, r * HI, 0.5, 0.18);
    if (!pk) continue;
    rays.push({ u, pk: pk.filter((p) => !inMask(cx + u[0] * p.t, cy + u[1] * p.t)), noise: pk.noise });
  }
  if (rays.length < N * 0.5) return { ok: false, why: 'off-image' };
  // noise floor: typical derivative level along the rays (texture + sensor noise); real rim edges
  // must stand well above it
  const noise = Math.max(1, median(rays.map((r2) => r2.noise)));
  for (const ry of rays) ry.pk = dropShadowEdges(ry.pk.filter((p) => p.s >= 3.5 * noise), r);
  // coverage of each normalised radius: rays with a peak within ±TOL
  const TOL = 0.09; // a coin tilted 30° deviates ±8 % from the best circle
  const cov = new Float32Array(nb), str = new Float32Array(nb), wid = new Float32Array(nb);
  for (const ry of rays) {
    const hit = new Float32Array(nb), hw = new Float32Array(nb);
    for (const p of ry.pk) {
      const x = p.t / r;
      const k0 = Math.max(0, Math.ceil((x - TOL - LO) / BIN)), k1 = Math.min(nb - 1, Math.floor((x + TOL - LO) / BIN));
      for (let k = k0; k <= k1; k++) if (p.rel > hit[k]) { hit[k] = p.rel; hw[k] = p.w; }
    }
    for (let k = 0; k < nb; k++) if (hit[k] > 0) { cov[k] += 1; str[k] += hit[k]; wid[k] += hw[k]; }
  }
  const modes = [];
  for (let k = 1; k < nb - 1; k++) {
    if (cov[k] < cov[k - 1] || cov[k] < cov[k + 1]) continue;
    const c = cov[k] / N;
    if (c < 0.5) continue;
    if (modes.length && k - modes[modes.length - 1].k < 4) { if (c > modes[modes.length - 1].cov) modes[modes.length - 1] = { k, x: LO + k * BIN, cov: c, s: str[k] / cov[k], w: wid[k] / cov[k] }; continue; }
    modes.push({ k, x: LO + k * BIN, cov: c, s: str[k] / cov[k], w: wid[k] / cov[k] });
  }
  if (!modes.length) return { ok: false, why: 'no-concentric-contour' };
  const strongest = modes.reduce((a, m) => (m.s * m.cov > a.s * a.cov ? m : a));
  let chosen = strongest;
  for (const m of modes) {
    if (m.x <= chosen.x) continue;
    if (m.cov >= 0.55 && m.s >= 0.45 * strongest.s && m.w <= 1.7 * strongest.w + 0.6) chosen = m;
  }
  const pts1 = [];
  for (const ry of rays) {
    let best = null, bd = Infinity;
    for (const p of ry.pk) {
      const d = Math.abs(p.t / r - chosen.x);
      if (d <= TOL * 1.5 && d < bd) { bd = d; best = p; }
    }
    if (best) pts1.push({ x: cx + ry.u[0] * best.t, y: cy + ry.u[1] * best.t });
  }
  if (pts1.length < N * 0.45) return { ok: false, why: 'few-rim-points' };
  let e = fitEllipse(pts1);
  if (!e) return { ok: false, why: 'fit' };
  // ---- pass 2: around the ellipse (scale k), nearest strong peak
  const pass2 = (e0, k = 1, win = 0.06) => {
    const pts = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * 2 * Math.PI, u = [Math.cos(th), Math.sin(th)];
      const c = Math.cos(th - e0.angle), s2 = Math.sin(th - e0.angle);
      const re = k / Math.sqrt((c / e0.a) ** 2 + (s2 / e0.b) ** 2);
      let pk = rayPeaks(img, { x: e0.cx, y: e0.cy }, u, re * (1 - win - 0.03), re * (1 + win + 0.03), 0.5, 0.25);
      if (!pk || !pk.length) continue;
      pk = dropShadowEdges(pk, re);
      // strongest peak in the window, then the outermost one at least half as strong (a coin's dark
      // rim bevel gives two close edges; the outer one is the coin's outline)
      const cand = pk.filter((p) => Math.abs(p.t / re - 1) <= win && p.s >= 3.5 * noise);
      if (!cand.length) continue;
      const smax = Math.max(...cand.map((p) => p.s));
      let best = null;
      for (const p of cand) if (p.s >= 0.5 * smax && (!best || p.t > best.t)) best = p;
      if (!best) continue;
      const q = { x: e0.cx + u[0] * best.t, y: e0.cy + u[1] * best.t, s: best.s, w: best.w };
      if (inMask(q.x, q.y)) continue;
      pts.push(q);
    }
    return pts;
  };
  let pts = pts1;
  const p2 = pass2(e);
  if (p2.length >= N * 0.45) {
    const e2 = fitEllipse(p2);
    if (e2) { e = e2; pts = p2; }
  }
  // ---- pass 3: is there a concentric contour OUTSIDE this one (rim around a core / relief ring)?
  for (let it = 0; it < 2; it++) {
    const sIn = median(pts.map((p) => p.s || 0)), wIn = median(pts.map((p) => p.w || 1));
    let moved = false;
    for (const k of [1.06, 1.12, 1.19, 1.27, 1.36, 1.46, 1.57, 1.68]) {
      if ((k - 1.035) * e.b < 2.5) continue; // must be clearly separate from the current contour
      const po = pass2(e, k, 0.035);
      if (po.length < N * 0.55) continue;
      const so = median(po.map((p) => p.s)), wo = median(po.map((p) => p.w));
      if (so < 0.4 * sIn || wo > 1.7 * wIn + 0.6) continue;
      const eo = fitEllipse(po);
      if (!eo || eo.nIn < N * 0.5 || eo.rms > Math.max(0.9, 0.022 * eo.a)) continue;
      if (Math.abs(eo.b / eo.a - e.b / e.a) > 0.06) continue; // must be concentric & similar shape
      e = eo; pts = po; moved = true;
      break;
    }
    if (!moved) break;
  }
  const inlierFrac = e.nIn / N;
  const inPts = pts.filter((_, i) => e.inliers[i]);
  // the rim may be invisible on a highlight side (bright coin on a bright table): accept ≥ 40 % of the
  // rays as long as the inliers surround the centre (≥ 5 of 8 octants)
  const oct = new Set(inPts.map((p) => Math.floor(((Math.atan2(p.y - e.cy, p.x - e.cx) + Math.PI) / (2 * Math.PI)) * 8) % 8)).size;
  const ok = inlierFrac >= 0.4 && oct >= 5 && e.rms <= Math.max(0.9, 0.022 * e.a) && e.b / e.a > 0.55;
  return { ok, ellipse: e, inlierFrac, nIn: e.nIn, octants: oct, modes, points: inPts, ringLike: ringLike(img, e) };
}

/**
 * A ring / washer lying on the table looks like a circle too, but its middle shows the table: inner
 * disc ≈ outside background while the band differs. Coins: the face is metal like the rim.
 */
function ringLike(img, e) {
  const c = [0, 0, 0];
  const avg = (r0, r1) => {
    const acc = [0, 0, 0]; let n = 0;
    for (let i = 0; i < 48; i++) {
      const th = (i / 48) * 2 * Math.PI;
      for (let k = 0; k < 3; k++) {
        const rr = r0 + (r1 - r0) * (k + 0.5) / 3;
        const ca = Math.cos(th), sa = Math.sin(th);
        // point on scaled ellipse
        const ux = ca * e.a * rr, uy = sa * e.b * rr;
        const x = e.cx + ux * Math.cos(e.angle) - uy * Math.sin(e.angle);
        const y = e.cy + ux * Math.sin(e.angle) + uy * Math.cos(e.angle);
        sampleYUV(img, x, y, c);
        if (Number.isNaN(c[0])) continue;
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++;
      }
    }
    return n ? acc.map((v) => v / n) : null;
  };
  const inner = avg(0, 0.45), band = avg(0.72, 0.9), out = avg(1.18, 1.4);
  if (!inner || !band || !out) return false;
  const d = (p, q) => hyp(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  void band;
  return d(inner, out) < 16; // the middle shows the table: a ring / washer, not a coin
}

/* ======================================================================================= card */
/**
 * ID-1 card detector: Hough lines from thinned, gradient-oriented edges -> supported segments ->
 * pairs of near-parallel segments -> quads whose sides are supported and whose aspect ≈ 1.586 ->
 * sub-pixel side refinement at full resolution -> line fits -> corners -> homography to the
 * 85.60 × 53.98 mm rectangle.
 */
export function detectCard(img, o = {}) {
  const ref = o.ref || REFERENCES.card;
  const ASPECT = ref.widthMm / ref.heightMm;
  const W = img.width, H = img.height;
  const ppm = expectedPxPerMm(o.landmarks);
  const P = o.P || prepImage(img, o.maxDim || 640);
  const s = P.s, { w, h } = P;
  const mask = o.mask || buildMask(o, P);
  const E = o.E || edgeMap(P, mask, { kMed: 2.0, kTop: 0.04, minThr: 3 });
  if (E.n < 30) return { ok: false, reason: 'no-edges' };
  const shortMin = ppm ? ref.heightMm * ppm * 0.55 * s : Math.min(w, h) * 0.06;
  const longMax = ppm ? ref.widthMm * ppm * 1.8 * s : Math.max(w, h) * 0.95;

  // Hough (θ in [0, π), 1°; ρ 1 px)
  const NT = 180, diag = Math.ceil(hyp(w, h)), NR = 2 * diag + 1;
  const acc = new Float32Array(NT * NR);
  const cosT = new Float32Array(NT), sinT = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { cosT[t] = Math.cos((t * Math.PI) / NT); sinT[t] = Math.sin((t * Math.PI) / NT); }
  const thIdx = new Int16Array(E.n);
  for (let i = 0; i < E.n; i++) {
    let th = Math.atan2(E.dy[i], E.dx[i]);
    if (th < 0) th += Math.PI;
    if (th >= Math.PI) th -= Math.PI;
    const ti = Math.round((th / Math.PI) * NT) % NT;
    thIdx[i] = ti;
    // contrast-weighted: a card edge is usually crisper than table texture (wood grain, cloth)
    const wt = Math.min(4, E.m[i] / E.thr);
    for (let dt = -3; dt <= 3; dt++) {
      const t = (ti + dt + NT) % NT;
      const rho = E.x[i] * cosT[t] + E.y[i] * sinT[t];
      acc[t * NR + Math.round(rho) + diag] += wt;
    }
  }
  // peaks
  const peaks = [];
  const minVotes = Math.max(12, shortMin * 0.5);
  for (let t = 0; t < NT; t++) for (let r = 1; r < NR - 1; r++) {
    const v = acc[t * NR + r];
    if (v < minVotes) continue;
    peaks.push({ t, r: r - diag, v });
  }
  peaks.sort((a, b) => b.v - a.v);
  // strongest lines, but at most 14 per 10° band: a textured table (wood grain, tiles) must not use up
  // the whole budget with parallel lines
  const lines = [], perBand = new Uint8Array(18);
  for (const p of peaks) {
    if (lines.length >= 90) break;
    const band = Math.floor(p.t / 10) % 18;
    if (perBand[band] >= 14) continue;
    if (lines.some((q) => angDiff(q.t, p.t, NT) <= 4 && Math.abs(q.r - p.r) <= 5)) continue;
    lines.push(p); perBand[band]++;
  }
  // supported segments
  const segs = [];
  for (const L of lines) {
    const seg = lineSegment(E, L, cosT[L.t], sinT[L.t], thIdx, NT, shortMin);
    if (seg) segs.push(seg);
  }
  // quads
  let best = null;
  const quadsTried = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const A = segs[i], B = segs[j];
    if (angDiff(A.t, B.t, NT) > 12) continue;
    const sep = Math.abs(sepDist(A, B));
    if (sep < shortMin || sep > longMax) continue;
    for (let k = 0; k < segs.length; k++) for (let l = k + 1; l < segs.length; l++) {
      if (k === i || k === j || l === i || l === j) continue;
      const C = segs[k], D2 = segs[l];
      if (angDiff(C.t, D2.t, NT) > 12) continue;
      const cross = angDiff(A.t, C.t, NT);
      if (cross < 62 || cross > 118) continue;
      const sep2 = Math.abs(sepDist(C, D2));
      if (sep2 < shortMin || sep2 > longMax) continue;
      const q = evalQuad(A, B, C, D2, ASPECT, ppm ? ppm * s : null, ref, P);
      if (!q) continue;
      quadsTried.push(q);
      if (!best || q.score > best.score) best = q;
    }
  }
  if (best) {
    // a card's printing (chip, number rows) can form smaller inner quads: among the good candidates
    // the one with the largest area is the card outline
    const area = (c) => Math.abs(c.reduce((a, p, i) => { const q2 = c[(i + 1) % 4]; return a + p.x * q2.y - q2.x * p.y; }, 0)) / 2;
    for (const q of quadsTried) if (q.score >= 0.75 * best.score && area(q.corners) > 1.15 * area(best.corners)) best = q;
  }
  if (!best) return { ok: false, reason: segs.length < 4 ? 'no-lines' : 'no-quad', debug: { segs: segs.map((g) => ({ t: g.t, r: g.r, len: Math.round(g.len), fill: +g.fill.toFixed(2), p0: g.p0, p1: g.p1 })), lines: lines.length, s, thr: E.thr, n: E.n, shortMin, longMax } };
  // hand inside the card? (customer put the hand ON the card) -> reject
  const corners0 = best.corners.map((p) => ({ x: p.x / s, y: p.y / s }));
  if (o.landmarks) {
    const inside = [4, 8, 12, 16, 20, 5, 9, 13, 17, 0].filter((i) => pointInPoly(o.landmarks[i], corners0)).length;
    if (inside >= 2) return { ok: false, reason: 'hand-on-card', debug: { corners: corners0 } };
  }
  // refine at full resolution
  let refined = refineQuad(img, corners0, 1 / s, 5);
  if (refined) refined = refineQuad(img, refined.corners, 1 / s, 1.5) || refined;
  const corners = refined ? refined.corners : corners0;
  // order: c0->c1 the long side
  const Ls = [0, 1, 2, 3].map((k) => hyp(corners[(k + 1) % 4].x - corners[k].x, corners[(k + 1) % 4].y - corners[k].y));
  let ord = corners;
  if (Ls[0] + Ls[2] < Ls[1] + Ls[3]) ord = [corners[1], corners[2], corners[3], corners[0]];
  const Hm = homography(ord, [{ x: 0, y: 0 }, { x: ref.widthMm, y: 0 }, { x: ref.widthMm, y: ref.heightMm }, { x: 0, y: ref.heightMm }]);
  if (!Hm) return { ok: false, reason: 'degenerate' };
  const L2 = [0, 1, 2, 3].map((k) => hyp(ord[(k + 1) % 4].x - ord[k].x, ord[(k + 1) % 4].y - ord[k].y));
  const aspect = (L2[0] + L2[2]) / (L2[1] + L2[3]);
  const persp = Math.max(Math.abs(1 - L2[0] / L2[2]), Math.abs(1 - L2[1] / L2[3]));
  const cx = ord.reduce((a, p) => a + p.x, 0) / 4, cy = ord.reduce((a, p) => a + p.y, 0) / 4;
  const longPx = 0.5 * (L2[0] + L2[2]);
  const mmPerPx = ref.widthMm / longPx;
  let palmMm = null, sizeOk = true;
  if (ppm) { palmMm = (ppm * 62) * mmPerPx; sizeOk = palmMm > PALM_MM[0] && palmMm < PALM_MM[1]; }
  const aspectOk = Math.abs(Math.log(aspect / ASPECT)) < 0.14;
  // equivalent tilt from the perspective / aspect distortion (rough, for guidance only)
  const tiltDeg = Math.max(Math.acos(clamp(Math.min(aspect / ASPECT, ASPECT / aspect), 0, 1)), Math.atan(persp * 3)) * 180 / Math.PI;
  return {
    ok: sizeOk && aspectOk,
    kind: 'card',
    ref,
    reason: !aspectOk ? 'aspect' : !sizeOk ? 'size-mismatch' : null,
    corners: ord,
    H: Hm,
    center: { x: cx, y: cy },
    mmPerPx,
    aspect,
    tiltDeg,
    palmMm,
    quality: {
      coverage: best.cover,
      inlierFrac: refined ? refined.inlierFrac : 0.5,
      rmsPx: refined ? refined.rms : 1.5,
      relErr: Math.sqrt(((refined ? refined.rms : 1.5) / Math.sqrt(12)) ** 2 / (0.5 * (L2[1] + L2[3])) ** 2 + 0.003 ** 2 + (persp * 0.05) ** 2),
    },
    debug: { segs: segs.length, quads: quadsTried.length, s },
  };
}

function dsSample(P, x, y) {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= P.w || yi >= P.h) return null;
  const k = yi * P.w + xi;
  return [P.ch[0][k], P.ch[1][k], P.ch[2][k]];
}
const angDiff = (a, b, NT) => { const d = Math.abs(a - b) % NT; return Math.min(d, NT - d); };
function sepDist(A, B) {
  // distance between two near-parallel segments: from B's midpoint to A's line
  return (B.mx - A.p0.x) * A.n[0] + (B.my - A.p0.y) * A.n[1];
}

function lineSegment(E, L, c, s, thIdx, NT, minLen) {
  const pts = [];
  const dir = [-s, c];
  for (let i = 0; i < E.n; i++) {
    if (angDiff(thIdx[i], L.t, NT) > 6) continue;
    const rho = E.x[i] * c + E.y[i] * s;
    if (Math.abs(rho - L.r) > 2.0) continue;
    pts.push({ x: E.x[i], y: E.y[i], t: E.x[i] * dir[0] + E.y[i] * dir[1] });
  }
  if (pts.length < 8) return null;
  pts.sort((a, b) => a.t - b.t);
  const gap = Math.max(4, minLen * 0.12);
  let bs = 0, be = 0, cs = 0, bi0 = 0, bi1 = 0;
  for (let i = 1; i <= pts.length; i++) {
    if (i === pts.length || pts[i].t - pts[i - 1].t > gap) {
      if (pts[i - 1].t - pts[cs].t > be - bs) { bs = pts[cs].t; be = pts[i - 1].t; bi0 = cs; bi1 = i - 1; }
      cs = i;
    }
  }
  if (be - bs < minLen * 0.6) return null;
  // refit the line to the supporting points of the run (Hough bins are 1° / 1 px coarse)
  const run = pts.slice(bi0, bi1 + 1);
  const fit = fitLine(run);
  if (!fit) return null;
  let n = fit.n, r = fit.r;
  if (n[0] * c + n[1] * s < 0) { n = [-n[0], -n[1]]; r = -r; }
  const d2 = [-n[1], n[0]];
  let t0 = Infinity, t1 = -Infinity;
  for (const q of run) { const t = q.x * d2[0] + q.y * d2[1]; t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
  const len = t1 - t0;
  const base = { x: r * n[0], y: r * n[1] };
  const p0 = { x: base.x + d2[0] * t0, y: base.y + d2[1] * t0 }, p1 = { x: base.x + d2[0] * t1, y: base.y + d2[1] * t1 };
  return { t: L.t, r, n, dir: d2, p0, p1, t0, t1, len, cnt: run.length, mx: 0.5 * (p0.x + p1.x), my: 0.5 * (p0.y + p1.y), fill: run.length / Math.max(1, len) };
}

function intersect(A, B) {
  // lines n·p = r
  const det = A.n[0] * B.n[1] - A.n[1] * B.n[0];
  if (Math.abs(det) < 1e-6) return null;
  return { x: (A.r * B.n[1] - B.r * A.n[1]) / det, y: (A.n[0] * B.r - B.n[0] * A.r) / det };
}

function evalQuad(A, B, C, D, ASPECT, ppmDs, ref, P) {
  // corners in order: A∩C, C∩B, B∩D, D∩A
  const p = [intersect(A, C), intersect(C, B), intersect(B, D), intersect(D, A)];
  if (p.some((q) => !q)) return null;
  // convexity
  let sgn = 0;
  for (let k = 0; k < 4; k++) {
    const a = p[k], b = p[(k + 1) % 4], c = p[(k + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-6) return null;
    const sg = Math.sign(z);
    if (sgn && sg !== sgn) return null;
    sgn = sg;
  }
  // sides: A between p3(D∩A) and p0, C between p0 and p1, B between p1 and p2, D between p2 and p3
  const sides = [[A, p[3], p[0]], [C, p[0], p[1]], [B, p[1], p[2]], [D, p[2], p[3]]];
  let cover = 0;
  const L = [];
  for (const [S, a, b] of sides) {
    const ta = a.x * S.dir[0] + a.y * S.dir[1], tb = b.x * S.dir[0] + b.y * S.dir[1];
    const lo = Math.min(ta, tb), hi = Math.max(ta, tb);
    const len = hi - lo;
    if (len < 4) return null;
    const ov = Math.max(0, Math.min(hi, S.t1) - Math.max(lo, S.t0));
    // the segment must not extend far beyond the side (a longer straight edge is not a card side)
    const over = Math.max(0, S.t1 - S.t0 - ov);
    if (over > 0.25 * len) return null;
    cover += Math.min(1, ov / len) * Math.min(1, S.fill * 1.2);
    L.push(len);
  }
  cover /= 4;
  if (cover < 0.45) return null;
  const longS = 0.5 * (L[0] + L[2]), shortS = 0.5 * (L[1] + L[3]);
  const aspect = Math.max(longS, shortS) / Math.min(longS, shortS);
  const ea = Math.log(aspect / ASPECT);
  if (Math.abs(ea) > 0.22) return null;
  let sizeTerm = 1;
  if (ppmDs) {
    const ppmCard = Math.max(longS, shortS) / ref.widthMm;
    const el = Math.log(ppmCard / ppmDs);
    if (Math.abs(el) > 0.3) return null; // implied palm width far outside PALM_MM
    sizeTerm = Math.exp(-((el / 0.3) ** 2));
  }
  // the card is an object: along each side, inside and outside colours must differ (a quad made of
  // wood-grain or tile lines has the same table on both sides)
  if (P) {
    const cxq = (p[0].x + p[1].x + p[2].x + p[3].x) / 4, cyq = (p[0].y + p[1].y + p[2].y + p[3].y) / 4;
    let steps = 0;
    for (let k = 0; k < 4; k++) {
      const a = p[k], b = p[(k + 1) % 4];
      let din = [0, 0, 0], dout = [0, 0, 0], n = 0;
      for (let f = 0.2; f <= 0.8001; f += 0.1) {
        const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
        const vx = cxq - x, vy = cyq - y, vl = Math.hypot(vx, vy) || 1;
        const off = 3;
        const pi = dsSample(P, x + (vx / vl) * off, y + (vy / vl) * off), po = dsSample(P, x - (vx / vl) * off, y - (vy / vl) * off);
        if (!pi || !po) continue;
        for (let c = 0; c < 3; c++) { din[c] += pi[c]; dout[c] += po[c]; }
        n++;
      }
      if (!n) continue;
      if (Math.hypot(din[0] - dout[0], din[1] - dout[1], din[2] - dout[2]) / n > 9) steps++;
    }
    if (steps < 3) return null;
  }
  const score = cover * Math.exp(-((ea / 0.08) ** 2)) * (0.5 + 0.5 * sizeTerm);
  return { corners: p, score, cover, aspect };
}

/** Refine each side at full resolution with perpendicular edge profiles + robust line fit. */
function refineQuad(img, c, dsPx, halfK = 2.5) {
  const lines = [];
  let inl = 0, tot = 0, rs = [];
  for (let k = 0; k < 4; k++) {
    const a = c[k], b = c[(k + 1) % 4];
    const len = hyp(b.x - a.x, b.y - a.y);
    const u = [(b.x - a.x) / len, (b.y - a.y) / len];
    const nrm = [-u[1], u[0]];
    const pts = [];
    const M = 28;
    for (let i = 0; i < M; i++) {
      const f = 0.12 + (0.76 * i) / (M - 1);
      const o = { x: a.x + u[0] * len * f, y: a.y + u[1] * len * f };
      const half = Math.max(3, halfK * dsPx);
      const ed = rayEdge(img, { x: o.x - nrm[0] * half, y: o.y - nrm[1] * half }, nrm, 0, 2 * half, 0.5, 0.5, false);
      tot++;
      if (!ed) continue;
      pts.push({ x: o.x - nrm[0] * half + nrm[0] * ed.t, y: o.y - nrm[1] * half + nrm[1] * ed.t });
    }
    if (pts.length < 6) return null;
    const fit = fitLine(pts);
    if (!fit) return null;
    inl += fit.nIn; rs.push(fit.rms);
    lines.push(fit);
  }
  const corners = [];
  for (let k = 0; k < 4; k++) {
    const A = lines[(k + 3) % 4], B = lines[k];
    const p = intersect({ n: A.n, r: A.r }, { n: B.n, r: B.r });
    if (!p) return null;
    corners.push(p);
  }
  return { corners, inlierFrac: inl / tot, rms: Math.sqrt(rs.reduce((x, r) => x + r * r, 0) / rs.length) };
}

function fitLine(pts) {
  let use = pts.map(() => true), res = null;
  for (let it = 0; it < 3; it++) {
    const sel = pts.filter((_, i) => use[i]);
    if (sel.length < 4) return res;
    let mx = 0, my = 0;
    for (const p of sel) { mx += p.x; my += p.y; }
    mx /= sel.length; my /= sel.length;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of sel) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const n = [-Math.sin(th), Math.cos(th)];
    const r = n[0] * mx + n[1] * my;
    const d = pts.map((p) => n[0] * p.x + n[1] * p.y - r);
    const dIn = d.filter((_, i) => use[i]);
    const sig = Math.max(0.3, 1.4826 * median(dIn.map(Math.abs)));
    res = { n, r, rms: Math.sqrt(dIn.reduce((s2, v) => s2 + v * v, 0) / dIn.length), nIn: dIn.length };
    use = d.map((v) => Math.abs(v) <= 2.5 * sig);
  }
  return res;
}

/* ======================================================================================= dispatch */
/**
 * @param {ImageData} img full-resolution frame (same pixel space as the pose)
 * @param {{ref?, refId?, landmarks?, maxDim?}} o
 * @returns RefResult: { ok, kind, ref, reason, center, mmPerPx, tiltDeg, quality:{coverage, inlierFrac, rmsPx, relErr},
 *          ellipse? (coin), corners? + H? (card), palmMm }
 */
export function detectReference(img, o = {}) {
  const ref = o.ref || REFERENCES[o.refId || o.type] || (o.type === 'card' ? REFERENCES.card : REFERENCES['try-1']);
  try {
    return ref.kind === 'card' ? detectCard(img, { ...o, ref }) : detectCoin(img, { ...o, ref });
  } catch (e) {
    return { ok: false, reason: 'error', error: String(e && e.message || e) };
  }
}

/* ======================================================================================= scale -> finger mm */
/**
 * Finger width in mm between image points a and b (the two finger edges), using the reference:
 *  - card: both points mapped onto the card plane by the homography (handles perspective);
 *  - coin: uniform scale mmPerPx (weak perspective, ellipse major axis).
 * Height correction: the finger's widest points are ≈ FINGER_EDGE_HEIGHT·width above the table, the
 * reference face only its thickness; nearer objects look bigger by (Z - h_ref)/(Z - h_finger). Z (camera
 * to table) is estimated from the reference's pixel size and ASSUMED_FOV_DEG (only a ~2–4 % correction,
 * so a ±20 % error in Z changes the result by < 1 %).
 */
export function fingerWidthMm(ref, a, b, { imageW, imageH, fovDeg = ASSUMED_FOV_DEG } = {}) {
  let mmRaw;
  if (ref.kind === 'card' && ref.H) {
    const A = applyH(ref.H, a), B = applyH(ref.H, b);
    mmRaw = hyp(A.x - B.x, A.y - B.y);
  } else {
    mmRaw = hyp(a.x - b.x, a.y - b.y) * ref.mmPerPx;
  }
  const fPx = (0.5 * Math.max(imageW || 1000, imageH || 0)) / Math.tan(((fovDeg / 2) * Math.PI) / 180);
  const zRef = fPx * ref.mmPerPx; // distance to the reference face, mm
  const hRef = ref.ref?.thicknessMm || 0;
  const zTable = zRef + hRef;
  const hF = FINGER_EDGE_HEIGHT * mmRaw;
  const corr = clamp((zTable - hF) / (zTable - hRef), 0.85, 1);
  return { mm: mmRaw * corr, mmRaw, heightCorr: corr, zMm: zTable };
}

/* ======================================================================================= width -> size */
/** Turkish / EU / US equivalents of an inner circumference. */
export function sizeEquivalents(circumferenceMm) {
  const C = circumferenceMm;
  return {
    tr: Math.round(C - 40), // Turkish: circumference = 40 + size
    trExact: C - 40,
    eu: Math.round(C), // EU / ISO 8653: size = inner circumference in mm
    // US/Canada: diameter = 11.63 + 0.8128·size  (=> circumference ≈ 36.54 + 2.5535·size), half sizes
    us: Math.round(((C - 36.537) / 2.5535) * 2) / 2,
    diameterMm: C / Math.PI,
  };
}

/**
 * @param {{widthMm:number, knuckleMm?:number|null, finger?:string, sigmaRel?:number}} p
 *   widthMm   finger breadth at the ring seat (mm, from above)
 *   knuckleMm breadth at the PIP knuckle (optional)
 *   sigmaRel  relative 1σ MEASUREMENT error of widthMm (scale + edges + spread)
 * @returns {{circumferenceMm, seatCircMm, knuckleCircMm, sigmaMm, sizeTR, sizeExact, range:[lo,hi], diameterMm, eu, us, clamped}}
 */
export function estimateRingSize({ widthMm, knuckleMm = null, finger = 'ring', sigmaRel = 0.02 }) {
  void finger; // same ratio for all fingers (Greiner: thumb/index/middle agree within ±3 %)
  const seat = K_SEAT * widthMm;
  let C = seat, kC = null;
  if (knuckleMm && Number.isFinite(knuckleMm)) {
    kC = K_KNUCKLE * knuckleMm * KNUCKLE_SQUEEZE;
    if (kC > seat) C = seat + Math.min(KNUCKLE_MAX_ADD_MM, KNUCKLE_BLEND * (kC - seat));
  }
  const sigmaMm = C * Math.sqrt(K_SIGMA_REL ** 2 + sigmaRel ** 2);
  const eq = sizeEquivalents(C);
  const lo = Math.round(C - sigmaMm - 40), hi = Math.round(C + sigmaMm - 40);
  const clampS = (v) => clamp(v, 5, 30);
  return {
    circumferenceMm: C,
    seatCircMm: seat,
    knuckleCircMm: kC,
    sigmaMm,
    sigmaMeasMm: C * sigmaRel,
    sizeTR: clampS(eq.tr),
    sizeExact: eq.trExact,
    range: [clampS(Math.min(lo, eq.tr)), clampS(Math.max(hi, eq.tr))],
    diameterMm: eq.diameterMm,
    eu: eq.eu,
    us: eq.us,
    clamped: eq.tr < 5 || eq.tr > 30,
  };
}

/** Median + robust spread of per-frame samples [{circumferenceMm, ...}]. */
export function aggregateSamples(samples, key = 'circumferenceMm') {
  const v = samples.map((s) => s[key]).filter(Number.isFinite);
  const m = median(v);
  return { value: m, spread: 1.4826 * mad(v, m), n: v.length };
}

/** Confidence label from the MEASUREMENT part of the error (the anthropometric part is always there). */
export function confidenceFor({ sigmaRel, pxPerMm, tiltDeg, n = 1, refQuality = 1 }) {
  let score = 1;
  if (sigmaRel > 0.02) score -= Math.min(0.5, (sigmaRel - 0.02) * 15);
  if (pxPerMm < 4) score -= Math.min(0.5, (4 - pxPerMm) * 0.18);
  if (tiltDeg > 12) score -= Math.min(0.4, (tiltDeg - 12) * 0.02);
  if (n < 5) score -= 0.08;
  score -= (1 - clamp(refQuality, 0, 1)) * 0.4;
  score = clamp(score, 0, 1);
  return { score, level: score >= 0.72 ? 'high' : score >= 0.45 ? 'medium' : 'low' };
}

/* ======================================================================================= finger profile */
/**
 * Finger widths (source px) along the proximal phalanx (several stations around the ring seat) and at
 * the PIP knuckle, using the tracker's measureWidth (rectified strip, sub-pixel edges, median of scan
 * lines). Each station also returns its two edge points (for the scale / homography).
 * @param source  canvas / video / image (same pixel space as pose.landmarks)
 * @param {object} o { finger, measureWidth, workCanvas, stations=[0.5,0.6,0.7], fine=true }
 */
export function measureFingerProfile(source, W, H, pose, o) {
  const f = FINGERS[o.finger] || FINGERS.ring;
  const L = pose.landmarks;
  if (!L || !o.measureWidth || !o.workCanvas) return null;
  const A = L[f.mcp], B = L[f.pip];
  const d = [B.x - A.x, B.y - A.y];
  const L2D = hyp(d[0], d[1]);
  const prior = pose.debug?.priorPx || pose.widthPx;
  if (!(L2D > 0.25 * prior) || !(prior > 4)) return null;
  const u = [d[0] / L2D, d[1] / L2D];
  const target = o.fine === false ? 40 : 64, rows = o.fine === false ? 7 : 13;
  const station = (t, pr = prior) => {
    const C = { x: A.x + d[0] * t, y: A.y + d[1] * t };
    const m = o.measureWidth(o.workCanvas, source, W, H, C, u, pr, L2D, target, rows, false);
    if (!m || !m.ok) return null;
    const ratio = m.widthPx / prior;
    if (ratio < 0.65 || ratio > 1.5) return null;
    const p = [-m.dir[1], m.dir[0]];
    const hw = m.widthPx / 2;
    return {
      t, widthPx: m.widthPx,
      a: { x: m.midPoint.x - p[0] * hw, y: m.midPoint.y - p[1] * hw },
      b: { x: m.midPoint.x + p[0] * hw, y: m.midPoint.y + p[1] * hw },
      valid: m.debug ? m.debug.valid / Math.max(1, m.debug.total) : 1,
      spread: m.debug ? m.debug.spread : 0,
    };
  };
  const seat = (o.stations || [0.5, 0.6, 0.7]).map((t) => station(t)).filter(Boolean);
  // knuckle: just proximal of the PIP joint centre (the joint bulge), prior ~8 % wider
  const knuckle = station(0.93, prior * 1.08);
  return { seat, knuckle, u, L2D };
}

/* ======================================================================================= frame analysis */
/**
 * One frame / photo: reference + finger -> sample.
 * @returns {{ok, ref, checks:{ref, flat, edges, level}, sample?, reason?, overlay}}
 */
export function analyzeFrame({ imageData, source, pose, ref, finger = 'ring', measureWidth, workCanvas, fine = true, refResult = null, otherHands = null }) {
  const W = imageData.width, H = imageData.height;
  const checks = { hand: !!pose, ref: false, flat: false, edges: false, level: false };
  const out = { ok: false, checks, ref: null, overlay: {} };
  if (!pose) { out.reason = 'no-hand'; return out; }
  // finger first: its skin colour helps reject fingertips / knuckles that look like coins
  const n = pose.normal || [0, 0, -1], ax = pose.axis || [0, -1, 0];
  const nz = Math.abs(n[2]), az = Math.abs(ax[2]);
  checks.flat = nz > 0.8 && az < 0.45;
  const prof = measureFingerProfile(source, W, H, pose, { finger, measureWidth, workCanvas, fine });
  let seatPx = null, seatPts = null;
  if (prof && prof.seat.length) {
    const ws = prof.seat.map((s) => s.widthPx);
    seatPx = median(ws);
    const mid = prof.seat.reduce((a, s) => (Math.abs(s.widthPx - seatPx) < Math.abs(a.widthPx - seatPx) ? s : a));
    seatPts = { a: mid.a, b: mid.b, widthPx: seatPx, spreadRel: ws.length > 1 ? (Math.max(...ws) - Math.min(...ws)) / seatPx / 2 : 0.02 };
  } else if (pose.widthSource === 'edges' && pose.center && pose.axis) {
    // fall back to the tracker's own measurement (raw when available)
    const w = pose.debug?.measuredPx || pose.widthPx;
    const a2 = [pose.axis[0], pose.axis[1]], al = hyp(a2[0], a2[1]) || 1;
    const p = [-a2[1] / al, a2[0] / al];
    seatPx = w;
    seatPts = { a: { x: pose.center.x - p[0] * w / 2, y: pose.center.y - p[1] * w / 2 }, b: { x: pose.center.x + p[0] * w / 2, y: pose.center.y + p[1] * w / 2 }, widthPx: w, spreadRel: 0.03 };
  }
  const skin = seatPts ? skinColour(imageData, seatPts.a, seatPts.b) : null;
  const r = refResult || detectReference(imageData, { ref, landmarks: pose.landmarks, otherHands, skin });
  out.ref = r;
  checks.ref = !!r.ok;
  if (r.ok) out.overlay.ref = r;
  checks.level = r.ok ? r.tiltDeg <= 22 : false;
  checks.edges = !!seatPts && (pose.widthSource === 'edges' || (prof && prof.seat.length >= 2));
  out.overlay.finger = seatPts;
  if (prof?.knuckle) out.overlay.knuckle = prof.knuckle;
  if (!r.ok) { out.reason = r.reason === 'size-mismatch' ? 'ref-size' : r.reason === 'hand-on-card' ? 'hand-on-card' : r.reason === 'aspect' ? 'ref-tilt' : 'no-ref'; return out; }
  if (!checks.edges) { out.reason = 'no-edges'; return out; }
  const fw = fingerWidthMm(r, seatPts.a, seatPts.b, { imageW: W, imageH: H });
  let knMm = null;
  if (prof?.knuckle) knMm = fingerWidthMm(r, prof.knuckle.a, prof.knuckle.b, { imageW: W, imageH: H }).mm;
  const pxPerMm = 1 / r.mmPerPx;
  const edgeRel = Math.sqrt((0.6 / seatPx) ** 2 + seatPts.spreadRel ** 2); // ~0.6 px edge noise per side pair
  const sigmaRel = Math.sqrt(edgeRel ** 2 + r.quality.relErr ** 2 + 0.01 ** 2); // 1 %: height-correction / FOV assumption
  const est = estimateRingSize({ widthMm: fw.mm, knuckleMm: knMm, finger, sigmaRel });
  out.ok = true;
  out.sample = {
    circumferenceMm: est.circumferenceMm, widthMm: fw.mm, widthPx: seatPx, knuckleMm: knMm, mmPerPx: r.mmPerPx, pxPerMm,
    sigmaRel, tiltDeg: r.tiltDeg, heightCorr: fw.heightCorr, refCenter: r.center, refSizePx: 1 / r.mmPerPx, fingerCenter: { x: (seatPts.a.x + seatPts.b.x) / 2, y: (seatPts.a.y + seatPts.b.y) / 2 },
    refQuality: clamp(r.quality.coverage * 1.1, 0, 1) * clamp(r.quality.inlierFrac * 1.15, 0, 1),
  };
  out.estimate = est;
  return out;
}

/** Final result from one or more samples. */
export function summarize(samples, finger = 'ring') {
  if (!samples.length) return null;
  const agg = aggregateSamples(samples);
  const w = aggregateSamples(samples, 'widthMm');
  const kn = aggregateSamples(samples.filter((s) => s.knuckleMm), 'knuckleMm');
  const meas = median(samples.map((s) => s.sigmaRel));
  // frame-to-frame spread is a direct look at the measurement noise; the median shrinks it with √n,
  // but neighbouring frames are correlated (same pose, same lighting): use n/3 effective samples.
  const spreadRel = samples.length > 2 ? agg.spread / agg.value / Math.sqrt(Math.max(1, samples.length / 3)) : 0;
  const sigmaRel = Math.sqrt(meas ** 2 / Math.max(1, samples.length / 3) + spreadRel ** 2 + 0.01 ** 2);
  const est = estimateRingSize({ widthMm: w.value, knuckleMm: kn.n ? kn.value : null, finger, sigmaRel });
  // keep the per-sample circumference median (includes per-frame knuckle logic) as the central value
  const C = agg.value;
  const sigmaMm = C * Math.sqrt(K_SIGMA_REL ** 2 + sigmaRel ** 2);
  const eq = sizeEquivalents(C);
  const clampS = (v) => clamp(v, 5, 30);
  const pxPerMm = median(samples.map((s) => s.pxPerMm));
  const tiltDeg = median(samples.map((s) => s.tiltDeg));
  const refQuality = median(samples.map((s) => s.refQuality));
  const rawSpreadRel = samples.length > 2 ? agg.spread / agg.value : 0;
  const conf = confidenceFor({ sigmaRel: Math.max(sigmaRel, rawSpreadRel * 0.6), pxPerMm, tiltDeg, n: samples.length, refQuality });
  return {
    ...est,
    circumferenceMm: C,
    sigmaMm,
    sigmaMeasMm: C * sigmaRel,
    sizeTR: clampS(eq.tr),
    sizeExact: eq.trExact,
    range: [clampS(Math.min(Math.round(C - sigmaMm - 40), eq.tr)), clampS(Math.max(Math.round(C + sigmaMm - 40), eq.tr))],
    diameterMm: eq.diameterMm, eu: eq.eu, us: eq.us,
    widthMm: w.value, knuckleMm: kn.n ? kn.value : null,
    n: samples.length, spreadMm: agg.spread, pxPerMm, tiltDeg, confidence: conf.level, confidenceScore: conf.score,
    finger,
  };
}

/* ======================================================================================= stateful sizer */
/**
 * Live / photo sizing session.
 *   const s = createSizer({ refId:'try-1', finger:'ring', measureWidth, createWorkCanvas })
 *   s.feed({ imageData, source, pose, t }) -> { status, analysis, progress, done, result }
 *   s.photo({ imageData, source, pose })   -> same, one shot (fine sampling)
 * Live: a frame becomes a sample only when the reference is found, the finger edges are measured, the
 * hand is flat, the camera roughly level, and both the reference and the finger moved < 4 % of the
 * reference size since the previous good frame (steady). Done after `targetSamples` samples.
 */
export function createSizer(o = {}) {
  const ref = REFERENCES[o.refId] || REFERENCES['try-1'];
  const finger = o.finger || 'ring';
  const target = o.targetSamples || 15;
  const wc = o.workCanvas || (o.createWorkCanvas ? o.createWorkCanvas() : null);
  let samples = [], last = null, result = null, frames = 0, startedAt = null;

  function status(an, steady) {
    const c = an.checks;
    return { hand: c.hand, ref: c.ref, flat: c.flat && c.level, edges: c.edges, steady, reason: an.reason || null, tiltDeg: an.ref?.tiltDeg ?? null };
  }

  return {
    ref, finger, target,
    get samples() { return samples.slice(); },
    get result() { return result; },
    reset() { samples = []; last = null; result = null; frames = 0; startedAt = null; },
    feed({ imageData, source, pose, t = 0 }) {
      frames++;
      if (startedAt == null) startedAt = t;
      const an = analyzeFrame({ imageData, source, pose, ref, finger, measureWidth: o.measureWidth, workCanvas: wc, fine: false });
      let steady = false;
      if (an.ok) {
        const sm = an.sample;
        if (last) {
          const tol = 0.04 * sm.refSizePx * (ref.kind === 'card' ? ref.widthMm : ref.diameterMm) ;
          const dr = hyp(sm.refCenter.x - last.refCenter.x, sm.refCenter.y - last.refCenter.y);
          const df = hyp(sm.fingerCenter.x - last.fingerCenter.x, sm.fingerCenter.y - last.fingerCenter.y);
          steady = dr < tol && df < tol;
        }
        last = sm;
        const good = steady && an.checks.flat && an.checks.level;
        if (good) samples.push(sm);
      } else if (an.checks.ref === false) {
        last = null;
      }
      const done = samples.length >= target;
      if (done && !result) result = summarize(samples, finger);
      return { status: status(an, steady), analysis: an, progress: Math.min(1, samples.length / target), done, result, frames };
    },
    photo({ imageData, source, pose, otherHands = null }) {
      const an = analyzeFrame({ imageData, source, pose, ref, finger, measureWidth: o.measureWidth, workCanvas: wc, fine: true, otherHands });
      samples = an.ok ? [an.sample] : [];
      result = an.ok ? summarize(samples, finger) : null;
      return { status: status(an, true), analysis: an, progress: an.ok ? 1 : 0, done: an.ok, result };
    },
  };
}
