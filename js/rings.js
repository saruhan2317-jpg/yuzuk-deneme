// js/rings.js — procedural, parametric ring catalogue (Agent B)
// Units: millimetres. Ring local frame: hole axis = +Y (finger axis), top of ring / stone toward +Z, centred at origin.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ---------------------------------------------------------------------------------------------
// Metals
// `color` = swatch colour for the UI (sRGB css). `base` = physically based F0 albedo (linear RGB).
export const METALS = {
  'yellow-gold': { label: 'Sarı Altın',  color: '#e6c06a', base: [1.00, 0.63, 0.22], roughness: 0.13 },
  'rose-gold':   { label: 'Rose Altın',  color: '#e7a98f', base: [1.00, 0.55, 0.43], roughness: 0.13 },
  'white-gold':  { label: 'Beyaz Altın', color: '#dfe1e3', base: [0.80, 0.80, 0.80], roughness: 0.10 },
  'platinum':    { label: 'Platin',      color: '#cfcbc4', base: [0.68, 0.65, 0.61], roughness: 0.12 },
  'silver':      { label: 'Gümüş',       color: '#eceff1', base: [0.95, 0.94, 0.91], roughness: 0.10 },
};

// ---------------------------------------------------------------------------------------------
// Catalogue. Stone: diameterMm = girdle diameter (round) / length (oval, emerald) / side (princess).
// For 'pave' / 'eternity' settings diameterMm is the size of each small stone and carat is the total weight.
export const RINGS = [
  {
    id: 'alyans-2', name: 'Zarif Alyans 2 mm',
    description: 'İnce, konfor iç yüzeyli klasik alyans. Tek başına ya da tektaşla kombin için.',
    metal: 'yellow-gold', bandWidthMm: 2.0, bandThicknessMm: 1.5, profile: 'comfort', stone: null,
  },
  {
    id: 'alyans-5', name: 'Klasik Alyans 5 mm',
    description: 'Geleneksel 5 mm bombeli alyans, konfor iç yüzey, ayna cila.',
    metal: 'yellow-gold', bandWidthMm: 5.0, bandThicknessMm: 1.8, profile: 'comfort', stone: null,
  },
  {
    id: 'tektas-050', name: 'Tektaş Pırlanta 0,50 ct',
    description: '0,50 karat yuvarlak pırlanta (≈5,1 mm), 4 tırnaklı klasik tektaş.',
    metal: 'white-gold', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 5.1, carat: 0.50, color: '#ffffff', setting: 'prong', prongs: 4 },
  },
  {
    id: 'tektas-100', name: 'Tektaş Pırlanta 1,00 ct',
    description: '1 karat yuvarlak pırlanta (≈6,5 mm), 6 tırnak, bıçak sırtı gövde.',
    metal: 'platinum', bandWidthMm: 2.0, bandThicknessMm: 1.8, profile: 'knife',
    stone: { shape: 'round', diameterMm: 6.5, carat: 1.00, color: '#ffffff', setting: 'prong', prongs: 6 },
  },
  {
    id: 'halo-070', name: 'Halo Pırlanta',
    description: '0,70 ct merkez taş (≈5,7 mm) çevresinde küçük pırlantalardan ışıltılı halo.',
    metal: 'rose-gold', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 5.7, carat: 0.70, color: '#ffffff', setting: 'halo' },
  },
  {
    id: 'yarim-tur', name: 'Yarım Tur Pırlanta',
    description: 'Üst yarısı 1,5 mm pırlantalarla kaplı pavé yarım tur (toplam ≈0,25 ct).',
    metal: 'white-gold', bandWidthMm: 2.5, bandThicknessMm: 1.7, profile: 'flat',
    stone: { shape: 'round', diameterMm: 1.5, carat: 0.25, color: '#ffffff', setting: 'pave' },
  },
  {
    id: 'oval-safir', name: 'Oval Safir',
    description: '8×6 mm oval mavi safir (≈1,5 ct), kapalı (bezel) yuva, sarı altın.',
    metal: 'yellow-gold', bandWidthMm: 2.2, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 8.0, carat: 1.50, color: '#2346b8', setting: 'bezel' },
  },
  {
    id: 'erkek-7', name: 'Erkek Alyans 7 mm',
    description: 'Geniş, düz yüzeyli, pahlı kenarlı 7 mm erkek alyansı.',
    metal: 'platinum', bandWidthMm: 7.0, bandThicknessMm: 1.9, profile: 'flat', stone: null,
  },
];

// ---------------------------------------------------------------------------------------------
// Shared environment (PMREM of a slightly warmed RoomEnvironment). One per renderer.
const envCache = new WeakMap();
export function getEnvironment(renderer) {
  let tex = envCache.get(renderer);
  if (tex) return tex;
  const room = new RoomEnvironment();
  // Warm the room walls a little so gold keeps its warmth and metals don't read grey on video.
  room.traverse((o) => {
    if (o.isMesh && o.material && o.material.side === THREE.BackSide) o.material.color.setRGB(0.95, 0.9, 0.84);
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  tex = pmrem.fromScene(room, 0.03).texture;
  pmrem.dispose();
  room.dispose?.();
  envCache.set(renderer, tex);
  return tex;
}

// High-contrast "jeweller's light box" environment for gems: black surround + many small bright softboxes,
// so each flat facet reflects either a light or darkness -> crisp diamond contrast and sparkle.
const gemEnvCache = new WeakMap();
export function getGemEnvironment(renderer) {
  let tex = gemEnvCache.get(renderer);
  if (tex) return tex;
  const sc = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const dark = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
  dark.color.setRGB(0.05, 0.05, 0.055);
  const room = new THREE.Mesh(box, dark); room.scale.setScalar(40); sc.add(room);
  const mats = [];
  // deterministic pseudo-random panels on a sphere (golden-angle spiral)
  const N = 44;
  for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + 0.5) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    const m = new THREE.MeshBasicMaterial();
    const k = (i % 3 === 0) ? 9 : (i % 3 === 1 ? 4 : 1.6);
    m.color.setRGB(k, k * 0.98, k * 0.95);
    mats.push(m);
    const p = new THREE.Mesh(box, m);
    p.position.set(Math.cos(a) * r * 12, y * 12, Math.sin(a) * r * 12);
    p.lookAt(0, 0, 0);
    const sz = 2.6 + (i * 7 % 5) * 0.7;
    p.scale.set(sz, sz * (0.5 + (i % 4) * 0.4), 0.1);
    sc.add(p);
  }
  // a few faint coloured cards for a hint of "fire"
  const tints = [[1.6, 0.5, 0.3], [0.3, 0.6, 1.8], [0.4, 1.4, 0.6]];
  tints.forEach((c, i) => {
    const m = new THREE.MeshBasicMaterial(); m.color.setRGB(c[0], c[1], c[2]); mats.push(m);
    const p = new THREE.Mesh(box, m); const a = 1 + i * 2.1;
    p.position.set(Math.cos(a) * 11, 3 - i * 3, Math.sin(a) * 11); p.lookAt(0, 0, 0); p.scale.set(2, 2, 0.1); sc.add(p);
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  tex = pmrem.fromScene(sc, 0.0).texture;
  pmrem.dispose();
  box.dispose(); dark.dispose(); mats.forEach((m) => m.dispose());
  gemEnvCache.set(renderer, tex);
  return tex;
}

// Assign renderer-specific environment maps to a ring built by buildRing (gems get the light-box env).
export function applyEnvironment(group, renderer) {
  const gemEnv = getGemEnvironment(renderer);
  group.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) if (m.userData.gem) { m.envMap = gemEnv; m.needsUpdate = true; }
  });
  return group;
}

export function disposeEnvironments(renderer) {
  for (const cache of [envCache, gemEnvCache]) {
    const t = cache.get(renderer);
    if (t) { t.dispose(); cache.delete(renderer); }
  }
}

// Lights that complement the environment (sparkle highlights on facets and metal).
export function addStudioLights(scene) {
  const g = new THREE.Group();
  g.name = 'studio-lights';
  const key = new THREE.DirectionalLight(0xfff4e6, 2.2); key.position.set(0.5, 1.0, 1.2);
  const fill = new THREE.DirectionalLight(0xe8f0ff, 0.9); fill.position.set(-1.2, 0.3, 0.8);
  const rim = new THREE.DirectionalLight(0xffffff, 1.4); rim.position.set(0.2, -1.0, 0.6);
  g.add(key, fill, rim, key.target, fill.target, rim.target);
  g.add(new THREE.HemisphereLight(0xfff6ea, 0x40342a, 0.35));
  scene.add(g);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Materials
function metalMaterial(metalKey) {
  const m = METALS[metalKey] || METALS['yellow-gold'];
  const mat = new THREE.MeshPhysicalMaterial({
    metalness: 1.0, roughness: m.roughness, envMapIntensity: 1.25,
    clearcoat: 0.25, clearcoatRoughness: 0.06,
  });
  mat.color.setRGB(m.base[0], m.base[1], m.base[2], THREE.LinearSRGBColorSpace);
  return mat;
}

// A gem is drawn as two layers: an opaque mirror-like back-face layer (the pavilion's internal reflections,
// tinted by the stone colour; flat facets make it a kaleidoscope -> sparkle) and an additive front-face layer
// that only adds the surface (crown) reflections. No transmission pass needed; reads well over video.
function gemMaterials(cssColor) {
  const c = new THREE.Color(cssColor || '#ffffff');
  const hsl = {}; c.getHSL(hsl);
  const isWhite = hsl.s < 0.15 && hsl.l > 0.7;
  const back = new THREE.MeshPhysicalMaterial({
    side: THREE.BackSide, metalness: 1.0, roughness: 0.02, flatShading: true,
    envMapIntensity: isWhite ? 1.0 : 0.75,
    iridescence: isWhite ? 0.55 : 0.0, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 900,
  });
  if (isWhite) back.color.setRGB(0.92, 0.94, 0.98);
  else back.color.copy(c);
  const front = new THREE.MeshPhysicalMaterial({
    side: THREE.FrontSide, color: 0x000000, metalness: 0.0, roughness: 0.0, flatShading: true,
    ior: 2.42, specularIntensity: 1.0, clearcoat: 1.0, clearcoatRoughness: 0.0,
    envMapIntensity: 0.9, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, premultipliedAlpha: false,
  });
  if (!isWhite) {
    front.specularColor = new THREE.Color(1, 1, 1);
    front.ior = 1.77;
  }
  back.userData.gem = true; front.userData.gem = true;
  return { back, front, isWhite };
}

// ---------------------------------------------------------------------------------------------
// Band profiles (closed polygon in (r, y), CCW, starting mid inner surface) with fillets, revolved with LatheGeometry.
function fillet(poly, radii, seg = 6) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const P = poly[i], r = radii[i] || 0;
    if (r <= 0) { out.push(P); continue; }
    const A = poly[(i - 1 + n) % n], B = poly[(i + 1) % n];
    let ux = A[0] - P[0], uy = A[1] - P[1]; const la = Math.hypot(ux, uy); ux /= la; uy /= la;
    let vx = B[0] - P[0], vy = B[1] - P[1]; const lb = Math.hypot(vx, vy); vx /= lb; vy /= lb;
    const cos = Math.max(-1, Math.min(1, ux * vx + uy * vy));
    const half = Math.acos(cos) / 2;
    if (half < 1e-3 || half > Math.PI / 2 - 1e-3) { out.push(P); continue; }
    let d = r / Math.tan(half);
    const dMax = 0.48 * Math.min(la, lb);
    let rr = r;
    if (d > dMax) { d = dMax; rr = d * Math.tan(half); }
    let bx = ux + vx, by = uy + vy; const bl = Math.hypot(bx, by); bx /= bl; by /= bl;
    const h = rr / Math.sin(half);
    const cx = P[0] + bx * h, cy = P[1] + by * h;
    const s = [P[0] + ux * d, P[1] + uy * d], e = [P[0] + vx * d, P[1] + vy * d];
    let a0 = Math.atan2(s[1] - cy, s[0] - cx), a1 = Math.atan2(e[1] - cy, e[0] - cx);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= seg; k++) {
      const a = a0 + da * (k / seg);
      out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
  }
  return out;
}

function bandProfile(profile, Ri, w, t) {
  const b = w / 2;
  const pts = [], rad = [];
  const push = (r, y, f = 0) => { pts.push([r, y]); rad.push(f); };
  const N = 8;
  if (profile === 'flat') {
    // flat outer face, flat-ish inner face with a tiny comfort relief, small bevels on all four edges
    push(Ri, 0);
    push(Ri + 0.06 * t, -b, Math.min(0.25, 0.3 * t));
    push(Ri + t, -b, Math.min(0.3, 0.35 * t));
    push(Ri + t, b, Math.min(0.3, 0.35 * t));
    push(Ri + 0.06 * t, b, Math.min(0.25, 0.3 * t));
  } else if (profile === 'knife') {
    push(Ri, 0);
    push(Ri + 0.12 * t, -b, 0.22 * t);
    push(Ri + 0.55 * t, -b, 0.2 * t);
    push(Ri + t, 0, 0.12 * t);
    push(Ri + 0.55 * t, b, 0.2 * t);
    push(Ri + 0.12 * t, b, 0.22 * t);
  } else { // comfort (court): domed outside, gently rounded inside
    push(Ri, 0);
    for (let i = N - 1; i >= 1; i--) { const y = -b * i / N; push(Ri + 0.14 * t * (y / b) ** 2, y); }
    push(Ri + 0.14 * t, -b, Math.min(0.45 * t, 0.45 * b));
    push(Ri + 0.68 * t, -b, Math.min(0.45 * t, 0.45 * b));
    for (let i = -N + 1; i <= N - 1; i++) { const y = b * i / N; push(Ri + t * (0.68 + 0.32 * (1 - (y / b) ** 2)), y); }
    push(Ri + 0.68 * t, b, Math.min(0.45 * t, 0.45 * b));
    push(Ri + 0.14 * t, b, Math.min(0.45 * t, 0.45 * b));
    for (let i = N - 1; i >= 1; i--) { const y = b * i / N; push(Ri + 0.14 * t * (y / b) ** 2, y); }
  }
  const out = fillet(pts, rad, 7);
  out.push([out[0][0], out[0][1]]); // close
  return out.map(([r, y]) => new THREE.Vector2(r, y));
}

// outer radius of the band at y=0 (where stones sit)
function bandOuterTop(profile, Ri, t) { return Ri + t; }

// ---------------------------------------------------------------------------------------------
// Gem geometry. Gem frame: table normal = +Y, girdle in XZ plane at y=0.
// rings: [{ n, sx, sz, y, phase, outline }]; outline 'circle' | 'square' | 'octagon'
function outlinePoint(kind, theta, out) {
  const c = Math.cos(theta), s = Math.sin(theta);
  if (kind === 'square') {
    const m = Math.max(Math.abs(c), Math.abs(s));
    out[0] = c / m; out[1] = s / m;
  } else if (kind === 'octagon') {
    // rectangle (1 x 1 in normalised units) with 45° cut corners of 0.3, for emerald cut: ray-cast to polygon
    const k = 0.3;
    // |x|<=1, |z|<=1, |x|+|z| <= 2-k
    const m = Math.max(Math.abs(c), Math.abs(s), (Math.abs(c) + Math.abs(s)) / (2 - k));
    out[0] = c / m; out[1] = s / m;
  } else { out[0] = c; out[1] = s; }
  return out;
}

function octagonAngles() {
  // vertices of the emerald octagon (so rings align exactly on corners)
  const k = 0.3, v = [[1, 1 - k], [1 - k, 1], [-(1 - k), 1], [-1, 1 - k], [-1, -(1 - k)], [-(1 - k), -1], [1 - k, -1], [1, -(1 - k)]];
  return v.map(([x, z]) => Math.atan2(z, x));
}

function buildGemGeometry(rings, rx, rz, outline) {
  const tmp = [0, 0];
  const R = rings.map((rg) => {
    const verts = [];
    if (rg.n === 1) {
      verts.push({ a: 0, p: new THREE.Vector3(0, rg.y, 0) });
    } else {
      let angles;
      if (rg.angles) angles = rg.angles;
      else { angles = []; for (let i = 0; i < rg.n; i++) angles.push((i + (rg.phase || 0)) * 2 * Math.PI / rg.n); }
      for (const a0 of angles) {
        outlinePoint(outline, a0, tmp);
        const p = new THREE.Vector3(tmp[0] * rx * rg.s, rg.y, tmp[1] * rz * rg.s);
        let a = Math.atan2(p.z, p.x); if (a < 0) a += 2 * Math.PI;
        verts.push({ a, p });
      }
      verts.sort((u, v) => u.a - v.a);
    }
    return verts;
  });
  const pos = [];
  const center = new THREE.Vector3(0, (rings[0].y + rings[rings.length - 1].y) * 0.5, 0);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nrm = new THREE.Vector3(), cen = new THREE.Vector3();
  const tri = (a, b, c) => {
    e1.subVectors(b, a); e2.subVectors(c, a); nrm.crossVectors(e1, e2);
    if (nrm.lengthSq() < 1e-14) return;
    cen.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(center);
    if (nrm.dot(cen) < 0) { const t = b; b = c; c = t; }
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  // top cap
  const top = R[0];
  if (top.length > 2) {
    const c = new THREE.Vector3(0, rings[0].y, 0);
    for (let i = 0; i < top.length; i++) tri(c, top[i].p, top[(i + 1) % top.length].p);
  }
  for (let k = 0; k < R.length - 1; k++) {
    const A = R[k], B = R[k + 1];
    if (A.length === 1 || B.length === 1) {
      const apex = A.length === 1 ? A[0].p : B[0].p, ring = A.length === 1 ? B : A;
      for (let i = 0; i < ring.length; i++) tri(apex, ring[i].p, ring[(i + 1) % ring.length].p);
      continue;
    }
    const nA = A.length, nB = B.length;
    const ang = (arr, i) => arr[i % arr.length].a + (i >= arr.length ? 2 * Math.PI : 0);
    let i = 0, j = 0;
    while (i < nA || j < nB) {
      if (j >= nB || (i < nA && ang(A, i + 1) <= ang(B, j + 1))) {
        tri(A[i % nA].p, A[(i + 1) % nA].p, B[j % nB].p); i++;
      } else {
        tri(A[i % nA].p, B[(j + 1) % nB].p, B[j % nB].p); j++;
      }
    }
  }
  const bot = R[R.length - 1];
  if (bot.length > 2) {
    const c = new THREE.Vector3(0, rings[rings.length - 1].y, 0);
    for (let i = 0; i < bot.length; i++) tri(c, bot[i].p, bot[(i + 1) % bot.length].p);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Returns { geometry, crown, pavilion, girdle, rx, rz } (dimensions in mm). shape dims from stone spec.
function gemGeometry(shape, size, lowPoly = false) {
  if (shape === 'princess') {
    const h = size / 2; // half side
    const crown = 0.12 * size, pav = 0.7 * size, g = 0.02 * size;
    const n = 16;
    const rings = [
      { n, s: 0.74, y: crown, phase: 0.5 },
      { n, s: 0.90, y: crown * 0.45, phase: 0.5 },
      { n, s: 1.0, y: g / 2, phase: 0.5 },
      { n, s: 1.0, y: -g / 2, phase: 0.5 },
      { n, s: 0.72, y: -g / 2 - pav * 0.3, phase: 0.5 },
      { n: 8, s: 0.4, y: -g / 2 - pav * 0.65, phase: 0.5 },
      { n: 1, y: -g / 2 - pav },
    ];
    return { geometry: buildGemGeometry(rings, h, h, 'square'), crown, pavilion: pav, girdle: g, rx: h, rz: h };
  }
  if (shape === 'emerald') {
    const L = size, W = size * 0.72;
    const rx = W / 2, rz = L / 2;
    const crown = 0.1 * W, pav = 0.5 * W, g = 0.02 * W;
    const ang = octagonAngles();
    const rings = [
      { angles: ang, s: 0.66, y: crown },
      { angles: ang, s: 0.80, y: crown * 0.72 },
      { angles: ang, s: 0.91, y: crown * 0.38 },
      { angles: ang, s: 1.0, y: g / 2 },
      { angles: ang, s: 1.0, y: -g / 2 },
      { angles: ang, s: 0.82, y: -g / 2 - pav * 0.3 },
      { angles: ang, s: 0.6, y: -g / 2 - pav * 0.6 },
      { angles: ang, s: 0.3, y: -g / 2 - pav * 0.88 },
      { angles: ang, s: 0.08, y: -g / 2 - pav },
    ];
    return { geometry: buildGemGeometry(rings, rx, rz, 'octagon'), crown, pavilion: pav, girdle: g, rx, rz };
  }
  // round brilliant (and oval = scaled brilliant). size = diameter (round) or length (oval)
  let rx = size / 2, rz = size / 2;
  if (shape === 'oval') { rz = size / 2; rx = size * 0.75 / 2; }
  const D = 2 * Math.min(rx, rz) * 0.5 + (rx + rz) * 0.5; // effective diameter for proportions
  const crown = 0.155 * D, pav = 0.43 * D, g = 0.025 * D;
  const tableR = 0.57;
  const coneY = (r) => g / 2 + (crown - g / 2) * (1 - (r - tableR) / (1 - tableR));
  let rings;
  if (lowPoly) {
    rings = [
      { n: 8, s: tableR, y: crown },
      { n: 16, s: 1.0, y: g / 2, phase: 0 },
      { n: 8, s: 0.25, y: -g / 2 - pav * 0.75, phase: 0.5 },
      { n: 1, y: -g / 2 - pav },
    ];
  } else {
    const pavY = (r) => -g / 2 - pav * (1 - r);
    rings = [
      { n: 8, s: tableR, y: crown, phase: 0 },
      { n: 8, s: 0.80, y: coneY(0.80) + 0.03 * D, phase: 0.5 },
      { n: 32, s: 1.0, y: g / 2, phase: 0.25 },
      { n: 32, s: 1.0, y: -g / 2, phase: 0.25 },
      { n: 16, s: 0.62, y: pavY(0.62) - 0.035 * D, phase: 0.5 },
      { n: 8, s: 0.22, y: pavY(0.22) - 0.01 * D, phase: 0 },
      { n: 1, y: -g / 2 - pav },
    ];
  }
  return { geometry: buildGemGeometry(rings, rx, rz, 'circle'), crown, pavilion: pav, girdle: g, rx, rz };
}

// ---------------------------------------------------------------------------------------------
// Small geometry helpers (merge non-indexed position+normal geometries into one)
function mergeGeoms(list) {
  let count = 0;
  const parts = list.map((g) => { const ng = g.index ? g.toNonIndexed() : g; if (ng !== g) g.dispose(); count += ng.attributes.position.count; return ng; });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return m;
}

const _up = new THREE.Vector3(0, 1, 0);
function cylinderBetween(a, b, r0, r1 = r0, seg = 10) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  g.deleteAttribute('uv');
  const q = new THREE.Quaternion().setFromUnitVectors(_up, dir.normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}
function sphereAt(p, r, seg = 12) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.6 | 0));
  g.deleteAttribute('uv');
  g.translate(p.x, p.y, p.z);
  return g;
}
function torusXZ(radius, tube, y, sx = 1, sz = 1, seg = 64) {
  const g = new THREE.TorusGeometry(radius, tube, 8, seg);
  g.deleteAttribute('uv');
  g.rotateX(Math.PI / 2);
  g.scale(sx, 1, sz);
  g.translate(0, y, 0);
  return g;
}
function latheXZ(points, seg = 64, sx = 1, sz = 1) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.deleteAttribute('uv');
  g.scale(sx, 1, sz);
  return g;
}

function addGem(parent, geometry, mats, name) {
  const back = new THREE.Mesh(geometry, mats.back); back.name = name + '-back';
  const front = new THREE.Mesh(geometry, mats.front); front.name = name + '-front';
  front.renderOrder = 2;
  parent.add(back, front);
  return [back, front];
}

function addGemInstances(parent, geometry, mats, matrices, name) {
  const back = new THREE.InstancedMesh(geometry, mats.back, matrices.length);
  const front = new THREE.InstancedMesh(geometry, mats.front, matrices.length);
  matrices.forEach((m, i) => { back.setMatrixAt(i, m); front.setMatrixAt(i, m); });
  back.name = name + '-back'; front.name = name + '-front'; front.renderOrder = 2;
  back.computeBoundingSphere(); front.computeBoundingSphere();
  parent.add(back, front);
}

// ---------------------------------------------------------------------------------------------
// buildRing
export function buildRing(spec, innerDiameterMm = 17) {
  const group = new THREE.Group();
  group.name = 'ring:' + (spec.id || 'custom');
  const Ri = innerDiameterMm / 2;
  const w = spec.bandWidthMm || 2, t = spec.bandThicknessMm || 1.6;
  const metal = metalMaterial(spec.metal);
  const metalParts = [];

  // --- band
  const prof = bandProfile(spec.profile || 'comfort', Ri, w, t);
  const band = new THREE.LatheGeometry(prof, 128);
  band.deleteAttribute('uv');
  const bandMesh = new THREE.Mesh(band, metal);
  bandMesh.name = 'band';
  group.add(bandMesh);

  const Ro = bandOuterTop(spec.profile, Ri, t);
  const st = spec.stone;
  if (st) {
    const mats = gemMaterials(st.color);
    const setting = st.setting || 'prong';
    if (setting === 'pave' || setting === 'eternity') {
      buildPave(group, metalParts, mats, st, Ri, Ro, w, t, setting === 'eternity');
    } else {
      buildCentreStone(group, metalParts, mats, st, setting, Ro, w);
    }
  }
  if (metalParts.length) {
    const m = new THREE.Mesh(mergeGeoms(metalParts), metal);
    m.name = 'setting-metal';
    group.add(m);
  }

  group.userData.spec = spec;
  group.userData.innerDiameterMm = innerDiameterMm;
  group.userData.dispose = () => disposeObject(group);
  return group;
}

export function disposeObject(root) {
  const mats = new Set();
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m));
    if (o.isInstancedMesh) o.dispose?.();
  });
  mats.forEach((m) => m.dispose());
}

// Centre stone with prongs / bezel / halo. Built in gem frame (table +Y), then rotated so gem +Y -> ring +Z.
function buildCentreStone(group, metalParts, mats, st, setting, Ro, w) {
  const shape = st.shape || 'round';
  const size = st.diameterMm || 5;
  const gem = gemGeometry(shape, size);
  const { crown, pavilion: pav, girdle: g, rx, rz } = gem;
  const Rm = Math.max(rx, rz);
  const head = new THREE.Group();
  head.name = 'head';
  // gem frame -> ring frame: rotate +90° about X (gem +Y -> ring +Z, gem +Z -> ring -Y)
  head.rotation.x = Math.PI / 2;

  // Height: culet sits slightly inside the band top (cathedral-like low setting); bezel sits a bit lower.
  const culetSink = setting === 'bezel' ? 0.55 : 0.35;
  const zGirdle = Ro - culetSink + pav + g / 2 + (setting === 'halo' ? 0.25 : 0);
  head.position.set(0, 0, zGirdle);
  group.add(head);
  // band outer surface in gem frame at gem-x = x (band is a circle in ring XZ == gem XY plane)
  const bandY = (x) => Math.sqrt(Math.max(0, Ro * Ro - x * x)) - zGirdle;

  addGem(head, gem.geometry, mats, 'stone');
  const parts = [];

  if (setting === 'bezel') {
    const lip = Math.max(0.45, 0.07 * Rm);           // metal wall thickness
    const top = g / 2 + crown * 0.28;
    const bot = -g / 2 - pav * 0.55;
    const sx = rx / Rm, sz = rz / Rm;
    // collar (outer wall slightly flared to the base)
    parts.push(latheXZ([
      [Rm * 0.93, top - 0.05], [Rm * 0.985, top + 0.02], [Rm + lip * 0.8, top], [Rm + lip, top - 0.15],
      [Rm + lip * 0.9, bot + 0.2], [Rm * 0.78, bot - 0.1], [Rm * 0.6, bot], [Rm * 0.93, top - 0.05],
    ].map(([r, y]) => [r, y]), 96, sx, sz));
    // stem down into the band
    const stemTop = bot + 0.1, stemBot = bandY(Rm * 0.4) - 0.3;
    if (stemBot < stemTop) {
      parts.push(latheXZ([[Rm * 0.62, stemTop], [Rm * 0.55, stemBot], [Rm * 0.1, stemBot], [Rm * 0.1, stemTop], [Rm * 0.62, stemTop]], 48, sx, Math.min(sz, (w * 0.5) / (Rm * 0.62) + 0.2)));
    }
  } else {
    // prongs (also used to hold a halo centre stone)
    const nProngs = setting === 'halo' ? 4 : (st.prongs || 4);
    const pr = Math.max(0.32, 0.085 * Rm) * (setting === 'halo' ? 0.8 : 1);
    const phase = nProngs === 4 ? Math.PI / 4 : Math.PI / 6;
    const pts = [];
    for (let i = 0; i < nProngs; i++) {
      const a = phase + i * 2 * Math.PI / nProngs;
      const dx = Math.cos(a), dz = Math.sin(a);
      const ex = dx * rx, ez = dz * rz; // girdle point
      const el = Math.hypot(ex, ez);
      const ux = ex / el, uz = ez / el;
      const tip = new THREE.Vector3(ex - ux * pr * 0.55, g / 2 + crown * 0.3, ez - uz * pr * 0.55);
      const gp = new THREE.Vector3(ex + ux * pr * 0.55, 0, ez + uz * pr * 0.55);
      const midY = -g / 2 - pav * 0.5;
      const mid = new THREE.Vector3(ux * (el * 0.62 + pr * 0.6), midY, uz * (el * 0.62 + pr * 0.6));
      const bx = ux * el * 0.3, bz = Math.max(-w * 0.35, Math.min(w * 0.35, uz * el * 0.3));
      const base = new THREE.Vector3(bx, bandY(bx) - 0.25, bz);
      parts.push(cylinderBetween(base, mid, pr * 1.05, pr));
      parts.push(cylinderBetween(mid, gp, pr, pr));
      parts.push(cylinderBetween(gp, tip, pr, pr * 0.9));
      parts.push(sphereAt(mid, pr, 10), sphereAt(gp, pr, 10));
      // claw tip: slightly flattened bead over the crown edge
      const tipG = new THREE.SphereGeometry(pr * 1.08, 14, 10); tipG.deleteAttribute('uv');
      tipG.scale(1, 0.75, 1); tipG.translate(tip.x, tip.y, tip.z);
      parts.push(tipG);
      pts.push(mid);
    }
    // gallery rail under the girdle, connecting the claws
    const galY = -g / 2 - pav * 0.5;
    const galR = 0.62 + pr * 0.6 / Rm;
    parts.push(torusXZ(Rm * galR, pr * 0.7, galY, rx / Rm, rz / Rm, 64));

    if (setting === 'halo') {
      // halo frame: a metal rim around the centre stone carrying a ring of small stones
      const hs = Math.max(0.9, Math.min(1.5, size * 0.19)); // halo stone diameter
      const hr0 = Rm + 0.15;                // inner edge of halo frame
      const hrC = hr0 + hs / 2 + 0.12;      // halo stone centre radius
      const hr1 = hrC + hs / 2 + 0.22;      // outer edge
      const small = gemGeometry('round', hs, true);
      const hTop = -g / 2 - 0.05;           // top surface of halo frame (stone girdles sit here)
      const frameBot = hTop - Math.max(0.7, small.pavilion + 0.2);
      parts.push(latheXZ([
        [hr0, hTop - 0.15], [hr0 + 0.05, hTop + 0.1], [hr1 - 0.05, hTop + 0.1], [hr1, hTop - 0.1],
        [hr1 - 0.25, frameBot], [hr0 + 0.1, frameBot], [hr0, hTop - 0.15],
      ], 96));
      // basket from halo frame down to the band
      const sb = bandY(hr0 * 0.5) - 0.3;
      parts.push(latheXZ([[hr1 - 0.3, frameBot + 0.05], [hr0 * 0.45, sb], [hr0 * 0.25, sb], [hr0 * 0.7, frameBot + 0.05], [hr1 - 0.3, frameBot + 0.05]], 64, 1, Math.min(1, (w * 0.5 + 0.6) / hr1)));
      const count = Math.max(10, Math.floor((2 * Math.PI * hrC) / (hs * 1.1)));
      const mtx = [];
      const q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      const beadR = hs * 0.16;
      for (let i = 0; i < count; i++) {
        const a = (i + 0.5) * 2 * Math.PI / count;
        p.set(Math.cos(a) * hrC, hTop + small.girdle / 2 + 0.06, Math.sin(a) * hrC);
        q.setFromAxisAngle(_up, -a);
        mtx.push(new THREE.Matrix4().compose(p, q, s1));
        // beads (tiny claws) between halo stones, inner and outer
        const b = (i) * 2 * Math.PI / count;
        parts.push(sphereAt(new THREE.Vector3(Math.cos(b) * (hrC + hs * 0.42), hTop + 0.12, Math.sin(b) * (hrC + hs * 0.42)), beadR, 6));
        parts.push(sphereAt(new THREE.Vector3(Math.cos(b) * (hrC - hs * 0.42), hTop + 0.12, Math.sin(b) * (hrC - hs * 0.42)), beadR, 6));
      }
      addGemInstances(head, small.geometry, mats, mtx, 'halo-stones');
    }
  }
  if (parts.length) {
    // metal parts are in gem frame: bake head transform into them, then hand to the shared metal mesh
    head.updateMatrix();
    const m = mergeGeoms(parts);
    m.applyMatrix4(head.matrix);
    metalParts.push(m);
  }
}

// Pavé / eternity: a row of small round stones along the top arc (or full circle) of the band.
function buildPave(group, metalParts, mats, st, Ri, Ro, w, t, full) {
  const d = Math.min(st.diameterMm || 1.5, w * 0.78);
  const small = gemGeometry(st.shape === 'princess' ? 'princess' : 'round', d, true);
  const sink = small.crown * 0.35;          // stone table slightly above the band surface
  const rStone = Ro - sink + small.girdle;  // radius of girdle plane
  const pitch = d * 1.1;
  const arc = full ? 2 * Math.PI : Math.PI * 0.95;
  const count = Math.max(3, Math.floor((arc * Ro) / pitch));
  const step = full ? (2 * Math.PI / count) : (pitch / Ro);
  const start = full ? 0 : -step * (count - 1) / 2;
  const mtx = [];
  const q = new THREE.Quaternion(), qa = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const parts = [];
  const beadR = Math.max(0.16, d * 0.14);
  for (let i = 0; i < count; i++) {
    const phi = start + i * step;
    // ring XZ plane: phi = 0 at +Z (top). gem +Y -> radial direction (sin phi, 0, cos phi)
    p.set(Math.sin(phi) * rStone, 0, Math.cos(phi) * rStone);
    q.setFromAxisAngle(xAxis, Math.PI / 2);             // gem +Y -> +Z
    qa.setFromAxisAngle(_up, phi);                      // rotate about ring axis
    q.premultiply(qa);
    mtx.push(new THREE.Matrix4().compose(p, q, s1));
    // shared beads between neighbouring stones, both sides of the row
    if (full || i < count - 1) {
      const pb = phi + step / 2;
      for (const sy of [-1, 1]) {
        const rb = Ro + beadR * 0.2;
        parts.push(sphereAt(new THREE.Vector3(Math.sin(pb) * rb, sy * (d * 0.5 + beadR * 0.15), Math.cos(pb) * rb), beadR, 8));
      }
    }
  }
  if (!full) {
    // end claws
    for (const phi of [start - step / 2, start + (count - 1) * step + step / 2]) {
      for (const sy of [-1, 1]) {
        const rb = Ro + beadR * 0.2;
        parts.push(sphereAt(new THREE.Vector3(Math.sin(phi) * rb, sy * (d * 0.5 + beadR * 0.15), Math.cos(phi) * rb), beadR, 8));
      }
    }
  }
  addGemInstances(group, small.geometry, mats, mtx, 'pave-stones');
  metalParts.push(mergeGeoms(parts));
}

// ---------------------------------------------------------------------------------------------
// Thumbnails: one shared offscreen renderer for all thumbnails (WebGL contexts are capped per page).
let thumb = null;
function getThumbRenderer() {
  if (thumb) return thumb;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.environment = getEnvironment(renderer);
  scene.environmentIntensity = 1.15;
  addStudioLights(scene);
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 1000);
  thumb = { canvas, renderer, scene, camera };
  return thumb;
}

export function renderThumbnail(spec, sizePx = 160) {
  const T = getThumbRenderer();
  const { renderer, scene, camera } = T;
  const size = Math.max(32, Math.min(1024, Math.round(sizePx)));
  renderer.setSize(size, size, false);
  const ring = applyEnvironment(buildRing(spec, 17.0), renderer);
  // 3/4 product shot: ring standing, stone up, hole axis turned ~40° from the camera.
  const holder = new THREE.Group();
  ring.rotation.x = -Math.PI / 2;               // ring +Z (stone) -> world +Y, hole axis -> -Z
  holder.add(ring);
  holder.rotation.y = 0.62;
  holder.rotation.x = 0.30;
  scene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder, true);
  const sph = box.getBoundingSphere(new THREE.Sphere());
  const elev = 0.38;
  const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
  let dist = sph.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  const place = (target) => {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.near = dist * 0.2; camera.far = dist * 3;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  // fit: project the box corners, then re-centre and tighten so the ring fills ~86% of the frame
  const target = sph.center.clone();
  place(target);
  const v = new THREE.Vector3();
  for (let pass = 0; pass < 2; pass++) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    const ext = Math.max(x1 - x0, y1 - y0) / 2;
    // shift target by the NDC centre offset (approx. at the target depth)
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    target.addScaledVector(right, (x0 + x1) / 2 * halfH).addScaledVector(up, (y0 + y1) / 2 * halfH);
    dist *= ext / 0.86;
    place(target);
  }
  renderer.render(scene, camera);
  const url = T.canvas.toDataURL('image/png');
  scene.remove(holder);
  disposeObject(ring);
  // The thumbnail renderer holds its own WebGL context (+ two PMREM env maps). Browsers cap live
  // contexts (~8-16, fewer on phones) and the try-on scene and MediaPipe each hold one, so free it
  // automatically once thumbnails stop being requested (a later call simply recreates it).
  clearTimeout(thumbDisposeTimer);
  thumbDisposeTimer = setTimeout(disposeThumbnailRenderer, THUMB_IDLE_DISPOSE_MS);
  return url;
}
const THUMB_IDLE_DISPOSE_MS = 2500;
let thumbDisposeTimer = 0;

// Free the shared thumbnail renderer (also done automatically THUMB_IDLE_DISPOSE_MS after the last
// renderThumbnail call).
export function disposeThumbnailRenderer() {
  clearTimeout(thumbDisposeTimer);
  if (!thumb) return;
  disposeEnvironments(thumb.renderer);
  thumb.renderer.dispose();
  thumb.renderer.forceContextLoss?.();
  thumb = null;
}
