// Yüzük Deneme — app shell and wiring (Agent C, interface rebuilt by Agent D).
// UI components live in js/ui-*.js (glass navbar, lens segments, metal buttons, 3D ring carousel, halftone footer).
// Talks to js/tracker.js, js/rings.js, js/scene.js strictly through the CONTRACT.md APIs.
// Test stubs: ?stub (all three) or ?stub=tracker,scene,rings (subset) loads test/c_stub_<name>.js instead.

import {
  SIZE_TABLE, SIZE_MIN, SIZE_MAX, DEFAULT_DIAMETER_MM,
  sizeToDiameterMm, sizeToCircumferenceMm, diameterToSize, fingerDiameterFor, clampSize, fmt,
} from './sizes.js';
import { attachLensSeg, initButtons, setLoading } from './ui-glass.js';
import { initNav } from './ui-nav.js';
import { createRingCarousel } from './ui-carousel.js';
import { initHalftoneFooter } from './ui-footer.js';
import { createSizingFlow } from './ui-sizing.js';

/* ------------------------------------------------------------------ config */
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const stubParam = params.get('stub');
const isStubbed = (name) => stubParam !== null && (stubParam === '' || stubParam.split(',').includes(name));
const moduleUrl = (name) => (isStubbed(name) ? `../test/c_stub_${name}.js` : `./${name}.js`);

const MAX_PHOTO_PX = 1600;
const HINT_DEBOUNCE_MS = 600;
const INFO_INTERVAL_MS = 250;

const FINGERS = [
  { id: 'thumb', short: 'Baş', label: 'Başparmak' },
  { id: 'index', short: 'İşaret', label: 'İşaret parmağı' },
  { id: 'middle', short: 'Orta', label: 'Orta parmak' },
  { id: 'ring', short: 'Yüzük', label: 'Yüzük parmağı' },
  { id: 'pinky', short: 'Serçe', label: 'Serçe parmağı' },
];
const STONE_SHAPES = { round: 'yuvarlak', oval: 'oval', princess: 'prenses', emerald: 'zümrüt kesim', pear: 'damla', marquise: 'markiz', cushion: 'yastık', baguette: 'baget' };
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const MSG = {
  noHandLive: 'Elinizi kameraya gösterin; parmaklarınızı hafifçe açın',
  noHandPhoto: 'Fotoğrafta el bulunamadı. Elinizin üstü ve parmaklarınız net görünecek şekilde yeniden deneyin.',
  palmLive: 'Taşı görmek için elinizin üstünü kameraya çevirin',
  palmPhoto: 'Avuç içi görünüyor; taşı görmek için elinizin üstünün göründüğü bir fotoğraf deneyin',
  lowScore: 'Eliniz net seçilemiyor; daha aydınlık bir yerde elinizi sabit tutun',
  tooSmall: 'Elinizi kameraya biraz yaklaştırın',
  camBlocked: 'Bu önizlemede canlı kamera kapalı; fotoğraf çekerek veya yükleyerek deneyebilirsiniz.',
  camDenied: 'Kamera izni verilmedi; fotoğraf çekerek veya yükleyerek deneyebilirsiniz.',
  camMissing: 'Kamera bulunamadı; fotoğraf çekerek veya yükleyerek deneyebilirsiniz.',
  camBusy: 'Kamera şu anda başka bir uygulama tarafından kullanılıyor; fotoğraf çekerek veya yükleyerek deneyebilirsiniz.',
  camOther: 'Kamera açılamadı; fotoğraf çekerek veya yükleyerek deneyebilirsiniz.',
};

/* ------------------------------------------------------------------ dom */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = {
  frame: $('#stage-frame'), col: $('#stage-col'), stage: $('#stage'), video: $('#video'), photo: $('#photo'),
  overlay: $('#overlay'), debug: $('#debug'), hint: $('#hint'), busy: $('#busy'), busyText: $('#busy-text'),
  fps: $('#fps'), dropVeil: $('#drop-veil'), photoPrompt: $('#photo-prompt'), photoNote: $('#photo-note'),
  loader: $('#loader'), loaderLabel: $('#loader-label'), error: $('#error'),
  status: $('#model-status'), statusText: $('#model-status .status-text'),
  btnLive: $('#btn-live'), btnPhoto: $('#btn-photo'), btnFlip: $('#btn-flip'), btnNewPhoto: $('#btn-newphoto'), btnSnap: $('#btn-snap'),
  ringList: $('#ring-list'), ringCount: $('#ring-count'), ringDesc: $('#ring-desc'),
  metalList: $('#metal-list'), fingerList: $('#finger-list'),
  sizeSelect: $('#size-select'), sizeDec: $('#size-dec'), sizeInc: $('#size-inc'), sizeReadout: $('#size-readout'),
  info: $('#info'), modal: $('#snap-modal'), snapImg: $('#snap-img'), snapDownload: $('#snap-download'),
  carousel: $('#ring-carousel'), rcDots: $('#rc-dots'), rcPrev: $('#rc-prev'), rcNext: $('#rc-next'), rcLive: $('#rc-live'),
  btnOpenCamera: $('#btn-open-camera'), footer: $('#alt'),
  sizeSource: $('#size-source'), catList: $('#cat-list'), guide: $('#guide'), szModal: $('#sizing-modal'), szHud: $('#sz-hud'),
};
let carousel = null;     // ui-carousel instance (ring picker)

/* ------------------------------------------------------------------ state */
const state = {
  mode: 'empty',          // 'empty' | 'live' | 'photo'
  facing: 'user',         // requested camera
  mirrored: false,
  srcW: 0, srcH: 0,
  ringId: null,
  metal: null,            // effective metal (defaults to the ring's own metal)
  finger: 'ring',
  size: null,             // Turkish size number, null = "Bilmiyorum"
  sizeSource: 'default',  // 'manual' | 'auto' | 'default' (where state.size came from)
  autoSize: null,         // last applied automatic measurement { size, range:[lo,hi], confidence, at }
  category: null,         // ring category filter (null = Tümü)
  query: '',              // navbar search text
  pose: null,
  photoLoaded: false,
  trackerReady: false,
  trackerError: null,
  sceneReady: false,
  fps: 0,
  hint: '',
  debug: DEBUG,
  stubs: stubParam !== null ? (stubParam || 'tracker,scene,rings') : '',
};

let tracker = null;
let trackerModule = null;  // tracker.js namespace (measureWidth/createWorkCanvas for automatic sizing)
let sizing = null;         // ui-sizing flow
let scene = null;
let rings = null;        // module namespace { RINGS, METALS, renderThumbnail, buildRing }
let stream = null;
let loopToken = 0;
let photoToken = 0;
let infoLastAt = 0;
let fpsFrames = 0, fpsSince = performance.now();
let resolveReady;
const ready = new Promise((r) => { resolveReady = r; });

const api = { state, tracker: null, scene: null, rings: null, ready, loadPhoto: (f) => loadPhotoFile(f), snapshot: () => takeSnapshot(), openCamera: () => openCamera() };
window.__tryon = api;

try {
  const saved = JSON.parse(localStorage.getItem('yuzuk-deneme') || 'null');
  if (saved && FINGERS.some((f) => f.id === saved.finger)) state.finger = saved.finger;
  if (saved && Number.isFinite(saved.size) && saved.size >= SIZE_MIN && saved.size <= SIZE_MAX) {
    state.size = saved.size;
    state.sizeSource = saved.sizeSource === 'auto' ? 'auto' : 'manual';
    if (state.sizeSource === 'auto' && saved.autoSize && Array.isArray(saved.autoSize.range)) state.autoSize = saved.autoSize;
  }
} catch { /* storage unavailable */ }
function persist() {
  try {
    localStorage.setItem('yuzuk-deneme', JSON.stringify({ finger: state.finger, size: state.size, sizeSource: state.sizeSource, autoSize: state.autoSize }));
  } catch { /* ignore */ }
}

const currentDiameter = () => fingerDiameterFor(state.size);
const currentSpec = () => rings?.RINGS?.find((r) => r.id === state.ringId) || null;

/* ------------------------------------------------------------------ ui helpers */
function showError(message, err) {
  if (err) console.error(err);
  el.error.hidden = false;
  el.error.textContent = message;
}
function setBusy(text) {
  if (text) { el.busyText.textContent = text; el.busy.hidden = false; } else { el.busy.hidden = true; }
}
function setStatus(kind, text) {
  el.status.dataset.state = kind;
  el.statusText.textContent = text;
}

let hintShown = '', hintPending = null, hintTimer = 0;
function setHint(text, immediate = false) {
  state.hint = text;
  if (text === hintShown) { clearTimeout(hintTimer); hintPending = null; return; }
  if (immediate) { clearTimeout(hintTimer); hintPending = null; applyHint(text); return; }
  if (text === hintPending) return;
  hintPending = text;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => { hintPending = null; applyHint(text); }, HINT_DEBOUNCE_MS);
}
function applyHint(text) {
  hintShown = text;
  if (text) el.hint.textContent = text;
  el.hint.classList.toggle('show', !!text);
  if (!text) setTimeout(() => { if (!hintShown) el.hint.textContent = ''; }, 320);
}

function computeHint(pose) {
  if (!state.trackerReady) return '';
  if (state.mode === 'live') {
    if (!pose) return MSG.noHandLive;
  } else if (state.mode === 'photo' && state.photoLoaded) {
    if (!pose) return MSG.noHandPhoto;
  } else return '';
  if (typeof pose.score === 'number' && pose.score < 0.5) return MSG.lowScore;
  if (pose.dorsalFacing === false) return state.mode === 'live' ? MSG.palmLive : MSG.palmPhoto;
  const minSide = Math.min(state.srcW, state.srcH) || 1;
  if (pose.widthPx > 0 && pose.widthPx < Math.max(8, minSide * 0.018)) return MSG.tooSmall;
  return '';
}

function setFrameState(s) { el.frame.dataset.state = s; }

function updateModeUi() {
  const live = state.mode === 'live';
  const photo = state.mode === 'photo';
  el.btnLive.setAttribute('aria-pressed', String(live));
  el.btnPhoto.setAttribute('aria-pressed', String(photo));
  el.btnNewPhoto.hidden = !(photo && state.photoLoaded);
  el.photoPrompt.hidden = !(photo && !state.photoLoaded);
  el.btnSnap.disabled = !((live && state.srcW) || (photo && state.photoLoaded));
  el.stage.classList.toggle('mirrored', state.mirrored);
  if (live) setFrameState('live');
  else if (photo) setFrameState(state.photoLoaded ? 'photo-loaded' : 'photo-empty');
  else setFrameState('empty');
  if (!live) el.btnFlip.hidden = true;
  el.fps.hidden = !(DEBUG && live);
  // decorative animation (background ribbons, metal rims) pauses while the camera loop runs
  document.body.classList.toggle('is-live', live);
}

/* ------------------------------------------------------------------ static controls */
function buildFingerButtons() {
  el.fingerList.innerHTML = '';
  for (const f of FINGERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = f.short;
    b.title = f.label;
    b.setAttribute('aria-label', f.label);
    b.dataset.finger = f.id;
    b.setAttribute('aria-pressed', String(f.id === state.finger));
    b.addEventListener('click', () => setFinger(f.id));
    el.fingerList.append(b);
  }
}

function buildSizeSelect() {
  const s = el.sizeSelect;
  s.innerHTML = '';
  const unk = new Option('Bilmiyorum (tahmini)', '');
  s.append(unk);
  for (const row of SIZE_TABLE) {
    s.append(new Option(`${row.size} numara · Ø ${fmt(row.diameterMm, 1)} mm`, String(row.size)));
  }
  s.value = state.size == null ? '' : String(state.size);
  s.addEventListener('change', () => setSize(s.value === '' ? null : Number(s.value), s.value === '' ? 'default' : 'manual'));
  el.sizeDec.addEventListener('click', () => stepSize(-1));
  el.sizeInc.addEventListener('click', () => stepSize(+1));
  updateSizeUi();
}

function stepSize(delta) {
  if (state.size == null) setSize(diameterToSize(DEFAULT_DIAMETER_MM), 'manual');
  else setSize(clampSize(state.size + delta), 'manual');
}

function updateSizeUi() {
  el.sizeSelect.value = state.size == null ? '' : String(state.size);
  el.sizeDec.disabled = state.size != null && state.size <= SIZE_MIN;
  el.sizeInc.disabled = state.size != null && state.size >= SIZE_MAX;
  if (state.size == null) {
    el.sizeReadout.innerHTML = `Ø ${fmt(DEFAULT_DIAMETER_MM, 1)} mm <span class="est">tahmini</span>`;
  } else {
    el.sizeReadout.textContent = `Ø ${fmt(sizeToDiameterMm(state.size), 1)} mm · çevre ${fmt(sizeToCircumferenceMm(state.size), 0)} mm`;
  }
  if (el.sizeSource) {
    const src = state.size == null ? 'default' : state.sizeSource;
    el.sizeSource.dataset.src = src;
    const a = state.autoSize;
    let t;
    if (src === 'auto') {
      t = 'Otomatik ölçüldü';
      if (a && a.size === state.size && a.range && a.range[0] !== a.range[1]) t += ` · olası aralık ${a.range[0]}–${a.range[1]}`;
    } else if (src === 'manual') t = 'Elle girildi';
    else t = 'Varsayılan ölçü (ortalama parmak)';
    el.sizeSource.textContent = t;
  }
}

/* ------------------------------------------------------------------ ring catalogue */
function ringSubtitle(spec) {
  if (spec.stone) {
    const st = spec.stone;
    const parts = [];
    if (st.carat) parts.push(`${fmt(st.carat, 2)} ct`);
    if (st.shape) parts.push(STONE_SHAPES[st.shape] || st.shape);
    return parts.join(' · ');
  }
  return `${fmt(spec.bandWidthMm, 1)} mm bant`;
}

function buildRingPicker() {
  const { RINGS } = rings;
  el.ringCount.textContent = `${RINGS.length} model`;
  carousel = createRingCarousel({
    root: el.carousel, ring: el.ringList, dots: el.rcDots, prev: el.rcPrev, next: el.rcNext, live: el.rcLive,
    onSelect: (id) => selectRing(id),
  });
  carousel.setItems(RINGS.map((spec) => ({ id: spec.id, name: spec.name, sub: ringSubtitle(spec), title: spec.description || spec.name })));
  queueThumbnails(RINGS.slice());
}

/* ------------------------------------------------------------------ collection search (navbar) */
const normalize = (t) => String(t || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
function searchRings(query) {
  state.query = String(query || '');
  applyFilters();
}
function ringCategories() {
  const cats = rings?.CATEGORIES;
  if (!rings?.RINGS || !cats) return [];
  const list = Array.isArray(cats) ? cats : Object.entries(cats).map(([id, c]) => (typeof c === 'string' ? { id, label: c } : { id, ...c }));
  // only categories that actually have rings
  return list.filter((c) => c && c.id && rings.RINGS.some((r) => r.category === c.id));
}
function buildCategoryChips() {
  const box = el.catList;
  if (!box) return;
  const cats = ringCategories();
  box.innerHTML = '';
  if (cats.length < 2) { box.hidden = true; state.category = null; return; }
  const mk = (id, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-chip';
    b.dataset.cat = id || '';
    b.textContent = label;
    b.setAttribute('aria-pressed', String((id || null) === state.category));
    b.addEventListener('click', () => setCategory(id || null));
    box.append(b);
  };
  mk('', 'Tümü');
  for (const c of cats) mk(c.id, c.label || c.name || c.id);
  box.hidden = false;
}
function setCategory(id) {
  const changed = state.category !== id;
  state.category = id;
  for (const b of $$('.cat-chip', el.catList)) b.setAttribute('aria-pressed', String((b.dataset.cat || null) === id));
  // predictable: a new category starts at its first ring and tries it on; re-tapping the chip changes nothing
  if (changed) applyFilters(true);
}
/** @param {boolean} startAtFirst  category change: show the category from its first ring and select it */
function applyFilters(startAtFirst = false) {
  if (!rings?.RINGS || !carousel) return;
  const all = rings.RINGS;
  const q = normalize(state.query).trim();
  const cat = state.category;
  if (!q && !cat) {
    carousel.setFilter(null, { keepActive: !startAtFirst });
    el.ringCount.textContent = `${all.length} model`;
    if (startAtFirst && all.length) selectRing(all[0].id);
    return;
  }
  const words = q ? q.split(/\s+/) : [];
  const catLabel = (id) => ringCategories().find((c) => c.id === id)?.label || '';
  const hits = all.filter((r) => {
    if (cat && r.category !== cat) return false;
    if (!words.length) return true;
    const tags = r.stone ? `taş pırlanta ${STONE_SHAPES[r.stone.shape] || ''}` : 'alyans bant';
    const hay = normalize([r.name, r.description, rings.METALS?.[r.metal]?.label, tags, catLabel(r.category)].join(' '));
    return words.every((w) => hay.includes(w));
  });
  carousel.setFilter(hits.map((r) => r.id), { keepActive: !startAtFirst });
  el.ringCount.textContent = hits.length ? `${hits.length} / ${all.length} model` : 'Sonuç yok';
  if (hits.length && (startAtFirst || !hits.some((r) => r.id === state.ringId))) selectRing(hits[0].id);
}
function revealCollection() {
  if (matchMedia('(min-width: 900px)').matches) { el.carousel.focus({ preventScroll: true }); return; }
  el.carousel.closest('.card')?.scrollIntoView({ block: 'start' });
}

function queueThumbnails(queue) {
  if (typeof rings.renderThumbnail !== 'function') return;
  const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 30));
  const next = () => {
    const spec = queue.shift();
    if (!spec) return;
    try {
      const url = rings.renderThumbnail(spec, 160);
      Promise.resolve(url).then((u) => {
        if (typeof u !== 'string' || !u) return;
        const slot = el.ringList.querySelector(`[data-ring="${CSS.escape(spec.id)}"] .ring-thumb`);
        if (!slot) return;
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.src = u;
        slot.replaceChildren(img);
      }).catch((e) => console.warn('Küçük görsel oluşturulamadı', spec.id, e));
    } catch (e) {
      console.warn('Küçük görsel oluşturulamadı', spec.id, e);
    }
    idle(next, { timeout: 500 });
  };
  idle(next, { timeout: 500 });
}

function buildMetalChips() {
  const { METALS } = rings;
  el.metalList.innerHTML = '';
  for (const [id, m] of Object.entries(METALS || {})) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.metal = id;
    b.setAttribute('aria-pressed', 'false');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.setProperty('--sw', m.color || '#ccc');
    sw.setAttribute('aria-hidden', 'true');
    const t = document.createElement('span');
    t.textContent = m.label || id;
    b.append(sw, t);
    b.addEventListener('click', () => setMetal(id));
    el.metalList.append(b);
  }
}

function applyRingToScene() {
  const spec = currentSpec();
  if (!spec || !scene) return;
  try {
    const r = scene.setRing({ ...spec, metal: state.metal || spec.metal });
    if (r && typeof r.then === 'function') r.then(rerenderStill, (e) => console.error(e));
  } catch (e) {
    console.error('scene.setRing hata', e);
  }
}

function selectRing(id) {
  const spec = rings.RINGS.find((r) => r.id === id);
  if (!spec) return;
  if (id === state.ringId) { carousel?.setActive(id); return; }   // already on: keep the metal choice, no re-render
  state.ringId = id;
  state.metal = spec.metal;
  carousel?.setActive(id);
  el.ringDesc.textContent = spec.description || '';
  syncMetalChips();
  applyRingToScene();
  rerenderStill();
  updateInfo(true);
}

function setMetal(id) {
  if (state.metal === id) return;
  state.metal = id;
  syncMetalChips();
  applyRingToScene();
  rerenderStill();
  updateInfo(true);
}
function syncMetalChips() {
  for (const b of $$('.chip', el.metalList)) b.setAttribute('aria-pressed', String(b.dataset.metal === state.metal));
}

function setFinger(id) {
  if (state.finger === id) return;
  state.finger = id;
  for (const b of $$('.seg-btn', el.fingerList)) b.setAttribute('aria-pressed', String(b.dataset.finger === id));
  persist();
  safeReset();
  if (state.mode === 'photo' && state.photoLoaded) runPhotoDetect();
}

function setSize(size, source = 'manual') {
  state.size = size == null ? null : clampSize(size);
  state.sizeSource = state.size == null ? 'default' : source;
  if (state.sizeSource !== 'auto') state.autoSize = null;
  updateSizeUi();
  persist();
  rerenderStill();
  updateInfo(true);
}

/* ------------------------------------------------------------------ rendering */
function safeReset() {
  try { tracker?.reset(); } catch (e) { console.warn(e); }
}

function setSource(w, h) {
  if (!w || !h) return;
  el.col.style.setProperty('--ar', String(w / h));
  if (w === state.srcW && h === state.srcH) return;
  state.srcW = w; state.srcH = h;
  try { scene?.setSize(w, h); } catch (e) { console.error('scene.setSize hata', e); }
  if (DEBUG) { el.debug.width = w; el.debug.height = h; }
  if (el.guide) { el.guide.width = w; el.guide.height = h; }
}

function render() {
  if (scene && state.sceneReady) {
    try {
      scene.update(state.pose, { fingerDiameterMm: currentDiameter() });
    } catch (e) {
      console.error('scene.update hata', e);
    }
  }
  if (DEBUG) drawDebug();
}

/** Photo mode: re-render with the cached pose (no re-detect). */
function rerenderStill() {
  if (state.mode === 'photo' && state.photoLoaded) render();
}

function drawDebug() {
  const c = el.debug;
  c.hidden = false;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  const p = state.pose;
  if (!p) return;
  const s = Math.max(1.5, Math.min(c.width, c.height) / 300);
  const L = p.landmarks || [];
  ctx.lineWidth = s;
  ctx.strokeStyle = 'rgba(120, 220, 255, 0.8)';
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    if (!L[a] || !L[b]) continue;
    ctx.moveTo(L[a].x, L[a].y); ctx.lineTo(L[b].x, L[b].y);
  }
  ctx.stroke();
  ctx.fillStyle = '#ff5ea8';
  for (const q of L) { ctx.beginPath(); ctx.arc(q.x, q.y, s * 2, 0, Math.PI * 2); ctx.fill(); }
  if (p.center && p.axis) {
    let ax = p.axis[0], ay = p.axis[1];
    const n = Math.hypot(ax, ay) || 1; ax /= n; ay /= n;
    const px = -ay, py = ax, hw = (p.widthPx || 0) / 2;
    ctx.strokeStyle = p.widthSource === 'edges' ? '#7dff8a' : '#ffd166';
    ctx.lineWidth = s * 1.5;
    ctx.beginPath();
    ctx.moveTo(p.center.x - px * hw, p.center.y - py * hw);
    ctx.lineTo(p.center.x + px * hw, p.center.y + py * hw);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.6)';
    ctx.lineWidth = s;
    ctx.beginPath();
    ctx.moveTo(p.center.x, p.center.y);
    ctx.lineTo(p.center.x + ax * hw * 2, p.center.y + ay * hw * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(p.center.x, p.center.y, s * 2.5, 0, Math.PI * 2); ctx.fill();
  }
}

function updateInfo(force = false) {
  const now = performance.now();
  if (!force && now - infoLastAt < INFO_INTERVAL_MS) return;
  infoLastAt = now;
  const spec = currentSpec();
  const set = (k, html) => { const d = el.info.querySelector(`[data-info="${k}"]`); if (d && d.innerHTML !== html) d.innerHTML = html; };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tag = (t, warn) => `<span class="tag${warn ? ' warn' : ''}">${t}</span>`;
  if (spec) {
    set('name', esc(spec.name));
    const metal = state.metal || spec.metal;
    set('metal', esc(rings.METALS?.[metal]?.label || metal));
    set('band', `${fmt(spec.bandWidthMm, 1)} mm` + (spec.bandThicknessMm ? ` <small>(kalınlık ${fmt(spec.bandThicknessMm, 1)} mm)</small>` : ''));
    if (spec.stone) {
      const st = spec.stone;
      const shape = STONE_SHAPES[st.shape] || st.shape || '';
      const parts = [];
      if (st.diameterMm) parts.push(`Ø ${fmt(st.diameterMm, 1)} mm`);
      if (st.carat) parts.push(`${fmt(st.carat, 2)} ct`);
      set('stone', esc(parts.join(' · ')) + (shape ? ` <small>${esc(shape)}</small>` : ''));
    } else set('stone', 'Taşsız');
  }
  set('size', state.size == null ? `Bilmiyorum ${tag('tahmini', true)}` : `${state.size} numara`);
  let info = null;
  try { info = scene?.getInfo?.() || null; } catch { info = null; }
  const pose = state.pose;
  // Finger diameter = entered/assumed ring inner diameter (scene's innerDiameterMm includes its small fit factor).
  set('finger', `${fmt(currentDiameter(), 1)} mm` + (state.size == null ? ` ${tag('tahmini', true)}` : ''));
  if (pose && pose.widthPx) {
    const src = pose.widthSource === 'edges' ? tag('ölçüldü') : tag('tahmin', true);
    set('width', `${fmt(pose.widthPx, 0)} px ${src}`);
  } else set('width', '–');
  set('scale', pose && info?.pxPerMm ? `${fmt(info.pxPerMm, 1)} px/mm` : '–');
}

function afterFrame(pose) {
  state.pose = pose || null;
  render();
  updateInfo();
  if (sizing?.active) {
    // the sizing HUD gives its own guidance
    setHint('', true);
    if (state.mode === 'live') sizing.onLiveFrame(state.pose);
    return;
  }
  const h = computeHint(state.pose);
  setHint(h, state.mode === 'photo');
}

/* ------------------------------------------------------------------ live camera */
function stopStream() {
  stopLoop();
  if (stream) {
    for (const t of stream.getTracks()) { try { t.stop(); } catch { /* ignore */ } }
    stream = null;
  }
  try { el.video.pause(); } catch { /* ignore */ }
  el.video.srcObject = null;
}

function openCamera(facing = state.facing) {
  const md = navigator.mediaDevices;
  if (!md || typeof md.getUserMedia !== 'function') {
    enterPhotoMode(MSG.camBlocked);
    return Promise.resolve(false);
  }
  stopStream();
  if (!sizing?.active) sizing?.clearGuide();
  setBusy('Kamera açılıyor…');
  setLoading(el.btnOpenCamera, true);
  let p;
  try {
    // Called synchronously inside the click handler (user activation).
    p = md.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (e) {
    p = Promise.reject(e);
  }
  return p.then(async (s) => {
    stream = s;
    state.facing = facing;
    const track = s.getVideoTracks()[0];
    const settings = track?.getSettings?.() || {};
    const actual = settings.facingMode || facing;
    el.video.srcObject = s;
    el.video.muted = true;
    await new Promise((res) => {
      if (el.video.readyState >= 1 && el.video.videoWidth) return res();
      el.video.addEventListener('loadedmetadata', res, { once: true });
      setTimeout(res, 4000);
    });
    try { await el.video.play(); } catch (e) { console.warn('video.play', e); }
    state.mode = 'live';
    state.mirrored = actual !== 'environment';
    state.pose = null;
    setBusy(null);
    setLoading(el.btnOpenCamera, false);
    el.photoNote.hidden = true;
    setSource(el.video.videoWidth || settings.width || 1280, el.video.videoHeight || settings.height || 720);
    safeReset();
    updateModeUi();
    if (!state.trackerReady) setBusy('Model yükleniyor…');
    updateFlipAvailability();
    startLoop();
    return true;
  }).catch((err) => {
    setBusy(null);
    setLoading(el.btnOpenCamera, false);
    console.warn('getUserMedia', err);
    const name = err?.name || '';
    const inFrame = (() => { try { return window.self !== window.top; } catch { return true; } })();
    let msg = MSG.camOther;
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') msg = inFrame ? MSG.camBlocked : MSG.camDenied;
    else if (name === 'SecurityError') msg = MSG.camBlocked;
    else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') msg = MSG.camMissing;
    else if (name === 'NotReadableError' || name === 'TrackStartError') msg = MSG.camBusy;
    enterPhotoMode(msg);
    return false;
  });
}

async function updateFlipAvailability() {
  let n = 0;
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    n = devs.filter((d) => d.kind === 'videoinput').length;
  } catch { n = 0; }
  // Phones usually have 2+; when unknown, still offer the switch on touch devices.
  const touch = matchMedia('(pointer: coarse)').matches;
  el.btnFlip.hidden = !(state.mode === 'live' && (n > 1 || (n === 0 && touch)));
}

function startLoop() {
  const token = ++loopToken;
  const v = el.video;
  const useRVFC = typeof v.requestVideoFrameCallback === 'function';
  const schedule = () => {
    if (token !== loopToken || state.mode !== 'live' || document.hidden) return;
    if (useRVFC) v.requestVideoFrameCallback(step); else requestAnimationFrame(step);
  };
  const step = async () => {
    if (token !== loopToken) return;
    if (v.videoWidth && (v.videoWidth !== state.srcW || v.videoHeight !== state.srcH)) {
      setSource(v.videoWidth, v.videoHeight);
      safeReset();
    }
    let pose = null;
    if (state.trackerReady && v.readyState >= 2 && v.videoWidth) {
      try {
        let r = tracker.detect(v, { timestampMs: performance.now(), mode: 'video', finger: state.finger });
        if (r && typeof r.then === 'function') r = await r;
        pose = r || null;
      } catch (e) {
        console.error('tracker.detect hata', e);
      }
    }
    if (token !== loopToken) return;
    afterFrame(pose);
    if (DEBUG) {
      fpsFrames++;
      const now = performance.now();
      if (now - fpsSince >= 500) {
        state.fps = (fpsFrames * 1000) / (now - fpsSince);
        el.fps.textContent = `${state.fps.toFixed(0)} fps`;
        fpsFrames = 0; fpsSince = now;
      }
    }
    schedule();
  };
  schedule();
}
function stopLoop() { loopToken++; }

/* ------------------------------------------------------------------ photo mode */
function enterPhotoMode(note) {
  if (state.mode === 'photo' && !note) return;
  stopStream();
  const wasLive = state.mode === 'live';
  state.mode = 'photo';
  state.mirrored = false;
  if (note) { el.photoNote.textContent = note; el.photoNote.hidden = false; }
  if (wasLive || !state.photoLoaded) { state.pose = null; }
  if (state.photoLoaded) {
    setSource(el.photo.width, el.photo.height);
    safeReset();
    updateModeUi();
    runPhotoDetect();
  } else {
    // keep a pleasant portrait frame for the prompt
    if (!state.srcW || wasLive) setPromptAspect();
    updateModeUi();
    render();
    setHint('', true);
  }
  // A camera-denied note is also worth surfacing once the photo is loaded.
  if (note && state.photoLoaded) setHintNote(note);
}
function setHintNote(text) {
  applyHint(text);
  setTimeout(() => { if (hintShown === text) applyHint(computeHint(state.pose)); }, 4000);
}
function setPromptAspect() {
  const wide = matchMedia('(min-width: 900px)').matches;
  el.col.style.setProperty('--ar', wide ? String(4 / 3) : String(0.9));
}

function isImageFile(file) {
  return !!file && ((file.type && file.type.startsWith('image/')) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || ''));
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function loadPhotoFile(file) {
  if (!isImageFile(file)) {
    setHintNote('Lütfen bir görsel dosyası seçin (JPG, PNG, HEIC…).');
    return false;
  }
  const token = ++photoToken;
  stopStream();
  if (!sizing?.active) sizing?.clearGuide();
  setBusy('Fotoğraf hazırlanıyor…');
  let bmp;
  try {
    bmp = await decodeImage(file);
  } catch (e) {
    console.warn(e);
    setBusy(null);
    setHintNote('Bu görsel açılamadı. Başka bir fotoğraf deneyin (JPG veya PNG).');
    return false;
  }
  if (token !== photoToken) return false;
  const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
  const k = Math.min(1, MAX_PHOTO_PX / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  el.photo.width = w; el.photo.height = h;
  const ctx = el.photo.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  try { bmp.close?.(); } catch { /* ignore */ }
  state.mode = 'photo';
  state.photoLoaded = true;
  state.mirrored = false;
  state.pose = null;
  el.photoNote.hidden = true;
  state.srcW = 0; // force setSize even if same dimensions
  setSource(w, h);
  safeReset();
  updateModeUi();
  setBusy(null);
  await runPhotoDetect();
  return true;
}

let pendingPhotoDetect = false;
async function runPhotoDetect(retried = false) {
  if (!(state.mode === 'photo' && state.photoLoaded)) return;
  if (!state.trackerReady) {
    pendingPhotoDetect = true;
    state.pose = null;
    render();
    if (!state.trackerError) setBusy('Model yükleniyor…');
    return;
  }
  const token = ++photoToken;
  setBusy('El aranıyor…');
  // let the busy pill paint before the (blocking) detection
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  if (token !== photoToken) return;
  let pose = null;
  try {
    let r = tracker.detect(el.photo, { timestampMs: performance.now(), mode: 'image', finger: state.finger });
    if (r && typeof r.then === 'function') r = await r;
    pose = r || null;
  } catch (e) {
    console.error('tracker.detect hata', e);
  }
  if (token !== photoToken) return;
  if (!pose && !retried && tracker?.recovering) {
    // the tracker is rebuilding its GPU/WASM context: give it a moment and try once more
    await new Promise((r) => setTimeout(r, 1500));
    if (token !== photoToken) return;
    return runPhotoDetect(true);
  }
  setBusy(null);
  afterFrame(pose);
  updateInfo(true);
}

/* ------------------------------------------------------------------ snapshot */
let snapUrl = null;
async function takeSnapshot() {
  const w = state.srcW, h = state.srcH;
  const src = state.mode === 'live' ? el.video : (state.photoLoaded ? el.photo : null);
  if (!w || !h || !src) return false;
  try {
    if (state.mode === 'photo') render();
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (state.mirrored) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, 0, 0, w, h);
    ctx.drawImage(el.overlay, 0, 0, w, h);
    const blob = await new Promise((res) => {
      try { c.toBlob(res, 'image/png'); } catch { res(null); }
    });
    if (snapUrl) { URL.revokeObjectURL(snapUrl); snapUrl = null; }
    let url;
    if (blob) { snapUrl = URL.createObjectURL(blob); url = snapUrl; } else url = c.toDataURL('image/png');
    el.snapImg.src = url;
    el.snapDownload.href = url;
    el.snapDownload.hidden = !('download' in HTMLAnchorElement.prototype);
    openModal();
    return true;
  } catch (e) {
    console.error('snapshot', e);
    setHintNote('Görüntü alınamadı; lütfen tekrar deneyin.');
    return false;
  }
}

let lastFocus = null;
function openModal() {
  lastFocus = document.activeElement;
  const d = el.modal;
  try {
    if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); }
    else { d.setAttribute('open', ''); d.classList.add('fallback-open'); }
  } catch {
    d.setAttribute('open', ''); d.classList.add('fallback-open');
  }
  $('[data-action="close-modal"]', d)?.focus();
}
function closeModal() {
  const d = el.modal;
  try { if (typeof d.close === 'function' && d.open) d.close(); } catch { /* ignore */ }
  d.removeAttribute('open');
  d.classList.remove('fallback-open');
  try { lastFocus?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ events */
function bindEvents() {
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'open-camera') openCamera(state.facing);
    else if (a === 'photo-mode') enterPhotoMode();
    else if (a === 'flip') openCamera(state.facing === 'user' ? 'environment' : 'user');
    else if (a === 'snapshot') takeSnapshot();
    else if (a === 'close-modal') closeModal();
  });
  for (const input of $$('input[type="file"]:not([data-file="sizing"])')) {
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      if (f) loadPhotoFile(f);
      input.value = '';
    });
  }
  el.snapDownload.addEventListener('click', (e) => {
    try {
      if (!el.snapDownload.href || el.snapDownload.getAttribute('href') === '#') e.preventDefault();
    } catch { /* silent */ }
  });
  el.modal.addEventListener('click', (e) => { if (e.target === el.modal) closeModal(); });
  el.modal.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.modal.classList.contains('fallback-open')) closeModal();
  });

  // drag & drop (desktop)
  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; el.dropVeil.hidden = false; });
  window.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) el.dropVeil.hidden = true; });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0; el.dropVeil.hidden = true;
    const f = [...(e.dataTransfer.files || [])].find(isImageFile);
    if (f) loadPhotoFile(f); else setHintNote('Lütfen bir görsel dosyası bırakın.');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else if (state.mode === 'live' && stream) { safeReset(); startLoop(); }
  });
  window.addEventListener('pagehide', () => { stopStream(); });
  el.video.addEventListener('resize', () => {
    const v = el.video;
    if (state.mode === 'live' && v.videoWidth && (v.videoWidth !== state.srcW || v.videoHeight !== state.srcH)) { setSource(v.videoWidth, v.videoHeight); safeReset(); }
  });
  window.addEventListener('resize', () => { if (state.mode !== 'live' && !state.photoLoaded) setPromptAspect(); });
}

/* ------------------------------------------------------------------ boot */
async function bootRenderer() {
  try {
    rings = await import(moduleUrl('rings'));
    api.rings = rings;
  } catch (e) {
    showError('Yüzük kataloğu yüklenemedi. Sayfayı yenileyip tekrar deneyin.', e);
    return;
  }
  try {
    const sm = await import(moduleUrl('scene'));
    scene = sm.createTryOnScene(el.overlay);
    api.scene = scene;
    state.sceneReady = true;
  } catch (e) {
    showError('3B görüntüleme başlatılamadı. Tarayıcınız WebGL desteklemiyor olabilir; güncel bir tarayıcıyla tekrar deneyin.', e);
  }
  try {
    buildRingPicker();
    try { buildCategoryChips(); } catch (e) { console.warn('kategoriler', e); if (el.catList) el.catList.hidden = true; }
    buildMetalChips();
    if (rings.RINGS?.length) selectRing(rings.RINGS[0].id);
  } catch (e) {
    showError('Yüzük listesi hazırlanamadı.', e);
  }
  if (state.srcW && scene) { try { scene.setSize(state.srcW, state.srcH); } catch { /* ignore */ } }
}

async function bootTracker() {
  const slowTimer = setTimeout(() => {
    el.loaderLabel.textContent = 'Model yükleniyor… (ilk açılışta ~20 MB indirilir, biraz sürebilir)';
  }, 6000);
  try {
    const tm = await import(moduleUrl('tracker'));
    trackerModule = tm;
    tracker = await tm.createTracker();
    api.tracker = tracker;
    state.trackerReady = true;
    setStatus('ready', 'Hazır');
    el.loader.classList.add('done');
    if (el.busyText.textContent === 'Model yükleniyor…') setBusy(null);
    resolveReady(true);
    if (pendingPhotoDetect) { pendingPhotoDetect = false; runPhotoDetect(); }
  } catch (e) {
    state.trackerError = String(e?.message || e);
    setStatus('error', 'Hata');
    el.loader.classList.add('done');
    setBusy(null);
    const code = e?.code;
    if (code === 'WASM_BLOCKED') {
      showError('El takip modeli bu sayfada çalıştırılamıyor: barındırma ortamı ya da tarayıcı güvenlik ayarları WebAssembly kullanımını engelliyor. Sayfayı doğrudan kendi adresinden açmayı ya da güncel bir Chrome, Safari veya Edge kullanmayı deneyin.', e);
    } else if (code === 'WASM_UNAVAILABLE') {
      showError('Tarayıcınız el takibi için gereken WebAssembly desteğine sahip değil. Güncel bir Chrome, Safari, Edge veya Firefox ile tekrar deneyin.', e);
    } else {
      showError('El takip modeli yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin; sorun sürerse farklı bir tarayıcı deneyin.', e);
    }
    resolveReady(false);
  } finally {
    clearTimeout(slowTimer);
  }
}

function bootUi() {
  try {
    initButtons();
    for (const seg of $$('.lens-seg')) attachLensSeg(seg);
    initNav({ onSearch: searchRings, onSubmit: () => revealCollection() });
  } catch (e) { console.warn('arayüz', e); }
  try { initHalftoneFooter(el.footer); } catch (e) { console.warn('footer', e); }
}

/** Bring the stage into view (live sizing starts from the size card further down the page). */
function revealStage() {
  requestAnimationFrame(() => {
    const r = el.frame.getBoundingClientRect();
    const head = document.querySelector('.site-head')?.getBoundingClientRect().bottom || 0;
    if (r.top >= head - 1 && r.bottom <= innerHeight + 1) return;
    el.frame.closest('.stage-shell')?.scrollIntoView({ block: 'start' });
  });
}

function initSizing() {
  if (!el.szModal || !el.szHud || !el.guide) { $('#btn-auto-size')?.setAttribute('hidden', ''); return; }
  sizing = createSizingFlow({
    state,
    els: { modal: el.szModal, hud: el.szHud, guide: el.guide, video: el.video, photo: el.photo, stage: el.stage },
    openCamera: (facing) => openCamera(facing),
    loadPhoto: (file) => loadPhotoFile(file),
    trackerModule: () => trackerModule,
    tracker: () => (state.trackerReady ? tracker : null),
    setBusy,
    setActive: (on) => { el.frame.classList.toggle('is-sizing', on); el.col.classList.toggle('is-sizing', on); if (on) setHint('', true); },
    revealStage,
    applySize: (size, r) => {
      state.autoSize = { size, range: r.range, confidence: r.confidence, at: r.at || Date.now() };
      setSize(size, 'auto');
      if (r.finger && r.finger !== state.finger) setFinger(r.finger);
    },
  });
  api.sizing = sizing;
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="sizing-open"]')) sizing.open();
  });
}

function boot() {
  buildFingerButtons();
  buildSizeSelect();
  bindEvents();
  try { initSizing(); } catch (e) { console.warn('otomatik ölçü', e); }
  bootUi();
  setPromptAspect();
  updateModeUi();
  updateInfo(true);
  setStatus('loading', 'Yükleniyor');
  bootRenderer();
  bootTracker();
}

boot();
