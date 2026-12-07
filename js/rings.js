// js/rings.js — procedural, parametric ring catalogue (Agent B, extended by Agent F)
// Units: millimetres. Ring local frame: hole axis = +Y (finger axis), top of ring / stone toward +Z, centred at origin.
//
// Design data used (real-world jewellery proportions):
//  - Round brilliant: 57 facets (table, 8 star, 8 bezel/kite, 16 upper girdle, 16 lower girdle, 8 pavilion mains);
//    Tolkowsky/"ideal" table ≈ 53–58 %, crown angle 34.5°, pavilion angle 40.75°, total depth ≈ 59–62 %.
//  - mm ↔ ct (approx.): round 0.25 ct 4.0 mm, 0.5 ct 5.0–5.1 mm, 1 ct 6.3–6.5 mm; oval 1 ct 8×5.5; princess 0.5 ct 4.4,
//    1 ct 5.5; pear 0.5 ct 7×4.5, 1 ct 9×5.5; marquise 0.5 ct 8×4; emerald 1 ct 7×4.5–5.
//  - Settings: gallery wire ≈ 1/3 of girdle→culet distance, 0.2–0.3 mm clearance from the pavilion; bezel wall ≥ 0.45 mm;
//    pavé/micro-pavé stones 0.7–1.5 mm held by 0.4–0.5 mm beads, ≈0.15 mm girdle-to-girdle; channel walls 0.5–0.8 mm.
//  - Bands: women 1.5–3 mm (engagement shanks 1.5–2.5), men 5–8 mm; signet faces ≈ 10×12 mm.
//  - Gems: RI diamond 2.417 (dispersion 0.044), corundum (sapphire/ruby) 1.76–1.77, beryl (emerald) 1.57–1.58.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ---------------------------------------------------------------------------------------------
// Metals
// `color` = swatch colour for the UI (sRGB css). `base` = physically based F0 albedo (linear RGB): paler 14k/18k alloy
// values rather than pure gold, white gold = rhodium plated, platinum greyer and darker than white gold.
export const METALS = {
  'yellow-gold': { label: 'Sarı Altın',  color: '#e4c27c', base: [0.94, 0.70, 0.38], roughness: 0.12 },
  'rose-gold':   { label: 'Rose Altın',  color: '#e4a88f', base: [0.96, 0.62, 0.48], roughness: 0.12 },
  'white-gold':  { label: 'Beyaz Altın', color: '#dfe1e3', base: [0.78, 0.785, 0.79], roughness: 0.10 },
  'platinum':    { label: 'Platin',      color: '#cfcbc4', base: [0.66, 0.645, 0.61], roughness: 0.12 },
  'silver':      { label: 'Gümüş',       color: '#eceff1', base: [0.95, 0.94, 0.91], roughness: 0.10 },
};

// Category filter chips (fixed contract with the UI).
export const CATEGORIES = [
  { id: 'alyans', label: 'Alyans' },
  { id: 'tektas', label: 'Tektaş' },
  { id: 'tasli',  label: 'Taşlı' },
  { id: 'renkli', label: 'Renkli Taş' },
  { id: 'erkek',  label: 'Erkek' },
];

// Turkish labels for stone shapes / finishes (for the UI; optional).
export const STONE_SHAPES = {
  round: 'yuvarlak', oval: 'oval', princess: 'prenses', emerald: 'zümrüt kesim', pear: 'damla',
  marquise: 'markiz', cushion: 'yastık', baguette: 'baget',
};
export const FINISHES = { polished: 'Parlak', satin: 'Saten', hammered: 'Dövme', matte: 'Mat' };

// ---------------------------------------------------------------------------------------------
// Catalogue. Stone: diameterMm = girdle diameter (round) / length (oval, pear, marquise, emerald, baguette) / side (princess);
// widthMm = width for elongated shapes. For 'pave' / 'eternity' / 'row' / 'channel' settings diameterMm is the size of each
// small stone and carat is the total weight. Optional: gem ('diamond'|'sapphire'|'ruby'|'emerald'), side stones, milgrain.
// Ring-level options: category, finish, metal2 (+ stripeMm) for two-tone, taper, shoulders, milgrain, twist, signet.
// These are sample models for try-on only.
export const RINGS = [
  // ---- Alyans
  {
    id: 'alyans-2', category: 'alyans', name: 'Zarif Alyans 2 mm',
    description: 'İnce, konfor iç yüzeyli klasik alyans. Tek başına ya da tektaşla kombin için.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.5, profile: 'comfort', stone: null,
  },
  {
    id: 'alyans-5', category: 'alyans', name: 'Klasik Alyans 5 mm',
    description: 'Geleneksel 5 mm bombeli alyans, konfor iç yüzey, ayna cila.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 5.0, bandThicknessMm: 1.8, profile: 'comfort', stone: null,
  },
  {
    id: 'alyans-iki-renk', category: 'alyans', name: 'İki Renk Alyans 4 mm',
    description: 'Sarı altın gövde, ortasında saten beyaz altın şerit. Bombeli, konfor iç yüzey.',
    metal: 'yellow-gold', metal2: 'white-gold', stripeMm: 1.5, finish: 'polished', stripeFinish: 'satin',
    bandWidthMm: 4.0, bandThicknessMm: 1.7, profile: 'comfort', stone: null,
  },
  {
    id: 'alyans-milgrain', category: 'alyans', name: 'Vintage Milgrain Alyans 3 mm',
    description: 'Kenarları ince boncuk (milgrain) işlemeli, düz yüzeyli vintage alyans.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 3.0, bandThicknessMm: 1.6, profile: 'flat', milgrain: true, stone: null,
  },
  {
    id: 'alyans-burgu', category: 'alyans', name: 'Burgu Alyans',
    description: 'İki telin birbirine sarıldığı burgu (twist) model; sarı ve beyaz altın.',
    metal: 'yellow-gold', metal2: 'white-gold', finish: 'polished', bandWidthMm: 2.6, bandThicknessMm: 1.5, profile: 'comfort',
    twist: { strands: 2, turns: 15 }, stone: null,
  },
  // ---- Tektaş
  {
    id: 'tektas-050', category: 'tektas', name: 'Tektaş Pırlanta 0,50 ct',
    description: '0,50 karat yuvarlak pırlanta (≈5,1 mm), 4 tırnaklı klasik tektaş, incelen gövde.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort', taper: { topWidthMm: 1.5 },
    stone: { shape: 'round', diameterMm: 5.1, carat: 0.50, color: '#ffffff', setting: 'prong', prongs: 4 },
  },
  {
    id: 'tektas-100', category: 'tektas', name: 'Tektaş Pırlanta 1,00 ct',
    description: '1 karat yuvarlak pırlanta (≈6,4 mm), 6 tırnak, katedral omuzlu bıçak sırtı gövde.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.8, profile: 'knife', shoulders: 'cathedral',
    stone: { shape: 'round', diameterMm: 6.4, carat: 1.00, color: '#ffffff', setting: 'prong', prongs: 6 },
  },
  {
    id: 'tektas-prenses', category: 'tektas', name: 'Prenses Tektaş 0,75 ct',
    description: '≈5,0 mm kare prenses kesim pırlanta, köşelerde 4 tırnak.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'flat',
    stone: { shape: 'princess', diameterMm: 5.0, carat: 0.75, color: '#ffffff', setting: 'prong', prongs: 4 },
  },
  {
    id: 'tektas-damla', category: 'tektas', name: 'Damla Tektaş 0,75 ct',
    description: '8×5 mm damla (armut) kesim pırlanta, uçta V tırnak, 5 tırnaklı yuva.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort', taper: { topWidthMm: 1.5 },
    stone: { shape: 'pear', diameterMm: 8.0, widthMm: 5.0, carat: 0.75, color: '#ffffff', setting: 'prong' },
  },
  {
    id: 'tektas-markiz', category: 'tektas', name: 'Markiz Tektaş 0,50 ct',
    description: '8×4 mm markiz (mekik) kesim pırlanta, iki uçta V tırnak.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'marquise', diameterMm: 8.0, widthMm: 4.0, carat: 0.50, color: '#ffffff', setting: 'prong' },
  },
  // ---- Taşlı
  {
    id: 'halo-070', category: 'tasli', name: 'Halo Pırlanta',
    description: '0,70 ct merkez taş (≈5,7 mm) çevresinde küçük pırlantalardan ışıltılı halo.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 5.7, carat: 0.70, color: '#ffffff', setting: 'halo' },
  },
  {
    id: 'yarim-tur', category: 'tasli', name: 'Yarım Tur Pırlanta',
    description: 'Ön yarısı 1,5 mm pırlantalarla kaplı, boncuk tutturmalı pavé yarım tur (toplam ≈0,25 ct).',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 2.5, bandThicknessMm: 1.7, profile: 'flat',
    stone: { shape: 'round', diameterMm: 1.5, carat: 0.25, color: '#ffffff', setting: 'pave' },
  },
  {
    id: 'tamtur', category: 'tasli', name: 'Tamtur Pırlanta',
    description: 'Tüm çevresi 2,0 mm pırlantalarla ortak tırnaklı tam tur (≈0,9 ct).',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 2.2, bandThicknessMm: 1.6, profile: 'flat',
    stone: { shape: 'round', diameterMm: 2.0, carat: 0.90, color: '#ffffff', setting: 'eternity' },
  },
  {
    id: 'bestas', category: 'tasli', name: 'Beştaş Pırlanta',
    description: 'Yan yana beş adet 2,8 mm pırlanta (toplam ≈0,40 ct), ortak tırnaklı sıra dizim.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 2.8, carat: 0.40, color: '#ffffff', setting: 'row', count: 5 },
  },
  {
    id: 'uc-tasli', category: 'tasli', name: 'Üç Taşlı Pırlanta',
    description: 'Ortada 0,50 ct (≈5,1 mm), yanlarda 2×0,20 ct (≈3,8 mm) pırlanta; toplam ≈0,90 ct.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 5.1, carat: 0.90, color: '#ffffff', setting: 'prong', prongs: 4,
      side: { shape: 'round', diameterMm: 3.8, count: 1, setting: 'prong' } },
  },
  {
    id: 'baget-yarim-tur', category: 'tasli', name: 'Baget Yarım Tur',
    description: 'Kanal içinde enine dizili 2,4×1,2 mm baget pırlantalar, ön yarı (toplam ≈0,5 ct).',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 3.0, bandThicknessMm: 1.8, profile: 'flat',
    stone: { shape: 'baguette', diameterMm: 2.4, widthMm: 1.2, carat: 0.50, color: '#ffffff', setting: 'channel' },
  },
  // ---- Renkli taş
  {
    id: 'oval-safir', category: 'renkli', name: 'Oval Safir',
    description: '8×6 mm oval mavi safir (≈1,5 ct), milgrain kenarlı kapalı (bezel) yuva, sarı altın.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.2, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 8.0, widthMm: 6.0, carat: 1.50, color: '#1d3a9a', gem: 'sapphire', setting: 'bezel', milgrain: true },
  },
  {
    id: 'yakut-halo', category: 'renkli', name: 'Yakut Halo',
    description: '6 mm yuvarlak yakut (≈1 ct), çevresinde pırlanta halo ve milgrain kenar.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 6.0, carat: 1.00, color: '#a3122f', gem: 'ruby', setting: 'halo', milgrain: true },
  },
  {
    id: 'zumrut-baget', category: 'renkli', name: 'Zümrüt ve Baget',
    description: '7×5 mm zümrüt kesim zümrüt (≈0,9 ct), iki yanında baget pırlanta.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'emerald', diameterMm: 7.0, widthMm: 5.0, carat: 0.90, color: '#0d7a4a', gem: 'emerald', setting: 'prong', prongs: 4,
      side: { shape: 'baguette', diameterMm: 3.5, widthMm: 1.8, count: 1, setting: 'bezel', color: '#ffffff' } },
  },
  // ---- Erkek
  {
    id: 'erkek-7', category: 'erkek', name: 'Erkek Alyans 7 mm',
    description: 'Geniş, düz yüzeyli, pahlı kenarlı 7 mm erkek alyansı.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 7.0, bandThicknessMm: 1.9, profile: 'flat', stone: null,
  },
  {
    id: 'erkek-dovme', category: 'erkek', name: 'Dövme Erkek Alyans 6 mm',
    description: 'Çekiç dövme dokulu yüzey, bombeli konfor model.',
    metal: 'yellow-gold', finish: 'hammered', bandWidthMm: 6.0, bandThicknessMm: 1.9, profile: 'comfort', stone: null,
  },
  {
    id: 'erkek-sovalye', category: 'erkek', name: 'Şövalye Yüzük',
    description: '12×10 mm oval düz yüzlü klasik şövalye (mühür) yüzük.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 3.6, bandThicknessMm: 2.0, profile: 'comfort',
    signet: { faceLengthMm: 12, faceWidthMm: 10 }, stone: null,
  },
  {
    id: 'erkek-tasli', category: 'erkek', name: 'Tek Taşlı Erkek Alyans',
    description: '6 mm mat (kumlama) yüzeyli bant, gömme yuvalı 3 mm pırlanta (≈0,10 ct).',
    metal: 'platinum', finish: 'matte', bandWidthMm: 6.0, bandThicknessMm: 2.0, profile: 'flat',
    stone: { shape: 'round', diameterMm: 3.0, carat: 0.10, color: '#ffffff', setting: 'flush' },
  },
];

// ---------------------------------------------------------------------------------------------
// Shared environment (PMREM of a slightly warmed RoomEnvironment). One per renderer.
const envCache = new WeakMap();
export function getEnvironment(renderer) {
  let tex = envCache.get(renderer);
  if (tex) return tex;
  const room = new RoomEnvironment();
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

// Gems no longer need an env map (their shader carries its own procedural light box). Kept for API compatibility.
export function getGemEnvironment(renderer) { return getEnvironment(renderer); }
export function applyEnvironment(group /* , renderer */) { return group; }

export function disposeEnvironments(renderer) {
  const t = envCache.get(renderer);
  if (t) { t.dispose(); envCache.delete(renderer); }
}

export function addStudioLights(scene) {
  const g = new THREE.Group();
  g.name = 'studio-lights';
  const key = new THREE.DirectionalLight(0xfff4e6, 1.9); key.position.set(0.5, 1.0, 1.2);
  const fill = new THREE.DirectionalLight(0xe8f0ff, 0.8); fill.position.set(-1.2, 0.3, 0.8);
  const rim = new THREE.DirectionalLight(0xffffff, 1.2); rim.position.set(0.2, -1.0, 0.6);
  g.add(key, fill, rim, key.target, fill.target, rim.target);
  g.add(new THREE.HemisphereLight(0xfff6ea, 0x40342a, 0.35));
  scene.add(g);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Skin reflection: polished metal on a finger mirrors the finger itself along the finger axis. Metal shaders mix a
// skin tone into the environment reflection for reflection directions close to the finger axis (try-on only).
const skinUniforms = {
  uSkinAxis: { value: new THREE.Vector3(0, 1, 0) },
  uSkinAmt: { value: 0 },
  uSkinColor: { value: new THREE.Color(0.42, 0.27, 0.2) },
};
/** Set the finger axis (view space, unit) and how much skin the metal reflects (0 = off). Allocation-free. */
export function setSkinReflection(ax, ay, az, amount, r, g, b) {
  skinUniforms.uSkinAxis.value.set(ax, ay, az);
  skinUniforms.uSkinAmt.value = amount;
  if (r !== undefined) skinUniforms.uSkinColor.value.setRGB(r, g, b);
}
const SKIN_GLSL = /* glsl */`
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
{
  vec3 skR = reflect( -geometryViewDir, geometryNormal );
  float skA = abs( dot( skR, uSkinAxis ) );
  float skW = uSkinAmt * smoothstep( 0.35, 0.85, skA );
  radiance = mix( radiance, uSkinColor * ( 0.55 + 0.45 * skA ), skW );
}
#endif
`;

// ---------------------------------------------------------------------------------------------
// Procedural normal maps for finishes (tileable, generated once, shared).
const texCache = {};
function heightToNormalTexture(h, N, strength) {
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)];
      const dy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
      let nx = -dx * strength, ny = -dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      data[i * 4] = (nx * 0.5 + 0.5) * 255; data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; data[i * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function finishTexture(kind) {
  if (texCache[kind]) return texCache[kind];
  const N = 256, h = new Float32Array(N * N), rnd = rng(kind === 'hammered' ? 7 : 11);
  if (kind === 'hammered') {
    // overlapping shallow spherical dimples (lower envelope) = hand-hammered facets
    h.fill(0);
    const D = [];
    for (let i = 0; i < 70; i++) D.push([rnd() * N, rnd() * N, 18 + rnd() * 22]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let m = 0;
      for (const [cx, cy, r] of D) {
        let dx = Math.abs(x - cx); dx = Math.min(dx, N - dx);
        let dy = Math.abs(y - cy); dy = Math.min(dy, N - dy);
        const q = (dx * dx + dy * dy) / (r * r);
        if (q < 1) m = Math.min(m, (q - 1) * r * 0.07);
      }
      h[y * N + x] = y < 16 ? 0 : m;   // rows 0..15 stay flat: used by the smooth inner surface of the band
    }
    return (texCache[kind] = heightToNormalTexture(h, N, 0.9));
  }
  // matte (sandblast): fine isotropic noise, two octaves
  const a = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) a[i] = rnd();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0;
    for (let k = -1; k <= 1; k++) for (let l = -1; l <= 1; l++) s += a[((y + k + N) % N) * N + ((x + l + N) % N)];
    h[y * N + x] = y < 16 ? 0.6 : s / 9 + a[y * N + x] * 0.35;
  }
  for (let x = 0; x < N; x++) for (let y = 14; y < 19; y++) h[y * N + x] = 0.6;
  return (texCache[kind] = heightToNormalTexture(h, N, 1.4));
}

// ---------------------------------------------------------------------------------------------
// Materials
function metalMaterial(metalKey, finish = 'polished') {
  const m = METALS[metalKey] || METALS['yellow-gold'];
  const mat = new THREE.MeshPhysicalMaterial({ metalness: 1.0, roughness: m.roughness, envMapIntensity: 1.1 });
  mat.color.setRGB(m.base[0], m.base[1], m.base[2], THREE.LinearSRGBColorSpace);
  if (finish === 'satin') {
    mat.roughness = 0.26; mat.anisotropy = 0.5; mat.anisotropyRotation = 0; mat.envMapIntensity = 0.7; // brushed along the band (uv.u)
  } else if (finish === 'hammered') {
    mat.roughness = 0.16; mat.normalMap = finishTexture('hammered'); mat.normalScale.set(1, 1);
  } else if (finish === 'matte') {
    mat.roughness = 0.38; mat.normalMap = finishTexture('matte'); mat.normalScale.set(0.35, 0.35);
    mat.envMapIntensity = 0.62;
  }
  mat.userData.finish = finish;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, skinUniforms);
    sh.fragmentShader = 'uniform vec3 uSkinAxis;\nuniform float uSkinAmt;\nuniform vec3 uSkinColor;\n' +
      sh.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + SKIN_GLSL);
  };
  mat.customProgramCacheKey = () => 'ringmetal-skin-1';
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Gem shader: a cheap single-pass "fake ray trace" through the stone's own convex facet polytope.
// The entry facet refracts the view ray (IOR), the ray then bounces inside the stone against the analytic facet planes
// (total internal reflection or partial exit with Fresnel), exits with per-channel IOR (dispersion -> fire) and samples
// a procedural studio light box defined in view space. Directions pointing back at the viewer are dark (the viewer's own
// head/camera blocks the light), which produces the typical dark "arrows" / contrast pattern of a real brilliant.
// Coloured stones absorb along the path (Beer–Lambert) -> saturated body colour, darker where the path is long.
const MAXP = 80;
const GEM_VERT = /* glsl */`
varying vec3 vLP; varying vec3 vLN; varying vec3 vLV; varying vec3 vR0; varying vec3 vR1; varying vec3 vR2;
void main() {
  mat4 mv = modelViewMatrix;
#ifdef USE_INSTANCING
  mv = modelViewMatrix * instanceMatrix;
#endif
  vec4 mvp = mv * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvp;
  vR0 = normalize( mv[0].xyz ); vR1 = normalize( mv[1].xyz ); vR2 = normalize( mv[2].xyz );
  vec3 vv = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : -mvp.xyz;
  vLV = vec3( dot( vR0, vv ), dot( vR1, vv ), dot( vR2, vv ) );
  vLP = position; vLN = normal;
}`;
const GEM_FRAG = /* glsl */`
#define MAXP ${MAXP}
uniform vec4 uPlanes[ MAXP ];
uniform int uNP;
uniform int uBounces;
uniform float uIor;
uniform float uDisp;
uniform float uF0;
uniform float uAmbient;
uniform float uBright;
uniform vec3 uSigma;
uniform vec3 uSurf;
varying vec3 vLP; varying vec3 vLN; varying vec3 vLV; varying vec3 vR0; varying vec3 vR1; varying vec3 vR2;

vec3 toView( vec3 d ) { return normalize( vR0 * d.x + vR1 * d.y + vR2 * d.z ); }

// view-space light box: dim room, a few hard-edged soft boxes, dark where the viewer stands (+z)
const int NL = 11;
const vec4 LD[ NL ] = vec4[ NL ](
  vec4(  0.35,  0.45,  0.82, 0.17 ), vec4( -0.45,  0.40,  0.80, 0.15 ), vec4(  0.55, -0.25,  0.80, 0.13 ),
  vec4( -0.40, -0.45,  0.80, 0.12 ), vec4(  0.00,  0.70,  0.71, 0.21 ), vec4(  0.75,  0.30,  0.59, 0.16 ),
  vec4( -0.80,  0.05,  0.60, 0.15 ), vec4(  0.05,  0.95, -0.31, 0.34 ), vec4(  0.10, -0.85,  0.52, 0.12 ),
  vec4( -0.20,  0.15,  0.97, 0.05 ), vec4(  0.60,  0.60, -0.50, 0.25 ) );
const float LI[ NL ] = float[ NL ]( 4.4, 3.9, 3.4, 2.9, 4.2, 3.4, 3.0, 3.1, 1.7, 5.0, 1.8 );
vec3 env( vec3 d ) {
  float up = d.y * 0.5 + 0.5;
  vec3 c = mix( vec3( 0.13, 0.12, 0.11 ), vec3( 0.50, 0.50, 0.51 ), up * up );
  for ( int i = 0; i < NL; i ++ ) {
    vec3 L = normalize( LD[ i ].xyz );
    float k = dot( d, L );
    float cr = cos( LD[ i ].w * 1.25 );
    c += LI[ i ] * smoothstep( cr - 0.006, cr + 0.006, k ) * vec3( 1.0, 0.985, 0.96 );
  }
  // the viewer / camera blocks light coming from straight behind it
  c *= mix( 1.0, 0.3, smoothstep( 0.92, 0.99, d.z ) );
  return c;
}
float schlick( float c, float f0 ) { float m = 1.0 - clamp( c, 0.0, 1.0 ); float m2 = m * m; return f0 + ( 1.0 - f0 ) * m2 * m2 * m; }

void main() {
  vec3 N = normalize( vLN );
  vec3 V = normalize( vLV );
  float cv = max( dot( N, V ), 0.02 );
  float F = schlick( cv, uF0 );
  vec3 col = F * uSurf * env( toView( reflect( -V, N ) ) );
  vec3 D = refract( -V, N, 1.0 / uIor );
  vec3 P = vLP;
  vec3 thr = vec3( 1.0 - F );
  for ( int b = 0; b < 8; b ++ ) {
    if ( b >= uBounces ) break;
    float tMin = 1e5; vec3 nh = vec3( 0.0, 1.0, 0.0 );
    for ( int k = 0; k < MAXP; k ++ ) {
      if ( k >= uNP ) break;
      vec4 pl = uPlanes[ k ];
      float dn = dot( pl.xyz, D );
      if ( dn > 1e-4 ) {
        float t = ( pl.w - dot( pl.xyz, P ) ) / dn;
        if ( t > -1e-3 && t < tMin ) { tMin = t; nh = pl.xyz; }
      }
    }
    if ( tMin > 1e4 ) break;
    tMin = max( tMin, 0.0 );
    P += D * tMin;
    thr *= exp( -uSigma * tMin );
    float ci = dot( D, nh );
    float s2 = uIor * uIor * ( 1.0 - ci * ci );
    if ( s2 < 1.0 ) {
      float Fr = schlick( sqrt( 1.0 - s2 ), uF0 );
      vec3 Eg = refract( D, -nh, uIor );
      vec3 Er = refract( D, -nh, uIor - uDisp );
      vec3 Eb = refract( D, -nh, uIor + uDisp );
      vec3 c;
      c.g = env( toView( Eg ) ).g;
      c.r = env( toView( Er ) ).r;
      c.b = dot( Eb, Eb ) > 0.5 ? env( toView( Eb ) ).b : 0.0;
      col += thr * ( 1.0 - Fr ) * c;
      thr *= Fr;
    }
    D = reflect( D, nh );
  }
  col += thr * uAmbient;
  gl_FragColor = vec4( col * uBright, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const GEM_TYPES = {
  diamond:  { ior: 2.417, disp: 0.020, ambient: 0.06, bright: 1.0, colored: false },
  sapphire: { ior: 1.770, disp: 0.008, ambient: 0.08, bright: 1.15, colored: true, surf: 0.55, ref: 0.62 },
  ruby:     { ior: 1.770, disp: 0.008, ambient: 0.08, bright: 1.2, colored: true, surf: 0.55, ref: 0.62 },
  emerald:  { ior: 1.580, disp: 0.006, ambient: 0.12, bright: 1.15, colored: true, surf: 0.6, ref: 0.55 },
  colored:  { ior: 1.650, disp: 0.008, ambient: 0.10, bright: 1.15, colored: true, surf: 0.6, ref: 0.62 },
};
function gemKind(st) {
  if (st && st.gem && GEM_TYPES[st.gem]) return st.gem;
  const c = new THREE.Color(st && st.color || '#ffffff'); const hsl = {}; c.getHSL(hsl);
  if (hsl.s < 0.15 && hsl.l > 0.7) return 'diamond';
  if (hsl.h > 0.53 && hsl.h < 0.78) return 'sapphire';
  if (hsl.h < 0.04 || hsl.h > 0.88) return 'ruby';
  if (hsl.h > 0.22 && hsl.h < 0.5) return 'emerald';
  return 'colored';
}

function gemMaterial(gem, kind, cssColor, small = false) {
  const T = GEM_TYPES[kind] || GEM_TYPES.diamond;
  const f0 = ((T.ior - 1) / (T.ior + 1)) ** 2;
  const sigma = new THREE.Vector3(0.0008, 0.0012, 0.0035); // diamond: whisper of warmth (top colour grades)
  if (T.colored) {
    const c = new THREE.Color(cssColor || '#2346b8'); // css -> linear
    const ref = Math.max(1.0, (gem.a + gem.b) * T.ref); // body colour reached after ~ 2/3 of a stone width of travel
    sigma.set(-Math.log(Math.max(c.r, 0.004)) / ref, -Math.log(Math.max(c.g, 0.004)) / ref, -Math.log(Math.max(c.b, 0.004)) / ref);
  }
  const planes = new Float32Array(MAXP * 4);
  planes.set(gem.planes.subarray(0, Math.min(gem.planes.length, MAXP * 4)));
  const mat = new THREE.ShaderMaterial({
    vertexShader: GEM_VERT, fragmentShader: GEM_FRAG,
    uniforms: {
      uPlanes: { value: planes }, uNP: { value: Math.min(MAXP, gem.planes.length / 4) },
      uBounces: { value: small ? 4 : 6 }, uIor: { value: T.ior }, uDisp: { value: T.disp }, uF0: { value: f0 },
      uAmbient: { value: T.ambient * (small ? 2.5 : 1) }, uBright: { value: T.bright }, uSigma: { value: sigma },
      uSurf: { value: new THREE.Vector3(1, 1, 1).multiplyScalar(T.surf || 1) },
    },
  });
  mat.userData.gem = true;
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Convex polytope from half-spaces (n·x <= w): used to cut real faceted stones, with the same planes fed to the shader.
const v3 = (x, y, z) => [x, y, z];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function planeFrom3(a, b, c) { // plane through 3 points, oriented so the origin is inside (w > 0)
  let n = norm3(cross3(sub3(b, a), sub3(c, a)));
  let w = dot3(n, a);
  if (w < 0) { n = [-n[0], -n[1], -n[2]]; w = -w; }
  return { n, w };
}
function polytope(planes, B = 100) {
  const C = [[-B, -B, -B], [B, -B, -B], [B, B, -B], [-B, B, -B], [-B, -B, B], [B, -B, B], [B, B, B], [-B, B, B]];
  let faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]].map((f) => ({ n: null, pts: f.map((i) => C[i]) }));
  for (const pl of planes) {
    const next = [], cut = [];
    for (const f of faces) {
      const out = [], m = f.pts.length;
      for (let i = 0; i < m; i++) {
        const a = f.pts[i], b = f.pts[(i + 1) % m];
        let da = dot3(pl.n, a) - pl.w, db = dot3(pl.n, b) - pl.w;
        if (Math.abs(da) < 1e-9) da = 0;
        if (Math.abs(db) < 1e-9) db = 0;
        if (da <= 0) out.push(a);
        if (da === 0) cut.push(a);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
          const t = da / (da - db);
          const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
          out.push(p); cut.push(p);
        }
      }
      if (out.length >= 3) next.push({ n: f.n, pts: out });
    }
    // cap polygon on the cutting plane
    const uniq = [];
    for (const p of cut) if (!uniq.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-7)) uniq.push(p);
    if (uniq.length >= 3) {
      const c = [0, 0, 0]; uniq.forEach((p) => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; });
      c[0] /= uniq.length; c[1] /= uniq.length; c[2] /= uniq.length;
      const ref = Math.abs(pl.n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = norm3(cross3(pl.n, ref)), v = cross3(pl.n, u);
      uniq.sort((p, q) => Math.atan2(dot3(sub3(p, c), v), dot3(sub3(p, c), u)) - Math.atan2(dot3(sub3(q, c), v), dot3(sub3(q, c), u)));
      next.push({ n: pl.n, pts: uniq });
    }
    faces = next;
  }
  return faces.filter((f) => f.n); // drop remnants of the bounding cube (should be none)
}
function polytopeGeometry(faces, warp = null) {
  const pos = [], nor = [];
  for (const f of faces) {
    const P = warp ? f.pts.map(warp) : f.pts;
    for (let i = 1; i < P.length - 1; i++) {
      let a = P[0], b = P[i], c = P[i + 1];
      let n = cross3(sub3(b, a), sub3(c, a));
      const l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-10) continue;
      n = [n[0] / l, n[1] / l, n[2] / l];
      // orient outward (faces are convex around the original normal; after warp check against the warped centroid)
      const ref = f.n;
      if (dot3(n, ref) < 0) { const t = b; b = c; c = t; n = [-n[0], -n[1], -n[2]]; }
      const fn = warp ? n : f.n;
      pos.push(...a, ...b, ...c);
      nor.push(...fn, ...fn, ...fn);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

// Round brilliant planes, unit girdle radius, girdle centred on y = 0. Angles in degrees.
const BRILLIANT = { table: 0.56, crown: 34.5, pav: 40.75, girdle: 0.03, star: 0.5, lower: 0.77 };
function brilliantPlanes(o = BRILLIANT) {
  const D = Math.PI / 180, b = o.crown * D, al = o.pav * D, g = o.girdle, t = o.table;
  const tb = Math.tan(b), ta = Math.tan(al), c22 = Math.cos(22.5 * D);
  const P = [];
  const yT = g / 2 + tb * (1 - t);
  P.push({ n: [0, 1, 0], w: yT });                                                  // table
  const rs = t + o.star * (1 - t);
  const ys = g / 2 + tb * (1 - rs * c22);                                            // star apex height (on both bezels)
  const rL = 1 - o.lower;
  const yL = -g / 2 - ta * (1 - rL * c22);                                           // lower-half apex height (on the main ridge)
  for (let k = 0; k < 8; k++) {
    const fk = k * Math.PI / 4, fs = fk + Math.PI / 8;
    const ck = Math.cos(fk), sk = Math.sin(fk), cs = Math.cos(fs), ss = Math.sin(fs);
    P.push({ n: [ck * Math.sin(b), Math.cos(b), sk * Math.sin(b)], w: Math.sin(b) + Math.cos(b) * g / 2 });       // bezel (kite)
    P.push({ n: [ck * Math.sin(al), -Math.cos(al), sk * Math.sin(al)], w: Math.sin(al) + Math.cos(al) * g / 2 }); // pavilion main
    // star: through the table edge midpoint and the star apex
    const re = t * c22, gam = Math.atan2(yT - ys, rs - re);
    const ns = [cs * Math.sin(gam), Math.cos(gam), ss * Math.sin(gam)];
    P.push({ n: ns, w: dot3(ns, [cs * rs, ys, ss * rs]) });
    const S = [cs * rs, ys, ss * rs], L = [cs * rL, yL, ss * rL];
    const G1u = [cs, g / 2, ss], G1l = [cs, -g / 2, ss];
    for (const fn of [fk, fk + Math.PI / 4]) {
      const G0u = [Math.cos(fn), g / 2, Math.sin(fn)], G0l = [Math.cos(fn), -g / 2, Math.sin(fn)];
      P.push(planeFrom3(S, G0u, G1u));                                              // upper girdle half
      P.push(planeFrom3(L, G0l, G1l));                                              // lower girdle half
    }
  }
  const cg = Math.cos(11.25 * D);
  for (let j = 0; j < 16; j++) { const f = (j + 0.5) * Math.PI / 8; P.push({ n: [Math.cos(f), 0, Math.sin(f)], w: cg }); } // girdle
  return P;
}
// Step cut (emerald / baguette): rows of facets parallel to an (optionally corner-cut) rectangle, in mm.
function stepPlanes(a, b, corner, o) {
  const D = Math.PI / 180, m = Math.min(a, b), g = o.girdle * m;
  const lines = [[[1, 0], a], [[-1, 0], a], [[0, 1], b], [[0, -1], b]];
  if (corner > 0) for (const sx of [-1, 1]) for (const sz of [-1, 1]) lines.push([[sx / Math.SQRT2, sz / Math.SQRT2], (a + b - corner) / Math.SQRT2]);
  const P = [];
  for (const [u, d] of lines) P.push({ n: [u[0], 0, u[1]], w: d });
  // crown
  let y = g / 2, off = 0;
  const sc = (1 - o.table) * m / o.crown.length;
  for (const ang of o.crown) {
    const th = ang * D;
    for (const [u, d] of lines) P.push({ n: [u[0] * Math.sin(th), Math.cos(th), u[1] * Math.sin(th)], w: Math.sin(th) * (d - off) + Math.cos(th) * y });
    y += sc * Math.tan(th); off += sc;
  }
  P.push({ n: [0, 1, 0], w: y });
  // pavilion
  y = g / 2; off = 0;
  const sp = m / o.pav.length;
  for (const ang of o.pav) {
    const th = ang * D;
    for (const [u, d] of lines) P.push({ n: [u[0] * Math.sin(th), -Math.cos(th), u[1] * Math.sin(th)], w: Math.sin(th) * (d - off) + Math.cos(th) * y });
    y += sp * Math.tan(th); off += sp;
  }
  return { planes: P, lines };
}
function transformPlanes(P, sx, sy, sz) { // planes of the shape scaled by (sx, sy, sz)
  return P.map(({ n, w }) => { const m = [n[0] / sx, n[1] / sy, n[2] / sz]; const l = Math.hypot(...m); return { n: [m[0] / l, m[1] / l, m[2] / l], w: w / l }; });
}
function flattenPlanes(P) { const f = new Float32Array(P.length * 4); P.forEach((p, i) => { f.set([p.n[0], p.n[1], p.n[2], p.w], i * 4); }); return f; }

// Outline radius functions (distance from the stone centre to the girdle in direction phi; x = across, z = length).
function bisectOutline(inside, phi, rMax) {
  const c = Math.cos(phi), s = Math.sin(phi);
  let lo = 0, hi = rMax;
  for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (inside(c * m, s * m)) lo = m; else hi = m; }
  return lo;
}
function outlineFunction(shape, a, b, lines) {
  if (shape === 'oval' || shape === 'round') return (p) => 1 / Math.hypot(Math.cos(p) / a, Math.sin(p) / b);
  if (shape === 'cushion') return (p) => Math.pow(Math.abs(Math.cos(p) / a) ** 3.4 + Math.abs(Math.sin(p) / b) ** 3.4, -1 / 3.4);
  if (shape === 'princess') return (p) => 1 / Math.max(Math.abs(Math.cos(p)) / a, Math.abs(Math.sin(p)) / b);
  if (lines) return (p) => { const c = Math.cos(p), s = Math.sin(p); let r = 1e9; for (const [u, d] of lines) { const k = u[0] * c + u[1] * s; if (k > 1e-6) r = Math.min(r, d / k); } return r; };
  if (shape === 'marquise') {
    const inside = (x, z) => Math.abs(z) <= b && Math.abs(x) <= a * Math.pow(Math.max(0, 1 - (z / b) ** 2), 0.85);
    return (p) => bisectOutline(inside, p, 2 * b);
  }
  if (shape === 'pear') {
    const c0 = -b + a; // centre of the rounded end; tip at +b
    const inside = (x, z) => (z <= c0 ? x * x + (z - c0) ** 2 <= a * a : (z <= b && Math.abs(x) <= a * Math.pow((b - z) / (b - c0), 0.78)));
    return (p) => bisectOutline(inside, p, 2 * b);
  }
  return () => a;
}

// Returns a gem description in its own frame: table normal +Y, girdle centred on y = 0, length along +Z.
// { geometry, planes(Float32Array), crown (table height), pav (culet depth, >0), girdle, a, b, R(phi), shape }
const gemCache = new Map();
function makeGem(shape = 'round', size = 5, width = 0) {
  const key = shape + '|' + size.toFixed(3) + '|' + (width || 0).toFixed(3);
  const hit = gemCache.get(key);
  if (hit) return { ...hit, geometry: hit.geometry.clone() };
  let a, b, geometry, planes, R;
  if (shape === 'emerald' || shape === 'baguette' || shape === 'asscher') {
    b = size / 2; a = (width || (shape === 'baguette' ? size * 0.45 : shape === 'asscher' ? size : size * 0.72)) / 2;
    const isBag = shape === 'baguette';
    const corner = isBag ? 0 : Math.min(a, b) * (shape === 'asscher' ? 0.45 : 0.32);
    const st = stepPlanes(a, b, corner, isBag
      ? { girdle: 0.04, table: 0.62, crown: [36, 22], pav: [48, 38] }
      : { girdle: 0.03, table: 0.6, crown: [42, 31, 22], pav: [55, 43, 32] });
    planes = st.planes;
    geometry = polytopeGeometry(polytope(planes));
    R = outlineFunction(shape, a, b, st.lines);
  } else {
    // brilliant family: cut in unit space, then scale (round/oval: exact) or warp (princess/cushion/pear/marquise)
    let P = BRILLIANT, ys;
    if (shape === 'princess') { a = b = size / 2; P = { table: 0.7, crown: 26, pav: 41, girdle: 0.03, star: 0.5, lower: 0.8 }; ys = a * 1.32; }
    else if (shape === 'round') { a = b = size / 2; ys = a; }
    else { b = size / 2; a = (width || size * (shape === 'oval' ? 0.72 : shape === 'cushion' ? 1 : shape === 'marquise' ? 0.5 : 0.62)) / 2; ys = a * 1.02; }
    const unit = brilliantPlanes(P);
    const faces = polytope(unit);
    R = outlineFunction(shape, a, b);
    if (shape === 'round' || shape === 'oval') {
      geometry = polytopeGeometry(faces, null);
      geometry.scale(a, ys, b);
      planes = transformPlanes(unit, a, ys, b);
    } else {
      const warp = (p) => {
        const rho = Math.hypot(p[0], p[2]);
        if (rho < 1e-9) return [0, p[1] * ys, 0];
        const ph = Math.atan2(p[2], p[0]), r = R(ph) * rho;
        return [Math.cos(ph) * r, p[1] * ys, Math.sin(ph) * r];
      };
      geometry = polytopeGeometry(faces, warp);
      const k = shape === 'princess' ? 1.12 : shape === 'cushion' ? 1.03 : 1.06;
      planes = transformPlanes(unit, a * k, ys, b * k);
    }
  }
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const gem = {
    shape, a, b, R, geometry, planes: flattenPlanes(planes),
    crown: bb.max.y, pav: -bb.min.y, girdle: Math.min(a, b) * 0.03,
  };
  gemCache.set(key, gem);
  if (gemCache.size > 40) gemCache.delete(gemCache.keys().next().value);
  return { ...gem, geometry: gem.geometry.clone() };
}
// Point + outward normal on the girdle outline (gem frame) at angle phi, scaled by s and pushed out by off.
function outlinePoint(gem, phi, s = 1, off = 0) {
  const e = 0.002;
  const r0 = gem.R(phi - e), r1 = gem.R(phi + e), r = gem.R(phi);
  const x0 = Math.cos(phi - e) * r0, z0 = Math.sin(phi - e) * r0, x1 = Math.cos(phi + e) * r1, z1 = Math.sin(phi + e) * r1;
  let nx = z1 - z0, nz = -(x1 - x0); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
  const x = Math.cos(phi) * r, z = Math.sin(phi) * r;
  if (nx * x + nz * z < 0) { nx = -nx; nz = -nz; }
  return { x: x * s + nx * off, z: z * s + nz * off, nx, nz };
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers
function mergeGeoms(list) {
  let count = 0;
  const parts = list.filter(Boolean).map((g) => { const ng = g.index ? g.toNonIndexed() : g; if (ng !== g) g.dispose(); if (!ng.attributes.normal) ng.computeVertexNormals(); count += ng.attributes.position.count; return ng; });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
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
function sphereAt(p, r, seg = 8) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg * 0.6 | 0));
  g.deleteAttribute('uv');
  g.translate(p.x, p.y, p.z);
  return g;
}

// Sweep an (elliptic) cross-section along a polyline. radii[i] = [r_side, r_other]; side = vector the first radius points
// along (fixed vector or function(i)). closed => loop.
function sweep(points, radii, side, radial = 8, closed = false) {
  const n = points.length, pos = [], idx = [];
  const T = new THREE.Vector3(), S = new THREE.Vector3(), O = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const pa = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], pb = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    T.subVectors(pb, pa).normalize();
    S.copy(typeof side === 'function' ? side(i) : side);
    S.addScaledVector(T, -S.dot(T)).normalize();
    O.crossVectors(T, S);
    const [ra, rb] = radii[i];
    for (let k = 0; k < radial; k++) {
      const a = k / radial * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(points[i].x + S.x * c * ra + O.x * s * rb, points[i].y + S.y * c * ra + O.y * s * rb, points[i].z + S.z * c * ra + O.z * s * rb);
    }
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const i1 = (i + 1) % n;
    for (let k = 0; k < radial; k++) {
      const k1 = (k + 1) % radial;
      const a = i * radial + k, b = i1 * radial + k, c = i1 * radial + k1, d = i * radial + k1;
      idx.push(a, d, b, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // ensure outward winding: test the first ring
  const nrm = g.attributes.normal, p0 = points[Math.min(1, n - 1)];
  const vx = pos[radial * 3] - p0.x, vy = pos[radial * 3 + 1] - p0.y, vz = pos[radial * 3 + 2] - p0.z;
  if (nrm.getX(radial) * vx + nrm.getY(radial) * vy + nrm.getZ(radial) * vz < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.setIndex(idx); g.computeVertexNormals();
  }
  return g;
}
// Sample a CatmullRom curve into points, plus a rounded cap at the end (radii shrink like a hemisphere).
function curvePoints(ctrl, n) {
  const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  return c.getPoints(n - 1);
}
// Beaded (milgrain) tube along a closed or open path.
function beadedTube(path, r0, beadLen, side, closed, radial = 5) {
  // resample by arc length so that each bead gets 4 samples
  let L = 0; const acc = [0];
  const n0 = path.length;
  for (let i = 1; i < n0 + (closed ? 1 : 0); i++) { L += path[i % n0].distanceTo(path[i - 1]); acc.push(L); }
  const nb = Math.max(4, Math.round(L / beadLen)), per = 4, N = nb * per + (closed ? 0 : 1);
  const pts = [], radii = [];
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = (i / (nb * per)) * L;
    while (j < acc.length - 2 && acc[j + 1] < s) j++;
    const t = (s - acc[j]) / Math.max(1e-9, acc[j + 1] - acc[j]);
    pts.push(new THREE.Vector3().lerpVectors(path[j % n0], path[(j + 1) % n0], t));
    const f = (i % per) / per;
    const r = r0 * (f === 0 ? 0.45 : Math.sqrt(Math.sin(Math.PI * f)));
    radii.push([r, r]);
  }
  return sweep(pts, radii, side, radial, closed);
}

// Loft a cross-section profile around a gem outline: profile entries [s, off, y] -> point = outline*s + normal*off at height y.
function loftOutline(gem, profile, nSeg = 64, closedProfile = true) {
  const M = profile.length, pos = [], idx = [];
  const O = [];
  for (let i = 0; i < nSeg; i++) O.push(outlinePoint(gem, i / nSeg * Math.PI * 2));
  for (let i = 0; i < nSeg; i++) {
    const o = O[i];
    const ox = o.x, oz = o.z;
    for (const [s, off, y] of profile) pos.push(ox * s + o.nx * off, y, oz * s + o.nz * off);
  }
  const jm = closedProfile ? M : M - 1;
  for (let i = 0; i < nSeg; i++) {
    const i1 = (i + 1) % nSeg;
    for (let j = 0; j < jm; j++) {
      const j1 = (j + 1) % M;
      const a = i * M + j, b = i1 * M + j, c = i1 * M + j1, d = i * M + j1;
      idx.push(a, b, d, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // winding: the profile point with the largest `off` must face outward
  let jx = 0; profile.forEach((p, j) => { if (p[0] + p[1] * 0.3 > profile[jx][0] + profile[jx][1] * 0.3) jx = j; });
  g.computeVertexNormals();
  const o0 = O[0], nn = g.attributes.normal;
  if (nn.getX(jx) * o0.nx + nn.getZ(jx) * o0.nz < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.setIndex(idx); g.computeVertexNormals();
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// Band profiles (closed polygon in (r, y), starting mid inner surface) with fillets; per-point weights for grooves.
function fillet(poly, radii, wts, seg = 6) {
  const out = [], ow = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const P = poly[i], r = radii[i] || 0, wt = wts[i] || 0;
    if (r <= 0) { out.push(P); ow.push(wt); continue; }
    const A = poly[(i - 1 + n) % n], B = poly[(i + 1) % n];
    let ux = A[0] - P[0], uy = A[1] - P[1]; const la = Math.hypot(ux, uy); ux /= la; uy /= la;
    let vx = B[0] - P[0], vy = B[1] - P[1]; const lb = Math.hypot(vx, vy); vx /= lb; vy /= lb;
    const cos = Math.max(-1, Math.min(1, ux * vx + uy * vy));
    const half = Math.acos(cos) / 2;
    if (half < 1e-3 || half > Math.PI / 2 - 1e-3) { out.push(P); ow.push(wt); continue; }
    let d = r / Math.tan(half);
    const dMax = 0.48 * Math.min(la, lb);
    let rr = r;
    if (d > dMax) { d = dMax; rr = d * Math.tan(half); }
    let bx = ux + vx, by = uy + vy; const bl = Math.hypot(bx, by); bx /= bl; by /= bl;
    const h = rr / Math.sin(half);
    const cx = P[0] + bx * h, cy = P[1] + by * h;
    const s = [P[0] + ux * d, P[1] + uy * d], e = [P[0] + vx * d, P[1] + vy * d];
    const a0 = Math.atan2(s[1] - cy, s[0] - cx), a1 = Math.atan2(e[1] - cy, e[0] - cx);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= seg; k++) { const a = a0 + da * (k / seg); out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); ow.push(wt); }
  }
  return { pts: out, wts: ow };
}
function resample(pts, wts, maxSeg, rMin = 0) {
  const P = [pts[0]], W = [wts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = (a[0] < rMin || b[0] < rMin) ? 1 : Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxSeg);
    const wa = wts[i - 1], wb = wts[i];
    for (let k = 1; k <= n; k++) { const t = k / n; P.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); W.push(k === n ? wb : (wa === wb ? wa : 0)); }
  }
  return { pts: P, wts: W };
}

function bandProfile(profile, Ri, w, t, o = {}) {
  const b = w / 2;
  const P = [], F = [], W = [];
  const push = (r, y, f = 0, wt = 0) => { P.push([r, y]); F.push(f); W.push(wt); };
  if (profile === 'flat') {
    const fo = Math.min(0.28, 0.33 * t), fi = Math.min(0.25, 0.3 * t);
    push(Ri, 0);
    push(Ri + 0.06 * t, -b, fi);
    push(Ri + t, -b, fo);
    if (o.groove) {
      const gw = o.groove.width / 2, gd = o.groove.depth;
      push(Ri + t, -gw, 0.03);
      push(Ri + t - gd, -gw + 0.02, 0, 1);
      push(Ri + t - gd, gw - 0.02, 0, 1);
      push(Ri + t, gw, 0.03);
    }
    push(Ri + t, b, fo);
    push(Ri + 0.06 * t, b, fi);
  } else if (profile === 'knife') {
    push(Ri, 0);
    push(Ri + 0.12 * t, -b, 0.22 * t);
    push(Ri + 0.55 * t, -b, 0.2 * t);
    push(Ri + t, 0, 0.12 * t);
    push(Ri + 0.55 * t, b, 0.2 * t);
    push(Ri + 0.12 * t, b, 0.22 * t);
  } else { // comfort (court): domed outside, gently rounded inside; optional notches (two-tone joints)
    const N = 5, notches = o.notches || [];
    const rOut = (y) => {
      let r = Ri + t * (0.68 + 0.32 * (1 - (y / b) ** 2));
      for (const c of notches) r -= 0.07 * Math.exp(-(((Math.abs(y) - c) / 0.05) ** 2));
      return r;
    };
    push(Ri, 0);
    for (let i = N - 1; i >= 1; i--) { const y = -b * i / N; push(Ri + 0.14 * t * (y / b) ** 2, y); }
    const cr = Math.min(0.45 * t, 0.45 * b);
    push(Ri + 0.14 * t, -b, cr);
    push(Ri + 0.68 * t, -b, cr);
    const ys = [];
    const NO = 9;
    for (let i = -NO + 1; i <= NO - 1; i++) ys.push(b * i / NO);
    for (const c of notches) for (const d of [-0.07, 0, 0.07]) { ys.push(c + d); ys.push(-c - d); }
    ys.sort((p, q) => p - q);
    for (const y of ys) if (Math.abs(y) < b * 0.999) push(rOut(y), y);
    push(Ri + 0.68 * t, b, cr);
    push(Ri + 0.14 * t, b, cr);
    for (let i = N - 1; i >= 1; i--) { const y = b * i / N; push(Ri + 0.14 * t * (y / b) ** 2, y); }
  }
  let { pts, wts } = fillet(P, F, W, 5);
  pts.push([pts[0][0], pts[0][1]]); wts.push(wts[0]);
  if (o.maxSeg) ({ pts, wts } = resample(pts, wts, o.maxSeg, Ri + 0.6 * t));
  return { pts, wts };
}

// Lathe around +Y (phi = 0 at +Z = top). Seam at the bottom (phi = PI). Returns indexed geometry with uv in mm
// (u along the band, v along the profile), so finish textures tile at a physical scale.
function lathe(pts, segs, warp = null, wts = null, closedProfile = false, innerR = 0) {
  const n = pts.length, pos = new Float32Array((segs + 1) * n * 3), uv = new Float32Array((segs + 1) * n * 2);
  const sArc = [0];
  for (let j = 1; j < n; j++) sArc.push(sArc[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
  let rMax = 0; for (const p of pts) rMax = Math.max(rMax, p[0]);
  // v: outer surface spans texture rows 16..255 (no wrap); the inner surface samples the flat rows (smooth inside)
  let s0 = 1e9, s1 = -1e9;
  for (let j = 0; j < n; j++) if (pts[j][0] >= innerR) { s0 = Math.min(s0, sArc[j]); s1 = Math.max(s1, sArc[j]); }
  const vOf = (j) => (pts[j][0] < innerR ? 8 / 256 : (16 + 238 * (sArc[j] - s0) / Math.max(1e-6, s1 - s0)) / 256);
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const phi = Math.PI + i / segs * Math.PI * 2;
    const s = Math.sin(phi), c = Math.cos(phi);
    for (let j = 0; j < n; j++) {
      v.set(pts[j][0] * s, pts[j][1], pts[j][0] * c);
      if (warp) warp(v, j, wts ? wts[j] : 0, pts[j]);
      const k = i * n + j;
      pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      uv[k * 2] = (i / segs) * Math.PI * 2 * rMax / 6; uv[k * 2 + 1] = vOf(j);
    }
  }
  const idx = [];
  for (let i = 0; i < segs; i++) for (let j = 0; j < n - 1; j++) {
    const a = i * n + j, b = (i + 1) * n + j, c = (i + 1) * n + j + 1, d = i * n + j + 1;
    idx.push(a, b, d, c, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld normals across the seam column and the profile closing row
  const nr = g.attributes.normal;
  const avg = (p, q) => {
    const x = nr.getX(p) + nr.getX(q), y = nr.getY(p) + nr.getY(q), z = nr.getZ(p) + nr.getZ(q), l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(p, x / l, y / l, z / l); nr.setXYZ(q, x / l, y / l, z / l);
  };
  for (let j = 0; j < n; j++) avg(j, segs * n + j);
  if (closedProfile) for (let i = 0; i <= segs; i++) avg(i * n, i * n + n - 1);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Build context: collects metal geometry (merged per material) and gems (instanced per geometry/material).
function makeCtx(spec, Ri) {
  const w = spec.bandWidthMm || 2, t = spec.bandThicknessMm || 1.6;
  return {
    spec, Ri, w, t, Ro: Ri + t,
    metal: [],            // geometries (ring frame) in the setting metal
    gems: new Map(),      // key -> { gem, mat, matrices }
    extraMeshes: [],      // finished meshes (band etc.)
  };
}
function addGemInstance(ctx, gem, kind, color, matrix, small, key) {
  let e = ctx.gems.get(key);
  if (!e) { e = { gem, kind, color, small, matrices: [] }; ctx.gems.set(key, e); }
  else gem.geometry.dispose();
  e.matrices.push(matrix);
}

// head matrix: ring angle phi around the band (0 = top), girdle centre at radius zG, optional yaw about the stone axis
function headMatrix(phi, zG, yaw = 0) {
  const m = new THREE.Matrix4().makeRotationY(phi);
  m.multiply(new THREE.Matrix4().makeTranslation(0, 0, zG));
  m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  if (yaw) m.multiply(new THREE.Matrix4().makeRotationY(yaw));
  return m;
}

const DEG = Math.PI / 180;
function defaultProngAngles(shape, n, gem) {
  if (shape === 'pear') return [90, 18, 162, 238, 302].map((d) => d * DEG);
  if (shape === 'marquise') return [90, 270, 28, 152, 208, 332].map((d) => d * DEG);
  if (shape === 'princess' || shape === 'cushion' || shape === 'emerald' || shape === 'asscher' || shape === 'baguette') {
    const ca = Math.atan2(gem.b * 0.92, gem.a * 0.92);
    return [ca, Math.PI - ca, Math.PI + ca, 2 * Math.PI - ca];
  }
  if (shape === 'oval') { const ca = 58 * DEG; return [ca, Math.PI - ca, Math.PI + ca, 2 * Math.PI - ca]; }
  if (n === 6) return [0, 1, 2, 3, 4, 5].map((i) => (30 + 60 * i) * DEG);
  if (n === 3) return [90, 210, 330].map((d) => d * DEG);
  return [45, 135, 225, 315].map((d) => d * DEG);
}

// One claw in gem frame: from the band up the pavilion, hugging the girdle, curling over the crown edge.
function clawGeometry(gem, phi, pr, bandY, w, opts = {}) {
  const g = gem.girdle, pav = gem.pav;
  const o = outlinePoint(gem, phi);
  const u = new THREE.Vector3(o.nx, 0, o.nz), G = new THREE.Vector3(o.x, 0, o.z);
  const pavFrac = (f) => Math.max(0.12, 1 - f);       // pavilion radius fraction at depth fraction f
  const at = (f, extra) => {                           // point beside the pavilion at depth fraction f
    const yd = -g / 2 - pav * f;
    const q = outlinePoint(gem, phi, pavFrac(f), 0);
    return new THREE.Vector3(q.x + q.nx * extra, yd, q.z + q.nz * extra);
  };
  const crownEdge = Math.min(gem.crown * 0.3, 0.35);
  const tip = G.clone().addScaledVector(u, -pr * 0.6); tip.y = g / 2 + crownEdge + pr * 0.1;
  const top = G.clone().addScaledVector(u, pr * 0.55); top.y = g / 2 + pr * 0.5;
  const gir = G.clone().addScaledVector(u, pr * 0.9); gir.y = -g / 2 - pr * 0.5;
  const mid = at(0.42, pr * 0.95 + 0.2);
  const low = at(0.8, pr + 0.15);
  let bx = u.x * Math.max(gem.a, gem.b) * 0.38, bz = THREE.MathUtils.clamp(u.z * Math.max(gem.a, gem.b) * 0.38, -w * 0.3, w * 0.3);
  if (opts.baseScale) { bx *= opts.baseScale; }
  const base = new THREE.Vector3(bx, bandY(bx) - 0.35, bz);
  const ctrl = [base, low, mid, gir, top, tip];
  const n = 18;
  const pts = curvePoints(ctrl, n);
  // rounded tip: continue a little along the last tangent while shrinking like a hemisphere
  const T = new THREE.Vector3().subVectors(pts[n - 1], pts[n - 2]).normalize();
  const radii = [];
  const vw = opts.vprong ? 1.6 : 1.0;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1);
    const r = pr * (1.15 - 0.4 * s);
    radii.push([r * 1.08 * vw, r * 0.82]);
  }
  const rEnd = radii[n - 1];
  const end = pts[n - 1].clone();
  for (const f of [0.35, 0.65, 0.88, 1.0]) {
    const k = Math.sqrt(Math.max(0.02, 1 - f * f));
    pts.push(end.clone().addScaledVector(T, rEnd[1] * f * 0.95));
    radii.push([rEnd[0] * k, rEnd[1] * k]);
  }
  const side = new THREE.Vector3(-u.z, 0, u.x);
  return sweep(pts, radii, side, 8, false);
}

// closed rail following the stone outline at pavilion depth fraction f
function railGeometry(gem, f, extra, tube, nSeg = 48) {
  const g = gem.girdle, pts = [];
  const yd = -g / 2 - gem.pav * f;
  for (let i = 0; i < nSeg; i++) {
    const q = outlinePoint(gem, i / nSeg * Math.PI * 2, Math.max(0.12, 1 - f), extra + tube);
    pts.push(new THREE.Vector3(q.x, yd, q.z));
  }
  return sweep(pts, pts.map(() => [tube, tube * 0.9]), _up, 7, true);
}

// Centre stone head (prong / bezel / halo / flush) at ring angle phi. Returns { zG, gem, railR }.
function buildHead(ctx, st, o = {}) {
  const phi = o.phi || 0, setting = o.setting || st.setting || 'prong';
  const shape = st.shape || 'round';
  const gem = makeGem(shape, st.diameterMm || 5, st.widthMm || 0);
  const { girdle: g, crown, pav } = gem;
  const Rm = Math.max(gem.a, gem.b), Rmin = Math.min(gem.a, gem.b);
  const { Ro, w } = ctx;
  const size = st.diameterMm || 5;
  let culetSink = setting === 'bezel' ? 0.55 : setting === 'halo' ? -0.25 : 0.35;
  if (o.high) culetSink = -0.55;
  if (o.culetSink !== undefined) culetSink = o.culetSink;
  const zG = Ro - culetSink + pav;
  const M = headMatrix(phi, zG, o.yaw || 0);
  const bandY = (x) => Math.sqrt(Math.max(0, Ro * Ro - x * x)) - zG;
  const parts = [];
  const kind = gemKind(st);
  const gkey = 'g:' + shape + size + (st.widthMm || 0) + kind + (st.color || '');
  addGemInstance(ctx, gem, kind, st.color, M, false, gkey);
  let outerR = Rm;

  if (setting === 'bezel') {
    const wall = Math.max(0.45, Math.min(0.7, 0.08 * Rm + 0.2));
    const top = g / 2 + Math.min(crown * 0.28, 0.4);
    const bot = -g / 2 - pav * 0.55;
    parts.push(loftOutline(gem, [
      [1, -0.14, top - 0.1], [1, -0.03, top + 0.02], [1, wall * 0.55, top + 0.05], [1, wall, top - 0.1],
      [1, wall + 0.03, bot + 0.3], [1, wall - 0.2, bot], [0.82, 0, bot], [0.93, -0.1, top - 0.35],
    ], 72));
    if (st.milgrain) {
      const path = []; for (let i = 0; i < 96; i++) { const q = outlinePoint(gem, i / 96 * Math.PI * 2, 1, wall * 0.62); path.push(new THREE.Vector3(q.x, top + 0.03, q.z)); }
      parts.push(beadedTube(path, 0.16, 0.38, _up, true));
    }
    // stem / basket into the band
    const sb = bandY(Rmin * 0.4) - 0.3;
    const stem = loftOutline(gem, [[1, wall - 0.25, bot + 0.05], [0.42, 0, sb], [0.2, 0, sb], [0.7, 0, bot + 0.05]], 48);
    pinchToBand(stem, bot, sb, w, gem);
    parts.push(stem);
    outerR = Rm + wall;
  } else if (setting === 'flush') {
    // flush (gypsy) setting: the band is dented around the stone by buildBand; add a bright-cut collar
    const top = crown;
    parts.push(loftOutline(gem, [[1, -0.06, top - 0.06], [1, 0.05, top + 0.02], [1, 0.42, top - 0.04], [1, 0.3, top - 0.35], [1, -0.02, top - 0.3]], 64));
  } else {
    const nP = o.prongs || st.prongs || 4;
    const angles = o.prongAngles || defaultProngAngles(shape, nP, gem);
    const small = 2 * Math.sqrt(gem.a * gem.b) < 4.2;
    const pSize = 2 * Math.sqrt(gem.a * gem.b);
    const pr = THREE.MathUtils.clamp(0.055 * pSize + 0.1, 0.22, 0.5) * (setting === 'halo' ? 0.8 : 1);
    for (const a of angles) {
      const tipLike = (shape === 'pear' && Math.abs(a - Math.PI / 2) < 0.1) || (shape === 'marquise' && Math.abs(Math.sin(a)) > 0.99);
      parts.push(clawGeometry(gem, a, pr, bandY, w, { vprong: tipLike }));
    }
    // gallery rail ≈ 1/3 down the pavilion, 0.25 mm clear of it; a lower basket rail on larger stones
    const tube = THREE.MathUtils.clamp(pav / 6, 0.17, 0.36);
    parts.push(railGeometry(gem, 0.36, 0.22, tube));
    if (!small && setting !== 'halo') parts.push(railGeometry(gem, 0.74, 0.18, tube * 0.8, 40));

    if (setting === 'halo') outerR = buildHalo(ctx, st, gem, parts, bandY, M);
    if (o.cathedral) buildCathedral(ctx, gem, zG, tube);
  }
  if (parts.length) {
    const m = mergeGeoms(parts);
    m.applyMatrix4(M);
    ctx.metal.push(m);
  }
  return { zG, gem, outerR, M };
}

// squeeze a stem/basket so it fits on the band (finger axis = gem z) as it approaches the band
function pinchToBand(geom, yTop, yBot, w, gem) {
  const p = geom.attributes.position;
  const zMax = Math.max(gem.b, 0.01);
  const target = Math.min(1, (w * 0.45) / zMax);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const f = THREE.MathUtils.clamp((yTop - y) / Math.max(0.01, yTop - yBot), 0, 1);
    p.setZ(i, p.getZ(i) * (1 - f + f * target));
  }
  geom.computeVertexNormals();
}

function buildHalo(ctx, st, gem, parts, bandY, M) {
  const size = st.diameterMm || 5;
  const hs = THREE.MathUtils.clamp(size * 0.19, 0.9, 1.4);
  const small = makeGem('round', hs);
  const gap = 0.12;
  const hy = -gem.girdle / 2 - 0.05;                     // halo girdle plane (just below the centre girdle)
  const frameTop = hy - small.girdle / 2 - 0.03;
  const off0 = 0.1, offC = off0 + gap + hs / 2, off1 = offC + hs / 2 + 0.2;
  const frameBot = frameTop - Math.max(0.75, small.pav + 0.2);
  parts.push(loftOutline(gem, [
    [1, off0, frameTop - 0.18], [1, off0 + 0.04, frameTop], [1, off1 - 0.04, frameTop], [1, off1, frameTop - 0.12],
    [1, off1 - 0.18, frameBot], [1, off0 + 0.12, frameBot],
  ], 72));
  // under-halo basket to the band
  const sb = bandY(Math.min(gem.a, gem.b) * 0.5) - 0.3;
  const bask = loftOutline(gem, [[1, off1 - 0.3, frameBot + 0.05], [0.45, 0, sb], [0.25, 0, sb], [0.75, 0, frameBot + 0.05]], 56);
  pinchToBand(bask, frameBot, sb, ctx.w, gem);
  parts.push(bask);
  // halo stones spaced by arc length along the offset outline
  const N = 256, path = [];
  let L = 0;
  for (let i = 0; i <= N; i++) {
    const q = outlinePoint(gem, i / N * Math.PI * 2, 1, offC);
    const p = new THREE.Vector3(q.x, 0, q.z);
    if (i) L += p.distanceTo(path[i - 1]);
    path.push(p);
  }
  const count = Math.max(10, Math.floor(L / (hs + 0.12)));
  const seg = []; let acc = 0; seg.push(0);
  for (let i = 1; i <= N; i++) { acc += path[i].distanceTo(path[i - 1]); seg.push(acc); }
  const sample = (s) => { let j = 0; while (j < N - 1 && seg[j + 1] < s) j++; const t = (s - seg[j]) / Math.max(1e-9, seg[j + 1] - seg[j]); return new THREE.Vector3().lerpVectors(path[j], path[j + 1], t); };
  const kind = gemKind({ color: '#ffffff' });
  const beadR = Math.max(0.17, hs * 0.16);
  for (let i = 0; i < count; i++) {
    const p = sample((i + 0.5) / count * L);
    const m = new THREE.Matrix4().makeTranslation(p.x, hy, p.z);
    m.premultiply(M);
    addGemInstance(ctx, makeGem('round', hs), kind, '#ffffff', m, true, 'halo' + hs);
    const pb = sample(i / count * L), dir = pb.clone().setY(0);
    const q = outlinePoint(gem, Math.atan2(dir.z, dir.x), 1, 0);
    for (const k of [-1, 1]) {
      const r = offC + k * hs * 0.42;
      const qq = outlinePoint(gem, Math.atan2(dir.z, dir.x), 1, r);
      parts.push(sphereAt(new THREE.Vector3(qq.x, frameTop + 0.06, qq.z), beadR, 6));
    }
    void q;
  }
  if (st.milgrain) {
    const mp = []; for (let i = 0; i < 120; i++) { const q = outlinePoint(gem, i / 120 * Math.PI * 2, 1, off1 - 0.02); mp.push(new THREE.Vector3(q.x, frameTop - 0.06, q.z)); }
    parts.push(beadedTube(mp, 0.14, 0.34, _up, true));
  }
  return Math.max(gem.a, gem.b) + off1;
}

// Cathedral shoulders: the shank sweeps up in an arch on each side to meet the gallery (ring frame).
function buildCathedral(ctx, gem, zG, tube) {
  const { Ri, Ro, w, t } = ctx;
  const railY = -gem.girdle / 2 - gem.pav * 0.36;
  const railX = gem.a * 0.64 + 0.22 + tube;
  for (const s of [-1, 1]) {
    const a0 = 46 * DEG, a1 = 26 * DEG;
    const ctrl = [
      new THREE.Vector3(s * Math.sin(a0) * (Ri + t * 0.5), 0, Math.cos(a0) * (Ri + t * 0.5)),
      new THREE.Vector3(s * Math.sin(a1) * (Ro + 0.25), 0, Math.cos(a1) * (Ro + 0.25)),
      new THREE.Vector3(s * (railX + 0.45), 0, zG + railY - 0.55),
      new THREE.Vector3(s * (railX - 0.05), 0, zG + railY + 0.05),
    ];
    const pts = curvePoints(ctrl, 20);
    const radii = pts.map((p, i) => { const f = i / (pts.length - 1); return [w * 0.5 * (1 - 0.45 * f), t * 0.42 * (1 - 0.35 * f)]; });
    ctx.metal.push(sweep(pts, radii, _up, 10, false));
  }
}

// Pavé / channel: stones sunk in a groove of the band, held by beads (pavé) or by the channel walls (channel).
function buildPave(ctx, st, opts) {
  const { Ro, w } = ctx;
  const channel = st.setting === 'channel';
  const shape = channel ? (st.shape || 'baguette') : 'round';
  const d = channel ? st.diameterMm || 2.4 : Math.min(st.diameterMm || 1.5, w * 0.7);
  const gem = makeGem(shape, d, channel ? (st.widthMm || d * 0.5) : 0);
  const along = channel ? gem.a * 2 : d;                   // stone extent along the band
  const pitch = channel ? along + 0.04 : d + 0.16;
  const arc = opts.arc;
  const count = Math.max(3, Math.floor((arc * Ro) / pitch));
  const step = pitch / Ro;
  const start = -step * (count - 1) / 2;
  const zG = Ro - gem.crown - (channel ? 0.04 : 0.02);
  const kind = gemKind(st);
  const parts = [];
  const beadR = Math.max(0.17, Math.min(0.24, d * 0.15));
  const half = channel ? d / 2 : d / 2;
  for (let i = 0; i < count; i++) {
    const phi = start + i * step;
    addGemInstance(ctx, makeGem(shape, d, channel ? (st.widthMm || d * 0.5) : 0), kind, st.color, headMatrix(phi, zG), true, 'pave');
    if (!channel) {
      for (const pb of (i < count - 1 ? [phi + step / 2] : []).concat(i === 0 ? [phi - step / 2] : []).concat(i === count - 1 ? [phi + step / 2] : [])) {
        for (const sy of [-1, 1]) {
          const rb = Ro + beadR * 0.15;
          parts.push(sphereAt(new THREE.Vector3(Math.sin(pb) * rb, sy * (half + beadR * 0.05), Math.cos(pb) * rb), beadR, 7));
        }
      }
    }
  }
  gem.geometry.dispose();
  if (parts.length) ctx.metal.push(mergeGeoms(parts));
  return { groove: { width: channel ? d - 0.2 : d + 0.06, depth: gem.crown + gem.girdle + (channel ? 0.25 : 0.2) }, arc: count * step };
}

// Raised row of stones with shared claws (beştaş, tamtur/eternity).
function buildRow(ctx, st, opts) {
  const { Ro } = ctx;
  const d = st.diameterMm || 2;
  const gem = makeGem('round', d);
  const full = !!opts.full;
  const pitch = d + 0.18;
  let count = opts.count || 5, step;
  if (full) { count = Math.max(8, Math.floor((2 * Math.PI * (Ro + 0.3)) / pitch)); step = 2 * Math.PI / count; }
  else step = pitch / (Ro + gem.crown);
  const start = full ? 0 : -step * (count - 1) / 2;
  const zG = Ro + 0.12 + gem.girdle / 2 + (full ? 0.0 : 0.15);
  const kind = gemKind(st);
  const parts = [];
  const pr = THREE.MathUtils.clamp(d * 0.09, 0.17, 0.28);
  const R = d / 2;
  for (let i = 0; i < count; i++) addGemInstance(ctx, makeGem('round', d), kind, st.color, headMatrix(start + i * step, zG), true, 'row');
  // shared claws between neighbours (and at both ends of a partial row), on both sides of the band
  const clawAt = [];
  for (let i = 0; i < count - (full ? 0 : 1); i++) clawAt.push(start + (i + 0.5) * step);
  if (!full) { clawAt.push(start - step * 0.42, start + (count - 1) * step + step * 0.42); }
  for (const pc of clawAt) {
    const isEnd = !full && (pc < start || pc > start + (count - 1) * step);
    const sn = Math.sin(pc), cs = Math.cos(pc);
    const tang = new THREE.Vector3(cs, 0, -sn);
    for (const sy of [-1, 1]) {
      const ys = sy * R * (isEnd ? 0.5 : 0.62);
      const P = (r, y) => new THREE.Vector3(sn * r, y, cs * r);
      const ctrl = [P(Ro - 0.25, ys * 1.15), P(zG - gem.girdle / 2 - 0.25, ys * 1.18), P(zG + gem.girdle / 2 + 0.05, ys * 1.08), P(zG + gem.girdle / 2 + Math.min(0.22, gem.crown * 0.45), ys * 0.9)];
      const pts = curvePoints(ctrl, 8);
      const radii = pts.map((_, i) => { const f = i / (pts.length - 1); const r = pr * (1.1 - 0.25 * f); return [r * 1.15, r * 0.9]; });
      const end = pts[pts.length - 1].clone(), T = end.clone().sub(pts[pts.length - 2]).normalize();
      const re = radii[radii.length - 1];
      for (const f of [0.4, 0.75, 1.0]) { const k = Math.sqrt(Math.max(0.02, 1 - f * f)); pts.push(end.clone().addScaledVector(T, re[1] * f)); radii.push([re[0] * k, re[1] * k]); }
      parts.push(sweep(pts, radii, tang, 7, false));
    }
  }
  // gallery rails under the stones (partial rows)
  if (!full) {
    for (const sy of [-1, 1]) {
      const pts = [];
      const a0 = start - step * 0.45, a1 = start + (count - 1) * step + step * 0.45;
      for (let i = 0; i <= 24; i++) { const a = a0 + (a1 - a0) * i / 24; const r = zG - gem.girdle / 2 - gem.pav * 0.38; pts.push(new THREE.Vector3(Math.sin(a) * r, sy * R * 0.5, Math.cos(a) * r)); }
      parts.push(sweep(pts, pts.map(() => [0.2, 0.2]), _up, 6, false));
    }
  }
  gem.geometry.dispose();
  ctx.metal.push(mergeGeoms(parts));
}

// ---------------------------------------------------------------------------------------------
// Band
function buildBand(ctx, group, bandMat, band2Mat) {
  const { spec, Ri, w, t } = ctx;
  const st = spec.stone;
  const profileKind = spec.profile || 'comfort';
  const o = { maxSeg: 0.35 };
  let segs = 128;
  let grooveInfo = null, dent = null;
  if (st && (st.setting === 'pave' || st.setting === 'channel')) {
    grooveInfo = buildPave(ctx, st, { arc: Math.PI * 0.95 });
    o.groove = grooveInfo.groove;
  }
  if (st && st.setting === 'flush') { o.maxSeg = 0.18; segs = 200; }
  if (spec.metal2 && !spec.twist) o.notches = [(spec.stripeMm || 1.5) / 2];
  if (spec.finish === 'hammered' || spec.finish === 'matte') o.maxSeg = Math.min(o.maxSeg, 0.3);
  const { pts, wts } = bandProfile(o.groove ? 'flat' : profileKind, Ri, w, t, o);

  // vertex warps: taper (narrower at the top), signet shoulders, groove fade outside the stone arc, flush dent
  const taper = spec.taper ? spec.taper.topWidthMm / w : 1;
  const sig = spec.signet;
  const grooveArc = grooveInfo ? grooveInfo.arc / 2 + 0.02 : 0;
  if (st && st.setting === 'flush') {
    const gem = makeGem(st.shape || 'round', st.diameterMm || 3);
    dent = { R: Math.max(gem.a, gem.b), zTable: Ri + t + 0.03, zSeat: Ri + t - gem.crown - 0.12 };
    gem.geometry.dispose();
  }
  const warp = (v, j, wt, p) => {
    const r = Math.hypot(v.x, v.z), cpsi = v.z / (r || 1), psi = Math.atan2(v.x, v.z);
    const outerW = THREE.MathUtils.clamp((p[0] - Ri) / t, 0, 1);
    if (taper !== 1) {
      const f = THREE.MathUtils.smoothstep(cpsi, 0.25, 1.0);
      v.y *= 1 + (taper - 1) * f;
    }
    if (sig) {
      const f = THREE.MathUtils.smoothstep(cpsi, 0.35, 0.97);
      const wTop = sig.faceLengthMm * 0.86;
      v.y *= 1 + (wTop / w - 1) * f * f;
      const bulge = 1.4 * f * f * outerW;
      v.x *= (r + bulge) / r; v.z *= (r + bulge) / r;
    }
    if (wt > 0 && grooveInfo) {
      const inArc = 1 - THREE.MathUtils.smoothstep(Math.abs(psi), grooveArc, grooveArc + 0.06);
      const lift = o.groove.depth * (1 - inArc) * wt;
      const rr = Math.hypot(v.x, v.z); v.x *= (rr + lift) / rr; v.z *= (rr + lift) / rr;
    }
    if (dent && outerW > 0.55 && v.z > 0) {
      const rho = Math.hypot(v.x, v.y);
      const rim = dent.R + 0.4;
      if (rho < rim) {
        const zc = rho < dent.R - 0.08 ? dent.zSeat : dent.zSeat + (dent.zTable - dent.zSeat) * THREE.MathUtils.clamp((rho - (dent.R - 0.08)) / 0.5, 0, 1);
        if (v.z > zc) v.z = zc;
      }
    }
  };

  if (spec.metal2 && !spec.twist) {
    // two-tone: split the profile at the notches into the centre stripe (metal2) and the rest
    const c = (spec.stripeMm || 1.5) / 2;
    const isStripe = pts.map((p) => p[0] > Ri + 0.5 * t && Math.abs(p[1]) <= c + 1e-6);
    let s0 = isStripe.indexOf(true), s1 = isStripe.lastIndexOf(true);
    const stripe = pts.slice(s0, s1 + 1), wS = wts.slice(s0, s1 + 1);
    const rest = pts.slice(s1).concat(pts.slice(1, s0 + 1)), wR = wts.slice(s1).concat(wts.slice(1, s0 + 1));
    const g1 = lathe(rest, segs, warp, wR, false, Ri + 0.4 * t), g2 = lathe(stripe, segs, warp, wS, false, Ri + 0.4 * t);
    const m1 = new THREE.Mesh(g1, bandMat); m1.name = 'band';
    const m2 = new THREE.Mesh(g2, band2Mat); m2.name = 'band-stripe';
    group.add(m1, m2);
  } else {
    const g = lathe(pts, segs, warp, wts, true, Ri + 0.4 * t);
    const m = new THREE.Mesh(g, bandMat); m.name = 'band';
    group.add(m);
  }
  if (spec.milgrain) {
    const parts = [];
    for (const sy of [-1, 1]) {
      const path = [];
      const yy = sy * (w / 2 - 0.27), rr = Ri + t + 0.02;
      for (let i = 0; i < 160; i++) { const a = i / 160 * Math.PI * 2; path.push(new THREE.Vector3(Math.sin(a) * rr, yy, Math.cos(a) * rr)); }
      parts.push(beadedTube(path, 0.17, 0.4, _up, true, 5));
    }
    const mg = new THREE.Mesh(mergeGeoms(parts), bandMat);
    mg.name = 'milgrain';
    group.add(mg);
  }
  if (sig) buildSignetFace(ctx, group, bandMat);
}

function buildTwist(ctx, group, matA, matB) {
  const { Ri, w, t, spec } = ctx;
  const turns = spec.twist.turns || 15;
  const rs = Math.min(t * 0.5, w * 0.27);
  const ay = w / 2 - rs, ar = Math.max(0.05, t / 2 - rs);
  const Rc = Ri + t / 2;
  const N = turns * 18;
  for (const [ph, mat] of [[0, matA], [Math.PI, matB]]) {
    const pts = [], radial = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, k = turns * a + ph;
      const r = Rc + ar * Math.cos(k);
      pts.push(new THREE.Vector3(Math.sin(a) * r, ay * Math.sin(k), Math.cos(a) * r));
      radial.push(new THREE.Vector3(Math.sin(a), 0, Math.cos(a)));
    }
    const g = sweep(pts, pts.map(() => [rs, rs]), (i) => radial[i], 10, true);
    const m = new THREE.Mesh(g, mat); m.name = 'strand';
    group.add(m);
  }
}

function buildSignetFace(ctx, group, mat) {
  const { Ri, t, spec } = ctx;
  const L = spec.signet.faceLengthMm, W = spec.signet.faceWidthMm;
  const face = { a: W / 2, b: L / 2, R: outlineFunction('cushion', W / 2, L / 2) };
  face.R = (p) => 1 / Math.hypot(Math.cos(p) / (W / 2), Math.sin(p) / (L / 2)); // oval face
  const zTop = Ri + t + 1.45;
  const g = loftOutline(face, [
    [0, 0, 0.22], [0.45, 0, 0.18], [0.8, 0, 0.07], [0.96, 0, -0.04], [1, 0.0, -0.18], [1, -0.05, -0.55], [0.96, -0.2, -1.3], [0.7, 0, -1.8], [0, 0, -1.8],
  ], 72, false);
  g.applyMatrix4(headMatrix(0, zTop));
  const m = new THREE.Mesh(g, mat); m.name = 'signet-face';
  group.add(m);
}

// ---------------------------------------------------------------------------------------------
// buildRing
export function buildRing(spec, innerDiameterMm = 17) {
  const group = new THREE.Group();
  group.name = 'ring:' + (spec.id || 'custom');
  const Ri = innerDiameterMm / 2;
  const ctx = makeCtx(spec, Ri);
  const finish = spec.finish || 'polished';
  const bandMat = metalMaterial(spec.metal, finish);
  const settingMat = finish === 'polished' ? bandMat : metalMaterial(spec.metal, 'polished');
  const band2Mat = spec.metal2 ? metalMaterial(spec.metal2, spec.stripeFinish || finish) : null;

  const st = spec.stone;
  if (spec.twist) buildTwist(ctx, group, bandMat, band2Mat || bandMat);
  else buildBand(ctx, group, bandMat, band2Mat);

  if (st) {
    const setting = st.setting || 'prong';
    if (setting === 'row') buildRow(ctx, st, { count: st.count || 5 });
    else if (setting === 'eternity') buildRow(ctx, st, { full: true });
    else if (setting === 'pave' || setting === 'channel') { /* built with the band (groove) */ }
    else {
      const head = buildHead(ctx, st, { setting, cathedral: spec.shoulders === 'cathedral', high: spec.shoulders === 'cathedral' });
      if (st.side) {
        const sd = st.side;
        const sGem = makeGem(sd.shape || 'round', sd.diameterMm || 3, sd.widthMm || 0);
        const sExt = sd.shape === 'baguette' ? sGem.b : Math.max(sGem.a, sGem.b);   // extent along the band
        sGem.geometry.dispose();
        const yaw = sd.shape === 'baguette' ? Math.PI / 2 : 0;
        const halfC = head.gem.a + (sd.setting === 'bezel' ? 0.15 : 0.3);
        for (const s of [-1, 1]) {
          const zS = ctx.Ro + 0.6;
          const dphi = (halfC + sExt + (sd.setting === 'bezel' ? 0.55 : 0.2)) / zS;
          buildHead(ctx, { ...sd, color: sd.color || '#ffffff' }, { phi: s * dphi, setting: sd.setting || 'prong', yaw, culetSink: sd.setting === 'bezel' ? 0.75 : 0.55 });
        }
      }
    }
  }

  // setting metal (claws, rails, beads, frames, shoulders) as one mesh
  if (ctx.metal.length) {
    const m = new THREE.Mesh(mergeGeoms(ctx.metal), settingMat);
    m.name = 'setting-metal';
    group.add(m);
  }
  // gems: one draw call per stone type (instanced when repeated)
  for (const [key, e] of ctx.gems) {
    const mat = gemMaterial(e.gem, e.kind, e.color, e.small);
    let mesh;
    if (e.matrices.length === 1) {
      mesh = new THREE.Mesh(e.gem.geometry, mat);
      mesh.matrixAutoUpdate = false; mesh.matrix.copy(e.matrices[0]);
    } else {
      mesh = new THREE.InstancedMesh(e.gem.geometry, mat, e.matrices.length);
      e.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
    }
    mesh.name = 'stone:' + key;
    group.add(mesh);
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

/** Triangle and draw-call count of a built ring (for tests / budgets). */
export function ringStats(group) {
  let tris = 0, draws = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    draws++;
    const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    tris += n * (o.isInstancedMesh ? o.count : 1);
  });
  return { tris: Math.round(tris), draws };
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
  scene.environmentIntensity = 1.1;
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
  const ring = buildRing(spec, 17.0);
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
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    target.addScaledVector(right, (x0 + x1) / 2 * halfH).addScaledVector(up, (y0 + y1) / 2 * halfH);
    dist *= ext / 0.86;
    place(target);
  }
  const prevSkin = skinUniforms.uSkinAmt.value;
  skinUniforms.uSkinAmt.value = 0;
  renderer.render(scene, camera);
  skinUniforms.uSkinAmt.value = prevSkin;
  const url = T.canvas.toDataURL('image/png');
  scene.remove(holder);
  disposeObject(ring);
  clearTimeout(thumbDisposeTimer);
  thumbDisposeTimer = setTimeout(disposeThumbnailRenderer, THUMB_IDLE_DISPOSE_MS);
  return url;
}
const THUMB_IDLE_DISPOSE_MS = 2500;
let thumbDisposeTimer = 0;

export function disposeThumbnailRenderer() {
  clearTimeout(thumbDisposeTimer);
  if (!thumb) return;
  disposeEnvironments(thumb.renderer);
  thumb.renderer.dispose();
  thumb.renderer.forceContextLoss?.();
  thumb = null;
}
