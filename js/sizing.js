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

import { FINGERS } from './measure.js?v=202612110035';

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
/** Live / photo gates (see createSizer). A result with a wider range beats no result: only clearly
 *  unusable input is refused. */
export const MAX_TILT_DEG = 35;      // camera axis vs table normal, from the reference geometry
export const FLAT_MIN_NZ = 0.55;     // |normal.z| of the hand (MediaPipe, noisy): < 0.55 = hand on its side (> 57°)
export const FLAT_MAX_AZ = 0.7;      // |axis.z| of the finger: > 0.7 = finger points at the camera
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
/** Card only: the card's aspect check already rejects other objects, so the palm check only has to catch
 *  gross scale errors. The 2D landmark palm span shrinks when the hand is rotated or cupped, so a palm
 *  outside PALM_MM but inside this band is accepted with lower confidence instead of refused. */
export const PALM_MM_CARD = [38, 95];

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
  // plausible card size on the downscaled grid (short side min, long side max)
  const shortMin = ppm ? ref.heightMm * ppm * 0.55 * s : Math.min(w, h) * 0.07;
  const longMax = ppm ? ref.widthMm * ppm * 1.8 * s : Math.max(w, h) * 0.95;
  // focal length (full-res px) for the plane geometry: assumed FOV unless the caller knows better
  const fFull = o.focalPx || (0.5 * Math.max(W, H)) / Math.tan(((ASSUMED_FOV_DEG / 2) * Math.PI) / 180);
  const geo = { cx: W / 2, cy: H / 2, f: fFull };

  // 1) straight segments: region growing over thinned edges with a consistent orientation (LSD-like).
  //    Wood grain / finger contours are curved or short and drop out; card sides, the magstripe and other
  //    straight edges survive.
  const segs0 = mergeCollinear(edgeSegments(E, Math.max(6, shortMin * 0.3)));
  // an object outline separates two different colours; wood grain, cloth weave or printed lines have the
  // same colour on both sides -> drop weak-step segments before the combinatorial search
  for (const g of segs0) g.step = segStep(P, g);
  const segs = segs0.filter((g) => g.step >= 7);
  if (o.debugOut) { o.debugOut.s = s; o.debugOut.segs = segs.map((g) => ({ p0: g.p0, p1: g.p1, rms: +g.rms.toFixed(2), mag: +g.mag.toFixed(1) })); }
  if (segs.length < 4) return { ok: false, reason: 'no-lines', debug: { segs: segs.length, n: E.n, thr: E.thr } };
  const support = supportMap(E);
  // 2) quads from two near-parallel pairs that cross at 55–125°, scored by direct edge support along all
  //    four sides (rounded corners excluded), aspect ratio IN THE PLANE (perspective removed), an
  //    object-vs-table colour step and size plausibility against the hand.
  const pairs = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const A = segs[i], B = segs[j];
    if (axDiff(A.th, B.th) > 0.26) continue; // 15°
    const sep = Math.abs(sepDist(A, B));
    if (sep < shortMin || sep > longMax) continue;
    // projections must overlap (opposite sides of one object)
    const ta0 = A.t0, ta1 = A.t1;
    const tb0 = B.p0.x * A.dir[0] + B.p0.y * A.dir[1], tb1 = B.p1.x * A.dir[0] + B.p1.y * A.dir[1];
    const ov = Math.min(ta1, Math.max(tb0, tb1)) - Math.max(ta0, Math.min(tb0, tb1));
    if (ov < 0.25 * Math.min(A.len, B.len)) continue;
    pairs.push([i, j, sep, Math.min(A.step, B.step) * Math.sqrt(Math.min(A.len, B.len))]);
  }
  // strongest pairs first (crisp object outlines before table texture); bounded work on busy scenes
  pairs.sort((p, q) => q[3] - p[3]);
  if (pairs.length > 260) pairs.length = 260;
  let best = null;
  const cands = [];
  let evals = 0;
  const t0 = Date.now();
  outer:
  for (let a = 0; a < pairs.length; a++) {
    const [i, j] = pairs[a];
    for (let b = a + 1; b < pairs.length; b++) {
      const [k, l] = pairs[b];
      if (k === i || k === j || l === i || l === j) continue;
      const cross = axDiff(segs[i].th, segs[k].th);
      if (cross < 0.96 || cross > 2.18) continue; // 55°..125°
      if (++evals > 80000 || Date.now() - t0 > 350) break outer;
      const q = scoreQuad(segs[i], segs[j], segs[k], segs[l], { ASPECT, ref, P, support, s, geo, ppmDs: ppm ? ppm * s : null, shortMin, longMax });
      if (!q) continue;
      cands.push(q);
      if (!best || q.score > best.score) best = q;
    }
  }
  if (o.debugOut) o.debugOut.cands = cands.slice().sort((a, b) => b.score - a.score).slice(0, 12).map((q) => ({ c: q.corners, score: +q.score.toFixed(3), cover: +q.cover.toFixed(2), aspect: +q.aspect.toFixed(3) }));
  if (!best) return { ok: false, reason: 'no-quad', debug: { segs: segs.length, pairs: pairs.length, evals } };
  // prefer the OUTERMOST consistent quad: the printing / magstripe / chip can form smaller inner quads
  // (they never have the card's plane aspect AND full support, but be safe): a larger candidate that
  // contains the best one and scores nearly as well is the card outline
  for (const q of cands) {
    if (q === best || q.score < 0.6 * best.score || q.cover < 0.9 * best.cover || q.area < 1.03 * best.area) continue;
    if (pointInPoly(best.center, q.corners) && best.corners.every((p) => pointInPoly(p, expandQuad(q.corners, 2)))) best = q;
  }
  const corners0 = best.corners.map((p) => ({ x: p.x / s, y: p.y / s }));
  // hand inside the card? (customer put the hand ON the card / fingertips over it) -> reject
  if (o.landmarks) {
    const inside = [4, 8, 12, 16, 20, 5, 9, 13, 17, 0, 6, 10, 14, 18].filter((i) => pointInPoly(o.landmarks[i], corners0)).length;
    if (inside >= 2) return { ok: false, reason: 'hand-on-card', corners: corners0, debug: { corners: corners0 } };
  }
  // 3) sub-pixel refinement of each side at full resolution
  // side samples on (or right next to) the hand are skipped: a thumb near a card corner otherwise tilts that side
  const skip = mask ? (p) => {
    const x = Math.round(p.x * s), y = Math.round(p.y * s);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx]) return true;
    }
    return false;
  } : null;
  let refined = o.refineAspect ? refineQuadAspect(img, corners0, 1 / s, geo, ASPECT) || refineQuad(img, corners0, 1 / s, 3, false, skip) : refineQuad(img, corners0, 1 / s, 3, false, skip);
  if (refined) refined = refineQuad(img, refined.corners, 1 / s, 1.2, true, skip) || refined;
  let corners = refined && quadOk(refined.corners, corners0, 3 / s) ? refined.corners : corners0;
  {
    // a side on an inner edge (magstripe, printed / worn border) with the real outline just outside it
    const shortPx = Math.min(hyp(corners[1].x - corners[0].x, corners[1].y - corners[0].y), hyp(corners[2].x - corners[1].x, corners[2].y - corners[1].y));
    const pr0 = planeAspectRobust(corners, geo, ASPECT);
    const ex = o.expandOuter && pr0 && Math.abs(Math.log(pr0.aspect / ASPECT)) > 0.035 ? expandToOuterEdges(img, corners, Math.max(6, shortPx * (10 / ref.heightMm)), geo, ASPECT) : null;
    if (ex) { const r2 = refineQuad(img, ex, 1 / s, 0.8); corners = r2 && quadOk(r2.corners, ex, 2) ? r2.corners : ex; if (r2) refined = r2; }
  }
  const pg = planeGeometry(corners, geo);
  // order: c0->c1 is the long side IN THE PLANE
  let ord = corners;
  if (pg && pg.aspect < 1) ord = [corners[1], corners[2], corners[3], corners[0]];
  const Hexact = homography(ord, [{ x: 0, y: 0 }, { x: ref.widthMm, y: 0 }, { x: ref.widthMm, y: ref.heightMm }, { x: 0, y: ref.heightMm }]);
  if (!Hexact) return { ok: false, reason: 'degenerate' };
  // rigid planar pose (6 dof) instead of the exact homography: extrapolates far less corner noise to the finger
  const pose = planarPose(ord, ref.widthMm, ref.heightMm, geo);
  const sidePx = Math.min(...[0, 1, 2, 3].map((q) => hyp(ord[(q + 1) % 4].x - ord[q].x, ord[(q + 1) % 4].y - ord[q].y)));
  // the rigid model only helps when the assumed lens fits (small residual); otherwise the exact homography
  const poseOk = !!pose && pose.rmsPx < Math.max(0.8, 0.006 * sidePx);
  // scale at the finger: mean of the exact homography (intrinsics-free, noisier far from the card) and the
  // rigid pose (assumes a typical phone lens): their errors are of different origin
  const Hm = Hexact;
  const pr = planeAspectRobust(corners, geo, ASPECT);
  const aspect = pr ? pr.aspect : ASPECT;
  const L2 = [0, 1, 2, 3].map((q) => hyp(ord[(q + 1) % 4].x - ord[q].x, ord[(q + 1) % 4].y - ord[q].y));
  const persp = Math.max(Math.abs(1 - L2[0] / L2[2]), Math.abs(1 - L2[1] / L2[3]));
  const cx = ord.reduce((acc, p) => acc + p.x, 0) / 4, cy = ord.reduce((acc, p) => acc + p.y, 0) / 4;
  // local scale at the card centre, through the homography (mm per px)
  const c0 = applyH(Hm, { x: cx, y: cy }), c1 = applyH(Hm, { x: cx + 1, y: cy }), c2 = applyH(Hm, { x: cx, y: cy + 1 });
  const mmPerPx = Math.sqrt(Math.abs((c1.x - c0.x) * (c2.y - c0.y) - (c1.y - c0.y) * (c2.x - c0.x)));
  let palmMm = null, sizeOk = true;
  let palmOdd = false;
  if (ppm) {
    palmMm = (ppm * 62) * mmPerPx;
    sizeOk = palmMm > PALM_MM_CARD[0] && palmMm < PALM_MM_CARD[1];
    palmOdd = !(palmMm > PALM_MM[0] && palmMm < PALM_MM[1]);
  }
  const ea = Math.log(aspect / ASPECT);
  const aspSig = aspectSigma(corners, geo, 0.7);
  const aspectOk = Math.abs(ea) < Math.min(0.11, Math.max(0.06, 3 * aspSig)) && tiltOk(poseOk ? pose.tiltDeg : 0);
  const tiltDeg = poseOk ? pose.tiltDeg : (tiltFromH(Hexact, geo) ?? 0);
  const rms = refined ? refined.rms : 1.5;
  return {
    ok: sizeOk && aspectOk,
    kind: 'card',
    ref,
    reason: !aspectOk ? 'aspect' : !sizeOk ? 'size-mismatch' : null,
    corners: ord,
    H: Hm,
    Hpose: poseOk ? pose.H : null,
    // camera centre in card-plane mm (z = height above the table): needed for the oblique-view correction
    cam: cameraInPlane(poseOk ? pose.H : Hexact, geo),
    center: { x: cx, y: cy },
    mmPerPx,
    aspect,
    aspectErr: ea,
    tiltDeg,
    palmMm,
    palmOdd,
    quality: {
      coverage: best.cover,
      inlierFrac: refined ? refined.inlierFrac : 0.5,
      rmsPx: rms,
      relErr: Math.sqrt((rms / Math.sqrt(12)) ** 2 / (0.5 * (L2[1] + L2[3])) ** 2 + 0.003 ** 2 + (persp * 0.03) ** 2 + (ea * 0.3) ** 2 + (aspSig * 0.3) ** 2),
      aspectSigma: aspSig,
    },
    poseRmsPx: pose ? pose.rmsPx : null,
    debug: { segs: segs.length, pairs: pairs.length, quads: cands.length, evals, s, pose: poseOk },
  };
}

/** A card seen more than ~50° off-axis is not something a customer holding a phone above it produces:
 *  that "card" is a wrong quad (or useless anyway). */
const tiltOk = (t) => !(t > 50);
const axDiff = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };

/** Thinned edge pixels -> straight segments by region growing on orientation (axial, ±22.5°). */
function edgeSegments(E, minLen) {
  const { w, n } = E;
  const idx = new Int32Array(w * E.h).fill(-1);
  for (let i = 0; i < n; i++) idx[E.y[i] * w + E.x[i]] = i;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => E.m[b] - E.m[a]);
  const used = new Uint8Array(n);
  const COS = Math.cos(Math.PI / 8);
  const offs = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) offs.push([dx, dy]);
  // bridge single-pixel gaps only ALONG the edge direction (tested per neighbour below)
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]]) offs.push([dx, dy]);
  const segs = [];
  const stack = [];
  for (const seed of order) {
    if (used[seed]) continue;
    used[seed] = 1;
    let rx = E.dx[seed], ry = E.dy[seed];
    let sx = rx, sy = ry;
    const reg = [seed];
    stack.length = 0; stack.push(seed);
    while (stack.length) {
      const c = stack.pop();
      const x = E.x[c], y = E.y[c];
      for (const [dx, dy] of offs) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= E.h) continue;
        const j = idx[yy * w + xx];
        if (j < 0 || used[j]) continue;
        // polarity-aware: the two edges of a thin band (card border, stripe, shadow line) have opposite
        // gradients and must not fuse into one fat region
        const d = E.dx[j] * rx + E.dy[j] * ry;
        if (d < COS) continue;
        // 2-px hops only along the edge (perpendicular to the gradient), never across to a parallel edge
        if ((dx > 1 || dx < -1 || dy > 1 || dy < -1) && Math.abs(dx * rx + dy * ry) > 0.75) continue;
        used[j] = 1; reg.push(j); stack.push(j);
        sx += E.dx[j]; sy += E.dy[j];
        if ((reg.length & 7) === 0) { const L = hyp(sx, sy) || 1; rx = sx / L; ry = sy / L; }
      }
    }
    if (reg.length < Math.max(6, minLen * 0.5)) continue;
    const sg = fitSegment(E, reg);
    if (!sg || sg.len < minLen || sg.rms > 1.1) continue;
    segs.push(sg);
  }
  return segs;
}

function fitSegment(E, reg, depth = 0) {
  let mx = 0, my = 0, mag = 0;
  for (const i of reg) { mx += E.x[i]; my += E.y[i]; mag += E.m[i]; }
  mx /= reg.length; my /= reg.length; mag /= reg.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const i of reg) { const dx = E.x[i] - mx, dy = E.y[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); // direction of the line
  const dir = [Math.cos(th), Math.sin(th)];
  const nrm = [-dir[1], dir[0]];
  let t0 = Infinity, t1 = -Infinity, e2 = 0;
  for (const i of reg) {
    const t = E.x[i] * dir[0] + E.y[i] * dir[1];
    t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    const d = (E.x[i] - mx) * nrm[0] + (E.y[i] - my) * nrm[1];
    e2 += d * d;
  }
  const rms = Math.sqrt(e2 / reg.length);
  if (rms > 1.1 && depth < 2) {
    // keep the dominant straight part (e.g. a side that continues into a rounded corner / another edge)
    const keep = reg.filter((i) => Math.abs((E.x[i] - mx) * nrm[0] + (E.y[i] - my) * nrm[1]) < Math.max(1.2, rms * 0.8));
    if (keep.length >= 0.6 * reg.length && keep.length >= 6) return fitSegment(E, keep, depth + 1);
  }
  return finishSeg(nrm, nrm[0] * mx + nrm[1] * my, reg.length, rms, mag, t0, t1);
}

function finishSeg(n, r, cnt, rms, mag, ta, tb) {
  // dir = (n[1], -n[0]) is the original (cos th, sin th); t was measured along it
  const dir = [n[1], -n[0]];
  const base = { x: r * n[0], y: r * n[1] };
  const p0 = { x: base.x + dir[0] * ta, y: base.y + dir[1] * ta }, p1 = { x: base.x + dir[0] * tb, y: base.y + dir[1] * tb };
  let th = Math.atan2(dir[1], dir[0]);
  if (th < 0) th += Math.PI;
  return { n, r, dir, p0, p1, t0: ta, t1: tb, len: tb - ta, cnt, fill: cnt / Math.max(1, tb - ta), rms, mag, th, mx: 0.5 * (p0.x + p1.x), my: 0.5 * (p0.y + p1.y) };
}

/** Colour step across a segment (mean over a few points, ±2.5 ds px either side). */
function segStep(P, g) {
  let acc = 0, n = 0;
  for (let f = 0.15; f <= 0.851; f += 0.14) {
    const x = g.p0.x + (g.p1.x - g.p0.x) * f, y = g.p0.y + (g.p1.y - g.p0.y) * f;
    const a = dsSample(P, x + g.n[0] * 2.5, y + g.n[1] * 2.5), b = dsSample(P, x - g.n[0] * 2.5, y - g.n[1] * 2.5);
    if (!a || !b) continue;
    acc += hyp(a[0] - b[0], a[1] - b[1], a[2] - b[2]); n++;
  }
  return n ? acc / n : 0;
}

/** Merge collinear pieces of one straight edge (split by a fingertip, glare or a printed mark). */
function mergeCollinear(segs) {
  segs.sort((a, b) => b.len - a.len);
  const out = [];
  for (const sg of segs) {
    let merged = false;
    for (let k = 0; k < out.length; k++) {
      const A = out[k];
      if (axDiff(A.th, sg.th) > 0.05) continue;
      const d0 = Math.abs(A.n[0] * sg.p0.x + A.n[1] * sg.p0.y - A.r), d1 = Math.abs(A.n[0] * sg.p1.x + A.n[1] * sg.p1.y - A.r);
      if (d0 > 1.6 || d1 > 1.6) continue;
      const u0 = sg.p0.x * A.dir[0] + sg.p0.y * A.dir[1], u1 = sg.p1.x * A.dir[0] + sg.p1.y * A.dir[1];
      const lo = Math.min(u0, u1), hi = Math.max(u0, u1);
      const gap = Math.max(lo - A.t1, A.t0 - hi, 0);
      if (gap > 0.6 * A.len) continue;
      const t0 = Math.min(A.t0, lo), t1 = Math.max(A.t1, hi);
      const cnt = A.cnt + sg.cnt;
      out[k] = finishSeg(A.n, A.r, cnt, Math.max(A.rms, sg.rms), (A.mag * A.cnt + sg.mag * sg.cnt) / cnt, t0, t1);
      merged = true;
      break;
    }
    if (!merged) out.push(sg);
  }
  return out;
}

/** Edge pixel index map + orientation for direct support tests. */
function supportMap(E) {
  const idx = new Int32Array(E.w * E.h).fill(-1);
  for (let i = 0; i < E.n; i++) idx[E.y[i] * E.w + E.x[i]] = i;
  return { idx, E };
}
function sideSupport(SM, a, b) {
  const { idx, E } = SM;
  const L = hyp(b.x - a.x, b.y - a.y);
  const u = [(b.x - a.x) / L, (b.y - a.y) / L], nr = [-u[1], u[0]];
  const M = Math.max(12, Math.min(40, Math.round(L / 2)));
  let hit = 0;
  for (let i = 0; i < M; i++) {
    // corners are rounded (r ≈ 3 mm ≈ 3.5–5.5 % of a side): sample the straight part only
    const f = 0.07 + (0.86 * i) / (M - 1);
    const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
    for (const d of [0, -1, 1, -2, 2]) {
      const xx = Math.round(x + nr[0] * d), yy = Math.round(y + nr[1] * d);
      if (xx < 0 || yy < 0 || xx >= E.w || yy >= E.h) continue;
      const j = idx[yy * E.w + xx];
      if (j >= 0 && Math.abs(E.dx[j] * nr[0] + E.dy[j] * nr[1]) > 0.9) { hit++; break; }
    }
  }
  return hit / M;
}

function scoreQuad(A, B, C, D, o) {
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
  const L = [0, 1, 2, 3].map((k) => hyp(p[(k + 1) % 4].x - p[k].x, p[(k + 1) % 4].y - p[k].y));
  if (Math.min(...L) < o.shortMin * 0.9 || Math.max(...L) > o.longMax) return null;
  // each segment must lie on its side (not extend far beyond it: a longer straight edge is not a card side)
  const sides = [[A, p[3], p[0]], [C, p[0], p[1]], [B, p[1], p[2]], [D, p[2], p[3]]];
  for (let k = 0; k < 4; k++) {
    const [S, a, b] = sides[k];
    const ta = a.x * S.dir[0] + a.y * S.dir[1], tb = b.x * S.dir[0] + b.y * S.dir[1];
    const lo = Math.min(ta, tb), hi = Math.max(ta, tb), len = hi - lo;
    const over = Math.max(0, lo - S.t0) + Math.max(0, S.t1 - hi);
    if (over > 0.12 * len + 3) return null;
  }
  // image-plane aspect pre-check (generous), then plane aspect with perspective removed
  const longS = 0.5 * (L[0] + L[2]), shortS = 0.5 * (L[1] + L[3]);
  const imgAsp = Math.max(longS, shortS) / Math.min(longS, shortS);
  if (Math.abs(Math.log(imgAsp / o.ASPECT)) > 0.38) return null;
  const full = p.map((q) => ({ x: q.x / o.s, y: q.y / o.s }));
  const pg = planeAspectRobust(full, o.geo, o.ASPECT);
  const aspect = pg ? pg.aspect : imgAsp;
  const ea = Math.log(aspect / o.ASPECT);
  // the plane aspect of a small, tilted quad is very sensitive to corner noise: judge it against its own
  // uncertainty (±1 ds px per corner)
  const sig = Math.max(0.025, aspectSigma(full, o.geo, 1 / o.s));
  if (Math.abs(ea) > Math.min(0.16, Math.max(0.1, 3 * sig))) return null;
  let sizeTerm = 1;
  if (o.ppmDs) {
    const ppmCard = Math.max(longS, shortS) / o.ref.widthMm;
    const el = Math.log(ppmCard / o.ppmDs);
    if (Math.abs(el) > 0.42) return null;
    sizeTerm = Math.exp(-((el / 0.3) ** 2));
  }
  // direct support of all four sides
  const sup = [0, 1, 2, 3].map((k) => sideSupport(o.support, p[k], p[(k + 1) % 4]));
  const sorted = sup.slice().sort((a, b) => a - b);
  if (sorted[0] < 0.2 || sorted[1] < 0.4) return null; // one side may be partly hidden (fingertip, glare)
  const cover = (sup[0] + sup[1] + sup[2] + sup[3]) / 4;
  if (cover < 0.55) return null;
  // the card is an object: along each side, inside and outside colours must differ
  const cxq = (p[0].x + p[1].x + p[2].x + p[3].x) / 4, cyq = (p[0].y + p[1].y + p[2].y + p[3].y) / 4;
  let steps = 0;
  for (let k = 0; k < 4; k++) {
    const a = p[k], b = p[(k + 1) % 4];
    let din = [0, 0, 0], dout = [0, 0, 0], n = 0;
    for (let f = 0.15; f <= 0.8501; f += 0.1) {
      const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
      const vx = cxq - x, vy = cyq - y, vl = hyp(vx, vy) || 1;
      const pi = dsSample(o.P, x + (vx / vl) * 3, y + (vy / vl) * 3), po = dsSample(o.P, x - (vx / vl) * 3, y - (vy / vl) * 3);
      if (!pi || !po) continue;
      for (let c = 0; c < 3; c++) { din[c] += pi[c]; dout[c] += po[c]; }
      n++;
    }
    if (n && hyp(din[0] - dout[0], din[1] - dout[1], din[2] - dout[2]) / n > 8) steps++;
  }
  if (steps < 3) return null;
  const area = Math.abs(p.reduce((acc, q, i) => { const r = p[(i + 1) % 4]; return acc + q.x * r.y - r.x * q.y; }, 0)) / 2;
  const score = cover * Math.exp(-((ea / (4 * sig)) ** 2)) * (0.5 + 0.5 * sizeTerm) * (0.85 + 0.15 * Math.min(1, (A.mag + B.mag + C.mag + D.mag) / 4 / 20));
  return { corners: p, score, cover, aspect, area, center: { x: cxq, y: cyq } };
}

/** RMS change of log(plane aspect) when each corner coordinate moves by d px (noise sensitivity). */
export function aspectSigma(c, geo, d = 1) {
  const g0 = planeGeometry(c, geo);
  if (!g0) return 1;
  const a0 = Math.log(Math.max(g0.aspect, 1 / g0.aspect));
  let acc = 0;
  for (let i = 0; i < 4; i++) for (const ax of ['x', 'y']) {
    const cc = c.map((p) => ({ ...p }));
    cc[i][ax] += d;
    const g = planeGeometry(cc, geo);
    const a = g ? Math.log(Math.max(g.aspect, 1 / g.aspect)) : a0 + 1;
    acc += (a - a0) ** 2;
  }
  return Math.sqrt(acc / 2); // ≈ 1σ for independent ±d noise on all 8 coordinates (sum/2 ≈ var for d=1σ... conservative)
}

function expandQuad(c, d) {
  const cx = c.reduce((a, p) => a + p.x, 0) / 4, cy = c.reduce((a, p) => a + p.y, 0) / 4;
  return c.map((p) => { const v = hyp(p.x - cx, p.y - cy) || 1; return { x: p.x + (p.x - cx) / v * d, y: p.y + (p.y - cy) / v * d }; });
}
function quadOk(c, c0, tol) {
  return c.every((p, i) => Number.isFinite(p.x) && hyp(p.x - c0[i].x, p.y - c0[i].y) < tol + 0.04 * hyp(c0[(i + 2) % 4].x - c0[i].x, c0[(i + 2) % 4].y - c0[i].y));
}

/**
 * Rectangle seen in perspective (Zhang & He 2007, "Whiteboard scanning"): with 4 image corners in order
 * and the camera focal length (principal point = image centre) recover the rectangle's true aspect
 * ratio (side c0c1 / side c1c2). The focal length is re-estimated from the corners when the perspective is
 * strong enough to make that well conditioned and the value is plausible; otherwise the assumed one is used.
 * @returns {{aspect, f}|null}
 */
/** Plane aspect allowing for an unknown lens: the value closest to `target` over focal lengths 0.7–1.45 × geo.f. */
export function planeAspectRobust(c, geo, target) {
  let best = null;
  // principal point: image centre, or shifted (cropped / stabilised video, test renderers)
  const span = 0.12 * 2 * Math.max(geo.cx, geo.cy);
  for (const [dx, dy] of [[0, 0], [span, 0], [-span, 0], [0, span], [0, -span]]) {
    for (const k of [0.7, 0.85, 1, 1.2, 1.45]) {
      const g = planeGeometry(c, { cx: geo.cx + dx, cy: geo.cy + dy, f: geo.f * k });
      if (!g) continue;
      const a = Math.max(g.aspect, 1 / g.aspect);
      if (!best || Math.abs(Math.log(a / target)) < Math.abs(Math.log(best.aspect / target))) best = { aspect: a, k };
    }
    if (best && Math.abs(Math.log(best.aspect / target)) < 0.01) break;
  }
  return best;
}

export function planeGeometry(c, geo) {
  // Zhang's m1..m4: m1=(0,0), m2=(w,0), m3=(0,h), m4=(w,h)  <- our c0, c1, c3, c2
  const m = [c[0], c[1], c[3], c[2]].map((p) => [p.x - geo.cx, p.y - geo.cy, 1]);
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m14 = cr(m[0], m[3]);
  const d2 = dt(cr(m[1], m[3]), m[2]), d3 = dt(cr(m[2], m[3]), m[1]);
  if (Math.abs(d2) < 1e-9 || Math.abs(d3) < 1e-9) return null;
  const k2 = dt(m14, m[2]) / d2, k3 = dt(m14, m[1]) / d3;
  const n2 = m[1].map((v, i) => k2 * v - m[0][i]), n3 = m[2].map((v, i) => k3 * v - m[0][i]);
  let f = geo.f;
  const nz = n2[2] * n3[2];
  if (Math.abs(nz) > 1e-12) {
    const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / nz;
    // only trust the estimate when the perspective is strong (|k-1| large) and it is a plausible lens
    const strong = Math.abs(k2 - 1) > 0.08 || Math.abs(k3 - 1) > 0.08;
    if (geo.estimateF && strong && f2 > 0) { const fe = Math.sqrt(f2); if (fe > geo.f * 0.6 && fe < geo.f * 1.6) f = fe; }
  }
  const q = (v) => (v[0] * v[0] + v[1] * v[1]) / (f * f) + v[2] * v[2];
  const a2 = q(n2) / q(n3);
  if (!(a2 > 0)) return null;
  return { aspect: Math.sqrt(a2), f };
}

/** Camera tilt (deg) between the optical axis and the plane normal, from homography plane mm -> image. */
export function tiltFromH(Hinv, geo) {
  // Hinv maps image -> plane; invert to plane -> image
  const H = invert3(Hinv);
  if (!H) return null;
  // K^-1 H with principal point at the image centre
  const col = (j) => [(H[j] - geo.cx * H[6 + j]) / geo.f, (H[3 + j] - geo.cy * H[6 + j]) / geo.f, H[6 + j]];
  const r1 = col(0), r2 = col(1);
  const nrm = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  const L = hyp(nrm[0], nrm[1], nrm[2]);
  if (!(L > 0)) return null;
  return (Math.acos(clamp(Math.abs(nrm[2]) / L, 0, 1)) * 180) / Math.PI;
}
/** Camera centre in plane coordinates (mm) from the image -> plane homography: K^-1 H = λ[r1 r2 t], C = -Rᵀt.
 *  Returns { x, y, z } with z > 0 the camera height above the plane, or null. */
export function cameraInPlane(Hinv, geo) {
  const H = Hinv && invert3(Hinv);
  if (!H) return null;
  const col = (j) => [(H[j] - geo.cx * H[6 + j]) / geo.f, (H[3 + j] - geo.cy * H[6 + j]) / geo.f, H[6 + j]];
  let r1 = col(0), r2 = col(1), t = col(2);
  const lam = 2 / (hyp(...r1) + hyp(...r2));
  if (!Number.isFinite(lam)) return null;
  r1 = r1.map((v) => v * lam); r2 = r2.map((v) => v * lam); t = t.map((v) => v * lam);
  if (t[2] < 0) { r1 = r1.map((v) => -v); r2 = r2.map((v) => -v); t = t.map((v) => -v); }
  const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  // R has columns r1 r2 r3 -> C = -Rᵀ t
  const C = [-(r1[0] * t[0] + r1[1] * t[1] + r1[2] * t[2]), -(r2[0] * t[0] + r2[1] * t[1] + r2[2] * t[2]), -(r3[0] * t[0] + r3[1] * t[1] + r3[2] * t[2])];
  if (!C.every(Number.isFinite)) return null;
  return { x: C[0], y: C[1], z: Math.abs(C[2]) };
}
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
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

function intersect(A, B) {
  // lines n·p = r
  const det = A.n[0] * B.n[1] - A.n[1] * B.n[0];
  if (Math.abs(det) < 1e-6) return null;
  return { x: (A.r * B.n[1] - B.r * A.n[1]) / det, y: (A.n[0] * B.r - B.n[0] * A.r) / det };
}

/**
 * Sub-pixel edge along a ray, choosing among the local maxima of the colour-derivative profile (≥ 35 % of
 * the strongest) the one NEAREST to the expected position tExp: a card side sits next to other straight
 * edges (magstripe, printing, wood grain, a shadow) that may be stronger.
 */
function rayEdgeNearest(img, o, u, t0, t1, tExp, step = 0.5) {
  const n = Math.max(5, Math.ceil((t1 - t0) / step) + 1);
  const cs = [], c = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * step;
    sampleYUV(img, o.x + u[0] * t, o.y + u[1] * t, c);
    if (Number.isNaN(c[0])) return null;
    cs.push([c[0], c[1], c[2]]);
  }
  const dv = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) { const a = cs[i - 1], b = cs[i + 1]; dv[i] = hyp(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (2 * step); }
  const sm = new Float32Array(n);
  for (let i = 2; i < n - 2; i++) sm[i] = (dv[i - 1] + 2 * dv[i] + dv[i + 1]) / 4;
  let mx = 0;
  for (let i = 2; i < n - 2; i++) mx = Math.max(mx, sm[i]);
  if (mx < 3) return null;
  let best = -1, bd = Infinity;
  const ie = (tExp - t0) / step;
  for (let i = 2; i < n - 2; i++) {
    if (sm[i] < 0.35 * mx || sm[i] < sm[i - 1] || sm[i] < sm[i + 1]) continue;
    const d = Math.abs(i - ie) / (0.6 + 0.4 * sm[i] / mx); // nearer wins; a much weaker peak must be nearer still
    if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return null;
  const a = sm[best - 1], b = sm[best], cc = sm[best + 1];
  const den = a - 2 * b + cc;
  const off = den < 0 ? clamp(0.5 * (a - cc) / den, -0.5, 0.5) : 0;
  return { t: t0 + (best + off) * step, strength: b, max: mx };
}

/**
 * Full-resolution side refinement that may choose, per side, between several parallel edge candidates
 * (card edge, magstripe, a worn light border, the soft shadow) the combination whose plane aspect
 * ratio matches the card best, with edge support as the main term. Returns refineQuad's shape.
 */
function refineQuadAspect(img, c, dsPx, geo, ASPECT) {
  const half = Math.max(6, 7 * dsPx);
  const qc = { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 };
  const sides = [];
  for (let k = 0; k < 4; k++) {
    const a = c[k], b = c[(k + 1) % 4];
    const len = hyp(b.x - a.x, b.y - a.y);
    const u = [(b.x - a.x) / len, (b.y - a.y) / len];
    let nrm = [-u[1], u[0]];
    // outward normal
    if ((a.x + b.x) / 2 * nrm[0] + (a.y + b.y) / 2 * nrm[1] < qc.x * nrm[0] + qc.y * nrm[1]) nrm = [-nrm[0], -nrm[1]];
    const M = 30, samples = [];
    const hist = new Float32Array(Math.ceil(4 * half) + 1); // 0.5 px bins over [-half, half]
    for (let i = 0; i < M; i++) {
      const f = 0.1 + (0.8 * i) / (M - 1);
      const o = { x: a.x + u[0] * len * f - nrm[0] * half, y: a.y + u[1] * len * f - nrm[1] * half };
      const pk = rayPeaksAll(img, o, nrm, 2 * half);
      samples.push({ o, pk });
      for (const p of pk) { const bi = Math.round(p.t * 2); for (let d = -1; d <= 1; d++) if (bi + d >= 0 && bi + d < hist.length) hist[bi + d] += p.s * (d ? 0.5 : 1); }
    }
    // candidate offsets: local maxima of the histogram
    const cands = [];
    for (let i = 1; i < hist.length - 1; i++) if (hist[i] > 0 && hist[i] >= hist[i - 1] && hist[i] > hist[i + 1]) cands.push({ t: i / 2, h: hist[i] });
    cands.sort((p, q) => q.h - p.h);
    const lines = [];
    for (const cd of cands.slice(0, 4)) {
      const pts = [];
      let sSum = 0;
      for (const sm of samples) {
        let bp = null;
        for (const p of sm.pk) if (Math.abs(p.t - cd.t) <= 1.2 && (!bp || p.s > bp.s)) bp = p;
        if (bp) { pts.push({ x: sm.o.x + nrm[0] * bp.t, y: sm.o.y + nrm[1] * bp.t }); sSum += bp.s; }
      }
      if (pts.length < 0.3 * M || pts.length < 6) continue;
      const fit = fitLine(pts);
      if (!fit) continue;
      if (lines.some((L) => Math.abs(L.t - cd.t) < 1.0)) continue;
      lines.push({ t: cd.t, fit, sup: pts.length / M, str: sSum / pts.length });
    }
    if (!lines.length) return null;
    const smax = Math.max(...lines.map((L) => L.sup * L.str));
    for (const L of lines) L.w = (L.sup * L.str) / smax; // 1 = strongest candidate of this side
    sides.push(lines.filter((L) => L.w >= 0.35).slice(0, 3));
  }
  let best = null;
  const pick = [0, 0, 0, 0];
  const rec = (k) => {
    if (k === 4) {
      const L = pick.map((i, s) => sides[s][i].fit);
      const cs = [];
      for (let q = 0; q < 4; q++) { const p = intersect({ n: L[(q + 3) % 4].n, r: L[(q + 3) % 4].r }, { n: L[q].n, r: L[q].r }); if (!p) return; cs.push(p); }
      const pg = planeAspectRobust(cs, geo, ASPECT);
      if (!pg) return;
      const asp = pg.aspect;
      const ea = Math.abs(Math.log(asp / ASPECT));
      const w = pick.reduce((acc, i, s) => acc + sides[s][i].w, 0) / 4;
      const sup = pick.reduce((acc, i, s) => acc + sides[s][i].sup, 0) / 4;
      // the outer candidate is slightly preferred (inner printing / stripe / worn border lie inside)
      const outer = pick.reduce((acc, i, s) => acc + (sides[s][i].t >= Math.max(...sides[s].map((x) => x.t)) - 0.01 ? 1 : 0), 0) / 4;
      const sg = Math.max(0.006, aspectSigma(cs, geo, 0.7));
      // aspect only arbitrates between comparably strong candidates (the lens is not known exactly)
      const score = 0.6 * w + 0.4 * sup + 0.06 * outer - Math.min(0.35, 0.04 * Math.max(0, ea / sg - 1.5) ** 2);
      if (!best || score > best.score) best = { score, cs, L, ea };
      return;
    }
    for (let i = 0; i < sides[k].length; i++) { pick[k] = i; rec(k + 1); }
  };
  rec(0);
  if (!best) return null;
  const inl = best.L.reduce((acc, f) => acc + f.nIn, 0);
  return { corners: best.cs, inlierFrac: inl / (4 * 30), rms: Math.sqrt(best.L.reduce((acc, f) => acc + f.rms * f.rms, 0) / 4), aspectErr: best.ea };
}

/** All local maxima (≥ 25 % of the strongest) of the colour-derivative profile along a ray: [{t, s}]. */
function rayPeaksAll(img, o, u, len, step = 0.5) {
  const n = Math.max(5, Math.ceil(len / step) + 1);
  const cs = [], c = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    sampleYUV(img, o.x + u[0] * i * step, o.y + u[1] * i * step, c);
    if (Number.isNaN(c[0])) return [];
    cs.push([c[0], c[1], c[2]]);
  }
  const dv = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) { const a = cs[i - 1], b = cs[i + 1]; dv[i] = hyp(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (2 * step); }
  const sm = new Float32Array(n);
  for (let i = 2; i < n - 2; i++) sm[i] = (dv[i - 1] + 2 * dv[i] + dv[i + 1]) / 4;
  let mx = 0;
  for (let i = 2; i < n - 2; i++) mx = Math.max(mx, sm[i]);
  if (mx < 3) return [];
  const out = [];
  for (let i = 3; i < n - 3; i++) {
    if (sm[i] < 0.25 * mx || sm[i] < 2.5 || sm[i] < sm[i - 1] || sm[i] < sm[i + 1]) continue;
    const a = sm[i - 1], b = sm[i], cc = sm[i + 1], den = a - 2 * b + cc;
    const off = den < 0 ? clamp(0.5 * (a - cc) / den, -0.5, 0.5) : 0;
    out.push({ t: (i + off) * step, s: b });
  }
  return out;
}

/**
 * A detected side may be an INNER straight edge (magstripe, printed border, a worn light band) when the
 * real card edge has little contrast against the table. Look outward (up to maxOut px) for a parallel
 * edge supported along most of the side; among the combinations of original / moved sides keep the most
 * outward one whose plane aspect is as good as the best combination's.
 */
function expandToOuterEdges(img, c, maxOut, geo, ASPECT) {
  const qc = { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 };
  const lines = [];
  for (let k = 0; k < 4; k++) {
    const a = c[k], b = c[(k + 1) % 4];
    const len = hyp(b.x - a.x, b.y - a.y);
    const u = [(b.x - a.x) / len, (b.y - a.y) / len];
    let nrm = [-u[1], u[0]];
    if ((a.x + b.x) / 2 * nrm[0] + (a.y + b.y) / 2 * nrm[1] < qc.x * nrm[0] + qc.y * nrm[1]) nrm = [-nrm[0], -nrm[1]];
    const base = { n: nrm, r: nrm[0] * a.x + nrm[1] * a.y };
    const M = 24, hist = new Float32Array(Math.ceil(2 * maxOut) + 2), samples = [];
    let own = 0;
    for (let i = 0; i < M; i++) {
      const f = 0.12 + (0.76 * i) / (M - 1);
      const o = { x: a.x + u[0] * len * f - nrm[0] * 1.5, y: a.y + u[1] * len * f - nrm[1] * 1.5 };
      const pk = rayPeaksAll(img, o, nrm, maxOut + 1.5);
      samples.push({ o, pk });
      for (const p of pk) {
        if (p.t < 3) { own = Math.max(own, p.s); continue; }
        const bi = Math.round(p.t * 2);
        if (bi < hist.length) hist[bi] += 1;
        if (bi + 1 < hist.length) hist[bi + 1] += 0.5;
        if (bi > 0) hist[bi - 1] += 0.5;
      }
    }
    const opts = [{ line: base, moved: 0 }];
    let bi = -1;
    for (let i = 8; i < hist.length; i++) if (hist[i] >= 0.45 * M && (bi < 0 || hist[i] > hist[bi])) bi = i;
    if (bi > 0) {
      const t = bi / 2, pts = [];
      let str = 0;
      for (const sm of samples) {
        let bp = null;
        for (const p of sm.pk) if (Math.abs(p.t - t) <= 1.2 && (!bp || p.s > bp.s)) bp = p;
        if (bp) { pts.push({ x: sm.o.x + nrm[0] * bp.t, y: sm.o.y + nrm[1] * bp.t }); str += bp.s; }
      }
      const fit = pts.length >= 0.45 * M ? fitLine(pts) : null;
      // a real outline is at least a third as strong as the inner edge and roughly parallel to it
      if (fit && str / pts.length > 0.45 * own && Math.abs(fit.n[0] * nrm[0] + fit.n[1] * nrm[1]) > 0.995) opts.push({ line: fit, moved: t - 1.5 });
    }
    lines.push(opts);
  }
  if (lines.every((o) => o.length === 1)) return null;
  const combos = [];
  const pick = [0, 0, 0, 0];
  const rec = (k) => {
    if (k === 4) {
      const L = pick.map((i, s) => lines[s][i].line);
      const cs = [];
      for (let q = 0; q < 4; q++) { const p = intersect(L[(q + 3) % 4], L[q]); if (!p) return; cs.push(p); }
      const pr = planeAspectRobust(cs, geo, ASPECT);
      if (!pr) return;
      combos.push({ cs, ea: Math.abs(Math.log(pr.aspect / ASPECT)), moved: pick.reduce((acc, i) => acc + i, 0) });
      return;
    }
    for (let i = 0; i < lines[k].length; i++) { pick[k] = i; rec(k + 1); }
  };
  rec(0);
  if (!combos.length) return null;
  const eMin = Math.min(...combos.map((q) => q.ea));
  const ok = combos.filter((q) => q.ea <= Math.max(0.025, eMin + 0.01));
  ok.sort((p, q) => q.moved - p.moved || p.ea - q.ea);
  return ok[0].moved ? ok[0].cs : null;
}

/** Refine each side at full resolution with perpendicular edge profiles + robust line fit. */
function refineQuad(img, c, dsPx, halfK = 2.5, nearest = true, skip = null) {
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
      if (skip && skip(o)) continue; // on / next to the hand: its outline or shadow would pull the side
      const half = Math.max(3, halfK * dsPx);
      const o2 = { x: o.x - nrm[0] * half, y: o.y - nrm[1] * half };
      const ed = nearest ? rayEdgeNearest(img, o2, nrm, 0, 2 * half, half) : rayEdge(img, o2, nrm, 0, 2 * half, 0.5, 0.5, false);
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
/**
 * Finger depth / breadth at the ring seat (cross-section is a flattened oval). Seen obliquely, the silhouette of
 * an oval of half-breadth a and half-depth b is 2·sqrt(a² + b²·tan²θ) wide (θ = ray angle from the table normal,
 * across the finger), so a finger off the image centre or under a tilted phone looks WIDER: +2 % at 15°, +5 % at
 * 22°, +9 % at 30°. On the owner's two iPhone photos of the same hand (finger near the image edge) this was the
 * 3 % / 1-size difference. Anthropometric breadth/depth of the proximal phalanx ≈ 0.8–0.9; 0.85 is used.
 */
export const FINGER_DEPTH_RATIO = 0.85;
/** ray angle (tan, across the finger axis) at which a frame is still used; beyond it the correction dominates */
export const MAX_OBLIQUE_TAN = 0.75;
export function obliqueFactor(tan, k = FINGER_DEPTH_RATIO) { return 1 / Math.sqrt(1 + k * k * tan * tan); }
export function fingerWidthMm(ref, a, b, { imageW, imageH, fovDeg = ASSUMED_FOV_DEG, axis = null, depthRatio = FINGER_DEPTH_RATIO } = {}) {
  let mmRaw;
  if (ref.kind === 'card' && ref.H) {
    const A = applyH(ref.H, a), B = applyH(ref.H, b);
    mmRaw = hyp(A.x - B.x, A.y - B.y);
    if (ref.Hpose) {
      const A2 = applyH(ref.Hpose, a), B2 = applyH(ref.Hpose, b);
      mmRaw = 0.5 * (mmRaw + hyp(A2.x - B2.x, A2.y - B2.y));
    }
  } else {
    mmRaw = hyp(a.x - b.x, a.y - b.y) * ref.mmPerPx;
  }
  const fPx = (0.5 * Math.max(imageW || 1000, imageH || 0)) / Math.tan(((fovDeg / 2) * Math.PI) / 180);
  const zRef = fPx * ref.mmPerPx; // distance to the reference face, mm
  const hRef = ref.ref?.thicknessMm || 0;
  const zTable = zRef + hRef;
  const hF = FINGER_EDGE_HEIGHT * mmRaw;
  const corr = clamp((zTable - hF) / (zTable - hRef), 0.85, 1);
  // oblique view across the finger (camera position from the card pose)
  let obliqueTan = null, oblique = 1, viewTan = null, viewDir = null;
  const Hm = ref.Hpose || ref.H;
  if (ref.kind === 'card' && ref.cam && Hm && axis && axis.length === 2) {
    const P = applyH(Hm, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const U0 = applyH(Hm, axis[0]), U1 = applyH(Hm, axis[1]);
    const ul = hyp(U1.x - U0.x, U1.y - U0.y);
    const height = ref.cam.z - hF * 0.5;
    if (ul > 1 && height > 20) {
      const ux = (U1.x - U0.x) / ul, uy = (U1.y - U0.y) / ul;
      const vx = P.x - ref.cam.x, vy = P.y - ref.cam.y;
      obliqueTan = Math.abs(-vx * uy + vy * ux) / height;
      oblique = obliqueFactor(Math.min(obliqueTan, 1.2), depthRatio);
      viewTan = hyp(vx, vy) / height;
      // where the camera is, seen from the finger, in IMAGE directions (for "move the phone left" hints):
      // the image of the point on the table right below the camera
      const Hi = invert3(Hm);
      const nad = Hi && applyH(Hi, { x: ref.cam.x, y: ref.cam.y });
      if (nad && Number.isFinite(nad.x)) viewDir = Math.atan2(nad.y - (a.y + b.y) / 2, nad.x - (a.x + b.x) / 2);
    }
  }
  return { mm: mmRaw * corr * oblique, mmRaw, mmFlat: mmRaw * corr, heightCorr: corr, zMm: zTable, obliqueTan, oblique, viewTan, viewDir };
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
export function confidenceFor({ sigmaRel, pxPerMm, tiltDeg, n = 1, refQuality = 1, flatNz = 1 }) {
  let score = 1;
  if (flatNz < 0.8) score -= Math.min(0.25, (0.8 - flatNz) * 1.0);
  if (sigmaRel > 0.02) score -= Math.min(0.5, (sigmaRel - 0.02) * 15);
  if (pxPerMm < 4) score -= Math.min(0.5, (4 - pxPerMm) * 0.18);
  // perspective correction from the card is good but not perfect: on the owner's two photos of the same hand,
  // 10.8° vs 6.4° camera tilt gave widths 4 % apart (2 sizes). Tilt lowers the confidence from 7° on.
  if (tiltDeg > 7) score -= Math.min(0.45, (tiltDeg - 7) * 0.05);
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
/** accepted finger width / anthropometric prior width per station (see measureFingerProfile) */
export const STATION_RATIO = [0.77, 1.35];
/** accepted ring-seat width / knuckle span (index MCP -> pinky MCP) in image px (see analyzeFrame) */
export const FINGER_PALM_RATIO = [0.215, 0.4];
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
  // 64 working px across the finger in BOTH modes: on rendered fingers with shaded sides the strip resampled to
  // ~40 px (the old live setting) found the edges 5–7 % inside the true silhouette (test: synthetic 3D scenes,
  // 2026-12-10); 56–64 px is unbiased (±1 %). Live keeps fewer scan lines for speed.
  const target = 64, rows = o.fine === false ? 9 : 13;
  const station = (t, pr = prior) => {
    const C = { x: A.x + d[0] * t, y: A.y + d[1] * t };
    const m = o.measureWidth(o.workCanvas, source, W, H, C, u, pr, L2D, target, rows, false);
    if (!m || !m.ok) return null;
    // width vs the landmark (palm-size) prior: measured on composites, correctly found edges give 0.84–1.0 × prior,
    // while a finger whose shaded side melts into a dark / wooden table gives 0.65–0.72 × prior (only the lit
    // part is found). Such frames under-size by 4–7 sizes and made results jump between sessions: refuse them.
    const ratio = m.widthPx / prior;
    if (ratio < STATION_RATIO[0] || ratio > STATION_RATIO[1]) return null;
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
  // hand flatness from MediaPipe's 3D landmarks is noisy frame to frame (± 10–20°): it only BLOCKS when the
  // hand is clearly on its side / the finger points at the camera; mild values lower the confidence instead
  const n = pose.normal || [0, 0, -1], ax = pose.axis || [0, -1, 0];
  const nz = Math.abs(n[2]), az = Math.abs(ax[2]);
  checks.flat = nz > FLAT_MIN_NZ && az < FLAT_MAX_AZ;
  out.flatNz = nz; out.axisZ = az;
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
  // a finger edge AT the image border is the frame edge, not the finger (hand partly out of view)
  if (seatPts) {
    const m = 3, out2 = (p) => p.x < m || p.y < m || p.x > W - 1 - m || p.y > H - 1 - m;
    if (out2(seatPts.a) || out2(seatPts.b)) { out.fingerCut = true; seatPts = null; }
  }
  const skin = seatPts ? skinColour(imageData, seatPts.a, seatPts.b) : null;
  const r = refResult || detectReference(imageData, { ref, landmarks: pose.landmarks, otherHands, skin });
  out.ref = r;
  checks.ref = !!r.ok;
  if (r.ok) out.overlay.ref = r;
  // camera tilt from the card / coin geometry (not from the hand): the plane mapping handles perspective,
  // so moderate tilt is fine; only a very oblique view is refused
  checks.level = r.ok ? r.tiltDeg <= MAX_TILT_DEG : false;
  checks.edges = !!seatPts && (pose.widthSource === 'edges' || (prof && prof.seat.length >= 2));
  out.overlay.finger = seatPts;
  if (prof?.knuckle) out.overlay.knuckle = prof.knuckle;
  if (!r.ok) { out.reason = r.reason === 'size-mismatch' ? 'ref-size' : r.reason === 'hand-on-card' ? 'hand-on-card' : r.reason === 'aspect' ? 'ref-shape' : 'no-ref'; out.refReason = r.reason || null; return out; }
  if (!checks.edges) { out.reason = out.fingerCut ? 'finger-cut' : 'no-edges'; return out; }
  if (!checks.level) { out.reason = 'not-level'; return out; }
  if (!checks.flat) { out.reason = 'not-flat'; return out; }
  const fdef = FINGERS[finger] || FINGERS.ring;
  const axis = pose.landmarks ? [pose.landmarks[fdef.mcp], pose.landmarks[fdef.pip]] : null;
  const fw = fingerWidthMm(r, seatPts.a, seatPts.b, { imageW: W, imageH: H, axis });
  let knMm = null;
  if (prof?.knuckle) knMm = fingerWidthMm(r, prof.knuckle.a, prof.knuckle.b, { imageW: W, imageH: H, axis }).mm;
  const pxPerMm = 1 / r.mmPerPx;
  const edgeRel = Math.sqrt((0.6 / seatPx) ** 2 + seatPts.spreadRel ** 2); // ~0.6 px edge noise per side pair
  const sigmaRel = Math.sqrt(edgeRel ** 2 + r.quality.relErr ** 2 + 0.01 ** 2); // 1 %: height-correction / FOV assumption
  // physically implausible widths are edge errors (two fingers / a shadow taken as one finger, a crease):
  // adult ring-seat widths are ~12–25 mm, and the seat is not much wider than the PIP knuckle
  const FW = finger === 'thumb' ? [14, 30] : [11, 25];
  if (!(fw.mm > FW[0] && fw.mm < FW[1]) || (knMm && fw.mm > knMm * 1.15)) {
    out.reason = 'no-edges'; out.implausible = { widthMm: fw.mm, knuckleMm: knMm }; checks.edges = false; return out;
  }
  // hand-vs-reference cross-check that does not depend on the reference at all: finger width / knuckle span
  // (index MCP -> pinky MCP), both in image px. Adult hands: ~0.24–0.33 (the repeatability composites: 0.26–0.31).
  // A finger whose shaded side merged with a dark / wooden table measures ~0.19 and gave sizes 5 for true 12–17.
  const palmPx0 = handGeometry(pose.landmarks)?.palmPx;
  if (finger !== 'thumb' && palmPx0 > 0) {
    const fr = seatPx / palmPx0;
    if (fr < FINGER_PALM_RATIO[0] || fr > FINGER_PALM_RATIO[1]) {
      out.reason = 'no-edges'; out.implausible = { widthMm: fw.mm, fingerPalmRatio: fr }; checks.edges = false; return out;
    }
  }
  const est = estimateRingSize({ widthMm: fw.mm, knuckleMm: knMm, finger, sigmaRel });
  out.ok = true;
  out.sample = {
    circumferenceMm: est.circumferenceMm, widthMm: fw.mm, widthFlatMm: fw.mmFlat, obliqueTan: fw.obliqueTan, viewTan: fw.viewTan, viewDir: fw.viewDir, camMm: r.cam || null, widthPx: seatPx, knuckleMm: knMm, mmPerPx: r.mmPerPx, pxPerMm,
    sigmaRel, tiltDeg: r.tiltDeg, heightCorr: fw.heightCorr, refCenter: r.center, refSizePx: 1 / r.mmPerPx, fingerCenter: { x: (seatPts.a.x + seatPts.b.x) / 2, y: (seatPts.a.y + seatPts.b.y) / 2 },
    refQuality: clamp(r.quality.coverage * 1.1, 0, 1) * clamp(r.quality.inlierFrac * 1.15, 0, 1) * (r.palmOdd ? 0.6 : 1),
    flatNz: nz, palmMm: r.palmMm ?? null,
    // landmark-based palm span in px (index MCP -> pinky MCP), for the hand-vs-reference scale cross-check
    palmPx: handGeometry(pose.landmarks)?.palmPx ?? null,
  };
  out.estimate = est;
  return out;
}

/** Final result from one or more samples. */
export function summarize(samples, finger = 'ring', extra = {}) {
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
  // legacy: the per-sample circumference median (includes per-frame knuckle logic) is the central value;
  // v2 (extra.central === 'width'): the size follows from the robust width / knuckle values themselves, so a
  // knuckle measurement that flickers between frames cannot flip the per-sample circumferences
  const C = extra.central === 'width' ? est.circumferenceMm : agg.value;
  const sigmaMm = C * Math.sqrt(K_SIGMA_REL ** 2 + sigmaRel ** 2);
  const eq = sizeEquivalents(C);
  const clampS = (v) => clamp(v, 5, 30);
  const pxPerMm = median(samples.map((s) => s.pxPerMm));
  const tiltDeg = median(samples.map((s) => s.tiltDeg));
  const refQuality = median(samples.map((s) => s.refQuality));
  const rawSpreadRel = samples.length > 2 ? agg.spread / agg.value : 0;
  const flatNz = median(samples.map((x) => x.flatNz ?? 1));
  let conf = confidenceFor({ sigmaRel: Math.max(sigmaRel, rawSpreadRel * 0.6), pxPerMm, tiltDeg, n: samples.length, refQuality, flatNz });
  // sizes at the far ends of the table are rare in adults and are the typical signature of a scale error
  // (wrong reference edge, wrong coin): never present them with more than low confidence
  const unusual = C < 47 || C > 70;
  if (unusual) conf = { score: Math.min(conf.score, 0.3), level: 'low' };
  // many frames thrown away as outliers: the kept ones agree, but the measurement itself was unstable
  const rawN = extra.rawN ?? samples.length;
  if (rawN > samples.length) {
    const sc = clamp(conf.score - 0.5 * (1 - samples.length / rawN), 0, 1);
    conf = { score: sc, level: sc >= 0.72 ? 'high' : sc >= 0.45 ? 'medium' : 'low' };
  }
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
    unusual,
    n: samples.length, rawN: extra.rawN ?? samples.length, spreadMm: agg.spread, pxPerMm, tiltDeg, flatNz, confidence: conf.level, confidenceScore: conf.score,
    finger,
  };
}

/**
 * Combine independent results (e.g. two live measurements after "Tekrar ölç"): circumference mean weighted by
 * each result's measurement precision; the stated spread is the larger of the formal error and the observed
 * disagreement. Rounding to a size happens only here, at the end.
 */
export function combineResults(list) {
  const rs = (list || []).filter((r) => r && Number.isFinite(r.circumferenceMm));
  if (!rs.length) return null;
  const w = rs.map((r) => 1 / Math.max(0.3, r.sigmaMeasMm || 1) ** 2);
  const sw = w.reduce((a, b) => a + b, 0);
  const C = rs.reduce((a, r, i) => a + w[i] * r.circumferenceMm, 0) / sw;
  const formal = Math.sqrt(1 / sw);
  const disagree = rs.length > 1 ? Math.sqrt(rs.reduce((a, r) => a + (r.circumferenceMm - C) ** 2, 0) / (rs.length - 1)) / Math.sqrt(rs.length) : 0;
  const measMm = Math.max(formal, disagree);
  const sigmaMm = Math.sqrt((C * K_SIGMA_REL) ** 2 + measMm ** 2);
  const eq = sizeEquivalents(C);
  const clampS = (v) => clamp(v, 5, 30);
  const lv = { low: 0, medium: 1, high: 2 }, names = ['low', 'medium', 'high'];
  const conf = names[Math.min(...rs.map((r) => lv[r.confidence] ?? 1))];
  const wm = (k) => { const v = rs.filter((r) => Number.isFinite(r[k])); return v.length ? v.reduce((a, r) => a + r[k], 0) / v.length : null; };
  return {
    ...rs[rs.length - 1],
    circumferenceMm: C, sigmaMm, sigmaMeasMm: measMm,
    sizeTR: clampS(eq.tr), sizeExact: eq.trExact,
    range: [clampS(Math.min(Math.round(C - sigmaMm - 40), eq.tr)), clampS(Math.max(Math.round(C + sigmaMm - 40), eq.tr))],
    diameterMm: eq.diameterMm, eu: eq.eu, us: eq.us, clamped: eq.tr < 5 || eq.tr > 30,
    widthMm: wm('widthMm'), knuckleMm: wm('knuckleMm'), pxPerMm: wm('pxPerMm'),
    n: rs.reduce((a, r) => a + (r.n || 1), 0), rawN: rs.reduce((a, r) => a + (r.rawN || r.n || 1), 0),
    confidence: conf, confidenceScore: Math.min(...rs.map((r) => r.confidenceScore ?? 0.5)),
    combined: rs.length, partial: false,
  };
}

/* ======================================================================================= stateful sizer */
/** Robust subset: samples within max(3 MAD, 2.5 %) of the median circumference. */
export function rejectOutliers(samples, key = 'circumferenceMm') {
  if (samples.length < 4) return samples.slice();
  const v = samples.map((x) => x[key]);
  const m = median(v), d = Math.max(1.4826 * mad(v, m) * 3, 0.025 * m);
  return samples.filter((x) => Math.abs(x[key] - m) <= d);
}

/** Live session timing used by js/ui-sizing.js (and the test harness): after softDeadlineMs a result is given
 *  from ≥ softMin samples; at timeoutMs from ≥ timeoutMin samples, otherwise the flow stops with a reason. */
export const LIVE_TIMING = { softDeadlineMs: 20000, softMin: 3, timeoutMs: 45000, timeoutMin: 3 };

/** Live completion rule (see createSizer): enough samples, and either consistent or simply many. */
export const LIVE_RULE = { minSamples: 8, consistentRel: 0.03, maxSamples: 14, slowAfterMs: 9000, slowMin: 5 };
/**
 * v2 rule (repeatability, see test/m_run.py): frames are cross-checked against each other before they count
 * (CROSS_CHECK), frames taken inside the placement template are preferred, and the session ends only when the
 * running median of the finger width has settled: the last `stableK` medians lie within `stableMm`.
 * maxSamples / maxMs cap the time; the 20 s / 45 s deadlines of the flow still apply on top.
 */
export const LIVE_RULE_V2 = { mode: 'v2', minSamples: 10, consistentRel: 0.035, stableK: 4, stableMm: 0.3, maxSamples: 24, maxMs: 15000, maxTiltDeg: 24, slowAfterMs: 12000, slowMin: 6 };
/**
 * Scan rule (2026-12): the customer first lays the card beside the hand, then moves the phone slowly over the
 * hand. Every frame sees the finger from another angle; each is corrected for its own oblique view, and the
 * spread of view angles also measures how flat this finger's cross-section is (see summarizeScan). Done when
 * the views cover the finger (straight above + at least two sides) and the running median has settled.
 */
export const SCAN_RULE = { mode: 'scan', minSamples: 16, consistentRel: 0.045, stableK: 4, stableMm: 0.3, maxSamples: 42, maxMs: 28000, maxTiltDeg: 32, slowAfterMs: 22000, slowMin: 8, centerTan: 0.2, centerMin: 3, sideMin: 2, sidesNeeded: 2, maxObliqueTan: MAX_OBLIQUE_TAN };
/** view sector of a sample: 'center' (camera roughly above the finger) or the image side the camera is on */
export function viewSector(sm, rule = SCAN_RULE) {
  if (!Number.isFinite(sm?.viewTan)) return null;
  if (sm.viewTan < rule.centerTan) return 'center';
  if (!Number.isFinite(sm.viewDir)) return null;
  const a = sm.viewDir, c = Math.cos(a), s2 = Math.sin(a);
  return Math.abs(c) >= Math.abs(s2) ? (c < 0 ? 'left' : 'right') : (s2 < 0 ? 'up' : 'down');
}
export function scanCoverage(samples, rule = SCAN_RULE) {
  const cnt = { center: 0, left: 0, right: 0, up: 0, down: 0 };
  for (const x of samples) { const k = viewSector(x, rule); if (k) cnt[k]++; }
  const sides = ['left', 'right', 'up', 'down'].filter((k) => cnt[k] >= rule.sideMin);
  const centerOk = cnt.center >= rule.centerMin;
  const frac = (Math.min(1, cnt.center / rule.centerMin) + Math.min(rule.sidesNeeded, sides.length) + (sides.length < rule.sidesNeeded ? Math.min(1, Math.max(...['left', 'right', 'up', 'down'].filter((k) => !sides.includes(k)).map((k) => cnt[k] / rule.sideMin))) * 0.5 : 0)) / (1 + rule.sidesNeeded);
  // the next view to ask for: above the finger first, then left / right (across the finger: they measure its depth)
  let next = null;
  if (!centerOk) next = 'center';
  else if (sides.length < rule.sidesNeeded) next = ['left', 'right', 'up', 'down'].filter((k) => !sides.includes(k)).sort((p, q) => (cnt[q] - cnt[p]) || (['left', 'right', 'up', 'down'].indexOf(p) - ['left', 'right', 'up', 'down'].indexOf(q)))[0];
  return { cnt, sides, centerOk, ok: centerOk && sides.length >= rule.sidesNeeded, frac: clamp(frac, 0, 1), next };
}
/**
 * Scan result: the per-frame widths were corrected with the anthropometric depth ratio; with views from several
 * angles the ratio of THIS finger can be fitted (flat width² = breadth² + depth²·tan²θ, weighted least squares)
 * and is blended half-and-half with the prior (the fit is noisy with few, similar views).
 */
export function fitDepthRatio(samples) {
  const v = samples.filter((x) => Number.isFinite(x.obliqueTan) && Number.isFinite(x.widthFlatMm));
  if (v.length < 10) return null;
  const X = v.map((x) => x.obliqueTan ** 2), Y = v.map((x) => x.widthFlatMm ** 2);
  const span = Math.max(...X) - Math.min(...X);
  if (span < 0.06) return null;
  const n = X.length, mx = X.reduce((a, b) => a + b, 0) / n, my = Y.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (X[i] - mx) ** 2; sxy += (X[i] - mx) * (Y[i] - my); }
  const B = sxy / sxx, A = my - B * mx;
  if (!(A > 0)) return null;
  const k = Math.sqrt(Math.max(0, B) / A);
  return { k, kUsed: clamp(0.5 * clamp(k, 0.55, 1.05) + 0.5 * FINGER_DEPTH_RATIO, 0.6, 1.0), span, n };
}
export function summarizeScan(samples, finger = 'ring', extra = {}) {
  if (!samples.length) return null;
  const fit = fitDepthRatio(samples);
  const k = fit ? fit.kUsed : FINGER_DEPTH_RATIO;
  const adj = samples.map((x) => (Number.isFinite(x.obliqueTan) && Number.isFinite(x.widthFlatMm)
    ? { ...x, widthMm: x.widthFlatMm * obliqueFactor(Math.min(x.obliqueTan, 1.2), k) } : x));
  const r = summarize(adj, finger, { ...extra, central: 'width' });
  if (r) { r.depthRatio = k; r.depthFit = fit; r.coverage = scanCoverage(samples).cnt; r.scan = true; }
  return r;
}

/** Within-session consistency (same hand, same reference => same palm size in mm and same finger/palm ratio). */
export const CROSS_CHECK = { palmRel: 0.06, ratioRel: 0.08, widthMadK: 3, widthMinRel: 0.025, minN: 5 };

/** Drop frames that disagree with the session: wrong reference scale (palm in mm), wrong finger edges (finger /
 *  palm px ratio), and plain width outliers (MAD). Returns the kept list (original order). */
export function crossCheck(list, cc = CROSS_CHECK) {
  if (list.length < cc.minN) return list.slice();
  let keep = list;
  const relFilter = (arr, get, tol) => {
    const v = arr.map(get).filter(Number.isFinite);
    if (v.length < cc.minN) return arr;
    const m = median(v);
    return arr.filter((x) => { const g = get(x); return !Number.isFinite(g) || Math.abs(g / m - 1) <= tol; });
  };
  keep = relFilter(keep, (x) => x.palmMm, cc.palmRel);
  keep = relFilter(keep, (x) => (x.palmPx ? x.widthPx / x.palmPx : NaN), cc.ratioRel);
  if (keep.length >= 4) {
    const w = keep.map((x) => x.widthMm), m = median(w);
    const d = Math.max(cc.widthMadK * 1.4826 * mad(w, m), cc.widthMinRel * m);
    keep = keep.filter((x) => Math.abs(x.widthMm - m) <= d);
  }
  return keep.length >= 3 ? keep : list.slice();
}
/** a frame taken with hand + reference roughly in the template and the phone roughly level */
const alignedSample = (x) => !x.fitHand || ((x.fitHand === 'ok' || x.fitHand === 'near') && (x.fitRef === 'ok' || x.fitRef === 'near') && !(x.tiltDeg > FIT_TOL.tilt.near));

/**
 * Live / photo sizing session.
 *   const s = createSizer({ refId:'try-1', finger:'ring', measureWidth, createWorkCanvas })
 *   s.feed({ imageData, source, pose, t }) -> { status, analysis, progress, done, result, n, target }
 *   s.photo({ imageData, source, pose })   -> same, one shot (fine sampling)
 *   s.finishEarly() -> result from what was collected (≥ 3 samples) or null (timeout path)
 *
 * Live (redesigned after field reports of "no measurement ever arrives" on a handheld phone): every frame
 * whose reference is found, finger edges measured, camera tilt ≤ MAX_TILT_DEG and hand not on its side is a
 * sample. There is NO stillness requirement (hand tremor moves a handheld frame several px each frame);
 * gross motion (reference jumped > 25 % of its size since the previous analysed frame -> motion blur) is
 * skipped. Done when ≥ minSamples samples agree within consistentRel (robust spread), or at maxSamples,
 * or after slowAfterMs with ≥ slowMin samples; the median after outlier rejection is the value and the
 * measured spread widens the stated range / lowers the confidence.
 */
export function createSizer(o = {}) {
  const ref = REFERENCES[o.refId] || REFERENCES['try-1'];
  const finger = o.finger || 'ring';
  const v2 = !(o.rule && o.rule.mode === 'legacy');
  const scan = !!(o.rule && o.rule.mode === 'scan');
  const rule = { ...(scan ? SCAN_RULE : v2 ? LIVE_RULE_V2 : LIVE_RULE), ...(o.rule || {}) };
  let medHist = [], stableInfo = '';
  const target = o.targetSamples || rule.minSamples;
  const wc = o.workCanvas || (o.createWorkCanvas ? o.createWorkCanvas() : null);
  let samples = [], prevRef = null, result = null, frames = 0, firstSampleT = null;
  let layout = o.layout || null;
  const counts = {};

  function status(an, moving) {
    const c = an.checks;
    const blocker = an.ok ? (moving ? 'moving' : null) : an.reason || 'no-ref';
    return {
      hand: c.hand, ref: c.ref, flat: c.flat, level: c.level, edges: c.edges, steady: !moving,
      reason: an.reason || null, blocker, refReason: an.refReason || an.ref?.reason || null,
      tiltDeg: an.ref?.ok ? an.ref.tiltDeg : null, pxPerMm: an.ref?.ok ? 1 / an.ref.mmPerPx : null,
      widthSource: an.widthSource || null, flatNz: an.flatNz ?? null,
    };
  }
  function spreadRel(list) {
    if (list.length < 3) return 1;
    const v = list.map((x) => x.circumferenceMm);
    const m = median(v);
    return (1.4826 * mad(v, m)) / m;
  }
  /** v2: the frames the result is computed from */
  function pool() {
    const kept = crossCheck(samples);
    const al = kept.filter(alignedSample);
    return al.length >= Math.min(rule.minSamples, Math.max(3, kept.length * 0.5)) ? al : kept;
  }
  function finalize() {
    if (scan) {
      const keep = crossCheck(samples);
      const r = summarizeScan(keep.length >= 3 ? keep : samples, finger, { rawN: samples.length });
      if (r) r.stable = stableInfo;
      return r;
    }
    if (v2) {
      const keep = pool();
      const r = summarize(keep.length >= 3 ? keep : samples, finger, { rawN: samples.length, central: 'width' });
      if (r) { r.aligned = keep.filter(alignedSample).length; r.stable = stableInfo; }
      return r;
    }
    const keep = rejectOutliers(samples);
    return summarize(keep.length >= 3 ? keep : samples, finger, { rawN: samples.length });
  }

  return {
    ref, finger, target, rule,
    get samples() { return samples.slice(); },
    get result() { return result; },
    get counts() { return { ...counts }; },
    reset() { samples = []; prevRef = null; result = null; frames = 0; firstSampleT = null; medHist = []; stableInfo = ''; for (const k in counts) delete counts[k]; },
    get stableInfo() { return stableInfo; },
    /** placement template (templateLayout) the frames are judged against; null = no template */
    setLayout(l) { layout = l || null; },
    get layout() { return layout; },
    feed({ imageData, source, pose, t = 0 }) {
      frames++;
      const an = analyzeFrame({ imageData, source, pose, ref, finger, measureWidth: o.measureWidth, workCanvas: wc, fine: false });
      an.widthSource = pose?.widthSource || null;
      const fit = layout ? templateFit(layout, pose?.landmarks || null, an.ref) : null;
      let moving = false;
      // v2: a very oblique reference estimate (> maxTiltDeg) is more often a wrong corner / ellipse than a real
      // view, and those frames produced the ±10-size outliers of the repeatability test: not a sample
      if (v2 && an.ok && an.sample.tiltDeg > rule.maxTiltDeg) { an.ok = false; an.reason = 'not-level'; an.checks.level = false; }
      // scan: a finger seen from too far to the side (correction > ~25 %) is not used
      if (scan && an.ok && an.sample.obliqueTan > rule.maxObliqueTan) { an.ok = false; an.reason = 'oblique'; }
      if (an.ok) {
        const sm = an.sample;
        if (fit) { sm.fitScore = fit.score; sm.fitHand = fit.hand.state; sm.fitRef = fit.ref.state; sm.handScale = fit.hand.scale ?? null; }
        const sizePx = sm.refSizePx * (ref.kind === 'card' ? ref.widthMm : ref.diameterMm);
        if (prevRef && t - prevRef.t < 400) moving = hyp(sm.refCenter.x - prevRef.c.x, sm.refCenter.y - prevRef.c.y) > 0.25 * sizePx;
        prevRef = { c: sm.refCenter, t };
        if (!moving) {
          sm.t = t;
          samples.push(sm);
          if (firstSampleT == null) firstSampleT = t;
        }
      } else if (an.ref?.ok) prevRef = { c: an.ref.center, t };
      const key = an.ok ? (moving ? 'moving' : 'ok') : an.reason || 'no-ref';
      counts[key] = (counts[key] || 0) + 1;
      const n = samples.length;
      let done;
      let cover = null;
      if (scan) {
        const P = crossCheck(samples);
        if (an.ok && !moving && P.length) {
          medHist.push(median(P.map((x) => x.widthMm)));
          if (medHist.length > 12) medHist.shift();
        }
        const lastK = medHist.slice(-rule.stableK);
        const settle = lastK.length >= rule.stableK ? Math.max(...lastK) - Math.min(...lastK) : Infinity;
        stableInfo = Number.isFinite(settle) ? `medyan oynaması ${settle.toFixed(2)} mm` : '';
        cover = scanCoverage(P, rule);
        const stable = cover.ok && P.length >= rule.minSamples && settle <= rule.stableMm && spreadRel(P) <= rule.consistentRel;
        const capped = n >= rule.maxSamples || (cover.ok && firstSampleT != null && t - firstSampleT >= rule.maxMs && P.length >= rule.slowMin);
        done = !result && (stable || capped);
      } else if (v2) {
        const P = pool();
        if (an.ok && !moving && P.length) {
          medHist.push(median(P.map((x) => x.widthMm)));
          if (medHist.length > 12) medHist.shift();
        }
        const lastK = medHist.slice(-rule.stableK);
        const settle = lastK.length >= rule.stableK ? Math.max(...lastK) - Math.min(...lastK) : Infinity;
        stableInfo = Number.isFinite(settle) ? `medyan oynaması ${settle.toFixed(2)} mm` : '';
        const stable = P.length >= rule.minSamples && settle <= rule.stableMm && spreadRel(P) <= rule.consistentRel;
        const capped = n >= rule.maxSamples || (firstSampleT != null && t - firstSampleT >= rule.maxMs && P.length >= rule.slowMin);
        done = !result && (stable || capped);
      } else {
        const consistent = n >= rule.minSamples && spreadRel(rejectOutliers(samples)) <= rule.consistentRel;
        const slow = n >= rule.slowMin && firstSampleT != null && t - firstSampleT >= rule.slowAfterMs;
        done = !result && (consistent || n >= rule.maxSamples || slow);
      }
      if (done) result = finalize();
      const progress = scan && cover ? Math.min(result ? 1 : 0.99, 0.5 * Math.min(1, n / rule.minSamples) + 0.5 * cover.frac) : Math.min(1, n / rule.minSamples);
      return { status: status(an, moving), analysis: an, fit, progress, done: !!result, result, frames, n, target: rule.minSamples, cover };
    },
    /** timeout path: a result from what was collected (lower confidence, wider range), or null */
    finishEarly(min = 3) {
      if (result) return result;
      if (samples.length < min) return null;
      result = finalize();
      result.partial = true;
      // few frames: the spread is barely known -> one more size of margin each side, never "high"
      result.range = [clamp(result.range[0] - 1, 5, 30), clamp(result.range[1] + 1, 5, 30)];
      // repeatability test (test/m_run.py): results from < 10 frames were within ±1.5 sizes of the truth in only
      // ~35 % of sessions (65 % with ≥ 10), so a partial result is always 'low' and says so
      result.confidence = 'low'; result.confidenceScore = Math.min(result.confidenceScore, 0.4);
      return result;
    },
    photo({ imageData, source, pose, otherHands = null }) {
      const an = analyzeFrame({ imageData, source, pose, ref, finger, measureWidth: o.measureWidth, workCanvas: wc, fine: true, otherHands });
      an.widthSource = pose?.widthSource || null;
      samples = an.ok ? [an.sample] : [];
      result = an.ok ? summarize(samples, finger) : null;
      return { status: status(an, false), analysis: an, progress: an.ok ? 1 : 0, done: an.ok, result, n: samples.length, target: 1 };
    },
  };
}

/* ======================================================================================= planar pose */
/**
 * Rigid pose of a flat rectangle (w × h mm) from its 4 image corners with a pinhole camera (focal f,
 * principal point = image centre): 6 parameters fitted to 8 corner coordinates (Gauss-Newton), instead of
 * the exact 8-parameter homography. The homography is exact at the corners but extrapolates corner noise
 * badly: ±2 px of corner noise moves the scale 250 px away from the card by 2–6 %; the rigid pose
 * roughly halves that. Returns { H (image -> plane mm, row-major 9), tiltDeg, rmsPx } or null.
 */
export function planarPose(corners, wMm, hMm, geo) {
  const obj = [[0, 0], [wMm, 0], [wMm, hMm], [0, hMm]];
  const H0 = homography(obj.map(([x, y]) => ({ x, y })), corners); // plane -> image
  if (!H0) return null;
  const f = geo.f, cx = geo.cx, cy = geo.cy;
  const col = (j) => [(H0[j] - cx * H0[6 + j]) / f, (H0[3 + j] - cy * H0[6 + j]) / f, H0[6 + j]];
  let b1 = col(0), b2 = col(1), b3 = col(2);
  const lam = 2 / (hyp(...b1) + hyp(...b2));
  let r1 = b1.map((v) => v * lam), r2 = b2.map((v) => v * lam), t = b3.map((v) => v * lam);
  if (t[2] < 0) { r1 = r1.map((v) => -v); r2 = r2.map((v) => -v); t = t.map((v) => -v); }
  // orthonormalise (symmetric): average the two directions' error
  const nr = (v) => { const L = hyp(...v) || 1; return v.map((x) => x / L); };
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  r1 = nr(r1); r2 = nr(r2);
  const bis = nr(r1.map((v, i) => v + r2[i])), r3 = nr(crs(r1, r2)), perp = nr(crs(r3, bis));
  const s2 = Math.SQRT1_2;
  r1 = bis.map((v, i) => s2 * (v - perp[i])); r2 = bis.map((v, i) => s2 * (v + perp[i]));
  let R = [r1, r2, crs(r1, r2)]; // columns
  // Rodrigues vector from R (columns c0,c1,c2 -> matrix M[i][j] = R[j][i])
  const M = [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];
  const tr = M[0][0] + M[1][1] + M[2][2];
  const ang = Math.acos(clamp((tr - 1) / 2, -1, 1));
  let rv = [0, 0, 0];
  if (ang > 1e-6) { const k = ang / (2 * Math.sin(ang)); rv = [(M[2][1] - M[1][2]) * k, (M[0][2] - M[2][0]) * k, (M[1][0] - M[0][1]) * k]; }
  const rot = (v) => {
    const th = hyp(...v);
    if (th < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const k = v.map((x) => x / th), c = Math.cos(th), s = Math.sin(th), C = 1 - c;
    return [[c + k[0] * k[0] * C, k[0] * k[1] * C - k[2] * s, k[0] * k[2] * C + k[1] * s],
      [k[1] * k[0] * C + k[2] * s, c + k[1] * k[1] * C, k[1] * k[2] * C - k[0] * s],
      [k[2] * k[0] * C - k[1] * s, k[2] * k[1] * C + k[0] * s, c + k[2] * k[2] * C]];
  };
  const proj = (p) => {
    const Mr = rot(p.slice(0, 3)), tt = p.slice(3);
    return obj.map(([X, Y]) => {
      const x = Mr[0][0] * X + Mr[0][1] * Y + tt[0], y = Mr[1][0] * X + Mr[1][1] * Y + tt[1], z = Mr[2][0] * X + Mr[2][1] * Y + tt[2];
      return [f * x / z + cx, f * y / z + cy];
    });
  };
  const resid = (p) => { const q = proj(p); const r = []; for (let i = 0; i < 4; i++) { r.push(q[i][0] - corners[i].x, q[i][1] - corners[i].y); } return r; };
  let p = [...rv, ...t];
  let r = resid(p), e = r.reduce((a, v) => a + v * v, 0);
  let mu = 1e-3;
  for (let it = 0; it < 40; it++) {
    const J = [];
    for (let j = 0; j < 6; j++) {
      const d = j < 3 ? 1e-6 : 1e-5 * Math.max(1, Math.abs(p[5]));
      const pp = p.slice(); pp[j] += d;
      const rr = resid(pp);
      J.push(rr.map((v, i) => (v - r[i]) / d));
    }
    const JtJ = [], g = [];
    for (let a = 0; a < 6; a++) {
      JtJ.push(Float64Array.from({ length: 6 }, (_, b) => J[a].reduce((acc, v, i) => acc + v * J[b][i], 0)));
      g.push(-J[a].reduce((acc, v, i) => acc + v * r[i], 0));
    }
    let improved = false;
    for (let tries = 0; tries < 8 && !improved; tries++) {
      const A = JtJ.map((row, a) => Float64Array.from(row, (v, b) => (a === b ? v * (1 + mu) + 1e-12 : v)));
      const dp = solve(A, Float64Array.from(g));
      if (!dp) { mu *= 10; continue; }
      const pn = p.map((v, i) => v + dp[i]);
      const rn = resid(pn), en = rn.reduce((acc, v) => acc + v * v, 0);
      if (en < e) { const rel = (e - en) / (e + 1e-12); p = pn; r = rn; e = en; mu = Math.max(1e-7, mu / 5); improved = true; if (rel < 1e-7) it = 99; }
      else mu *= 10;
    }
    if (!improved) break;
  }
  const Mr = rot(p.slice(0, 3)), tt = p.slice(3);
  if (!(tt[2] > 0)) return null;
  // plane -> image: K [r1 r2 t]
  const Hp = [
    f * Mr[0][0] + cx * Mr[2][0], f * Mr[0][1] + cx * Mr[2][1], f * tt[0] + cx * tt[2],
    f * Mr[1][0] + cy * Mr[2][0], f * Mr[1][1] + cy * Mr[2][1], f * tt[1] + cy * tt[2],
    Mr[2][0], Mr[2][1], tt[2]];
  const Hi = invert3(Hp);
  if (!Hi) return null;
  const k = Hi[8];
  return { H: Hi.map((v) => v / k), tiltDeg: (Math.acos(clamp(Math.abs(Mr[2][2]), 0, 1)) * 180) / Math.PI, rmsPx: Math.sqrt(e / 8), distMm: tt[2] };
}
export const _cardDbg = { scoreQuad, edgeSegments, mergeCollinear, supportMap, sideSupport, planeGeometry };

/* ======================================================================================= placement template
 * A stylised back-of-the-hand silhouette (fingers up, slightly spread) plus a slot for the reference, drawn on
 * the stage like a document-scanner frame. The customer puts hand and card / coin where the template shows, so
 * every session sees the scene from a similar distance and angle (similar px/mm, similar perspective).
 *
 * Geometry is in MILLIMETRES of an average adult hand (hand length wrist crease -> middle fingertip ≈ 190 mm,
 * MediaPipe wrist(0) -> middle MCP(9) ≈ 82 mm, index MCP(5) -> pinky MCP(17) ≈ 61 mm, ring finger ≈ 18 mm),
 * so the card (85.60 × 53.98 mm) and coin slots are TRUE TO SCALE relative to the hand.
 * Coordinates: image space (x right, y down) of a RIGHT hand seen from above, back of the hand up: thumb on the
 * LEFT. Origin = MediaPipe landmark 0 (wrist). The left hand is the mirror image (x -> -x).
 */
const deg = Math.PI / 180;
/** finger specs: base (MCP landmark, mm), angle from "up" (deg, + = towards the pinky side), length MCP -> very tip,
 *  widths at base / tip, joint fractions for the PIP / DIP / TIP landmarks, web height (mm above the MCP) */
const TPL_FINGERS = {
  thumb: { base: [-19, -16], ang: -41, len: 82, w0: 27, w1: 19.5, j: [0.34, 0.63, 0.9], lm: [1, 2, 3, 4] },
  index: { base: [-24, -78], ang: -9, len: 97, w0: 19.5, w1: 15.5, j: [0.46, 0.74, 0.94], lm: [5, 6, 7, 8] },
  middle: { base: [0, -82], ang: -1, len: 108, w0: 20, w1: 16, j: [0.45, 0.74, 0.945], lm: [9, 10, 11, 12] },
  ring: { base: [19.5, -79], ang: 8, len: 100, w0: 18.5, w1: 15, j: [0.45, 0.74, 0.94], lm: [13, 14, 15, 16] },
  pinky: { base: [36, -70], ang: 18, len: 80, w0: 16, w1: 13, j: [0.44, 0.72, 0.93], lm: [17, 18, 19, 20] },
};
const TPL_WEB = 20; // finger webbing ≈ 20 mm above the MCP knuckle (dorsal view)
const fdir = (a) => [Math.sin(a * deg), -Math.cos(a * deg)];
const fnorm = (a) => [Math.cos(a * deg), Math.sin(a * deg)]; // towards the pinky side

/** 21 template landmarks (mm, right hand, origin wrist). */
export function templateLandmarks() {
  const L = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  for (const f of Object.values(TPL_FINGERS)) {
    const d = fdir(f.ang);
    if (f.lm[0] === 1) {
      L[1] = { x: f.base[0], y: f.base[1] };
      f.j.forEach((t, i) => { L[f.lm[i + 1]] = { x: f.base[0] + d[0] * f.len * t, y: f.base[1] + d[1] * f.len * t }; });
    } else {
      L[f.lm[0]] = { x: f.base[0], y: f.base[1] };
      f.j.forEach((t, i) => { L[f.lm[i + 1]] = { x: f.base[0] + d[0] * f.len * t, y: f.base[1] + d[1] * f.len * t }; });
    }
  }
  return L;
}

function fingerSide(f, sgn, t0, t1, n = 7) {
  const d = fdir(f.ang), nn = fnorm(f.ang), pts = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + (t1 - t0) * (i / n);
    const u = clamp(t / f.len, 0, 1);
    // gentle taper with slight joint bulges (PIP / DIP) so the fingers read as fingers, not tubes
    const w = f.w0 + (f.w1 - f.w0) * u + 0.9 * Math.exp(-(((u - f.j[0]) / 0.06) ** 2)) + 0.5 * Math.exp(-(((u - f.j[1]) / 0.05) ** 2));
    pts.push([f.base[0] + d[0] * t + sgn * nn[0] * w / 2, f.base[1] + d[1] * t + sgn * nn[1] * w / 2]);
  }
  return sgn > 0 ? pts.reverse() : pts;
}
function fingerTip(f, n = 8) {
  const d = fdir(f.ang), nn = fnorm(f.ang), r = f.w1 / 2;
  const c = [f.base[0] + d[0] * (f.len - r), f.base[1] + d[1] * (f.len - r)];
  const pts = [];
  for (let i = 1; i < n; i++) {
    const a = Math.PI * (i / n); // from -n through d to +n
    pts.push([c[0] - nn[0] * r * Math.cos(a) + d[0] * r * Math.sin(a), c[1] - nn[1] * r * Math.cos(a) + d[1] * r * Math.sin(a)]);
  }
  return pts;
}

/** Outline polygon (mm, right hand) from the left forearm edge around the fingers to the right forearm edge. */
export function templateOutlinePoints(forearmMm = 70) {
  const F = TPL_FINGERS;
  const P = [];
  const add = (arr) => { for (const p of arr) P.push(p); };
  // forearm + thenar (thumb side, left)
  add([[-28, forearmMm], [-28.5, 36], [-30, 23], [-31.8, 11], [-33, 0]]);
  // thumb: outer side up, tip, inner side down to the thumb-index web
  add(fingerSide(F.thumb, -1, 7, F.thumb.len - F.thumb.w1 / 2));
  add(fingerTip(F.thumb));
  add(fingerSide(F.thumb, 1, 40, F.thumb.len - F.thumb.w1 / 2));
  P.push([-33.5, -61]); // web thumb–index (rounded)
  const order = ['index', 'middle', 'ring', 'pinky'];
  for (let i = 0; i < order.length; i++) {
    const f = F[order[i]];
    const tL = i === 0 ? 5 : TPL_WEB, tR = i === order.length - 1 ? 14 : TPL_WEB;
    add(fingerSide(f, -1, tL, f.len - f.w1 / 2));
    add(fingerTip(f));
    add(fingerSide(f, 1, tR, f.len - f.w1 / 2));
    if (i < order.length - 1) {
      // web between this finger and the next: just below the two side ends
      const a = P[P.length - 1], g = F[order[i + 1]];
      const b = fingerSide(g, -1, TPL_WEB, TPL_WEB + 1, 1)[0];
      P.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 3.5]);
    }
  }
  // ulnar (pinky side) palm edge, wrist, forearm
  add([[46.5, -57], [46, -38], [42.5, -19], [36, -3], [30.5, 12], [28.5, 30], [28, forearmMm]]);
  return P;
}

/** Smooth SVG path through points (Catmull-Rom -> cubic Bézier), numbers rounded to 0.01 mm. */
export function smoothPath(P, closed = false, tension = 0.5) {
  const n = P.length;
  const r = (v) => Math.round(v * 100) / 100;
  const get = (i) => (closed ? P[(i + n) % n] : P[clamp(i, 0, n - 1)]);
  let d = `M${r(P[0][0])} ${r(P[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const k = tension / 3;
    const c1 = [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
    const c2 = [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
    d += `C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(p2[0])} ${r(p2[1])}`;
  }
  return closed ? d + 'Z' : d;
}

/** Ring seat marker of a finger (mm, right hand): the two edge points at ~55 % of the proximal phalanx. */
export function templateSeat(finger = 'ring') {
  const f = TPL_FINGERS[finger] || TPL_FINGERS.ring;
  // proximal phalanx just above the finger web, where a ring sits
  const t = finger === 'thumb' ? f.len * 0.5 : TPL_WEB + 8;
  const d = fdir(f.ang), nn = fnorm(f.ang);
  const w = f.w0 + (f.w1 - f.w0) * (t / f.len);
  const c = [f.base[0] + d[0] * t, f.base[1] + d[1] * t];
  return { a: { x: c[0] - nn[0] * w * 0.6, y: c[1] - nn[1] * w * 0.6 }, b: { x: c[0] + nn[0] * w * 0.6, y: c[1] + nn[1] * w * 0.6 }, c: { x: c[0], y: c[1] } };
}

/** ID-1 corner radius (ISO/IEC 7810: 2.88–3.48 mm). */
export const CARD_RADIUS_MM = 3.18;
/** Reference slot (mm, right hand, origin wrist) per layout, beside the pinky-side edge of the palm, as close to
 *  the ring finger's seat as it can be without touching the hand: the scale is transferred from the reference to
 *  the finger through the plane geometry, and the repeatability test (test/m_run.py) showed that a card ~190 mm
 *  away (an earlier layout: under the thumb, beside the forearm) let small corner / tilt errors grow into ±3–5
 *  sizes between sessions. Portrait: card upright (long side along the fingers); landscape: card lying. */
const TPL_SLOTS = {
  // beside the thumb, left of the index finger (where customers put it naturally), clear of the fingers
  // scan (2026-12): ahead of the fingertips, ~3 cm clear of them (the hand mask reaches ~2 cm past the
  // fingertip landmarks); in portrait this leaves room to move the phone sideways while hand + card stay in view
  portrait: { card: { cx: 12, cy: -246, w: 85.6, h: 53.98 }, coin: { cx: 14, cy: -230 } },
  landscape: { card: { cx: -100, cy: -128, w: 85.6, h: 53.98 }, coin: { cx: -74, cy: -118 } },
};
/** Fractions of the frame kept free: top (chips), bottom (message), sides. */
const TPL_MARGINS = { portrait: { t: 0.085, b: 0.14, s: 0.045 }, landscape: { t: 0.12, b: 0.15, s: 0.04 } };

/**
 * Template placed in a W × H source frame (image px).
 * @returns {{orient, side, sx, pxPerMm, origin:{x,y}, toPx(p), slot:{kind, cx, cy, w, h, r, rx, diameterMm?}, lm:[{x,y}] (px), palmLenPx, outline:string (mm path), seat}}
 */
export function templateLayout({ W, H, side = 'right', refId = 'card', finger = 'ring' }) {
  const ref = REFERENCES[refId] || REFERENCES.card;
  const orient = W >= H * 1.05 ? 'landscape' : 'portrait';
  const sx = side === 'left' ? -1 : 1;
  const sl = TPL_SLOTS[orient][ref.kind === 'card' ? 'card' : 'coin'];
  const outlinePts = templateOutlinePoints();
  // content bounding box (mm): hand (without the forearm tail) + slot (both slot kinds, so card and coin layouts
  // share one scale and the hand does not jump when the reference changes)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const grow = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (const [x, y] of outlinePts) if (y < 12) grow(x, y);
  const cs = TPL_SLOTS[orient].card;
  grow(cs.cx - cs.w / 2, cs.cy - cs.h / 2); grow(cs.cx + cs.w / 2, cs.cy + cs.h / 2);
  const M = TPL_MARGINS[orient];
  const availW = W * (1 - 2 * M.s), availH = H * (1 - M.t - M.b);
  const s = Math.min(availW / (x1 - x0), availH / (y1 - y0));
  // centre the content (mirrored for the left hand)
  const cxMm = (x0 + x1) / 2, cyMm = (y0 + y1) / 2;
  const origin = { x: W / 2 - sx * cxMm * s, y: H * M.t + availH / 2 - cyMm * s };
  const toPx = (p) => ({ x: origin.x + sx * p.x * s, y: origin.y + p.y * s });
  const lm = templateLandmarks().map(toPx);
  const c = toPx({ x: sl.cx, y: sl.cy });
  const slot = ref.kind === 'card'
    ? { kind: 'card', cx: c.x, cy: c.y, w: sl.w * s, h: sl.h * s, rx: CARD_RADIUS_MM * s, longPx: Math.max(sl.w, sl.h) * s, angle: sl.w >= sl.h ? 0 : Math.PI / 2 }
    : { kind: 'coin', cx: c.x, cy: c.y, r: (ref.diameterMm / 2) * s, diameterMm: ref.diameterMm, longPx: ref.diameterMm * s };
  const seat = templateSeat(finger);
  return {
    orient, side, sx, pxPerMm: s, origin, W, H, refId: ref.id, refKind: ref.kind, finger,
    toPx, lm, slot, palmLenPx: hyp(lm[9].x - lm[0].x, lm[9].y - lm[0].y),
    outline: smoothPath(outlinePts), outlinePts,
    seat: { a: toPx(seat.a), b: toPx(seat.b), c: toPx(seat.c) },
  };
}

/* ---------------------------------------------------------------------------------------- alignment */
/** Template fit tolerances (generous: the template is a guide). "ok" = aligned (green); "near" = close enough for
 *  the measurement to use the frame at full weight; beyond that frames are still used, with lower weight. */
export const FIT_TOL = {
  hand: { off: 0.32, scale: [0.86, 1.16], rot: 16, nearOff: 0.7, nearScale: [0.75, 1.33], nearRot: 30 },
  ref: { off: 0.5, scale: [0.84, 1.19], rot: 22, nearOff: 1.2, nearScale: [0.72, 1.4] },
  tilt: { ok: 14, near: 24 },
};
const HAND_FIT_IDX = [0, 1, 5, 9, 13, 17];
/** follow mode: hand size relative to the frame-filling template (distance to the phone) */
export const FOLLOW_SCALE = { ok: [0.5, 1.3], near: [0.38, 1.6] };

/** Similarity (scale, rotation, translation) between observed and template points. */
function similarityFit(obs, tpl) {
  const n = obs.length;
  let ox = 0, oy = 0, tx = 0, ty = 0;
  for (let i = 0; i < n; i++) { ox += obs[i].x; oy += obs[i].y; tx += tpl[i].x; ty += tpl[i].y; }
  ox /= n; oy /= n; tx /= n; ty /= n;
  let so = 0, st = 0, dot = 0, crs = 0;
  for (let i = 0; i < n; i++) {
    const ax = obs[i].x - ox, ay = obs[i].y - oy, bx = tpl[i].x - tx, by = tpl[i].y - ty;
    so += ax * ax + ay * ay; st += bx * bx + by * by;
    dot += bx * ax + by * ay; crs += bx * ay - by * ax;
  }
  const scale = Math.sqrt(so / Math.max(1e-9, st));
  const rot = Math.atan2(crs, dot);
  // residual after the fit, relative to the template size
  const c = Math.cos(rot), s2 = Math.sin(rot);
  let res = 0;
  for (let i = 0; i < n; i++) {
    const bx = tpl[i].x - tx, by = tpl[i].y - ty;
    const px = ox + scale * (c * bx - s2 * by), py = oy + scale * (s2 * bx + c * by);
    res += (px - obs[i].x) ** 2 + (py - obs[i].y) ** 2;
  }
  return { dx: ox - tx, dy: oy - ty, scale, rot, rms: Math.sqrt(res / n) / Math.max(1e-9, Math.sqrt(st / n) * scale) };
}

/**
 * How well hand and reference sit in the template.
 * @param layout templateLayout(...)
 * @param landmarks 21 hand landmarks (px) or null
 * @param refRes detectReference result (or null)
 * @returns {{hand:{state, offN, dx, dy, scale, rotDeg, wrongSide}, ref:{state, offN, dx, dy, scale, rotDeg}, tilt:{state, deg}, score}}
 *   state: 'none' | 'off' | 'near' | 'ok'
 */
export function templateFit(layout, landmarks, refRes) {
  const T = FIT_TOL;
  const out = { hand: { state: 'none' }, ref: { state: 'none' }, tilt: { state: 'none', deg: null }, score: 0 };
  if (!layout) return out;
  let slot = layout.slot;
  if (landmarks && landmarks.length >= 21) {
    const obs = HAND_FIT_IDX.map((i) => landmarks[i]);
    const tpl = HAND_FIT_IDX.map((i) => layout.lm[i]);
    const f = similarityFit(obs, tpl);
    if (layout.follow !== false) {
      // the template FOLLOWS the hand: no aligning the hand to an outline; only the distance (hand size) matters.
      // xf maps template px to image px (similarity about the template's centroid of the fit points).
      const tc = tpl.reduce((a, q) => ({ x: a.x + q.x / tpl.length, y: a.y + q.y / tpl.length }), { x: 0, y: 0 });
      const oc = { x: tc.x + f.dx, y: tc.y + f.dy };
      const c = Math.cos(f.rot) * f.scale, sn = Math.sin(f.rot) * f.scale;
      const xf = { a: c, b: sn, c: -sn, d: c, e: oc.x - (c * tc.x - sn * tc.y), f: oc.y - (sn * tc.x + c * tc.y), scale: f.scale, rot: f.rot };
      out.follow = xf;
      const mp = (q) => ({ x: xf.a * q.x + xf.c * q.y + xf.e, y: xf.b * q.x + xf.d * q.y + xf.f });
      const sc0 = mp({ x: slot.cx, y: slot.cy });
      slot = { ...slot, cx: sc0.x, cy: sc0.y, longPx: slot.longPx * f.scale, angle: (slot.angle || 0) + f.rot };
      out.slot = slot;
      const okS = (v, r) => v >= r[0] && v <= r[1];
      const mir = templateLayout({ W: layout.W, H: layout.H, side: layout.side === 'left' ? 'right' : 'left', refId: layout.refId, finger: layout.finger });
      const fm = similarityFit(obs, HAND_FIT_IDX.map((i) => mir.lm[i]));
      const h = { offN: 0, dx: 0, dy: 0, scale: f.scale, rotDeg: 0, shapeErr: f.rms, wrongSide: fm.rms < 0.6 * f.rms && f.rms > 0.12, follow: true };
      h.state = okS(f.scale, FOLLOW_SCALE.ok) ? 'ok' : okS(f.scale, FOLLOW_SCALE.near) ? 'near' : 'off';
      out.hand = h;
    }
  }
  if (out.hand.follow) {
    // reference: anywhere beside the hand is fine (the slot is a suggestion); only its size must suit the hand
  } else if (landmarks && landmarks.length >= 21) {
    const obs = HAND_FIT_IDX.map((i) => landmarks[i]);
    const tpl = HAND_FIT_IDX.map((i) => layout.lm[i]);
    const f = similarityFit(obs, tpl);
    // the other hand fits the mirrored template: compare the residual shape error
    const mir = templateLayout({ W: layout.W, H: layout.H, side: layout.side === 'left' ? 'right' : 'left', refId: layout.refId, finger: layout.finger });
    const fm = similarityFit(obs, HAND_FIT_IDX.map((i) => mir.lm[i]));
    const offN = hyp(f.dx, f.dy) / layout.palmLenPx;
    const rotDeg = (f.rot * 180) / Math.PI;
    const h = { offN, dx: f.dx / layout.palmLenPx, dy: f.dy / layout.palmLenPx, scale: f.scale, rotDeg, shapeErr: f.rms, wrongSide: fm.rms < 0.6 * f.rms && f.rms > 0.12 };
    const okS = (v, r) => v >= r[0] && v <= r[1];
    h.state = offN <= T.hand.off && okS(f.scale, T.hand.scale) && Math.abs(rotDeg) <= T.hand.rot ? 'ok'
      : offN <= T.hand.nearOff && okS(f.scale, T.hand.nearScale) && Math.abs(rotDeg) <= T.hand.nearRot ? 'near' : 'off';
    out.hand = h;
  }
  const r = refRes;
  if (r && (r.ok || r.corners || r.ellipse) && r.center) {
    const sl = slot;
    const dx = r.center.x - sl.cx, dy = r.center.y - sl.cy;
    const offN = hyp(dx, dy) / sl.longPx;
    let sizePx, rotDeg = 0;
    if (r.corners && r.corners.length === 4) {
      const c = r.corners;
      const e = [0, 1, 2, 3].map((i) => ({ x: c[(i + 1) % 4].x - c[i].x, y: c[(i + 1) % 4].y - c[i].y }));
      const l = e.map((v) => hyp(v.x, v.y));
      const longI = l[0] + l[2] >= l[1] + l[3] ? 0 : 1;
      sizePx = (l[longI] + l[longI + 2]) / 2;
      const v = e[longI];
      const ang = Math.atan2(v.y, v.x);
      // undirected axis difference to the slot's long axis (a card rotated by 180° fits the same slot)
      let d = Math.abs(ang - sl.angle) % Math.PI;
      d = Math.min(d, Math.PI - d);
      rotDeg = (d * 180) / Math.PI;
    } else if (r.ellipse) sizePx = 2 * r.ellipse.a;
    else sizePx = r.mmPerPx ? (sl.kind === 'card' ? REFERENCES.card.widthMm : sl.diameterMm) / r.mmPerPx : sl.longPx;
    const scale = sizePx / sl.longPx;
    const okS = (v, rr) => v >= rr[0] && v <= rr[1];
    const st = !r.ok ? 'off'
      : out.hand.follow ? (okS(scale, T.ref.nearScale) ? 'ok' : 'near')
      : offN <= T.ref.off && okS(scale, T.ref.scale) && rotDeg <= T.ref.rot ? 'ok'
        : offN <= T.ref.nearOff && okS(scale, T.ref.nearScale) ? 'near' : 'off';
    out.ref = { state: st, offN, dx: dx / sl.longPx, dy: dy / sl.longPx, scale, rotDeg, found: !!r.ok };
  }
  if (r && r.ok && Number.isFinite(r.tiltDeg)) out.tilt = { deg: r.tiltDeg, state: r.tiltDeg <= T.tilt.ok ? 'ok' : r.tiltDeg <= T.tilt.near ? 'near' : 'off' };
  const sc = { ok: 1, near: 0.6, off: 0.2, none: 0 };
  out.score = (sc[out.hand.state] + sc[out.ref.state] + (out.tilt.state === 'none' ? 0.5 : sc[out.tilt.state])) / 3;
  return out;
}
