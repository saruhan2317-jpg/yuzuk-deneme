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
  // black rhodium / dark PVD look for men's bands: very dark, slightly blue-grey F0, a touch rougher
  'black':       { label: 'Siyah',       color: '#3b3b3e', base: [0.135, 0.135, 0.145], roughness: 0.2 },
};

// Category filter chips (fixed contract with the UI).
export const CATEGORIES = [
  { id: 'trend',  label: 'Trend / Yeni' },
  { id: 'alyans', label: 'Alyans' },
  { id: 'tektas', label: 'Tektaş' },
  { id: 'tasli',  label: 'Taşlı' },
  { id: 'renkli', label: 'Renkli Taş' },
  { id: 'erkek',  label: 'Erkek' },
  { id: 'istif',  label: 'İnce & İstif' },
];

// Turkish labels for stone shapes / finishes (for the UI; optional).
export const STONE_SHAPES = {
  round: 'yuvarlak', oval: 'oval', princess: 'prenses', emerald: 'zümrüt kesim', pear: 'damla',
  marquise: 'markiz', cushion: 'yastık', baguette: 'baget', asscher: 'asscher', radiant: 'radyant', heart: 'kalp',
  trillion: 'trilyon', oldmine: 'antika kesim', rose: 'gül kesim', pearl: 'inci',
};
// Turkish labels for gem materials (search / info).
export const GEMS = {
  diamond: 'pırlanta', sapphire: 'safir', ruby: 'yakut', emerald: 'zümrüt', morganite: 'morganit', aquamarine: 'akuamarin',
  tourmaline: 'turmalin', amethyst: 'ametist', citrine: 'sitrin', saltpepper: 'tuz-biber pırlanta', fancy: 'renkli pırlanta',
  onyx: 'oniks', pearl: 'inci', colored: 'renkli taş',
};
export const FINISHES = { polished: 'Parlak', satin: 'Saten', hammered: 'Dövme', matte: 'Mat' };

// ---------------------------------------------------------------------------------------------
// Catalogue. Stone: diameterMm = girdle diameter (round) / length (oval, pear, marquise, emerald, baguette) / side (princess);
// widthMm = width for elongated shapes. For 'pave' / 'eternity' / 'row' / 'channel' settings diameterMm is the size of each
// small stone and carat is the total weight. Optional: gem ('diamond'|'sapphire'|'ruby'|'emerald'), side stones, milgrain.
// Ring-level options: category, finish, metal2 (+ stripeMm) for two-tone, taper, shoulders, milgrain, twist, signet.
// These are sample models for try-on only.
//
// Extension (Agent J, 100 models). Optional spec fields:
//   isNew: true (trend piece -> "Yeni" badge), tags: ['turkish', 'keywords'] (search)
//   profile: + 'dome' (bombé) | 'bevel' (bevelTop = flat-top fraction) | 'concave'; grooves: [{ y, width, depth }]
//   taper: { topWidthMm, spanDeg } (top wider = cigar band); flutes: { count, depth, slant, style: 'scallop'|'bulge' (croissant) }
//   chevron: { depthMm, spanDeg } (V band); wave: { amplitudeMm, count }; open: { gapDeg } + terminals: { diameterMm }
//   bypass: { overlapDeg, offsetMm } (ends pass each other on top; with stone.pair = toi-et-moi at the ends)
//   double: { gapMm, pave: 'both' }; beaded: { beadMm }; chain: { wireMm, pitchMm, tiltDeg }; trinity: true (+ metal3)
//   twist: { strands: 2|3, turns } or { knot: true, knotTurns, spanDeg }; enamel: { color, stripeMm }; enamelBody: css
//   inlay: { kind: 'carbon'|'wood'|'onyx'|'ceramic', color, widthMm }; settingMetal; scatter: { count, sizes, seed, spreadDeg }
//   pave: { diameterMm, arcDeg, skipDeg } (pavé shoulders next to a centre stone); motif: { kind: 'infinity'|'heart'|'nazar', … }
//   signet: { …, shape: 'oval'|'cushion'|'octagon', inlay: { kind, color } } (+ stone.setting 'flush' = stone in the face)
//   stone: shape + 'asscher'|'radiant'|'heart'|'trillion'|'oldmine'|'rose'|'pearl'; gem + 'morganite'|'aquamarine'|'tourmaline'|
//     'paraiba'|'amethyst'|'citrine'|'pinksapphire'|'yellowsapphire'|'tealsapphire'|'fancy'|'saltpepper'|'onyx';
//     eastWest, hiddenHalo, thickBezel, setting + 'cluster' (petals: { shape, diameterMm, widthMm, count, color }) | 'station'
//     (count, spacingDeg); pair: { second stone } with layout 'diagonal'|'side'|'stack'; eternity/row with any shape, colors/gems.
// Trend sources used as design data only (2025–2026): nationaljeweler.com engagement-ring-trends-2026 (shape shares, bezel,
// cigar bands, chunky gold), forbes.com.tr 2026 yüzük trendleri (antika kesim, uzun yastık, markiz, baget, kalın bant),
// countryandtownhouse.com 2026 trends (coloured stones, warm diamonds, enamel, step cuts, mixed metals), whowhatwear.com 2026
// (east-west bezel, elongated, old mine), ritani.com (hidden halo, east-west), theknot.com toi-et-moi, rapaport.com bold gold
// (bombé, dome, cigar, enamel), gabrielny.com men's bands 2026 (6–8 mm, satin/brushed, black, two-tone), brilliantearth.com
// wedding ring trends (fluted/bevelled, sculptural/contour bands, bezel bands), oggusto.com nişan yüzükleri (bombe, mat, east-west).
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
  },  // =============================================================================================
  // Catalogue extension (Agent J, 2025–2026 trend research; generic sample models, no brands, no prices).
  // ---- Trend / Yeni
  {
    id: 'trend-toi-et-moi', category: 'trend', isNew: true, name: 'Toi et Moi Damla & Oval',
    description: 'Açık uçlu (bypass) gövdenin iki ucunda 7×4,5 mm damla ve 7×5 mm oval pırlanta; iki taşlı trend model.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort', bypass: { overlapDeg: 36 },
    stone: { shape: 'pear', diameterMm: 7.0, widthMm: 4.5, carat: 1.35, color: '#ffffff', setting: 'prong', pairYawDeg: 35,
      pair: { shape: 'oval', diameterMm: 7.0, widthMm: 5.0, color: '#ffffff' } },
    tags: ['toi et moi', 'iki taş', 'bypass', 'açık', 'damla', 'oval', 'tektaş'],
  },
  {
    id: 'trend-dogu-bati-oval', category: 'trend', isNew: true, name: 'Doğu-Batı Oval Bezel',
    description: '8×6 mm oval pırlanta (≈1,2 ct) parmağa enine (doğu-batı) yatırılmış, kalın kapalı yuva, tıknaz gövde.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 3.0, bandThicknessMm: 2.0, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 8.0, widthMm: 6.0, carat: 1.2, color: '#ffffff', setting: 'bezel', eastWest: true, thickBezel: true },
    tags: ['doğu batı', 'east west', 'enine', 'bezel', 'kapalı yuva', 'oval', 'tektaş', 'kalın'],
  },
  {
    id: 'trend-kubbe', category: 'trend', isNew: true, name: 'Kubbe (Bombe) Yüzük 8 mm',
    description: 'Yüksek kubbeli, iri ve tok görünümlü 8 mm bombe yüzük; ayna cila.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 8.0, bandThicknessMm: 3.0, profile: 'dome', taper: { topWidthMm: 9.0, spanDeg: 80 }, stone: null,
    tags: ['bombe', 'kubbe', 'dome', 'kalın', 'iri', 'chunky', 'altın'],
  },
  {
    id: 'trend-yildizli-kubbe', category: 'trend', isNew: true, name: 'Yıldızlı Kubbe',
    description: 'Bombe gövde üzerine serpiştirilmiş, gömme (flush) yuvalı 1,3–2 mm pırlantalar.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 6.5, bandThicknessMm: 2.6, profile: 'dome',
    scatter: { count: 9, sizes: [1.3, 2.0, 1.6], seed: 11, spreadDeg: 62 }, stone: null,
    tags: ['yıldız', 'serpme', 'gömme', 'bombe', 'kubbe', 'pırlanta', 'celestial'],
  },
  {
    id: 'trend-puro', category: 'trend', isNew: true, name: 'Puro Bant 8 mm',
    description: 'Geniş, düz yüzeyli puro (cigar) bant; üstte 8,5 mm, avuç tarafında hafif incelen gövde.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 6.5, bandThicknessMm: 1.8, profile: 'flat', taper: { topWidthMm: 8.5, spanDeg: 100 }, stone: null,
    tags: ['puro', 'cigar', 'geniş', 'kalın', 'düz'],
  },
  {
    id: 'trend-puro-tektas', category: 'trend', isNew: true, name: 'Puro Bant Bezel Tektaş',
    description: 'Geniş puro bant üzerine kalın kapalı yuvada 6,4 mm (≈1 ct) yuvarlak pırlanta.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 5.5, bandThicknessMm: 1.9, profile: 'flat', taper: { topWidthMm: 7.0, spanDeg: 100 },
    stone: { shape: 'round', diameterMm: 6.4, carat: 1.0, color: '#ffffff', setting: 'bezel', thickBezel: true },
    tags: ['puro', 'cigar', 'bezel', 'kapalı yuva', 'tektaş', 'geniş'],
  },
  {
    id: 'trend-kruvasan', category: 'trend', isNew: true, name: 'Kruvasan Yüzük',
    description: 'Burgulu kabarık dilimlerden oluşan bombe kruvasan model, 6 mm.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 6.0, bandThicknessMm: 2.8, profile: 'dome',
    flutes: { count: 20, depth: 0.75, slant: 1.3, style: 'bulge' }, stone: null,
    tags: ['kruvasan', 'croissant', 'burgu', 'bombe', 'kalın'],
  },
  {
    id: 'trend-zincir', category: 'trend', isNew: true, name: 'Zincir Halka Yüzük',
    description: 'Gurmet (curb) zincir halkalarından yüzük, 4 mm genişlik.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 4.0, bandThicknessMm: 1.8, profile: 'comfort', chain: { wireMm: 1.0, pitchMm: 2.0, tiltDeg: 34 }, stone: null,
    tags: ['zincir', 'gurmet', 'curb', 'halka', 'link'],
  },
  {
    id: 'trend-mine-serit', category: 'trend', isNew: true, name: 'Mineli Şerit Alyans',
    description: 'Ortasında kobalt mavisi mine şerit bulunan 5 mm bombeli sarı altın bant.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 5.0, bandThicknessMm: 1.8, profile: 'comfort', enamel: { color: '#1f3fa6', stripeMm: 2.2 }, stone: null,
    tags: ['mine', 'emaye', 'enamel', 'mavi', 'renkli', 'şerit'],
  },
  {
    id: 'trend-mine-halka', category: 'trend', isNew: true, name: 'Renkli Mine Halka',
    description: 'Tamamı parlak pembe mine kaplı, tombul (bombe) renkli halka; 6 mm.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 6.0, bandThicknessMm: 3.0, profile: 'dome', enamelBody: '#ee7fa8', stone: null,
    tags: ['mine', 'emaye', 'enamel', 'pembe', 'renkli', 'bombe'],
  },
  {
    id: 'trend-serce-muhur', category: 'trend', isNew: true, name: 'Serçe Parmak Mühür',
    description: 'Serçe parmak için küçük 9×7 mm oval mühür yüzü, ortasında gömme 2 mm pırlanta.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 2.6, bandThicknessMm: 1.7, profile: 'comfort',
    signet: { faceLengthMm: 9, faceWidthMm: 7 },
    stone: { shape: 'round', diameterMm: 2.0, carat: 0.03, color: '#ffffff', setting: 'flush' },
    tags: ['serçe', 'pinky', 'mühür', 'şövalye', 'signet', 'kadın'],
  },
  {
    id: 'trend-tuzbiber', category: 'trend', isNew: true, name: 'Tuz-Biber Gül Kesim',
    description: 'İnklüzyonlu, gri tonlu "tuz-biber" 7 mm gül kesim pırlanta; milgrain kenarlı kapalı yuva.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'rose', diameterMm: 7.0, carat: 0.9, color: '#c4c1bb', gem: 'saltpepper', setting: 'bezel', milgrain: true },
    tags: ['tuz biber', 'salt and pepper', 'gül kesim', 'rose cut', 'antika', 'vintage', 'gri'],
  },
  {
    id: 'trend-nazar', category: 'trend', isNew: true, name: 'Nazar Yüzük',
    description: 'Lacivert, beyaz ve açık mavi mine katmanlı 8 mm nazar motifi, kapalı yuva.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.5, profile: 'comfort', motif: { kind: 'nazar', diameterMm: 8 }, stone: null,
    tags: ['nazar', 'göz', 'mine', 'mavi', 'evil eye', 'motif'],
  },
  {
    id: 'trend-acik-inci', category: 'trend', isNew: true, name: 'İnci Uçlu Açık Yüzük',
    description: 'Uçları açık ince gövde, iki ucunda 6 mm ve 5 mm inci.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.6, bandThicknessMm: 1.5, profile: 'comfort', bypass: { overlapDeg: 40 },
    stone: { shape: 'pearl', diameterMm: 6.0, color: '#f4ede2', setting: 'pearl', pair: { shape: 'pearl', diameterMm: 5.0, color: '#f6efe6' } },
    tags: ['inci', 'pearl', 'açık', 'bypass', 'iki taş'],
  },

  // ---- Alyans (new)
  {
    id: 'alyans-bombe-4', category: 'alyans', isNew: true, name: 'Bombe Alyans 4 mm',
    description: 'Yüksek kubbeli, dolgun görünümlü 4 mm bombe alyans.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 4.0, bandThicknessMm: 2.3, profile: 'dome', stone: null,
    tags: ['bombe', 'kubbe', 'dome', 'alyans çifti'],
  },
  {
    id: 'alyans-oluklu', category: 'alyans', isNew: true, name: 'Oluklu (Fluted) Alyans 4 mm',
    description: 'Çevresi boyunca dik oluklarla dilimlenmiş bombeli alyans; ışığı kırarak parlar.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 4.0, bandThicknessMm: 2.0, profile: 'comfort', flutes: { count: 44, depth: 0.32 }, stone: null,
    tags: ['oluklu', 'fluted', 'dilimli', 'çizgili', 'doku'],
  },
  {
    id: 'alyans-pah-saten', category: 'alyans', name: 'Pahlı Saten Alyans 4 mm',
    description: 'Düz üst yüzey, iki yanda geniş pah; fırçalanmış saten yüzey.',
    metal: 'white-gold', finish: 'satin', bandWidthMm: 4.0, bandThicknessMm: 1.8, profile: 'bevel', stone: null,
    tags: ['pah', 'bevel', 'saten', 'fırçalı', 'mat'],
  },
  {
    id: 'alyans-konkav', category: 'alyans', name: 'İçbükey Alyans 4 mm',
    description: 'Ortası hafif çukur (konkav), kenarları keskin modern alyans.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 4.0, bandThicknessMm: 1.8, profile: 'concave', stone: null,
    tags: ['konkav', 'içbükey', 'modern'],
  },
  {
    id: 'alyans-cizgili', category: 'alyans', name: 'Çift Çizgili Alyans 5 mm',
    description: 'Düz yüzeyli 5 mm bant, üzerinde iki ince kanal çizgi.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 5.0, bandThicknessMm: 1.8, profile: 'flat',
    grooves: [{ y: -1.0, width: 0.35, depth: 0.25 }, { y: 1.0, width: 0.35, depth: 0.25 }], stone: null,
    tags: ['çizgili', 'kanal', 'düz', 'alyans çifti'],
  },
  {
    id: 'alyans-dovme-3', category: 'alyans', name: 'Dövme Alyans 3 mm',
    description: 'Elde dövülmüş görünümlü çekiç dokulu ince alyans.',
    metal: 'rose-gold', finish: 'hammered', bandWidthMm: 3.0, bandThicknessMm: 1.7, profile: 'comfort', stone: null,
    tags: ['dövme', 'çekiç', 'doku', 'hammered'],
  },
  {
    id: 'alyans-tasli-flush', category: 'alyans', name: 'Tek Taşlı Kadın Alyans',
    description: '3,5 mm bombeli bant, gömme yuvada 2 mm pırlanta (≈0,03 ct).',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 3.5, bandThicknessMm: 1.8, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 2.0, carat: 0.03, color: '#ffffff', setting: 'flush' },
    tags: ['gömme', 'flush', 'tek taş', 'alyans çifti'],
  },
  {
    id: 'alyans-trinity', category: 'alyans', name: 'Üç Halka (Trinity)',
    description: 'Sarı, beyaz ve rose altından iç içe geçmiş üç ince halka.',
    metal: 'yellow-gold', metal2: 'white-gold', metal3: 'rose-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.9, profile: 'comfort',
    trinity: true, stone: null,
    tags: ['trinity', 'üç halka', 'rus yüzüğü', 'üç renk', 'iç içe'],
  },
  {
    id: 'alyans-dugum', category: 'alyans', isNew: true, name: 'Düğüm Alyans',
    description: 'İki telin üstte birbirine sarılarak sevgi düğümü oluşturduğu model.',
    metal: 'white-gold', metal2: 'yellow-gold', finish: 'polished', bandWidthMm: 2.6, bandThicknessMm: 1.6, profile: 'comfort',
    twist: { strands: 2, knot: true, knotTurns: 1, spanDeg: 38 }, stone: null,
    tags: ['düğüm', 'knot', 'sevgi', 'iki renk', 'burgu'],
  },
  {
    id: 'alyans-halat', category: 'alyans', name: 'Halat Alyans',
    description: 'Üç telin halat gibi örüldüğü 3,2 mm burgu alyans.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 3.2, bandThicknessMm: 1.8, profile: 'comfort',
    twist: { strands: 3, turns: 16 }, stone: null,
    tags: ['halat', 'örgü', 'burgu', 'rope'],
  },
  {
    id: 'alyans-pah-milgrain', category: 'alyans', name: 'Pahlı Milgrain Alyans 3 mm',
    description: 'Platin, pahlı kenarlar ve boncuk (milgrain) işlemeli üst yüzey.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 3.0, bandThicknessMm: 1.7, profile: 'bevel', bevelTop: 0.7, milgrain: true, stone: null,
    tags: ['pah', 'milgrain', 'vintage', 'platin'],
  },
  {
    id: 'alyans-kumlama', category: 'alyans', name: 'Kumlama Bombe Alyans 5 mm',
    description: 'İnce kumlama (mat) dokulu 5 mm bombe alyans.',
    metal: 'white-gold', finish: 'matte', bandWidthMm: 5.0, bandThicknessMm: 2.2, profile: 'dome', stone: null,
    tags: ['kumlama', 'mat', 'bombe', 'sandblast'],
  },
  {
    id: 'alyans-cift-kadin', category: 'alyans', name: 'Pırlanta Sıralı Kadın Alyans',
    description: 'Alyans çifti için: 3,5 mm düz bant, ön yüzünde 1,5 mm pırlantalardan sıra.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 3.5, bandThicknessMm: 1.7, profile: 'flat',
    stone: { shape: 'round', diameterMm: 1.5, carat: 0.12, color: '#ffffff', setting: 'pave', arcDeg: 55 },
    tags: ['alyans çifti', 'kadın', 'pırlanta', 'pave'],
  },

  // ---- Tektaş (new)
  {
    id: 'tektas-oval', category: 'tektas', isNew: true, name: 'Oval Tektaş 1,20 ct',
    description: '8×6 mm oval pırlanta, 4 tırnak, incelen ince gövde.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort', taper: { topWidthMm: 1.5 },
    stone: { shape: 'oval', diameterMm: 8.0, widthMm: 6.0, carat: 1.2, color: '#ffffff', setting: 'prong' },
    tags: ['oval', 'tektaş', 'tırnak', 'uzun kesim'],
  },
  {
    id: 'tektas-uzun-yastik', category: 'tektas', isNew: true, name: 'Uzun Yastık Tektaş',
    description: '8×6 mm uzun (elongated) yastık kesim pırlanta, 4 tırnak, platin.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'cushion', diameterMm: 8.0, widthMm: 6.0, carat: 1.5, color: '#ffffff', setting: 'prong' },
    tags: ['yastık', 'cushion', 'uzun kesim', 'elongated', 'tektaş'],
  },
  {
    id: 'tektas-antika', category: 'tektas', isNew: true, name: 'Antika Kesim Tektaş',
    description: '6,5 mm eski maden (old mine) tarzı yastık kesim: küçük tabla, yüksek taç; sarı altın.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.7, profile: 'comfort', milgrain: false,
    stone: { shape: 'oldmine', diameterMm: 6.5, widthMm: 6.2, carat: 1.3, color: '#fffaf0', setting: 'prong' },
    tags: ['antika', 'eski maden', 'old mine', 'vintage', 'yastık', 'tektaş'],
  },
  {
    id: 'tektas-radyant', category: 'tektas', name: 'Radyant Tektaş',
    description: '7×5,5 mm köşeleri kırık dikdörtgen radyant kesim pırlanta, 4 tırnak.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'flat',
    stone: { shape: 'radiant', diameterMm: 7.0, widthMm: 5.5, carat: 1.2, color: '#ffffff', setting: 'prong' },
    tags: ['radyant', 'radiant', 'dikdörtgen', 'tektaş'],
  },
  {
    id: 'tektas-asscher', category: 'tektas', name: 'Asscher Tektaş',
    description: '5,5 mm kare basamak (asscher) kesim pırlanta, platin, 4 tırnak.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.7, profile: 'knife',
    stone: { shape: 'asscher', diameterMm: 5.5, carat: 1.0, color: '#ffffff', setting: 'prong' },
    tags: ['asscher', 'kare', 'basamak', 'art deco', 'tektaş'],
  },
  {
    id: 'tektas-kalp', category: 'tektas', name: 'Kalp Tektaş',
    description: '6,5 mm kalp kesim pırlanta, uçta V tırnak, 3 tırnaklı yuva.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort', taper: { topWidthMm: 1.5 },
    stone: { shape: 'heart', diameterMm: 6.5, carat: 1.0, color: '#ffffff', setting: 'prong' },
    tags: ['kalp', 'heart', 'aşk', 'tektaş'],
  },
  {
    id: 'tektas-zumrut-kesim', category: 'tektas', isNew: true, name: 'Zümrüt Kesim Tektaş',
    description: '7,5×5,5 mm zümrüt (basamak) kesim pırlanta, 4 köşe tırnak, sarı altın.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'emerald', diameterMm: 7.5, widthMm: 5.5, carat: 1.25, color: '#ffffff', setting: 'prong' },
    tags: ['zümrüt kesim', 'emerald cut', 'basamak', 'step cut', 'tektaş'],
  },
  {
    id: 'tektas-bezel', category: 'tektas', isNew: true, name: 'Bezel Tektaş 1,00 ct',
    description: '6,4 mm yuvarlak pırlanta tamamen kapalı (bezel) yuvada, 2,6 mm dolgun gövde.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.6, bandThicknessMm: 1.9, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 6.4, carat: 1.0, color: '#ffffff', setting: 'bezel' },
    tags: ['bezel', 'kapalı yuva', 'yuvarlak', 'tektaş', 'modern'],
  },
  {
    id: 'tektas-dogu-bati-zumrut', category: 'tektas', isNew: true, name: 'Enine Zümrüt Kesim',
    description: '7×5 mm zümrüt kesim pırlanta parmağa enine (doğu-batı) dizilmiş, 4 tırnak.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'emerald', diameterMm: 7.0, widthMm: 5.0, carat: 1.0, color: '#ffffff', setting: 'prong', eastWest: true },
    tags: ['doğu batı', 'east west', 'enine', 'zümrüt kesim', 'tektaş'],
  },
  {
    id: 'tektas-dogu-bati-markiz', category: 'tektas', isNew: true, name: 'Enine Markiz Bezel',
    description: '9×4,5 mm markiz pırlanta enine yatırılmış, ince kapalı yuva.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'marquise', diameterMm: 9.0, widthMm: 4.5, carat: 0.75, color: '#ffffff', setting: 'bezel', eastWest: true },
    tags: ['doğu batı', 'east west', 'markiz', 'bezel', 'tektaş'],
  },
  {
    id: 'tektas-gizli-halo', category: 'tektas', isNew: true, name: 'Gizli Halo Oval',
    description: '8×6 mm oval pırlanta; taşın altında yandan görünen gizli halo, omuzlarda pırlanta sıra.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.7, profile: 'comfort',
    pave: { diameterMm: 1.3, arcDeg: 120, skipDeg: 22 },
    stone: { shape: 'oval', diameterMm: 8.0, widthMm: 6.0, carat: 1.4, color: '#ffffff', setting: 'prong', hiddenHalo: true },
    tags: ['gizli halo', 'hidden halo', 'oval', 'pave', 'tektaş'],
  },

  // ---- Taşlı (new)
  {
    id: 'tasli-cicek', category: 'tasli', name: 'Çiçek Pırlanta',
    description: 'Ortadaki 3 mm pırlantanın çevresinde sekiz 2,2 mm pırlantadan çiçek (cluster).',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 3.0, carat: 0.45, color: '#ffffff', setting: 'cluster', petals: { shape: 'round', diameterMm: 2.2, count: 8 } },
    tags: ['çiçek', 'cluster', 'kümelenmiş', 'pırlanta'],
  },
  {
    id: 'tasli-papatya', category: 'tasli', isNew: true, name: 'Markiz Papatya',
    description: 'Altı markiz pırlanta yaprak (4×2 mm) ve ortada 2,5 mm yuvarlak pırlanta.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 2.5, carat: 0.5, color: '#ffffff', setting: 'cluster', petals: { shape: 'marquise', diameterMm: 4.0, widthMm: 2.0, count: 6 } },
    tags: ['papatya', 'çiçek', 'markiz', 'cluster'],
  },
  {
    id: 'tasli-baget-tamtur', category: 'tasli', name: 'Baget Tamtur',
    description: 'Tüm çevresi kanal içinde enine dizili 2,4×1,2 mm baget pırlantalar.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 3.0, bandThicknessMm: 1.8, profile: 'flat',
    stone: { shape: 'baguette', diameterMm: 2.4, widthMm: 1.2, carat: 1.2, color: '#ffffff', setting: 'channel', full: true },
    tags: ['baget', 'tamtur', 'kanal', 'eternity'],
  },
  {
    id: 'tasli-zumrut-tamtur', category: 'tasli', isNew: true, name: 'Zümrüt Kesim Tamtur',
    description: 'Tüm çevresi enine dizili 4×3 mm zümrüt kesim pırlantalar, ortak tırnak.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 2.4, bandThicknessMm: 1.6, profile: 'flat',
    stone: { shape: 'emerald', diameterMm: 4.0, widthMm: 3.0, carat: 3.0, color: '#ffffff', setting: 'eternity', eastWest: true },
    tags: ['tamtur', 'eternity', 'zümrüt kesim', 'basamak'],
  },
  {
    id: 'tasli-oval-tamtur', category: 'tasli', isNew: true, name: 'Oval Tamtur',
    description: 'Çevresi boyunca yatay dizili 4×3 mm oval pırlantalar.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.4, bandThicknessMm: 1.6, profile: 'flat',
    stone: { shape: 'oval', diameterMm: 4.0, widthMm: 3.0, carat: 2.6, color: '#ffffff', setting: 'eternity', eastWest: true },
    tags: ['tamtur', 'eternity', 'oval', 'sonsuzluk'],
  },
  {
    id: 'tasli-sonsuzluk', category: 'tasli', name: 'Sonsuzluk Pırlanta',
    description: 'Üstte sonsuzluk (∞) motifi, bir halkasında 1,2 mm pırlantalar.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.5, bandThicknessMm: 1.4, profile: 'comfort',
    motif: { kind: 'infinity', lengthMm: 13, heightMm: 5, tubeMm: 0.65, stones: { diameterMm: 1.2, count: 6 } }, stone: null,
    tags: ['sonsuzluk', 'infinity', 'sonsuz', 'motif', 'pırlanta'],
  },
  {
    id: 'tasli-trilyon', category: 'tasli', isNew: true, name: 'Trilyon Yanlı Üç Taş',
    description: '5,5 mm yuvarlak pırlanta, iki yanında 4,5 mm trilyon (üçgen) pırlanta.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 5.5, carat: 1.0, color: '#ffffff', setting: 'prong', prongs: 4,
      side: { shape: 'trillion', diameterMm: 4.5, setting: 'prong' } },
    tags: ['trilyon', 'üçgen', 'üç taş', 'pırlanta'],
  },
  {
    id: 'tasli-damla-yanli', category: 'tasli', name: 'Damla Yanlı Oval',
    description: '7×5 mm oval pırlanta, yanlarında 5×3 mm damla pırlantalar.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 7.0, widthMm: 5.0, carat: 1.05, color: '#ffffff', setting: 'prong',
      side: { shape: 'pear', diameterMm: 5.0, widthMm: 3.0, setting: 'prong' } },
    tags: ['damla', 'oval', 'üç taş', 'pırlanta'],
  },
  {
    id: 'tasli-cift-sira', category: 'tasli', name: 'Çift Sıra Pırlanta',
    description: 'Yan yana iki ince sıra; her birinde 1,3 mm pırlantalar (yarım tur).',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.5, profile: 'flat', double: { gapMm: 0.35, pave: 'both' },
    stone: { shape: 'round', diameterMm: 1.3, carat: 0.4, color: '#ffffff', setting: 'pave', arcDeg: 150 },
    tags: ['çift sıra', 'iki sıra', 'pave', 'pırlanta'],
  },
  {
    id: 'tasli-bestas-oval', category: 'tasli', name: 'Beştaş Oval',
    description: 'Yan yana beş adet 5×3,5 mm oval pırlanta, ortak tırnak.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 5.0, widthMm: 3.5, carat: 1.5, color: '#ffffff', setting: 'row', count: 5 },
    tags: ['beştaş', 'oval', 'sıra', 'pırlanta'],
  },

  // ---- Renkli taş (new)
  {
    id: 'renkli-zumrut-bezel', category: 'renkli', name: 'Zümrüt Bezel',
    description: '6,5 mm yuvarlak zümrüt, milgrain kenarlı kapalı yuva, sarı altın.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 6.5, carat: 0.9, color: '#0f7a46', gem: 'emerald', setting: 'bezel', milgrain: true },
    tags: ['zümrüt', 'yeşil', 'bezel', 'vintage'],
  },
  {
    id: 'renkli-pembe-toi-et-moi', category: 'renkli', isNew: true, name: 'Pembe Safir Toi et Moi',
    description: 'Çapraz dizilmiş 7×4,5 mm pembe safir damla ve 7×5 mm oval pırlanta.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'pear', diameterMm: 7.0, widthMm: 4.5, carat: 1.4, color: '#e9709f', gem: 'pinksapphire', setting: 'prong', layout: 'diagonal',
      pair: { shape: 'oval', diameterMm: 7.0, widthMm: 5.0, color: '#ffffff' } },
    tags: ['toi et moi', 'iki taş', 'pembe safir', 'pembe', 'damla', 'oval'],
  },
  {
    id: 'renkli-morganit-halo', category: 'renkli', isNew: true, name: 'Morganit Halo',
    description: '9×7 mm şeftali-pembe oval morganit, çevresinde pırlanta halo, rose altın.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 9.0, widthMm: 7.0, carat: 1.8, color: '#f7d2c6', gem: 'morganite', setting: 'halo' },
    tags: ['morganit', 'pembe', 'şeftali', 'halo', 'oval'],
  },
  {
    id: 'renkli-akuamarin', category: 'renkli', name: 'Akuamarin Zümrüt Kesim',
    description: '9×7 mm açık mavi akuamarin, zümrüt kesim, 4 tırnak, beyaz altın.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'emerald', diameterMm: 9.0, widthMm: 7.0, carat: 2.0, color: '#9fd3e6', gem: 'aquamarine', setting: 'prong' },
    tags: ['akuamarin', 'mavi', 'açık mavi', 'zümrüt kesim'],
  },
  {
    id: 'renkli-sari-safir', category: 'renkli', isNew: true, name: 'Sarı Safir Gizli Halo',
    description: '7 mm yastık kesim sarı safir, altında gizli pırlanta halo.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'cushion', diameterMm: 7.0, carat: 1.8, color: '#fbe27c', gem: 'yellowsapphire', setting: 'prong', hiddenHalo: true },
    tags: ['sarı safir', 'sarı', 'yastık', 'gizli halo'],
  },
  {
    id: 'renkli-teal-safir', category: 'renkli', isNew: true, name: 'Teal Safir Damla',
    description: '8×5 mm yeşilimsi mavi (teal) safir damla, kapalı yuva, sarı altın.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'pear', diameterMm: 8.0, widthMm: 5.0, carat: 1.3, color: '#1f8a8a', gem: 'tealsapphire', setting: 'bezel' },
    tags: ['teal', 'safir', 'yeşil mavi', 'damla', 'bezel'],
  },
  {
    id: 'renkli-paraiba-cicek', category: 'renkli', isNew: true, name: 'Neon Mavi Turmalin Çiçek',
    description: 'Ortada 4 mm neon mavi (paraiba tonu) turmalin, çevresinde 1,6 mm pırlanta yapraklar.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 4.0, carat: 0.3, color: '#2fd0d8', gem: 'paraiba', setting: 'cluster', petals: { shape: 'round', diameterMm: 1.6, count: 11 } },
    tags: ['paraiba', 'turmalin', 'neon mavi', 'çiçek', 'cluster'],
  },
  {
    id: 'renkli-yakut-uc-tas', category: 'renkli', name: 'Yakut Üç Taş',
    description: '7×5 mm oval yakut, iki yanında 3,5 mm yuvarlak pırlanta; platin.',
    metal: 'platinum', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.7, profile: 'comfort',
    stone: { shape: 'oval', diameterMm: 7.0, widthMm: 5.0, carat: 1.2, color: '#a51230', gem: 'ruby', setting: 'prong',
      side: { shape: 'round', diameterMm: 3.5, setting: 'prong', color: '#ffffff' } },
    tags: ['yakut', 'kırmızı', 'üç taş', 'oval'],
  },
  {
    id: 'renkli-gokkusagi', category: 'renkli', isNew: true, name: 'Renkli Safir Sıra',
    description: 'Mavi, pembe ve sarı safirlerden dizilmiş 2,8 mm yedi taşlı sıra.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.6, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 2.8, carat: 0.7, color: '#2346b8', colors: ['#2346b8', '#e9709f', '#f2c230'], gems: ['sapphire', 'pinksapphire', 'yellowsapphire'], setting: 'row', count: 7 },
    tags: ['gökkuşağı', 'renkli', 'safir', 'sıra', 'pembe', 'sarı', 'mavi'],
  },
  {
    id: 'renkli-ametist', category: 'renkli', name: 'Ametist Kokteyl',
    description: '12×10 mm yastık kesim mor ametist, iri kokteyl yüzük, kalınlaşan gövde.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 2.4, bandThicknessMm: 1.9, profile: 'comfort', taper: { topWidthMm: 3.6 },
    stone: { shape: 'cushion', diameterMm: 12.0, widthMm: 10.0, carat: 5.0, color: '#7a3fb0', gem: 'amethyst', setting: 'prong' },
    tags: ['ametist', 'mor', 'kokteyl', 'iri', 'yastık'],
  },
  {
    id: 'renkli-sari-pirlanta', category: 'renkli', isNew: true, name: 'Sarı Pırlanta Radyant',
    description: '7×5,5 mm sarı (fancy yellow, laboratuvar) radyant pırlanta, omuzlarda beyaz pırlanta sıra.',
    metal: 'yellow-gold', settingMetal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.6, profile: 'comfort',
    pave: { diameterMm: 1.2, arcDeg: 110, skipDeg: 20 },
    stone: { shape: 'radiant', diameterMm: 7.0, widthMm: 5.5, carat: 1.2, color: '#ffe57a', gem: 'fancy', setting: 'prong' },
    tags: ['sarı pırlanta', 'fancy', 'laboratuvar', 'lab grown', 'radyant', 'sarı'],
  },
  {
    id: 'renkli-inci', category: 'renkli', name: 'İnci Tektaş',
    description: '7,5 mm beyaz inci, küçük kap üzerinde, ince sarı altın gövde.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.5, profile: 'comfort',
    stone: { shape: 'pearl', diameterMm: 7.5, color: '#f4ede2', setting: 'pearl' },
    tags: ['inci', 'pearl', 'beyaz', 'klasik'],
  },

  // ---- Erkek (new)
  {
    id: 'erkek-siyah-mat', category: 'erkek', isNew: true, name: 'Siyah Mat Erkek Alyans 7 mm',
    description: 'Siyah kaplama görünümlü, kumlama mat, pahlı kenarlı 7 mm bant.',
    metal: 'black', finish: 'matte', bandWidthMm: 7.0, bandThicknessMm: 2.0, profile: 'bevel', stone: null,
    tags: ['siyah', 'mat', 'black', 'pah', 'modern'],
  },
  {
    id: 'erkek-firca-pah', category: 'erkek', name: 'Fırçalı Pahlı Erkek 6 mm',
    description: 'Fırçalanmış saten üst yüzey, parlak pahlı kenarlar.',
    metal: 'white-gold', finish: 'satin', bandWidthMm: 6.0, bandThicknessMm: 1.9, profile: 'bevel', stone: null,
    tags: ['fırçalı', 'saten', 'pah', 'bevel'],
  },
  {
    id: 'erkek-karbon', category: 'erkek', isNew: true, name: 'Karbon Şeritli Erkek 8 mm',
    description: 'Ortasında 3 mm koyu karbon görünümlü kakma şerit, düz 8 mm bant.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 8.0, bandThicknessMm: 2.0, profile: 'flat', inlay: { kind: 'carbon', color: '#26272b', widthMm: 3.0 }, stone: null,
    tags: ['karbon', 'kakma', 'inlay', 'şerit', 'siyah'],
  },
  {
    id: 'erkek-ahsap', category: 'erkek', name: 'Ahşap Kakmalı Erkek 7 mm',
    description: 'Ceviz rengi ahşap görünümlü kakma şerit, sarı altın kenarlar.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 7.0, bandThicknessMm: 2.0, profile: 'bevel', bevelTop: 0.68, inlay: { kind: 'wood', color: '#4a2d1b', widthMm: 3.4 }, stone: null,
    tags: ['ahşap', 'ceviz', 'kakma', 'inlay', 'doğal'],
  },
  {
    id: 'erkek-iki-renk-pah', category: 'erkek', isNew: true, name: 'Siyah ve Altın Erkek',
    description: 'Siyah pahlı bant, ortasında 2 mm parlak sarı altın şerit.',
    metal: 'black', metal2: 'yellow-gold', stripeMm: 2.0, finish: 'matte', stripeFinish: 'polished', bandWidthMm: 7.0, bandThicknessMm: 2.0, profile: 'bevel', bevelTop: 0.66, stone: null,
    tags: ['siyah', 'iki renk', 'karma metal', 'şerit', 'pah'],
  },
  {
    id: 'erkek-kanal', category: 'erkek', name: 'Kanal Taşlı Erkek 7 mm',
    description: 'Düz 7 mm bant, ön yüzünde kanal içinde 2,5 mm prenses pırlantalar.',
    metal: 'platinum', finish: 'satin', bandWidthMm: 7.0, bandThicknessMm: 2.0, profile: 'flat',
    stone: { shape: 'princess', diameterMm: 2.5, widthMm: 2.5, carat: 0.5, color: '#ffffff', setting: 'channel', arcDeg: 40 },
    tags: ['kanal', 'prenses', 'taşlı', 'erkek'],
  },
  {
    id: 'erkek-zincir', category: 'erkek', name: 'Kalın Zincir Erkek Yüzük',
    description: 'Kalın gurmet zincir halkalarından 6 mm gümüş yüzük.',
    metal: 'silver', finish: 'polished', bandWidthMm: 6.0, bandThicknessMm: 2.2, profile: 'comfort', chain: { wireMm: 1.4, pitchMm: 2.6, tiltDeg: 30 }, stone: null,
    tags: ['zincir', 'gurmet', 'gümüş', 'kalın'],
  },
  {
    id: 'erkek-oniks', category: 'erkek', isNew: true, name: 'Oniks Şövalye',
    description: '13×11 mm sekizgen şövalye yüzü, siyah oniks kakma tabla.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 3.8, bandThicknessMm: 2.0, profile: 'comfort',
    signet: { faceLengthMm: 13, faceWidthMm: 11, shape: 'octagon', inlay: { kind: 'onyx', color: '#0c0c0e' } }, stone: null,
    tags: ['oniks', 'siyah', 'şövalye', 'mühür', 'signet'],
  },
  {
    id: 'erkek-kare-sovalye', category: 'erkek', name: 'Kare Taşlı Şövalye',
    description: '12×12 mm yastık hatlı kare şövalye, ortasında gömme 2,5 mm pırlanta; gümüş.',
    metal: 'silver', finish: 'polished', bandWidthMm: 4.0, bandThicknessMm: 2.0, profile: 'comfort',
    signet: { faceLengthMm: 12, faceWidthMm: 12, shape: 'cushion' },
    stone: { shape: 'round', diameterMm: 2.5, carat: 0.06, color: '#ffffff', setting: 'flush' },
    tags: ['şövalye', 'kare', 'mühür', 'taşlı', 'gümüş'],
  },

  // ---- İnce & istif (new)
  {
    id: 'istif-v', category: 'istif', isNew: true, name: 'V (Chevron) Bant',
    description: 'Üstte V çizen 1,8 mm ince bant; tektaşın altına oturur ya da tek başına istiflenir.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.5, profile: 'comfort', chevron: { depthMm: 1.6, spanDeg: 44 }, stone: null,
    tags: ['v', 'chevron', 'kavisli', 'istif', 'ince'],
  },
  {
    id: 'istif-v-pave', category: 'istif', name: 'Pırlanta V Bant',
    description: 'V formunda kavisli ince bant, 1,3 mm pırlantalarla.',
    metal: 'white-gold', finish: 'polished', bandWidthMm: 1.9, bandThicknessMm: 1.5, profile: 'flat', chevron: { depthMm: 1.6, spanDeg: 44 },
    stone: { shape: 'round', diameterMm: 1.3, carat: 0.2, color: '#ffffff', setting: 'pave', arcDeg: 120 },
    tags: ['v', 'chevron', 'pave', 'pırlanta', 'istif'],
  },
  {
    id: 'istif-dalga', category: 'istif', name: 'Dalga Bant',
    description: 'Çevresi boyunca yumuşak dalgalanan 2 mm ince bant.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 2.0, bandThicknessMm: 1.5, profile: 'comfort', wave: { amplitudeMm: 0.7, count: 4 }, stone: null,
    tags: ['dalga', 'kavisli', 'istif', 'ince'],
  },
  {
    id: 'istif-boncuk', category: 'istif', name: 'Boncuk Bant',
    description: '1,8 mm parlak altın boncuklardan dizili ince yüzük.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.8, bandThicknessMm: 1.8, profile: 'comfort', beaded: { beadMm: 1.8 }, stone: null,
    tags: ['boncuk', 'top', 'istif', 'ince'],
  },
  {
    id: 'istif-kruvasan', category: 'istif', isNew: true, name: 'İnce Kruvasan',
    description: '3 mm ince burgulu kruvasan bant, istif için.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 3.0, bandThicknessMm: 1.9, profile: 'dome', flutes: { count: 24, depth: 0.42, slant: 1.4, style: 'bulge' }, stone: null,
    tags: ['kruvasan', 'croissant', 'burgu', 'istif'],
  },
  {
    id: 'istif-acik-top', category: 'istif', name: 'Açık Uçlu Toplu Yüzük',
    description: 'Uçları açık 1,5 mm ince gövde, iki ucunda 3 mm altın top.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.5, bandThicknessMm: 1.4, profile: 'comfort', open: { gapDeg: 34 }, terminals: { diameterMm: 3.0 }, stone: null,
    tags: ['açık', 'top', 'minimal', 'istif', 'ince'],
  },
  {
    id: 'istif-kalp', category: 'istif', name: 'Kalp Motifli Yüzük',
    description: 'Gövdeye bağlanan 9 mm içi boş kalp silueti, rose altın.',
    metal: 'rose-gold', finish: 'polished', bandWidthMm: 1.4, bandThicknessMm: 1.3, profile: 'comfort', motif: { kind: 'heart', widthMm: 9, tubeMm: 0.6 }, stone: null,
    tags: ['kalp', 'heart', 'aşk', 'motif', 'istif'],
  },
  {
    id: 'istif-istasyon', category: 'istif', name: 'Kapalı Yuvalı Beş Taş',
    description: 'Aralıklı beş kapalı (bezel) yuvada 2 mm pırlantalar; ince istasyon bant.',
    metal: 'yellow-gold', finish: 'polished', bandWidthMm: 1.5, bandThicknessMm: 1.4, profile: 'comfort',
    stone: { shape: 'round', diameterMm: 2.0, carat: 0.15, color: '#ffffff', setting: 'station', count: 5, spacingDeg: 22 },
    tags: ['istasyon', 'bezel', 'aralıklı', 'beş taş', 'istif'],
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
    if (m.base[2] > 0.6) { mat.envMapIntensity = 0.6; mat.roughness = 0.3; mat.anisotropy = 0; }                       // white metals read chalky otherwise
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
uniform float uSpeck;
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
  if ( uSpeck > 0.0 ) {
    // salt-and-pepper diamonds: dark and white inclusion specks seen through the table (cheap hashed cells)
    vec3 q = floor( vLP * 5.5 + vLN * 0.7 );
    float h = fract( sin( dot( q, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
    col *= mix( 1.0, 0.18, step( 1.0 - uSpeck, h ) );
    col += vec3( 0.35 ) * step( 1.0 - uSpeck * 0.25, fract( h * 7.13 ) );
  }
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
  // beryl (morganite, aquamarine): pale, bright, low dispersion
  morganite:  { ior: 1.580, disp: 0.006, ambient: 0.14, bright: 1.2, colored: true, surf: 0.65, ref: 0.5 },
  aquamarine: { ior: 1.577, disp: 0.006, ambient: 0.14, bright: 1.2, colored: true, surf: 0.65, ref: 0.5 },
  tourmaline: { ior: 1.630, disp: 0.008, ambient: 0.12, bright: 1.2, colored: true, surf: 0.6, ref: 0.6 },
  amethyst:   { ior: 1.550, disp: 0.006, ambient: 0.12, bright: 1.15, colored: true, surf: 0.6, ref: 0.6 },
  citrine:    { ior: 1.550, disp: 0.006, ambient: 0.12, bright: 1.15, colored: true, surf: 0.6, ref: 0.6 },
  // coloured / lab-grown fancy diamonds keep the diamond's optics, only absorb
  fancy:      { ior: 2.417, disp: 0.018, ambient: 0.07, bright: 1.05, colored: true, surf: 1.0, ref: 1.1 },
  saltpepper: { ior: 2.417, disp: 0.014, ambient: 0.09, bright: 1.0, colored: true, surf: 1.0, ref: 2.2, speck: 0.07 },
};
// sapphires by colour share corundum optics
for (const k of ['pinksapphire', 'yellowsapphire', 'tealsapphire']) GEM_TYPES[k] = GEM_TYPES.sapphire;
GEM_TYPES.paraiba = GEM_TYPES.tourmaline;
GEM_TYPES.spinel = { ...GEM_TYPES.ruby, ior: 1.718 };
function gemKind(st) {
  if (st && (st.gem === 'onyx' || st.gem === 'pearl')) return st.gem;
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
  if (T.speck) sigma.multiplyScalar(0.8);
  const planes = new Float32Array(MAXP * 4);
  planes.set(gem.planes.subarray(0, Math.min(gem.planes.length, MAXP * 4)));
  const mat = new THREE.ShaderMaterial({
    vertexShader: GEM_VERT, fragmentShader: GEM_FRAG,
    uniforms: {
      uPlanes: { value: planes }, uNP: { value: Math.min(MAXP, gem.planes.length / 4) },
      uBounces: { value: small ? 4 : 6 }, uIor: { value: T.ior }, uDisp: { value: T.disp }, uF0: { value: f0 },
      uAmbient: { value: T.ambient * (small ? 2.5 : 1) }, uBright: { value: T.bright }, uSigma: { value: sigma },
      uSurf: { value: new THREE.Vector3(1, 1, 1).multiplyScalar(T.surf || 1) },
      uSpeck: { value: T.speck || 0 },
    },
  });
  mat.userData.gem = true;
  return mat;
}

// Non-metal, non-faceted materials: enamel (glossy coloured glass on metal), opaque stones (onyx), inlays, pearl.
const OPAQUE = {
  enamel: { roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  onyx:   { roughness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.03 },
  carbon: { roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.2 },
  wood:   { roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.4 },
  ceramic:{ roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.08 },
};
function opaqueMaterial(kind, cssColor, vertexColors = false) {
  const o = OPAQUE[kind] || OPAQUE.enamel;
  const mat = new THREE.MeshPhysicalMaterial({ metalness: 0, envMapIntensity: 0.9, vertexColors, ...o });
  mat.color.set(vertexColors ? '#ffffff' : (cssColor || '#1c3f9a'));
  mat.userData.opaque = kind;
  return mat;
}
function pearlMaterial(cssColor) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: cssColor || '#ece3d6', metalness: 0, roughness: 0.2, envMapIntensity: 1.25,
    clearcoat: 0.7, clearcoatRoughness: 0.12, sheen: 1.0, sheenRoughness: 0.35, iridescence: 0.55, iridescenceIOR: 1.45,
  });
  mat.sheenColor.set('#f3c9d8');
  mat.color.multiplyScalar(0.82);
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
// Rose cut: flat base, a dome of triangular facets (two rows of 12 + 6) rising to a point. Unit girdle radius.
function rosePlanes() {
  const D = Math.PI / 180, P = [], g = 0.04;
  P.push({ n: [0, -1, 0], w: g / 2 + 0.02 });                                        // flat back
  // rows: [facets, azimuth offset, radius where the row starts, angle from horizontal]
  const rows = [[12, 0, 1.0, 24], [12, Math.PI / 12, 0.74, 38], [6, 0, 0.4, 54]];
  let y = g / 2;
  rows.forEach(([n, off, r, ang], i) => {
    const th = ang * D;
    if (i) { const [, , rp, ap] = rows[i - 1]; y += (rp - r) * Math.tan(ap * D); }
    for (let k = 0; k < n; k++) { const f = off + k * 2 * Math.PI / n; P.push({ n: [Math.cos(f) * Math.sin(th), Math.cos(th), Math.sin(f) * Math.sin(th)], w: Math.sin(th) * r + Math.cos(th) * y }); }
  });
  const cg = Math.cos(11.25 * D);
  for (let j = 0; j < 16; j++) { const f = (j + 0.5) * Math.PI / 8; P.push({ n: [Math.cos(f), 0, Math.sin(f)], w: cg }); }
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
  if (shape === 'oval' || shape === 'round' || shape === 'rose') return (p) => 1 / Math.hypot(Math.cos(p) / a, Math.sin(p) / b);
  if (shape === 'cushion' || shape === 'oldmine') return (p) => Math.pow(Math.abs(Math.cos(p) / a) ** 3.4 + Math.abs(Math.sin(p) / b) ** 3.4, -1 / 3.4);
  if (shape === 'princess') return (p) => 1 / Math.max(Math.abs(Math.cos(p)) / a, Math.abs(Math.sin(p)) / b);
  if (lines) return (p) => { const c = Math.cos(p), s = Math.sin(p); let r = 1e9; for (const [u, d] of lines) { const k = u[0] * c + u[1] * s; if (k > 1e-6) r = Math.min(r, d / k); } return r; };
  if (shape === 'marquise') {
    const inside = (x, z) => Math.abs(z) <= b && Math.abs(x) <= a * Math.pow(Math.max(0, 1 - (z / b) ** 2), 0.85);
    return (p) => bisectOutline(inside, p, 2 * b);
  }
  if (shape === 'heart') {
    // classic implicit heart (x² + y² − 1)³ − x² y³ ≤ 0, point toward +z (like the pear's tip), lobes toward −z
    const inside = (x, z) => { const X = (x / a) * 1.14, Y = (-z / b) * 1.12 + 0.12; const q = X * X + Y * Y - 1; return q * q * q - X * X * Y * Y * Y <= 0; };
    return (p) => bisectOutline(inside, p, 2 * Math.max(a, b));
  }
  if (shape === 'trillion') {
    // curved-sided triangle, one corner toward +z
    return (p) => { let m = -1; for (let k = 0; k < 3; k++) m = Math.max(m, Math.cos(p - (-Math.PI / 2 + k * 2 * Math.PI / 3))); return a * 0.62 / Math.pow(Math.max(0.2, m), 0.82); };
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
    let P = BRILLIANT, ys, lines = null;
    if (shape === 'princess') { a = b = size / 2; P = { table: 0.7, crown: 26, pav: 41, girdle: 0.03, star: 0.5, lower: 0.8 }; ys = a * 1.32; }
    else if (shape === 'round') { a = b = size / 2; ys = a; }
    else if (shape === 'rose') { a = b = size / 2; ys = a; }
    else if (shape === 'oldmine') {
      // antique cushion: small table, high crown, deep pavilion (hand-cut look)
      b = size / 2; a = (width || size) / 2; P = { table: 0.44, crown: 40, pav: 42, girdle: 0.03, star: 0.45, lower: 0.62 }; ys = Math.min(a, b) * 1.04;
    } else if (shape === 'radiant') {
      b = size / 2; a = (width || size * 0.75) / 2; P = { table: 0.62, crown: 30, pav: 41, girdle: 0.03, star: 0.5, lower: 0.8 }; ys = Math.min(a, b) * 1.18;
      const c = Math.min(a, b) * 0.3, lines0 = [[[1, 0], a], [[-1, 0], a], [[0, 1], b], [[0, -1], b]];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) lines0.push([[sx / Math.SQRT2, sz / Math.SQRT2], (a + b - c) / Math.SQRT2]);
      lines = lines0;
    } else if (shape === 'heart') { b = size / 2; a = (width || size * 1.04) / 2; ys = Math.min(a, b) * 1.05; }
    else if (shape === 'trillion') { a = b = size / 2; P = { table: 0.6, crown: 28, pav: 40, girdle: 0.03, star: 0.5, lower: 0.75 }; ys = a * 0.92; }
    else { b = size / 2; a = (width || size * (shape === 'oval' ? 0.72 : shape === 'cushion' ? 1 : shape === 'marquise' ? 0.5 : 0.62)) / 2; ys = a * 1.02; }
    const unit = shape === 'rose' ? rosePlanes() : brilliantPlanes(P);
    const faces = polytope(unit);
    R = outlineFunction(shape, a, b, lines);
    if (shape === 'round' || shape === 'oval' || shape === 'rose') {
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
      const k = shape === 'princess' || shape === 'radiant' ? 1.12 : shape === 'cushion' || shape === 'oldmine' ? 1.03 : shape === 'heart' ? 1.1 : 1.06;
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
    for (const gv of (o.grooves || [])) {      // decorative circumferential grooves (men's lines)
      const gw = gv.width / 2;
      push(Ri + t, gv.y - gw - 0.02, 0.02);
      push(Ri + t - gv.depth, gv.y - gw + 0.03, 0);
      push(Ri + t - gv.depth, gv.y + gw - 0.03, 0);
      push(Ri + t, gv.y + gw + 0.02, 0.02);
    }
    push(Ri + t, b, fo);
    push(Ri + 0.06 * t, b, fi);
  } else if (profile === 'bevel') {     // flat top, wide 30–40° chamfers to thinner edges (men's bevelled bands)
    const fi = Math.min(0.25, 0.3 * t), top = o.bevelTop || 0.58;
    push(Ri, 0);
    push(Ri + 0.06 * t, -b, fi);
    push(Ri + 0.5 * t, -b, 0.08);
    push(Ri + t, -b * top, 0.12);
    push(Ri + t, b * top, 0.12);
    push(Ri + 0.5 * t, b, 0.08);
    push(Ri + 0.06 * t, b, fi);
  } else if (profile === 'concave') {   // cupped outer surface between two crisp rims
    const fi = Math.min(0.25, 0.3 * t);
    push(Ri, 0);
    push(Ri + 0.06 * t, -b, fi);
    push(Ri + t, -b, 0.12);
    for (let i = -6; i <= 6; i++) { const y = b * 0.86 * i / 7; push(Ri + t - 0.26 * t * (1 - (y / (b * 0.86)) ** 2), y); }
    push(Ri + t, b, 0.12);
    push(Ri + 0.06 * t, b, fi);
  } else if (profile === 'knife') {
    push(Ri, 0);
    push(Ri + 0.12 * t, -b, 0.22 * t);
    push(Ri + 0.55 * t, -b, 0.2 * t);
    push(Ri + t, 0, 0.12 * t);
    push(Ri + 0.55 * t, b, 0.2 * t);
    push(Ri + 0.12 * t, b, 0.22 * t);
  } else { // comfort (court): domed outside, gently rounded inside; optional notches (two-tone joints)
    // 'dome' (bombé): a full half-round crown over thin edges
    const N = 5, notches = o.notches || [];
    const dome = profile === 'dome', e0 = dome ? 0.3 : 0.68;
    const rOut = (y) => {
      let r = Ri + t * (dome ? e0 + (1 - e0) * Math.sqrt(Math.max(0, 1 - (y / b) ** 2)) : 0.68 + 0.32 * (1 - (y / b) ** 2));
      for (const c of notches) r -= 0.07 * Math.exp(-(((Math.abs(y) - c) / 0.05) ** 2));
      return r;
    };
    push(Ri, 0);
    for (let i = N - 1; i >= 1; i--) { const y = -b * i / N; push(Ri + 0.14 * t * (y / b) ** 2, y); }
    const cr = Math.min((dome ? 0.25 : 0.45) * t, 0.45 * b);
    push(Ri + 0.14 * t, -b, cr);
    push(Ri + e0 * t, -b, cr);
    const ys = [];
    const NO = dome ? 12 : 9;
    for (let i = -NO + 1; i <= NO - 1; i++) ys.push(b * i / NO);
    for (const c of notches) for (const d of [-0.07, 0, 0.07]) { ys.push(c + d); ys.push(-c - d); }
    ys.sort((p, q) => p - q);
    for (const y of ys) if (Math.abs(y) < b * 0.999) push(rOut(y), y);
    push(Ri + e0 * t, b, cr);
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
function lathe(pts, segs, warp = null, wts = null, closedProfile = false, innerR = 0, range = null) {
  const phi0 = range ? range.phi0 : Math.PI, span = range ? range.span : Math.PI * 2, full = !range;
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
    const phi = phi0 + i / segs * span;
    const s = Math.sin(phi), c = Math.cos(phi);
    for (let j = 0; j < n; j++) {
      v.set(pts[j][0] * s, pts[j][1], pts[j][0] * c);
      if (warp) warp(v, j, wts ? wts[j] : 0, pts[j], phi);
      const k = i * n + j;
      pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      uv[k * 2] = (i / segs) * span * rMax / 6; uv[k * 2 + 1] = vOf(j);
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
  if (full) for (let j = 0; j < n; j++) avg(j, segs * n + j);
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
    pearls: [],           // pearl spheres (ring frame)
    yShift: null,         // y offset of the band centre line as a function of the ring angle (chevron / wave)
    ends: null,           // open / bypass band ends [{ phi, dy }]
  };
}
function addGemInstance(ctx, gem, kind, color, matrix, small, key) {
  let e = ctx.gems.get(key);
  if (!e) { e = { gem, kind, color, small, matrices: [] }; ctx.gems.set(key, e); }
  else gem.geometry.dispose();
  e.matrices.push(matrix);
}

// head matrix: ring angle phi around the band (0 = top), girdle centre at radius zG, optional yaw about the stone axis
function headMatrix(phi, zG, yaw = 0, dy = 0) {
  const m = new THREE.Matrix4().makeRotationY(phi);
  if (dy) m.premultiply(new THREE.Matrix4().makeTranslation(0, dy, 0));
  m.multiply(new THREE.Matrix4().makeTranslation(0, 0, zG));
  m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  if (yaw) m.multiply(new THREE.Matrix4().makeRotationY(yaw));
  return m;
}

const DEG = Math.PI / 180;
function defaultProngAngles(shape, n, gem) {
  if (shape === 'pear') return [90, 18, 162, 238, 302].map((d) => d * DEG);
  if (shape === 'heart') return [90, 205, 335].map((d) => d * DEG);
  if (shape === 'trillion') return [90, 210, 330].map((d) => d * DEG);
  if (shape === 'radiant' || shape === 'oldmine') { const ca = Math.atan2(gem.b, gem.a); return [ca, Math.PI - ca, Math.PI + ca, 2 * Math.PI - ca]; }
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
  const base = bandPoint(u.x * Math.max(gem.a, gem.b) * 0.38, u.z * Math.max(gem.a, gem.b) * 0.38, bandY, w * 0.3, opts.yaw || 0, opts.dy || 0, 0.35);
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

// Point on the band below a head-local (gem frame) position (x, z): the across-finger coordinate is clamped onto
// the band (|c| <= cMax around the band centre line), accounting for the head's yaw and its offset dy along the finger.
function bandPoint(x, z, bandY, cMax, yaw = 0, dy = 0, sink = 0.35) {
  const c0 = Math.cos(yaw), s0 = Math.sin(yaw);
  const xa = c0 * x + s0 * z, za = -s0 * x + c0 * z;             // yawed (head) frame: x along the band, -z along the finger
  const c = THREE.MathUtils.clamp(dy - za, -cMax, cMax);
  const zb = dy - c;
  return new THREE.Vector3(c0 * xa - s0 * zb, bandY(xa) - sink, s0 * xa + c0 * zb);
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

// Centre stone head (prong / bezel / halo / flush / cluster / pearl) at ring angle phi, offset dy along the finger,
// turned by yaw about the stone axis (eastWest = yaw 90°: the stone's length runs across the finger). Returns { zG, gem, outerR, M }.
function buildHead(ctx, st, o = {}) {
  const phi = o.phi || 0, setting = o.setting || st.setting || 'prong';
  const shape = st.shape || 'round';
  const yaw = (o.yaw || 0) + (st.eastWest ? Math.PI / 2 : 0) + (st.yaw || 0);
  const dy = o.dy || 0;
  if (shape === 'pearl') return buildPearlHead(ctx, st, phi, dy);
  const gem = makeGem(shape, st.diameterMm || 5, st.widthMm || 0);
  const { girdle: g, crown, pav } = gem;
  const Rm = Math.max(gem.a, gem.b), Rmin = Math.min(gem.a, gem.b);
  const { Ro, w } = ctx;
  const size = st.diameterMm || 5;
  let culetSink = setting === 'bezel' ? 0.55 : setting === 'halo' ? -0.25 : setting === 'cluster' ? 0.2 : 0.35;
  if (o.high) culetSink = -0.55;
  if (st.hiddenHalo) culetSink = Math.min(culetSink, -0.15);
  if (o.culetSink !== undefined) culetSink = o.culetSink;
  const zG = Ro - culetSink + pav;
  const M = headMatrix(phi, zG, yaw, dy);
  const bandY = (x) => Math.sqrt(Math.max(0, Ro * Ro - x * x)) - zG;
  const parts = [];
  const kind = gemKind(st);
  const gkey = 'g:' + shape + size + (st.widthMm || 0) + kind + (st.color || '');
  addGemInstance(ctx, gem, kind, st.color, M, false, gkey);
  let outerR = Rm;

  if (setting === 'bezel') {
    const wall = Math.max(0.45, Math.min(0.7, 0.08 * Rm + 0.2)) * (st.thickBezel ? 1.6 : 1);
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
    pinchToBand(stem, bot, sb, w, gem, yaw, dy);
    parts.push(stem);
    outerR = Rm + wall;
  } else if (setting === 'flush') {
    // flush (gypsy) setting: the band is dented around the stone by buildBand; add a bright-cut collar
    const top = crown;
    parts.push(loftOutline(gem, [[1, -0.06, top - 0.06], [1, 0.05, top + 0.02], [1, 0.42, top - 0.04], [1, 0.3, top - 0.35], [1, -0.02, top - 0.3]], 64));
  } else if (setting === 'cluster') {
    outerR = buildCluster(ctx, st, gem, parts, bandY, M, yaw, dy);
  } else {
    const nP = o.prongs || st.prongs || 4;
    const angles = o.prongAngles || defaultProngAngles(shape, nP, gem);
    const small = 2 * Math.sqrt(gem.a * gem.b) < 4.2;
    const pSize = 2 * Math.sqrt(gem.a * gem.b);
    const pr = THREE.MathUtils.clamp(0.055 * pSize + 0.1, 0.22, 0.5) * (setting === 'halo' ? 0.8 : 1);
    for (const a of angles) {
      const tipLike = (shape === 'pear' && Math.abs(a - Math.PI / 2) < 0.1) || (shape === 'heart' && Math.abs(a - Math.PI / 2) < 0.1) ||
        (shape === 'marquise' && Math.abs(Math.sin(a)) > 0.99) || shape === 'trillion';
      parts.push(clawGeometry(gem, a, pr, bandY, w, { vprong: tipLike, yaw, dy }));
    }
    // gallery rail ≈ 1/3 down the pavilion, 0.25 mm clear of it; a lower basket rail on larger stones
    const tube = THREE.MathUtils.clamp(pav / 6, 0.17, 0.36);
    if (st.hiddenHalo) buildHiddenHalo(ctx, gem, parts, M, tube);
    else parts.push(railGeometry(gem, 0.36, 0.22, tube));
    if (!small && setting !== 'halo') parts.push(railGeometry(gem, 0.74, 0.18, tube * 0.8, 40));

    if (setting === 'halo') outerR = buildHalo(ctx, st, gem, parts, bandY, M, yaw, dy);
    if (o.cathedral) buildCathedral(ctx, gem, zG, tube);
  }
  if (parts.length) {
    const m = mergeGeoms(parts);
    m.applyMatrix4(M);
    ctx.metal.push(m);
  }
  return { zG, gem, outerR, M };
}

// Hidden halo: a ring of small diamonds tucked under the girdle (seen from the side), on its own rail.
function buildHiddenHalo(ctx, gem, parts, M, tube) {
  const hs = THREE.MathUtils.clamp(Math.min(gem.a, gem.b) * 0.3, 0.9, 1.25);
  const f = 0.2, yd = -gem.girdle / 2 - gem.pav * f - hs * 0.15;
  const off = hs * 0.42;
  const N = 128, path = [];
  for (let i = 0; i <= N; i++) { const q = outlinePoint(gem, i / N * Math.PI * 2, 1 - f * 0.9, off); path.push(new THREE.Vector3(q.x, yd, q.z)); }
  let L = 0; const acc = [0];
  for (let i = 1; i <= N; i++) { L += path[i].distanceTo(path[i - 1]); acc.push(L); }
  const count = Math.max(10, Math.floor(L / (hs + 0.08)));
  const at = (sv) => { let j = 0; while (j < N - 1 && acc[j + 1] < sv) j++; const t = (sv - acc[j]) / Math.max(1e-9, acc[j + 1] - acc[j]); return new THREE.Vector3().lerpVectors(path[j], path[j + 1], t); };
  const tilt = 0.85;   // stones lean outward (~49°) so they catch light from the side
  for (let i = 0; i < count; i++) {
    const p = at((i + 0.5) / count * L);
    const ang = Math.atan2(p.z, p.x);
    const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
    m.multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang)), -tilt));
    m.premultiply(M);
    addGemInstance(ctx, makeGem('round', hs), 'diamond', '#ffffff', m, true, 'hhalo' + hs);
  }
  // seat rail under the halo stones + the usual gallery rail a little lower
  const pts = []; for (let i = 0; i < 64; i++) { const q = outlinePoint(gem, i / 64 * Math.PI * 2, 1 - f * 1.4, off * 0.6 + tube); pts.push(new THREE.Vector3(q.x, yd - hs * 0.45, q.z)); }
  parts.push(sweep(pts, pts.map(() => [tube, tube * 0.9]), _up, 7, true));
}

// Pearl on a cup and peg (no facets: one physical material).
function buildPearlHead(ctx, st, phi, dy) {
  const d = st.diameterMm || 7, r = d / 2;
  const { Ro, w } = ctx;
  const zc = Ro + r * 0.78;
  const M = headMatrix(phi, zc, 0, dy);
  const geo = new THREE.SphereGeometry(r, 32, 22); geo.deleteAttribute('uv');
  geo.applyMatrix4(M);
  ctx.pearls.push({ geo, color: st.color });
  // cup: a shallow bowl hugging the lower pearl, pinched onto the band
  const fake = { a: r * 0.62, b: r * 0.62, R: () => r * 0.62 };
  const cupTop = -r * 0.79, sb = -(zc - Ro) - 0.25;
  const cup = loftOutline(fake, [[1, 0.06, cupTop + 0.12], [1, 0.25, cupTop - 0.05], [0.7, 0.1, cupTop - 0.55], [0.4, 0, sb], [0.15, 0, sb], [0.3, 0, cupTop], [0.95, -0.02, cupTop + 0.1]], 40);
  pinchToBand(cup, cupTop - 0.2, sb, w, fake);
  const m = mergeGeoms([cup]); m.applyMatrix4(M);
  ctx.metal.push(m);
  return { zG: zc, gem: { a: r, b: r, crown: r, pav: r, girdle: 0 }, outerR: r, M };
}

// Cluster / flower: petals (round, pear or marquise; length radial) around the centre stone, on a common plate,
// held by beads between petals.
function buildCluster(ctx, st, gem, parts, bandY, M, yaw, dy) {
  const pe = st.petals || { shape: 'round', diameterMm: 2.2, count: 8 };
  const n = pe.count || 8;
  const pShape = pe.shape || 'round';
  const pg = makeGem(pShape, pe.diameterMm || 2, pe.widthMm || 0);
  const cR = Math.max(gem.a, gem.b);
  const halfLen = pg.b, halfW = pg.a;
  // radius so that neighbours clear each other and the centre
  const rMinNeighbour = (halfW + 0.12) / Math.sin(Math.PI / n);
  const rc = Math.max(cR + halfLen + 0.15, rMinNeighbour);
  const hy = -gem.girdle / 2 - gem.pav * 0.12 - (pe.drop || 0.1);
  const kind = gemKind({ color: pe.color || '#ffffff', gem: pe.gem });
  const pkey = 'petal' + pShape + pe.diameterMm + (pe.color || '');
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) / n * Math.PI * 2;
    const m = new THREE.Matrix4().makeTranslation(Math.cos(a) * rc, hy, Math.sin(a) * rc);
    m.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2 - a));   // gem +z (tip) points outward
    m.premultiply(M);
    addGemInstance(ctx, makeGem(pShape, pe.diameterMm || 2, pe.widthMm || 0), kind, pe.color || '#ffffff', m, true, pkey);
    // beads: one between petals at the rim, one between petal pair and centre
    const ab = a + Math.PI / n;
    const rb = rc + halfLen * 0.35;
    parts.push(sphereAt(new THREE.Vector3(Math.cos(ab) * rb, hy + pg.crown * 0.6, Math.sin(ab) * rb), Math.max(0.2, halfW * 0.32), 7));
    const rb2 = cR + 0.05;
    parts.push(sphereAt(new THREE.Vector3(Math.cos(ab) * rb2, -gem.girdle / 2 + 0.12, Math.sin(ab) * rb2), Math.max(0.19, cR * 0.1), 7));
  }
  pg.geometry.dispose();
  // plate under everything + stem into the band
  const plateR = rc + halfLen * 0.75;
  const disk = { a: plateR, b: plateR, R: () => plateR };
  const pTop = hy - pg.pav * 0.55, pBot = pTop - 0.55;
  parts.push(loftOutline(disk, [[1, 0, pTop], [1, 0, pBot + 0.15], [0.94, 0, pBot], [0, 0, pBot], [0, 0, pTop]], 64, false));
  const sb = bandY(plateR * 0.25) - 0.3;
  const stem = loftOutline(disk, [[0.7, 0, pBot + 0.05], [0.3, 0, sb], [0.12, 0, sb], [0.5, 0, pBot + 0.05]], 40);
  pinchToBand(stem, pBot, sb, ctx.w, disk, yaw, dy);
  parts.push(stem);
  return plateR;
}

// squeeze a stem/basket so it fits on the band (finger axis = gem z) as it approaches the band
function pinchToBand(geom, yTop, yBot, w, gem, yaw = 0, dy = 0) {
  const p = geom.attributes.position;
  const c0 = Math.cos(yaw), s0 = Math.sin(yaw);
  // extent of the outline across the finger (after yaw)
  const zMax = Math.max(0.01, Math.abs(c0) * gem.b + Math.abs(s0) * gem.a);
  const target = Math.min(1, (w * 0.45) / zMax);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), x = p.getX(i), z = p.getZ(i);
    const f = THREE.MathUtils.clamp((yTop - y) / Math.max(0.01, yTop - yBot), 0, 1);
    const xa = c0 * x + s0 * z, za = -s0 * x + c0 * z;
    // across-finger coordinate c = dy - za; the stem bottom is the stone's local offset squeezed and centred on the band
    const c = dy - za, cn = (1 - f) * c + f * (-za * target);
    const zn = dy - cn;
    p.setX(i, c0 * xa - s0 * zn); p.setZ(i, s0 * xa + c0 * zn);
  }
  geom.computeVertexNormals();
}

function buildHalo(ctx, st, gem, parts, bandY, M, yaw = 0, dy = 0) {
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
  pinchToBand(bask, frameBot, sb, ctx.w, gem, yaw, dy);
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
// opts: arc (total angle), full (whole circumference), skip (no stones for |phi| < skip: under a centre head)
function buildPave(ctx, st, opts) {
  const { Ro, w } = ctx;
  const channel = st.setting === 'channel';
  const shape = channel ? (st.shape || 'baguette') : 'round';
  const d = channel ? st.diameterMm || 2.4 : Math.min(st.diameterMm || 1.5, w * 0.7);
  const gem = makeGem(shape, d, channel ? (st.widthMm || d * 0.5) : 0);
  const along = channel ? gem.a * 2 : d;                   // stone extent along the band
  const pitch = channel ? along + 0.04 : d + 0.16;
  const arc = opts.full ? Math.PI * 2 : opts.arc;
  let count = Math.max(3, Math.floor((arc * Ro) / pitch));
  let step = pitch / Ro;
  if (opts.full) step = Math.PI * 2 / count;
  const start = opts.full ? 0 : -step * (count - 1) / 2;
  const zG = Ro - gem.crown - (channel ? 0.04 : 0.02);
  const kind = gemKind(st);
  const parts = [];
  const beadR = Math.max(0.17, Math.min(0.24, d * 0.15));
  const half = d / 2;
  const skip = opts.skip || 0;
  const ys = ctx.yShift, yo = ctx.yOff || 0;
  const used = [];
  for (let i = 0; i < count; i++) {
    const phi = start + i * step;
    const pw = ((phi + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    if (Math.abs(pw) < skip) continue;
    used.push(phi);
    const dyS = yo + (ys ? ys(pw) : 0);
    const yawS = ys ? -Math.atan((ys(pw + 0.01) - ys(pw - 0.01)) / (0.02 * Ro)) : 0;
    addGemInstance(ctx, makeGem(shape, d, channel ? (st.widthMm || d * 0.5) : 0), kind, st.color, headMatrix(phi, zG, yawS, dyS), true, 'pave' + (st.color || ''));
  }
  if (!channel) {
    const beadsAt = [];
    used.forEach((phi, k) => {
      if (k === 0 && !opts.full) beadsAt.push(phi - step / 2);
      if (opts.full || k < used.length - 1) beadsAt.push(phi + step / 2);
      if (k === used.length - 1 && !opts.full) beadsAt.push(phi + step / 2);
      if (skip && k < used.length - 1 && used[k + 1] - phi > step * 1.5) beadsAt.push(phi + step / 2, used[k + 1] - step / 2);
    });
    for (const pb of [...new Set(beadsAt.map((v) => v.toFixed(5)))].map(Number)) {
      const pw = ((pb + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      const dyS = yo + (ys ? ys(pw) : 0);
      for (const sy of [-1, 1]) {
        const rb = Ro + beadR * 0.15;
        parts.push(sphereAt(new THREE.Vector3(Math.sin(pb) * rb, dyS + sy * (half + beadR * 0.05), Math.cos(pb) * rb), beadR, 7));
      }
    }
  }
  gem.geometry.dispose();
  if (parts.length) ctx.metal.push(mergeGeoms(parts));
  const groove = { width: channel ? d - 0.2 : d + 0.06, depth: gem.crown + gem.girdle + (channel ? 0.25 : 0.2) };
  return { groove, arc: opts.full ? Math.PI * 2 + 1 : count * step };
}

// Raised row of stones with shared claws (beştaş, tamtur/eternity). Any shape; eastWest lays elongated stones along the
// band (length follows the circumference); colors/gems: alternating stone colours (keep to ≤ 3 for the draw-call budget).
function buildRow(ctx, st, opts) {
  const { Ro } = ctx;
  const d = st.diameterMm || 2;
  const shape = st.shape || 'round';
  const ew = !!st.eastWest;
  const gem = makeGem(shape, d, st.widthMm || 0);
  const full = !!opts.full;
  const ext = ew ? gem.b * 2 : gem.a * 2;                  // extent along the band
  const across = ew ? gem.a : gem.b;                       // half extent across the finger
  const pitch = ext + 0.18;
  let count = opts.count || 5, step;
  if (full) { count = Math.max(8, Math.floor((2 * Math.PI * (Ro + 0.3)) / pitch)); step = 2 * Math.PI / count; }
  else step = pitch / (Ro + gem.crown);
  const start = full ? 0 : -step * (count - 1) / 2;
  const zG = Ro + 0.12 + gem.girdle / 2 + (full ? 0.0 : 0.15);
  const colors = st.colors || [st.color];
  const parts = [];
  const pr = THREE.MathUtils.clamp(Math.min(gem.a, gem.b) * 2 * 0.09, 0.17, 0.28);
  const R = across;
  for (let i = 0; i < count; i++) {
    const c = colors[i % colors.length];
    const kind = gemKind({ ...st, color: c, gem: st.gems ? st.gems[i % st.gems.length] : st.gem });
    addGemInstance(ctx, makeGem(shape, d, st.widthMm || 0), kind, c, headMatrix(start + i * step, zG, ew ? Math.PI / 2 : 0), true, 'row' + c + kind);
  }
  // shared claws between neighbours (and at both ends of a partial row), on both sides of the band
  const clawAt = [];
  for (let i = 0; i < count - (full ? 0 : 1); i++) clawAt.push(start + (i + 0.5) * step);
  if (!full) { clawAt.push(start - step * 0.42, start + (count - 1) * step + step * 0.42); }
  const roundish = shape === 'round' || shape === 'cushion' || shape === 'oval';
  for (const pc of clawAt) {
    const isEnd = !full && (pc < start || pc > start + (count - 1) * step);
    const sn = Math.sin(pc), cs = Math.cos(pc);
    const tang = new THREE.Vector3(cs, 0, -sn);
    for (const sy of [-1, 1]) {
      const ys = sy * R * (isEnd ? 0.5 : (roundish ? 0.62 : 0.8));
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

const wrapPi = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
const smooth01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// End caps for an open lathe (cuff / bypass bands): fan-triangulate the first and last profile ring.
function latheCaps(g, n, segs) {
  const pos = g.attributes.position, add = [], nor = [];
  for (const [i, sgn] of [[0, -1], [segs, 1]]) {
    const ring = []; for (let j = 0; j < n - 1; j++) ring.push(new THREE.Vector3().fromBufferAttribute(pos, i * n + j));
    const c = ring.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / ring.length);
    // outward direction = along the band at this end
    const nb = new THREE.Vector3().fromBufferAttribute(pos, (i === 0 ? 1 : segs - 1) * n);
    const out = new THREE.Vector3().fromBufferAttribute(pos, i * n).sub(nb).normalize();
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j], b = ring[(j + 1) % ring.length];
      const nn = new THREE.Vector3().subVectors(a, c).cross(new THREE.Vector3().subVectors(b, c));
      if (nn.lengthSq() < 1e-14) continue;
      const flip = nn.dot(out) < 0;
      const tri = flip ? [c, b, a] : [c, a, b];
      for (const p of tri) { add.push(p.x, p.y, p.z); nor.push(out.x, out.y, out.z); }
    }
    void sgn;
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(add, 3));
  cg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return cg;
}

// Outer radius of a band profile as a function of y (for placing flush stones on domes).
function outerRadiusFn(pts, Ri, t) {
  const o = pts.filter((p) => p[0] > Ri + 0.55 * t).sort((p, q) => p[1] - q[1]);
  return (y) => {
    if (!o.length) return Ri + t;
    if (y <= o[0][1]) return o[0][0];
    for (let i = 1; i < o.length; i++) if (o[i][1] >= y) { const a = o[i - 1], b = o[i], f = (y - a[1]) / Math.max(1e-6, b[1] - a[1]); return a[0] + (b[0] - a[0]) * f; }
    return o[o.length - 1][0];
  };
}

// ---------------------------------------------------------------------------------------------
// Band. bo: { yOff (mm along the finger, double bands), pave (false: no stones on this band), name }
function buildBand(ctx, group, bandMat, band2Mat, bo = {}) {
  const { spec, Ri, w, t } = ctx;
  const st = spec.stone;
  const yOff = bo.yOff || 0;
  ctx.yOff = yOff;
  const profileKind = spec.profile || 'comfort';
  const o = { maxSeg: 0.35 };
  let segs = 128;
  const fl = spec.flutes;
  if (fl) { segs = Math.max(128, Math.round(fl.count * (fl.style === 'bulge' ? 8 : 6))); o.maxSeg = 0.42; }
  if (ctx.yShift) segs = Math.max(segs, 160);
  if (spec.double) o.maxSeg = 0.5;
  let grooveInfo = null, dent = null;
  if (bo.pave !== false) {
    if (st && (st.setting === 'pave' || st.setting === 'channel')) {
      grooveInfo = buildPave(ctx, st, { arc: st.arcDeg ? st.arcDeg * DEG : Math.PI * 0.95, full: !!st.full });
    } else if (spec.pave) {
      grooveInfo = buildPave(ctx, { setting: 'pave', color: '#ffffff', ...spec.pave }, { arc: (spec.pave.arcDeg || 150) * DEG, skip: (spec.pave.skipDeg || 0) * DEG, full: !!spec.pave.full });
    }
    if (grooveInfo) o.groove = grooveInfo.groove;
  }
  if (st && st.setting === 'flush' && !spec.signet) { o.maxSeg = 0.18; segs = 200; }
  if (spec.grooves) o.grooves = spec.grooves;
  // centre stripe: two-tone, enamel or inlay
  const stripeSrc = !spec.twist && !spec.double && (spec.enamel || spec.inlay || spec.metal2);
  const stripeC = stripeSrc ? (spec.stripeMm || (spec.enamel && spec.enamel.stripeMm) || (spec.inlay && spec.inlay.widthMm) || 1.5) / 2 : 0;
  let prof = o.groove ? 'flat' : profileKind;
  if (stripeSrc) {
    if (prof === 'comfort' || prof === 'dome') o.notches = [stripeC];
    else if (prof === 'flat' || prof === 'bevel') o.grooves = [...(o.grooves || []), { y: 0, width: stripeC * 2 - 0.04, depth: spec.metal2 ? 0.07 : 0.1 }];
  }
  if (spec.finish === 'hammered' || spec.finish === 'matte') o.maxSeg = Math.min(o.maxSeg, 0.3);
  if (spec.bevelTop) o.bevelTop = spec.bevelTop;
  const { pts, wts } = bandProfile(prof, Ri, w, t, o);

  // open (cuff) / bypass ranges: the band ends at the top
  let range = null, off = 0;
  if (spec.open) { const g = spec.open.gapDeg * DEG; range = { phi0: g / 2, span: Math.PI * 2 - g }; ctx.ends = [{ phi: g / 2, dy: 0 }, { phi: -g / 2, dy: 0 }]; }
  if (spec.bypass) {
    const ov = spec.bypass.overlapDeg * DEG, span = Math.PI * 2 + ov;
    range = { phi0: -ov / 2, span };
    off = spec.bypass.offsetMm || ((w + 0.4) / 2) * span / (Math.PI * 2);
    ctx.ends = [{ phi: -ov / 2, dy: off }, { phi: ov / 2, dy: -off }];
  }
  if (range) segs = Math.max(segs, 150);

  // vertex warps: taper (narrower/wider at the top), signet shoulders, groove fade outside the stone arc, flush dent,
  // flutes / croissant ribs, chevron / wave (yShift), bypass helix, double-band offset
  const taper = spec.taper ? spec.taper.topWidthMm / w : 1;
  const taperSpan = spec.taper && spec.taper.spanDeg ? Math.cos(spec.taper.spanDeg * DEG) : 0.25;
  const sig = spec.signet;
  const grooveArc = grooveInfo ? grooveInfo.arc / 2 + 0.02 : 0;
  if (st && st.setting === 'flush' && !spec.signet) {
    const gem = makeGem(st.shape || 'round', st.diameterMm || 3);
    dent = { R: Math.max(gem.a, gem.b), zTable: Ri + t + 0.03, zSeat: Ri + t - gem.crown - 0.12 };
    gem.geometry.dispose();
  }
  const ys = ctx.yShift;
  const b0 = w / 2;
  const warp = (v, j, wt, p, phi) => {
    const r = Math.hypot(v.x, v.z), psi = wrapPi(phi), cpsi = Math.cos(psi);
    const outerW = THREE.MathUtils.clamp((p[0] - Ri) / t, 0, 1);
    if (taper !== 1) {
      const f = THREE.MathUtils.smoothstep(cpsi, taperSpan, 1.0);
      v.y *= 1 + (taper - 1) * f;
    }
    if (sig) {
      const f = THREE.MathUtils.smoothstep(cpsi, 0.35, 0.97);
      const wTop = sig.faceLengthMm * 0.86;
      v.y *= 1 + (wTop / w - 1) * f * f;
      const bulge = 1.4 * f * f * outerW;
      v.x *= (r + bulge) / r; v.z *= (r + bulge) / r;
    }
    if (fl && outerW > 0.3) {
      const yy = p[1] / b0;
      const ph = fl.count * psi / (Math.PI * 2) + (fl.slant || 0) * yy * 0.5;
      const u = ph - Math.floor(ph);
      const sc = 4 * u * (1 - u);                                   // 0 at the ridge, 1 mid-flute
      const shape = fl.style === 'bulge' ? 1 - Math.sqrt(sc) : sc;  // croissant: round bulges, narrow grooves
      const fade = THREE.MathUtils.smoothstep(outerW, 0.3, 0.75) * (fl.style === 'bulge' ? 1 : 1 - THREE.MathUtils.smoothstep(Math.abs(yy), 0.82, 1.0) * 0.7);
      const dr = -fl.depth * shape * fade;
      const rr = Math.hypot(v.x, v.z); v.x *= (rr + dr) / rr; v.z *= (rr + dr) / rr;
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
    if (ys) v.y += ys(psi);
    if (range && off) v.y += off * (1 - 2 * (phi - range.phi0) / range.span);
    v.y += yOff;
  };

  if (stripeSrc) {
    // stripe: split the profile at the notches into the centre stripe (metal2 / enamel / inlay) and the rest
    const c = stripeC;
    const isStripe = pts.map((q) => q[0] > Ri + 0.5 * t && Math.abs(q[1]) <= c + 1e-6);
    const s0 = isStripe.indexOf(true), s1 = isStripe.lastIndexOf(true);
    const stripe = pts.slice(s0, s1 + 1), wS = wts.slice(s0, s1 + 1);
    const rest = pts.slice(s1).concat(pts.slice(1, s0 + 1)), wR = wts.slice(s1).concat(wts.slice(1, s0 + 1));
    const g1 = lathe(rest, segs, warp, wR, false, Ri + 0.4 * t, range), g2 = lathe(stripe, segs, warp, wS, false, Ri + 0.4 * t, range);
    const m1 = new THREE.Mesh(g1, bandMat); m1.name = 'band';
    const m2 = new THREE.Mesh(g2, band2Mat); m2.name = 'band-stripe';
    group.add(m1, m2);
  } else {
    const g = lathe(pts, segs, warp, wts, true, Ri + 0.4 * t, range);
    const m = new THREE.Mesh(g, bandMat); m.name = bo.name || 'band';
    group.add(m);
    if (range) { const caps = latheCaps(g, pts.length, segs); ctx.metal.push(caps); }
  }
  if (spec.milgrain) {
    const parts = [];
    for (const sy of [-1, 1]) {
      const path = [];
      const yy = sy * (w / 2 - 0.27), rr = Ri + t + 0.02;
      for (let i = 0; i < 160; i++) { const a = i / 160 * Math.PI * 2; path.push(new THREE.Vector3(Math.sin(a) * rr, yy + yOff + (ys ? ys(wrapPi(a)) : 0), Math.cos(a) * rr)); }
      parts.push(beadedTube(path, 0.17, 0.4, _up, true, 5));
    }
    const mg = new THREE.Mesh(mergeGeoms(parts), bandMat);
    mg.name = 'milgrain';
    group.add(mg);
  }
  if (sig && !bo.noSignet) buildSignetFace(ctx, group, bandMat);
  if (spec.scatter && !bo.noScatter) buildScatter(ctx, outerRadiusFn(pts, Ri, t));
}

// Flush-set stones scattered over the top of a (domed) band ("yıldız" / celestial look), each with a bright-cut collar.
function buildScatter(ctx, rOut) {
  const sc = spec0(ctx).scatter;
  const rnd = rng(sc.seed || 5);
  const sizes = sc.sizes || [1.2, 1.5, 2.0];
  const { w } = ctx;
  const placed = [];
  const parts = [];
  let tries = 0;
  while (placed.length < (sc.count || 9) && tries++ < 600) {
    const d = sizes[placed.length % sizes.length];
    const psi = (rnd() * 2 - 1) * (sc.spreadDeg || 70) * DEG;
    const y = (rnd() * 2 - 1) * (w * 0.36 - d * 0.3);
    const r = rOut(y);
    const ok = placed.every((q) => Math.hypot((q.psi - psi) * r, q.y - y) > (q.d + d) / 2 + 0.55);
    if (!ok) continue;
    placed.push({ psi, y, d });
    const gem = makeGem('round', d);
    const M = headMatrix(psi, r - gem.crown + 0.04, 0, y);
    addGemInstance(ctx, gem, gemKind({ color: sc.color || '#ffffff', gem: sc.gem }), sc.color || '#ffffff', M, true, 'scatter' + d + (sc.color || ''));
    const top = gem.crown;
    const fake = makeGem('round', d);
    const collar = loftOutline(fake, [[1, -0.05, top - 0.05], [1, 0.05, top + 0.0], [1, 0.32, top - 0.06], [1, 0.26, top - 0.4], [1, -0.03, top - 0.35]], 28);
    fake.geometry.dispose();
    collar.applyMatrix4(M);
    parts.push(collar);
  }
  if (parts.length) ctx.metal.push(mergeGeoms(parts));
}
const spec0 = (ctx) => ctx.spec;

// Twisted strands (burgu), rope (3 strands) or a love knot (strands side by side that wrap round each other on top).
function buildTwist(ctx, group, matA, matB) {
  const { Ri, w, t, spec } = ctx;
  const tw = spec.twist;
  const turns = tw.turns || 15;
  const strands = tw.strands || 2;
  const knot = !!tw.knot;
  const rs = strands > 2 ? Math.min(t * 0.42, w * 0.24) : Math.min(t * 0.5, w * 0.27);
  const ay = w / 2 - rs, ar = Math.max(0.05, t / 2 - rs) + (knot ? rs * 0.55 : 0);
  const Rc = Ri + t / 2 + (knot ? rs * 0.55 : 0);
  const N = knot ? 260 : Math.max(160, turns * 18);
  const win = (tw.spanDeg || 70) * DEG;
  for (let s = 0; s < strands; s++) {
    const ph = s / strands * Math.PI * 2 + (knot ? Math.PI / 2 : 0);
    const pts = [], radial = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2;
      let k;
      if (knot) {
        const ps = wrapPi(a);
        k = ph + (tw.knotTurns || 1) * Math.PI * 2 * smooth01((ps + win) / (2 * win));
      } else k = turns * a + ph;
      // knot: strands lie side by side (y) away from the top; in the knot they also swing outward (r)
      const r = Rc + ar * Math.cos(k) * (knot ? Math.max(0.0, 1 - Math.abs(wrapPi(a)) / win) : 1);
      pts.push(new THREE.Vector3(Math.sin(a) * r, ay * Math.sin(k), Math.cos(a) * r));
      radial.push(new THREE.Vector3(Math.sin(a), 0, Math.cos(a)));
    }
    const g = sweep(pts, pts.map(() => [rs, rs]), (i) => radial[i], 10, true);
    const m = new THREE.Mesh(g, s % 2 ? matB : matA); m.name = 'strand';
    group.add(m);
  }
}

// Beaded band: a row of polished balls.
function buildBeaded(ctx, group, mat) {
  const { Ri, spec } = ctx;
  const d = spec.beaded.beadMm || 2;
  const Rc = Ri + d / 2;
  const n = Math.floor(2 * Math.PI * Rc / (d * 1.0));
  const parts = [];
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; parts.push(sphereAt(new THREE.Vector3(Math.sin(a) * Rc, 0, Math.cos(a) * Rc), d / 2, 12)); }
  // a thin hidden core wire keeps the balls visually joined
  const core = []; for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2; core.push(new THREE.Vector3(Math.sin(a) * Rc, 0, Math.cos(a) * Rc)); }
  parts.push(sweep(core, core.map(() => [d * 0.22, d * 0.22]), _up, 6, true));
  const m = new THREE.Mesh(mergeGeoms(parts), mat); m.name = 'band';
  group.add(m);
}

// Curb / cable chain band: oval links around the finger, alternately tilted about the chain direction.
function buildChain(ctx, group, mat) {
  const { Ri, w, spec } = ctx;
  const ch = spec.chain;
  const wire = ch.wireMm || 0.9, rw = wire / 2;
  const B = Math.max(0.6, w / 2 - rw);                  // half width of a link
  const tilt = (ch.tiltDeg ?? 32) * DEG;
  const Rc = Ri + B * Math.sin(tilt) + rw + 0.05;
  const pitch0 = ch.pitchMm || 2.0;
  const n = Math.max(12, Math.round(2 * Math.PI * Rc / pitch0) & ~1);   // even, so alternation closes
  const pitch = 2 * Math.PI * Rc / n;
  const A = pitch * 0.98;                              // half length: each link reaches into its neighbours
  const parts = [];
  for (let k = 0; k < n; k++) {
    const ak = k / n * Math.PI * 2, s = k % 2 ? 1 : -1;
    const pts = [];
    const M = 28;
    for (let i = 0; i < M; i++) {
      const u = i / M * Math.PI * 2;
      const along = A * Math.cos(u) * 0.86, across = B * Math.sin(u);
      const a = ak + along / Rc;
      const r = Rc + s * Math.sin(tilt) * across * (ch.style === 'cable' ? 0 : 1);
      pts.push(new THREE.Vector3(Math.sin(a) * r, Math.cos(tilt) * across, Math.cos(a) * r));
    }
    parts.push(sweep(pts, pts.map(() => [rw, rw * (ch.flat ? 0.7 : 1)]), (i) => new THREE.Vector3(pts[i].x, 0, pts[i].z).normalize(), 8, true));
  }
  const m = new THREE.Mesh(mergeGeoms(parts), mat); m.name = 'band';
  group.add(m);
}

// Trinity / "Rus yüzüğü": three interlocked round bands, each slightly tilted.
function buildTrinity(ctx, group, mats) {
  const { Ri, t } = ctx;
  const tube = t / 2, tilt = 11 * DEG;
  for (let k = 0; k < 3; k++) {
    const R = (Ri + tube) / Math.cos(tilt) + 0.02;
    const g = new THREE.TorusGeometry(R, tube, 12, 110);
    g.deleteAttribute('uv');
    g.rotateX(Math.PI / 2);
    const ak = k * 2 * Math.PI / 3;
    g.applyMatrix4(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.cos(ak), 0, Math.sin(ak)), tilt));
    const m = new THREE.Mesh(g, mats[k % mats.length]); m.name = 'band';
    group.add(m);
  }
}

// Wrap a motif path given in (along, across, lift) mm onto a cylinder of radius Rm.
const wrapOn = (Rm) => (x, y, z = 0) => { const a = x / Rm; return new THREE.Vector3(Math.sin(a) * (Rm + z), y, Math.cos(a) * (Rm + z)); };

// Motifs on an open band: infinity (sonsuzluk), heart outline (kalp), nazar (evil-eye enamel disc).
function motifGap(ctx) {
  const { spec, Ri, t } = ctx;
  const mo = spec.motif;
  const tube = mo.tubeMm || 0.65;
  const Rm = Ri + tube + 0.15 + (mo.kind === 'infinity' ? tube * 0.6 : 0);
  if (mo.kind === 'infinity') return { gapDeg: (mo.lengthMm || 12) / Rm / DEG * 0.97, Rm, tube };
  if (mo.kind === 'heart') return { gapDeg: (mo.widthMm || 9) / Rm / DEG * 0.96, Rm, tube };
  void t;
  return null;
}
function buildMotif(ctx, group, mat) {
  const { spec, Ri, t, w } = ctx;
  const mo = spec.motif;
  const parts = [];
  if (mo.kind === 'infinity' || mo.kind === 'heart') {
    const { Rm, tube } = motifGap(ctx);
    const W = wrapOn(Rm);
    const pts = [];
    const N = 120;
    if (mo.kind === 'infinity') {
      const L = (mo.lengthMm || 12) / 2, H = (mo.heightMm || 5) / 2;
      for (let i = 0; i < N; i++) {
        const s = i / N * Math.PI * 2, d = 1 + Math.sin(s) ** 2;
        const x = L * Math.cos(s) / d, y = (H / 0.354) * Math.sin(s) * Math.cos(s) / d;
        pts.push(W(x, y, tube * 0.85 * Math.sin(s)));
      }
      // stones along one loop
      if (mo.stones) {
        const d0 = mo.stones.diameterMm || tube * 1.8;
        const gem0 = makeGem('round', d0);
        const k = mo.stones.count || 7;
        for (let i = 0; i < k; i++) {
          const s = Math.PI / 2 + (i + 1) / (k + 1) * Math.PI;
          const dd = 1 + Math.sin(s) ** 2, x = L * Math.cos(s) / dd, y = (H / 0.354) * Math.sin(s) * Math.cos(s) / dd;
          const z = tube * 0.85 * Math.sin(s) + tube * 0.9 - gem0.crown * 0.5;
          addGemInstance(ctx, makeGem('round', d0), 'diamond', '#ffffff', headMatrix(x / Rm, Rm + z, 0, y), true, 'motif');
        }
        gem0.geometry.dispose();
      }
    } else {
      const k = (mo.widthMm || 9) / 32;
      for (let i = 0; i < N; i++) {
        const tt = i / N * Math.PI * 2;
        const hx = 16 * Math.sin(tt) ** 3, hy = 13 * Math.cos(tt) - 5 * Math.cos(2 * tt) - 2 * Math.cos(3 * tt) - Math.cos(4 * tt);
        pts.push(W(hx * k, (hy - 4) * k, 0));
      }
    }
    parts.push(sweep(pts, pts.map(() => [tube, tube]), (i) => pts[i].clone().setY(0).normalize(), 10, true));
  } else if (mo.kind === 'nazar') {
    // bezel cup with a layered enamel eye (one vertex-coloured mesh) on top of the band
    const D = mo.diameterMm || 8, R = D / 2;
    const zc = Ri + t + 0.9;
    const M = headMatrix(0, zc);
    const fake = { a: R, b: R, R: () => R };
    const rim = loftOutline(fake, [[1, -0.05, 0.42], [1, 0.12, 0.55], [1, 0.45, 0.42], [1, 0.5, -0.1], [0.8, 0.0, -0.8], [0.3, 0, -(zc - Ri - t) - 0.3], [0.1, 0, -(zc - Ri - t) - 0.3], [0, 0, 0.1], [0.97, -0.05, 0.1]], 64);
    pinchToBand(rim, -0.2, -(zc - Ri - t) - 0.3, w, fake);
    rim.applyMatrix4(M);
    parts.push(rim);
    const rings = [[0, 0.2, '#0b0c12'], [0.2, 0.42, '#5fb3e6'], [0.42, 0.62, '#f5f4ee'], [0.62, 1.0, '#173c9c']];
    const pos = [], col = [], nor = [];
    const S = 64, cA = new THREE.Color();
    const hAt = (r) => 0.5 + 0.12 * (1 - r * r);
    for (const [r0, r1, c] of rings) {
      cA.set(c);
      const steps = r0 === 0 ? 2 : 3;
      for (let q = 0; q < steps; q++) {
        const ra = (r0 + (r1 - r0) * q / steps) * (R - 0.02), rb = (r0 + (r1 - r0) * (q + 1) / steps) * (R - 0.02);
        for (let i = 0; i < S; i++) {
          const a0 = i / S * Math.PI * 2, a1 = (i + 1) / S * Math.PI * 2;
          const P = (rr, a) => [Math.cos(a) * rr, hAt(rr / R), Math.sin(a) * rr];
          const quad = [P(ra, a0), P(rb, a0), P(rb, a1), P(ra, a0), P(rb, a1), P(ra, a1)];
          for (const v of quad) {
            pos.push(...v); col.push(cA.r, cA.g, cA.b);
            const rr = Math.hypot(v[0], v[2]) / R, slope = 0.24 * rr / R;
            const n = norm3([v[0] / (Math.hypot(v[0], v[2]) || 1) * slope, 1, v[2] / (Math.hypot(v[0], v[2]) || 1) * slope]);
            nor.push(...n);
          }
        }
      }
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    eg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    eg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    // winding: make triangles face up
    const pa = eg.attributes.position;
    for (let i = 0; i < pa.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pa, i), b = new THREE.Vector3().fromBufferAttribute(pa, i + 1), c = new THREE.Vector3().fromBufferAttribute(pa, i + 2);
      if (new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).y < 0) {
        for (const k of [0, 1, 2]) { const tmp = pa.getComponent(i + 1, k); pa.setComponent(i + 1, k, pa.getComponent(i + 2, k)); pa.setComponent(i + 2, k, tmp); }
      }
    }
    eg.applyMatrix4(M);
    const em = new THREE.Mesh(eg, opaqueMaterial('enamel', null, true)); em.name = 'enamel-eye';
    group.add(em);
  }
  if (parts.length) ctx.metal.push(mergeGeoms(parts));
  void mat;
}

// Signet face: oval / cushion / round / octagon table, optional opaque inlay (onyx) or a flush stone in the centre.
function buildSignetFace(ctx, group, mat) {
  const { Ri, t, spec } = ctx;
  const sg = spec.signet;
  const L = sg.faceLengthMm, W = sg.faceWidthMm;
  const shape = sg.shape || 'oval';
  let face;
  if (shape === 'cushion') face = { a: W / 2, b: L / 2, R: outlineFunction('cushion', W / 2, L / 2) };
  else if (shape === 'octagon') {
    const a = W / 2, b = L / 2, c = Math.min(a, b) * 0.42, lines = [[[1, 0], a], [[-1, 0], a], [[0, 1], b], [[0, -1], b]];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lines.push([[sx / Math.SQRT2, sz / Math.SQRT2], (a + b - c) / Math.SQRT2]);
    face = { a, b, R: outlineFunction('emerald', a, b, lines) };
  } else face = { a: W / 2, b: L / 2, R: (p) => 1 / Math.hypot(Math.cos(p) / (W / 2), Math.sin(p) / (L / 2)) };
  const zTop = Ri + t + 1.45;
  const g = loftOutline(face, [
    [0, 0, 0.22], [0.45, 0, 0.18], [0.8, 0, 0.07], [0.96, 0, -0.04], [1, 0.0, -0.18], [1, -0.05, -0.55], [0.96, -0.2, -1.3], [0.7, 0, -1.8], [0, 0, -1.8],
  ], 72, false);
  g.applyMatrix4(headMatrix(0, zTop));
  const m = new THREE.Mesh(g, mat); m.name = 'signet-face';
  group.add(m);
  if (sg.inlay) {
    const k = sg.inlayScale || 0.78;
    const ig = loftOutline(face, [[0, 0, 0.27], [k * 0.96, 0, 0.27], [k, 0, 0.22], [k, 0, -0.2], [0, 0, -0.2]], 72, false);
    ig.applyMatrix4(headMatrix(0, zTop));
    const im = new THREE.Mesh(ig, opaqueMaterial(sg.inlay.kind || 'onyx', sg.inlay.color || '#0c0c0e')); im.name = 'signet-inlay';
    group.add(im);
    // thin polished frame round the tablet
    const fr = loftOutline(face, [[k + 0.035, 0, 0.3], [k + 0.07, 0, 0.24], [k + 0.07, 0, 0.1], [k - 0.01, 0, 0.1], [k - 0.01, 0, 0.3]], 72, false);
    fr.applyMatrix4(headMatrix(0, zTop));
    ctx.metal.push(fr);
  }
  if (spec.stone && spec.stone.setting === 'flush') {
    const st = spec.stone;
    const gem = makeGem(st.shape || 'round', st.diameterMm || 2.5, st.widthMm || 0);
    const top = 0.22 + (sg.inlay ? 0.06 : 0);
    const M = headMatrix(0, zTop + top - gem.crown + 0.02);
    const collar = loftOutline(gem, [[1, -0.06, gem.crown - 0.06], [1, 0.05, gem.crown + 0.02], [1, 0.42, gem.crown - 0.04], [1, 0.3, gem.crown - 0.45], [1, -0.02, gem.crown - 0.4]], 48);
    collar.applyMatrix4(M);
    ctx.metal.push(collar);
    addGemInstance(ctx, gem, gemKind(st), st.color, M, false, 'signet-stone');
  }
}

// ---------------------------------------------------------------------------------------------
// buildRing
export function buildRing(spec, innerDiameterMm = 17) {
  const group = new THREE.Group();
  group.name = 'ring:' + (spec.id || 'custom');
  const Ri = innerDiameterMm / 2;
  const ctx = makeCtx(spec, Ri);
  const finish = spec.finish || 'polished';
  const bandMat = spec.enamelBody ? opaqueMaterial('enamel', spec.enamelBody) : metalMaterial(spec.metal, finish);
  const settingMat = spec.settingMetal ? metalMaterial(spec.settingMetal, 'polished')
    : (finish === 'polished' && !spec.enamelBody ? bandMat : metalMaterial(spec.metal, 'polished'));
  let band2Mat = null;
  if (spec.enamel) band2Mat = opaqueMaterial('enamel', spec.enamel.color);
  else if (spec.inlay) band2Mat = opaqueMaterial(spec.inlay.kind || 'carbon', spec.inlay.color);
  else if (spec.metal2) band2Mat = metalMaterial(spec.metal2, spec.stripeFinish || finish);

  // band centre-line shape
  if (spec.chevron) {
    const c = spec.chevron, span = (c.spanDeg || 50) * DEG, dep = c.depthMm || 1.4;
    ctx.yShift = (psi) => { const s = Math.min(1, Math.abs(psi) / span); return dep * Math.pow(1 - s, 1.6) * (1 - 0.18 * s); };
  } else if (spec.wave) {
    const wv = spec.wave;
    ctx.yShift = (psi) => (wv.amplitudeMm || 0.8) * Math.sin((wv.count || 3) * psi);
  }
  if (spec.motif && (spec.motif.kind === 'infinity' || spec.motif.kind === 'heart')) {
    ctx.spec = spec = { ...spec, open: { gapDeg: motifGap(ctx).gapDeg } };
  }

  const st = spec.stone;
  if (spec.twist) buildTwist(ctx, group, bandMat, band2Mat || bandMat);
  else if (spec.beaded) buildBeaded(ctx, group, bandMat);
  else if (spec.chain) buildChain(ctx, group, bandMat);
  else if (spec.trinity) buildTrinity(ctx, group, [bandMat, band2Mat || bandMat, metalMaterial(spec.metal3 || spec.metal, finish)]);
  else if (spec.double) {
    const gap = spec.double.gapMm ?? 0.5, dy = (ctx.w + gap) / 2;
    buildBand(ctx, group, bandMat, null, { yOff: dy, name: 'band' });
    buildBand(ctx, group, band2Mat || bandMat, null, { yOff: -dy, name: 'band-2', pave: spec.double.pave === 'both', noScatter: true });
    ctx.yOff = 0;
  } else buildBand(ctx, group, bandMat, band2Mat);
  if (spec.motif) buildMotif(ctx, group, bandMat);

  // ball terminals on open bands
  if (spec.terminals && ctx.ends) {
    const d = spec.terminals.diameterMm || 2.5;
    const parts = [];
    for (const e of ctx.ends) {
      const rc = Ri + Math.max(ctx.t * 0.5, d * 0.42);
      parts.push(sphereAt(new THREE.Vector3(Math.sin(e.phi) * rc, e.dy, Math.cos(e.phi) * rc), d / 2, 16));
    }
    ctx.metal.push(mergeGeoms(parts));
  }

  if (st && !spec.signet) {
    const setting = st.setting || 'prong';
    if (setting === 'row') buildRow(ctx, st, { count: st.count || 5 });
    else if (setting === 'eternity') buildRow(ctx, st, { full: true });
    else if (setting === 'pave' || setting === 'channel') { /* built with the band (groove) */ }
    else if (setting === 'station') {
      const n = st.count || 5, sp = (st.spacingDeg || 24) * DEG;
      for (let i = 0; i < n; i++) buildHead(ctx, st, { phi: (i - (n - 1) / 2) * sp, setting: 'bezel', culetSink: st.culetSink ?? 0.6 });
    } else if (st.pair) {
      // two stones (toi-et-moi): at the ends of a bypass / open band, or side by side / diagonal on a closed band
      const a = st, b = { ...st.pair };
      for (const k of ['setting', 'prongs']) if (b[k] === undefined && a[k] !== undefined) b[k] = a[k];
      if (ctx.ends) {
        const yaw = (st.pairYawDeg || 0) * DEG;
        buildHead(ctx, { ...a, pair: undefined }, { phi: ctx.ends[0].phi, dy: ctx.ends[0].dy, setting: a.setting || 'prong', yaw: -yaw });
        buildHead(ctx, b, { phi: ctx.ends[1].phi, dy: ctx.ends[1].dy, setting: b.setting || 'prong', yaw: Math.PI - yaw });
      } else {
        const ga = makeGem(a.shape || 'round', a.diameterMm || 5, a.widthMm || 0), gb = makeGem(b.shape || 'round', b.diameterMm || 5, b.widthMm || 0);
        const layout = st.layout || 'diagonal';
        const ang = layout === 'side' ? 0 : layout === 'stack' ? Math.PI / 2 : (st.layoutDeg || 42) * DEG;
        const ux = Math.cos(ang), uy = -Math.sin(ang);              // (along band, along finger)
        const ext = (g) => (layout === 'side' ? (g.a) : g.b);
        const ra = ext(ga) + 0.25, rb = ext(gb) + 0.25;
        ga.geometry.dispose(); gb.geometry.dispose();
        const zS = ctx.Ro + 1.2;
        const yaw = layout === 'side' ? 0 : Math.PI / 2 - ang;      // stone length along the pair axis
        buildHead(ctx, { ...a, pair: undefined }, { phi: ux * ra / zS, dy: uy * ra, yaw, setting: a.setting || 'prong' });
        buildHead(ctx, b, { phi: -ux * rb / zS, dy: -uy * rb, yaw: yaw + Math.PI, setting: b.setting || 'prong' });
      }
    } else {
      const head = buildHead(ctx, st, { setting, cathedral: spec.shoulders === 'cathedral', high: spec.shoulders === 'cathedral' });
      if (st.side) {
        const sd = st.side;
        const sGem = makeGem(sd.shape || 'round', sd.diameterMm || 3, sd.widthMm || 0);
        const sExt = sd.shape === 'baguette' ? sGem.b : sd.shape === 'pear' || sd.shape === 'trillion' ? sGem.b * 0.9 : Math.max(sGem.a, sGem.b);   // extent along the band
        sGem.geometry.dispose();
        const halfC = (st.eastWest ? head.gem.b : head.gem.a) + (sd.setting === 'bezel' ? 0.15 : 0.3);
        for (const s of [-1, 1]) {
          // baguettes lie across the band axis; pears point away from the centre; trillions turn a flat side to it
          let yaw = sd.shape === 'baguette' ? Math.PI / 2 : 0;
          if (sd.shape === 'pear') yaw = s > 0 ? -Math.PI / 2 : Math.PI / 2;
          if (sd.shape === 'trillion') yaw = s > 0 ? -Math.PI / 2 : Math.PI / 2;
          const zS = ctx.Ro + 0.6;
          const dphi = (halfC + sExt + (sd.setting === 'bezel' ? 0.55 : 0.2)) / zS;
          buildHead(ctx, { ...sd, color: sd.color || '#ffffff' }, { phi: s * dphi, setting: sd.setting || 'prong', yaw, culetSink: sd.setting === 'bezel' ? 0.75 : 0.55 });
        }
      }
    }
  }
  // open bands with stones at both ends are handled above (pair); pearls at the ends of an open band
  // setting metal (claws, rails, beads, frames, shoulders) as one mesh
  if (ctx.metal.length) {
    const m = new THREE.Mesh(mergeGeoms(ctx.metal), settingMat);
    m.name = 'setting-metal';
    group.add(m);
  }
  if (ctx.pearls.length) {
    const m = new THREE.Mesh(mergeGeoms(ctx.pearls.map((p) => p.geo)), pearlMaterial(ctx.pearls[0].color));
    m.name = 'pearl';
    group.add(m);
  }
  // gems: one draw call per stone type (instanced when repeated)
  for (const [key, e] of ctx.gems) {
    const mat = e.kind === 'onyx' ? opaqueMaterial('onyx', e.color || '#0c0c0e') : gemMaterial(e.gem, e.kind, e.color, e.small);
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

/** Width (mm, along the finger) of the part of the ring that touches the finger: for contact shadow / occluder sizing. */
export function ringFootprintMm(spec) {
  const w = spec.bandWidthMm || 2;
  if (spec.double) return 2 * w + (spec.double.gapMm ?? 0.5);
  if (spec.chevron) return w + (spec.chevron.depthMm || 1.4) * 0.5;
  if (spec.wave) return w + 2 * (spec.wave.amplitudeMm || 0.8) * 0.6;
  if (spec.bypass) return w * 2 + 0.4;
  if (spec.trinity) return w * 1.6;
  return w;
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
