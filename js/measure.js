// js/measure.js — pure geometry + finger-width measurement helpers (Agent A)
//
// No DOM access here: everything takes plain numbers / arrays / ImageData-like objects so it can be
// unit-tested (see test/a_measure_test.html).
//
// Coordinate convention (CONTRACT.md "image space"): source pixels of the UN-mirrored frame,
// +x right, +y down, +z away from the camera. This is a right-handed system (x × y = z).

// ---------------------------------------------------------------------------------------------
// Fingers
// ---------------------------------------------------------------------------------------------

/**
 * Landmark indices (MediaPipe hand model) for the ring segment of each finger: MCP -> PIP
 * (thumb: MCP -> IP), and `t`, the fraction of the way from MCP to PIP where the ring sits.
 * The MCP landmark is the knuckle joint centre; the visible proximal phalanx starts at the web
 * (~25-35 % along). 0.47 puts the ring just past the web (end-to-end check, test/e_run.py: at 0.43 the
 * band's distal edge sat on the web line in dorsal views, i.e. the ring looked pushed onto the knuckle).
 * `tm` is where the width is MEASURED (scan lines spread ±15 % of the segment around it): seen from
 * the back with spread fingers the interdigital web reaches ~45-50 % along, so scanning at the ring
 * position itself would often hit webbing; 0.6 is past the web on the same, nearly cylindrical,
 * phalanx (its taper over that distance is ~1-2 %, below the measurement noise).
 */
export const FINGERS = {
  thumb: { mcp: 2, pip: 3, dip: 4, t: 0.45, tm: 0.55, prev: null, next: 5 },
  index: { mcp: 5, pip: 6, dip: 7, t: 0.47, tm: 0.6, prev: 5, next: 9 },
  middle: { mcp: 9, pip: 10, dip: 11, t: 0.47, tm: 0.6, prev: 5, next: 13 },
  ring: { mcp: 13, pip: 14, dip: 15, t: 0.47, tm: 0.6, prev: 9, next: 17 },
  pinky: { mcp: 17, pip: 18, dip: 19, t: 0.47, tm: 0.6, prev: 13, next: 17 },
};

/**
 * Anthropometric width priors (ESTIMATES, adult hands, finger diameter at the ring position).
 *
 * Typical finger diameters at the ring seat (from ring-size distributions: women's ring finger
 * ~16-17 mm, men's ~18.5-19.5 mm; index/middle ~0.5-1 mm larger, pinky ~2 mm smaller, thumb ~3 mm larger):
 *   thumb ~20.5, index ~18, middle ~18.5, ring ~17.5, pinky ~15.5 mm.
 * MediaPipe joint-centre distances (rough averages over adult hands):
 *   proximal phalanx MCP->PIP: thumb (MCP->IP) ~32, index ~40, middle ~45, ring ~42, pinky ~33 mm
 *   palm width, index MCP(5) -> pinky MCP(17) joint centres: ~62 mm (hand breadth ~80 mm minus
 *   half a finger width on either side).
 * Ratios are diameter / length. Both are only estimates (±15 % between people). The two estimates
 * are combined with weight toward the LARGER one (0.65·max + 0.35·min): the typical failure is an
 * underestimate, because MediaPipe's depth is compressed, so a segment pointing toward the camera
 * (finger foreshortened, or palm seen edge-on) loses 3D length.
 */
export const WIDTH_PRIOR = {
  thumb: { perPhalanx: 0.64, perPalm: 0.33 },
  index: { perPhalanx: 0.45, perPalm: 0.29 },
  middle: { perPhalanx: 0.41, perPalm: 0.30 },
  ring: { perPhalanx: 0.42, perPalm: 0.282 },
  pinky: { perPhalanx: 0.47, perPalm: 0.25 },
};

// ---------------------------------------------------------------------------------------------
// Small vector helpers (arrays [x, y, z])
// ---------------------------------------------------------------------------------------------
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export function normalize(a, fallback = [0, 0, -1]) {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : fallback.slice();
}
/** Component of `v` perpendicular to unit vector `u`, normalised. */
export function perpTo(v, u, fallback) {
  return normalize(sub(v, scale(u, dot(v, u))), fallback);
}
/** Orthonormalise (axis, normal): axis normalised, normal made exactly perpendicular + unit. */
export function orthonormalize(axis, normal) {
  const a = normalize(axis, [0, -1, 0]);
  let n = perpTo(normal, a, null);
  if (!n || !Number.isFinite(n[0])) {
    // normal parallel to axis (degenerate): pick any perpendicular, preferring toward the camera
    n = perpTo([0, 0, -1], a, [1, 0, 0]);
  }
  return { axis: a, normal: n };
}

export function median(arr) {
  const n = arr.length;
  if (!n) return NaN;
  const s = Float64Array.from(arr).sort();
  return n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}
export function mad(arr, med = median(arr)) {
  return median(arr.map((v) => Math.abs(v - med)));
}

// ---------------------------------------------------------------------------------------------
// Landmarks -> pseudo-3D points in image space
// ---------------------------------------------------------------------------------------------

/**
 * Build 21 3D points in image-space pixels: x, y are the exact 2D image landmarks; z comes from
 * MediaPipe's metric world landmarks, rotated into the camera frame and scaled to pixels.
 *
 * World landmarks are only ROUGHLY camera-aligned (measured in test/a_tracker.html: mean cosine
 * between world-xy and image-xy bone directions 0.97-0.99 on most photos, but only ~0.8 on others),
 * so we do not just copy world z. Instead we fit, by linear least squares, the 2x3 matrix A with
 * img_xy ≈ A · world (both centred) — the weak-perspective camera s·R[0:2] — orthonormalise its rows
 * (symmetric Gram-Schmidt), take the third rotation row r3 = r1 × r2 (proper rotation, so the
 * hand's chirality is preserved) and set z = s · r3 · (world - world_wrist).
 * Falls back to MediaPipe's normalised z (same scale as x) when world landmarks are missing or the
 * fit is degenerate. z is reported relative to the wrist (0 at landmark 0), +z away from the camera.
 *
 * @param {{x,y,z}[]} lmNorm normalised image landmarks  @param {{x,y,z}[]|null} world  metres
 * @returns {{pts: number[][], pxPerMetre: number, fitResidualPx: number}}
 */
export function pseudo3D(lmNorm, world, W, H) {
  const n = lmNorm.length;
  const img = lmNorm.map((p) => [p.x * W, p.y * H]);
  const fallback = () => {
    const z0 = lmNorm[0].z;
    return { pts: img.map((p, i) => [p[0], p[1], (lmNorm[i].z - z0) * W]), pxPerMetre: NaN, fitResidualPx: NaN };
  };
  if (!world || world.length !== n) return fallback();
  let ix = 0, iy = 0, wx = 0, wy = 0, wz = 0;
  for (let i = 0; i < n; i++) {
    ix += img[i][0]; iy += img[i][1]; wx += world[i].x; wy += world[i].y; wz += world[i].z;
  }
  ix /= n; iy /= n; wx /= n; wy /= n; wz /= n;
  // normal equations: A = B · Mw^-1, Mw = Σ w wᵀ (3x3), B = Σ img wᵀ (2x3)
  const Mw = [0, 0, 0, 0, 0, 0, 0, 0, 0], B = [0, 0, 0, 0, 0, 0];
  const wc = [];
  for (let i = 0; i < n; i++) {
    const q = [world[i].x - wx, world[i].y - wy, world[i].z - wz];
    wc.push(q);
    const a = img[i][0] - ix, b = img[i][1] - iy;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) Mw[r * 3 + c] += q[r] * q[c];
      B[r] += a * q[r];
      B[3 + r] += b * q[r];
    }
  }
  const inv = inv3(Mw);
  if (!inv) return fallback();
  const A1 = [0, 0, 0], A2 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    for (let k = 0; k < 3; k++) {
      A1[c] += B[k] * inv[k * 3 + c];
      A2[c] += B[3 + k] * inv[k * 3 + c];
    }
  }
  const s1 = len(A1), s2 = len(A2);
  if (!(s1 > 0 && s2 > 0)) return fallback();
  // symmetric orthonormalisation of the two rows
  const n1 = scale(A1, 1 / s1), n2 = scale(A2, 1 / s2);
  const e1 = normalize(add(n1, n2)), e2 = normalize(sub(n1, n2));
  const r1 = scale(add(e1, e2), Math.SQRT1_2), r2 = scale(sub(e1, e2), Math.SQRT1_2);
  const r3 = cross(r1, r2);
  const s = 0.5 * (s1 + s2);
  let res = 0;
  for (let i = 0; i < n; i++) {
    const dx = s * dot(r1, wc[i]) - (img[i][0] - ix), dy = s * dot(r2, wc[i]) - (img[i][1] - iy);
    res += dx * dx + dy * dy;
  }
  const z0 = s * dot(r3, wc[0]);
  return {
    pts: img.map((p, i) => [p[0], p[1], s * dot(r3, wc[i]) - z0]),
    pxPerMetre: s,
    fitResidualPx: Math.sqrt(res / n),
  };
}

function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, Bc = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * Bc + c * C;
  if (!(Math.abs(det) > 1e-18)) return null;
  const k = 1 / det;
  return [
    A * k, -(b * i - c * h) * k, (b * f - c * e) * k,
    Bc * k, (a * i - c * g) * k, -(a * f - c * d) * k,
    C * k, -(a * h - b * g) * k, (a * e - b * d) * k,
  ];
}

// ---------------------------------------------------------------------------------------------
// Handedness / orientation
// ---------------------------------------------------------------------------------------------

/**
 * Anatomical hand from MediaPipe's handedness label, for an UN-mirrored frame.
 * Old MediaPipe docs say the label assumes a mirrored selfie image, but with the vendored
 * @mediapipe/tasks-vision HandLandmarker the label is ALREADY anatomical for un-mirrored input.
 * Verified empirically (test/a_tracker.html): right_hands.jpg (backs of two RIGHT hands) -> "Right",
 * its mirror image left_hands.jpg -> "Left", victory.jpg (palm of a right hand) -> "Right".
 * Kept as a function so the mapping lives in one place.
 */
export function anatomicalHandedness(mediapipeLabel) {
  return mediapipeLabel === 'Left' ? 'Left' : 'Right';
}

/**
 * Dorsal (back-of-hand) palm normal from wrist(0), index MCP(5), pinky MCP(17).
 * With v5 = P5-P0, v17 = P17-P0 in the right-handed image space:
 *   right hand: dorsal = v17 × v5 ; left hand: dorsal = v5 × v17.
 * (Check: back of a right hand facing the camera, fingers up -> thumb/index on the image left,
 *  v5 = (-a,-b,0), v17 = (c,-d,0), v17 × v5 has z = -(ad+bc) < 0: toward the camera. ✓)
 */
export function palmDorsalNormal(P, isRight) {
  const v5 = sub(P[5], P[0]);
  const v17 = sub(P[17], P[0]);
  // also use the MCP row (5 -> 17) with the middle finger base, which is more stable when the
  // wrist landmark is poorly placed (sleeves, cropping)
  const v9 = sub(P[9], P[0]);
  const across = sub(P[17], P[5]);
  const n1 = isRight ? cross(v17, v5) : cross(v5, v17);
  const n2 = isRight ? cross(across, v9) : cross(v9, across);
  return normalize(add(normalize(n1), normalize(n2)));
}

/**
 * Finger frame (axis, dorsal normal) for the ring segment of `finger`.
 * axis   = MCP -> PIP in pseudo-3D (captures foreshortening).
 * normal = blend of (a) the palm dorsal normal and (b) a local normal axis × (across-hand vector
 *          at this finger's MCP), sign-matched to (a); then made exactly perpendicular to axis.
 *          For the thumb the dorsal side (thumbnail) is rotated ~30° (THUMB_ROLL) about the thumb axis toward
 *          the radial side relative to the palm normal (approximation).
 */
export function fingerFrame(P, finger, isRight) {
  const f = FINGERS[finger] || FINGERS.ring;
  const axis = normalize(sub(P[f.pip], P[f.mcp]), [0, -1, 0]);
  const palmN = palmDorsalNormal(P, isRight);
  let n;
  if (finger === 'thumb') {
    const nPerp = perpTo(palmN, axis, [0, 0, -1]);
    // radial direction: from index MCP toward thumb MCP, perpendicular to the thumb axis
    const radial = perpTo(sub(P[2], P[5]), axis, [1, 0, 0]);
    const r2 = perpTo(sub(radial, scale(nPerp, dot(radial, nPerp))), axis, radial);
    const c = Math.cos(THUMB_ROLL), s = Math.sin(THUMB_ROLL);
    n = add(scale(nPerp, c), scale(r2, s));
  } else {
    const across = sub(P[f.next], P[f.prev]); // index -> pinky direction locally
    let local = normalize(cross(axis, across));
    if (dot(local, palmN) < 0) local = scale(local, -1);
    // The local normal depends on MediaPipe's per-knuckle depth, which is noisy: on a photo and its
    // mirror image the roll of the same finger differed by up to ~25° (test/e_run.py). Weight it less.
    n = add(scale(perpTo(palmN, axis, local), 0.65), scale(local, 0.35));
    const o = orthonormalize(axis, n);
    return { axis: o.axis, normal: shrinkRoll(o.axis, o.normal) };
  }
  return orthonormalize(axis, n);
}

/**
 * Soft dead zone on the finger's roll about its axis, measured from the "facing the camera" (or,
 * for a palm view, "facing away") direction. Small estimated rolls are mostly landmark-depth noise,
 * and a stone shifted sideways off the finger's visible centre line is very conspicuous, so rolls
 * below ~DEADZONE are pulled toward 0; larger rolls (hand turned sideways) are kept almost entirely,
 * and the correction fades out completely at ±90° (edge-on), so the result is continuous.
 *   θ' = θ − d·cos²θ·tanh(θ/d)
 * @param {number[]} axis unit, @param {number[]} n unit ⟂ axis   @returns {number[]} unit ⟂ axis
 */
export const ROLL_DEADZONE = 0.2; // rad (~11.5°)
export function shrinkRoll(axis, n, d0 = ROLL_DEADZONE) {
  const toCam = [0, 0, -1];
  const cr = sub(toCam, scale(axis, dot(toCam, axis)));
  const cl = len(cr);
  if (cl < 0.2) return n; // finger points (almost) at the camera: no meaningful reference
  const d = d0 * Math.min(1, (cl - 0.2) / 0.3);
  let r = scale(cr, 1 / cl);
  if (dot(n, r) < 0) r = scale(r, -1); // palm view: reference = facing away
  const b = cross(axis, r);
  const th = Math.atan2(dot(n, b), dot(n, r)); // in (-90°, 90°]
  const c = Math.cos(th);
  const th2 = th - d * c * c * Math.tanh(th / Math.max(1e-6, d));
  return normalize(add(scale(r, Math.cos(th2)), scale(b, Math.sin(th2))));
}

/**
 * Thumb: roll of the dorsal (nail) side away from the palm normal toward the radial side. Anatomically
 * ~60-90° with the hand flat, but in try-on photos the thumb is often abducted and turned toward the
 * camera (nail seen almost face-on in test/a_photo_*_dorsal.jpg), and a stone placed at 60° then
 * sticks out of the thumb's silhouette (still did at 45° on the left-dorsal photo, where the palm normal
 * adds its own tilt). A stone drawn a little too far "on top" looks plausible (rings do rotate), one
 * floating outside the thumb looks broken, so 30° is used.
 */
const THUMB_ROLL = Math.PI / 6;

/** Ring centre (2D px) on the segment MCP -> PIP at fraction t. */
export function ringCenter(P, finger) {
  const f = FINGERS[finger] || FINGERS.ring;
  const a = P[f.mcp], b = P[f.pip];
  return { x: a[0] + (b[0] - a[0]) * f.t, y: a[1] + (b[1] - a[1]) * f.t };
}

/**
 * Anthropometric prior of the apparent finger width in px. Uses TRUE 3D lengths (pseudo-3D), so a
 * foreshortened finger (pointing at the camera) does not shrink the prior: its apparent width does
 * not shrink either, only its projected length does.
 */
export function priorWidthPx(P, finger) {
  const f = FINGERS[finger] || FINGERS.ring;
  const r = WIDTH_PRIOR[finger] || WIDTH_PRIOR.ring;
  const phal = len(sub(P[f.pip], P[f.mcp]));
  const palm = len(sub(P[17], P[5]));
  const a = phal * r.perPhalanx, b = palm * r.perPalm;
  const width = a > 0 && b > 0 ? 0.65 * Math.max(a, b) + 0.35 * Math.min(a, b) : Math.max(a, b);
  return { width, fromPhalanx: a, fromPalm: b, phalanxPx: phal, palmPx: palm };
}

// ---------------------------------------------------------------------------------------------
// Image-based width measurement on a rectified strip
// ---------------------------------------------------------------------------------------------
//
// The tracker draws the source into a small working canvas with a transform so that the finger axis
// (projected) is vertical (+row = MCP->PIP) and each ROW is a scan line perpendicular to the
// projected axis, centred on the landmark line at column `cx`. Under (weak) perspective the
// silhouette width of a cylinder measured perpendicular to its PROJECTED axis equals its diameter,
// whatever its tilt toward the camera, so no foreshortening correction is needed for the scan; only
// a residual in-plane misalignment between the landmark axis and the real finger is corrected
// (from the slope of the edge midpoints).

const WY = 0.6; // luma weight in the colour distance (shading on a cylinder changes luma, not chroma)
const WC = 1.6; // chroma weight (skin vs background differs mostly in Cb/Cr)

/** Mean-free YCbCr of an RGB triple, 0..255 scale. */
function ycc(r, g, b) {
  return [
    0.299 * r + 0.587 * g + 0.114 * b,
    -0.168736 * r - 0.331264 * g + 0.5 * b,
    0.5 * r - 0.418688 * g - 0.081312 * b,
  ];
}

/**
 * Measure the finger width on a rectified strip.
 * @param {{data: Uint8ClampedArray, width: number, height: number}} img working ImageData
 * @param {object} p
 *   cx         column of the landmark line (finger centre guess)
 *   priorW     prior width in working px
 *   rows       optional array of row indices to use (default: all)
 *   rowPitch   distance between rows in working-x pixel units (strip may be anisotropic)
 * @returns {{ok, width, mid, slope, valid, total, spread, contrast, lines}}  widths in working px,
 *   slope = d(mid column)/d(row) in working units (divide by rowPitch for an isotropic tangent)
 */
export function measureStrip(img, { cx, priorW, rows = null, rowPitch = 1 }) {
  const { data, width: W, height: H } = img;
  const rowList = rows || Array.from({ length: H }, (_, i) => i);
  const half = Math.max(2, Math.round(0.15 * priorW));
  const c0 = Math.floor(cx); // pixel index containing the continuous column cx

  // Reference skin colour: median of the central band over all rows.
  const ys = [], cbs = [], crs = [];
  for (const r of rowList) {
    for (let x = c0 - half; x <= c0 + half; x++) {
      if (x < 0 || x >= W) continue;
      const o = (r * W + x) * 4;
      const q = ycc(data[o], data[o + 1], data[o + 2]);
      ys.push(q[0]); cbs.push(q[1]); crs.push(q[2]);
    }
  }
  const ref = [median(ys), median(cbs), median(crs)];
  // skin hue strength (Cr - Cb): stays about the same on the finger's shaded side (darker but more saturated),
  // while white / grey backgrounds and the hand's grey cast shadow are clearly lower
  const refHue = ref[2] - ref[1];
  const hueN = new Float32Array(W);

  const prof = new Float32Array(W);
  const sm = new Float32Array(W);
  // weighted colour channels of the current row (for the signed, local edge localisation)
  const ch = [new Float32Array(W), new Float32Array(W), new Float32Array(W)];
  const sig = new Float32Array(W);
  const lines = [];
  const kMin = Math.max(2, Math.floor(0.22 * priorW));
  const kMax = Math.min(Math.ceil(0.9 * priorW), W);
  const outWin = Math.max(3, Math.round(0.15 * priorW));

  for (const r of rowList) {
    // colour-distance profile along the row
    for (let x = 0; x < W; x++) {
      const o = (r * W + x) * 4;
      const q = ycc(data[o], data[o + 1], data[o + 2]);
      ch[0][x] = q[0] * WY; ch[1][x] = q[1] * WC; ch[2][x] = q[2] * WC;
      const dy = (q[0] - ref[0]) * WY, db = (q[1] - ref[1]) * WC, dr = (q[2] - ref[2]) * WC;
      prof[x] = Math.sqrt(dy * dy + db * db + dr * dr);
    }
    for (let x = 0; x < W; x++) {
      const a = prof[x > 0 ? x - 1 : 0], b = prof[x], c = prof[x < W - 1 ? x + 1 : W - 1];
      sm[x] = 0.25 * a + 0.5 * b + 0.25 * c;
    }
    // inner level and noise
    const inner = [];
    for (let x = c0 - half; x <= c0 + half; x++) if (x >= 0 && x < W) inner.push(sm[x]);
    const dIn = median(inner);
    const noise = mad(inner, dIn) * 1.4826 + 1.5;

    let L = findEdge(sm, ch, sig, c0, -1, kMin, kMax, outWin, dIn, noise, W);
    let R = findEdge(sm, ch, sig, c0, +1, kMin, kMax, outWin, dIn, noise, W);
    // neutral (white / grey) background: the finger's shaded side keeps the skin's hue while the background and
    // its cast shadow are grey. The colour step there is weak in luma, so the gradient edge often lands on the
    // lit -> shaded transition INSIDE the finger. Find the hue edge and use it when it lies further out.
    if (refHue > 12) {
      for (let x = 0; x < W; x++) hueN[x] = (ch[2][x] - ch[1][x]) / WC;
      const hl = hueEdge(hueN, c0, -1, kMin, kMax, outWin, refHue, W), hr = hueEdge(hueN, c0, +1, kMin, kMax, outWin, refHue, W);
      if (hl !== null && (!L.ok || hl < L.pos - 1)) L = { ok: true, pos: hl, contrast: Math.max(L.contrast || 0, 15), grad: L.grad, hue: true };
      if (hr !== null && (!R.ok || hr > R.pos + 1)) R = { ok: true, pos: hr, contrast: Math.max(R.contrast || 0, 15), grad: R.grad, hue: true };
    }
    const line = { row: r, left: L, right: R, ok: false, width: NaN, mid: NaN };
    if (L.ok && R.ok) {
      line.width = R.pos - L.pos;
      line.mid = 0.5 * (R.pos + L.pos);
      line.ok =
        line.width > 0.55 * priorW && line.width < 1.6 * priorW && Math.abs(line.mid - cx) < 0.3 * priorW;
    }
    lines.push(line);
  }

  const good = lines.filter((l) => l.ok);
  const total = lines.length;
  const res = { ok: false, width: NaN, mid: NaN, slope: 0, valid: good.length, total, spread: NaN, contrast: 0, lines, ref };
  if (good.length < Math.max(3, Math.ceil(total * 0.35))) return res;

  // Robust: keep lines within 2.5 MAD of the median width
  const wMed = median(good.map((l) => l.width));
  const wMad = mad(good.map((l) => l.width), wMed) * 1.4826 + 0.5;
  const kept = good.filter((l) => Math.abs(l.width - wMed) <= 2.5 * wMad);
  if (kept.length < 3) return res;

  // Midline slope (column offset per row) by least squares -> in-plane misalignment correction
  let sr = 0, sm2 = 0, srr = 0, srm = 0;
  for (const l of kept) { sr += l.row; sm2 += l.mid; srr += l.row * l.row; srm += l.row * l.mid; }
  const n = kept.length;
  const den = n * srr - sr * sr;
  let slope = den > 1e-9 ? (n * srm - sr * sm2) / den : 0;
  if (!Number.isFinite(slope) || Math.abs(slope / rowPitch) > 0.5) slope = 0; // implausible: ignore
  const slopeIso = slope / rowPitch;

  const w = median(kept.map((l) => l.width));
  res.width = w / Math.sqrt(1 + slopeIso * slopeIso);
  res.mid = median(kept.map((l) => l.mid));
  res.slope = slope;
  res.valid = kept.length;
  res.spread = (mad(kept.map((l) => l.width), w) * 1.4826) / w;
  res.contrast = median(kept.map((l) => Math.min(l.left.contrast, l.right.contrast)));
  res.ok = res.spread < 0.1;
  return res;
}

/**
 * Hue edge (see measureStrip): first position outward from c0 (offsets kMin..kMax) where the skin hue (Cr - Cb)
 * falls below 0.75 × the finger's, with a less saturated background (below 0.65 × the finger's hue)
 * over the next outWin pixels. Sub-pixel by linear interpolation. Null when none (warm background, another
 * finger, hand out of the strip).
 */
export function hueEdge(h, c0, dir, kMin, kMax, outWin, refHue, W) {
  const thr = 0.75 * refHue, bg = 0.65 * refHue;
  // start from skin: the hue must be skin-like all the way out to kMin (allowing a little noise)
  for (let k = Math.max(1, Math.floor(kMin * 0.6)); k <= kMax; k++) {
    const x = c0 + dir * k;
    if (x - dir < 0 || x - dir >= W || x < 0 || x >= W) return null;
    if (h[x] >= thr) continue;
    if (k < kMin) return null;
    // neutral background beyond
    let n = 0, nb = 0;
    for (let j = 1; j <= outWin; j++) {
      const y = x + dir * j;
      if (y < 0 || y >= W) break;
      n++; if (h[y] < bg) nb++;
    }
    if (n < 3 || nb < 0.8 * n) return null;
    const a = h[x - dir], b = h[x];
    const f = a - b > 1e-6 ? (a - thr) / (a - b) : 0.5;
    return x - dir + dir * f;
  }
  return null;
}

/**
 * Find one finger edge in one scan line, searching outward from `c0` in direction `dir` between
 * offsets kMin..kMax.
 *  1. coarse: strongest outward rise of the (unsigned) colour distance from the finger's centre
 *     colour, 4-px difference (tolerant to soft edges); contrast check against the inner level.
 *  2. fine: colours are projected on the LOCAL inside->outside colour direction (mean colour just
 *     inside vs just outside the coarse edge), giving a signed, monotonic step profile; the edge is
 *     the peak of its gradient, refined sub-pixel by a parabola. The gradient peak of a blurred step
 *     sits on the step whatever the levels, so darker cylinder shading at the finger's sides neither
 *     pulls the edge inward (dark backgrounds) nor, thanks to the signed projection, pushes it outward
 *     (bright backgrounds: shaded skin is darker than the centre, the background brighter, so an
 *     unsigned distance would dip to ~0 right at the edge).
 * @param sm   smoothed unsigned distance profile   @param ch  weighted [Y,Cb,Cr] channel rows
 * @param sig  scratch Float32Array(W)
 */
export function findEdge(sm, ch, sig, c0, dir, kMin, kMax, outWin, dIn, noise, W) {
  const at = (k) => sm[c0 + dir * k];
  const inside = (k) => { const x = c0 + dir * k; return x >= 0 && x < W; };
  let best = -Infinity, bestK = -1;
  for (let k = kMin; k <= kMax; k++) {
    if (!inside(k - 2) || !inside(k + 2)) break;
    const g = at(k + 2) - at(k - 2);
    if (g > best) { best = g; bestK = k; }
  }
  const out = { ok: false, pos: NaN, contrast: 0, grad: best };
  if (bestK < 0) return out;
  let dOut = -Infinity;
  for (let k = bestK; k <= bestK + outWin && inside(k); k++) dOut = Math.max(dOut, at(k));
  const contrast = dOut - dIn;
  out.contrast = contrast;
  if (!(contrast > Math.max(14, 5 * noise)) || best < 0.25 * contrast) return out;

  // local inside / outside mean colours
  const m = Math.max(2, Math.round(outWin / 2));
  const cin = [0, 0, 0], cout = [0, 0, 0];
  let nin = 0, nout = 0;
  for (let k = bestK - 2 - m; k <= bestK - 2; k++) {
    if (k < 0 || !inside(k)) continue;
    const x = c0 + dir * k;
    cin[0] += ch[0][x]; cin[1] += ch[1][x]; cin[2] += ch[2][x]; nin++;
  }
  for (let k = bestK + 2; k <= bestK + 2 + m; k++) {
    if (!inside(k)) break;
    const x = c0 + dir * k;
    cout[0] += ch[0][x]; cout[1] += ch[1][x]; cout[2] += ch[2][x]; nout++;
  }
  if (!nin || !nout) return out;
  const e = [cout[0] / nout - cin[0] / nin, cout[1] / nout - cin[1] / nin, cout[2] / nout - cin[2] / nin];
  const el = Math.hypot(e[0], e[1], e[2]);
  if (!(el > Math.max(10, 3 * noise))) return out;
  e[0] /= el; e[1] /= el; e[2] /= el;
  // signed step profile around the coarse edge (indices in k), lightly smoothed
  const k0 = Math.max(0, bestK - 6), k1 = bestK + Math.max(6, outWin + 2);
  for (let k = k0; k <= k1 && inside(k); k++) {
    const x = c0 + dir * k;
    sig[k] = ch[0][x] * e[0] + ch[1][x] * e[1] + ch[2][x] * e[2];
  }
  const S = (k) => {
    const a = inside(k - 1) && k - 1 >= k0 ? sig[k - 1] : sig[k];
    const b = inside(k + 1) && k + 1 <= k1 ? sig[k + 1] : sig[k];
    return 0.25 * a + 0.5 * sig[k] + 0.25 * b;
  };
  let gk = -1, gv = -Infinity;
  const G = (k) => S(k + 1) - S(k - 1);
  for (let k = Math.max(k0 + 2, bestK - 3); k <= Math.min(k1 - 2, bestK + 3); k++) {
    if (!inside(k + 2)) break;
    const g = G(k);
    if (g > gv) { gv = g; gk = k; }
  }
  if (gk < 0) return out;
  let off = 0;
  if (gk - 1 >= k0 + 2 && gk + 1 <= k1 - 2 && inside(gk + 3)) {
    const gm = G(gk - 1), gp = G(gk + 1);
    const den = gm - 2 * gv + gp;
    if (den < 0) off = clampNum((0.5 * (gm - gp)) / den, -0.5, 0.5);
  }
  let pos = gk + off;
  // Thin dark LINE instead of a step (contact crease between two touching fingers): the profile
  // rises and falls back. The boundary is the centre of the line, not its rising flank.
  let mk = -1, mv = -Infinity, kEnd = gk;
  for (let k = gk; k <= Math.min(k1 - 1, gk + outWin) && inside(k + 1); k++) {
    kEnd = k;
    const v = S(k);
    if (v > mv) { mv = v; mk = k; }
  }
  if (mk > gk && kEnd >= mk + 2) {
    const sIn = S(Math.max(k0 + 1, gk - 3));
    const sFar = S(kEnd);
    if (sFar < sIn + 0.5 * (mv - sIn) && mk - gk <= Math.max(3, outWin / 2)) {
      const a = S(mk - 1), b = S(mk + 1), den = a - 2 * mv + b;
      pos = mk + (den < 0 ? clampNum((0.5 * (a - b)) / den, -0.5, 0.5) : 0);
      out.line = true;
    }
  }
  out.pos = c0 + dir * pos + 0.5; // +0.5: pixel centres -> continuous coordinate
  out.ok = true;
  return out;
}

const clampNum = (v, a, b) => Math.min(b, Math.max(a, v));
