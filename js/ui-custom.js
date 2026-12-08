// Agent L — "Kendi yüzüğünü dene": the customer picks a picture of a ring they like (product photo, screenshot,
// shop window), the background is removed on the device, and the ring is placed on their finger in the live camera /
// photo try-on. Self-contained: injects its own dialog, fit sheet and <style> (existing CSS variables, .btn / .lm / .lg
// buttons from js/ui-glass.js). Image maths lives in js/custom-ring.js; rendering in js/scene.js (spec.custom).
//
// createCustomFlow(host) -> { open(), edit(id), remove(id), get active, records() }
// host: {
//   state,                                   app state (mode, photoLoaded, ringId, …)
//   setCustomRings(records, selectId?),      app rebuilds carousel / grid entries ("Benim yüzüğüm") and selects
//   refresh(record),                         params changed: re-apply to the scene + re-render (live preview)
//   openCamera(), loadPhoto(file), revealStage(), hasHand() -> bool,
//   catalog() -> { RINGS, METALS }, selectCatalog(id), thumbFor(id) -> dataURL|''  (suggestions)
// }
import * as CR from './custom-ring.js?v=202612081328';

const LS_KEY = 'yuzuk-deneme-ozel';
const MAX_RINGS = 6;
const STORE_MAX_PX = 512;
const STORE_BUDGET = 3_000_000;    // characters of JSON we allow ourselves in localStorage
const PX_KEYS = ['cx', 'cy', 'rImg', 'bandPx', 'headHalfPx', 'headTopPx', 'headBotPx', 'headDropPx', 'baseCx', 'baseCy'];

export const HONEST_NOTE = 'Bu, fotoğraftaki yüzüğün parmağınıza yerleştirilmiş 2B görüntüsüdür; en doğru görünüm fotoğrafın çekildiği açıdandır. Bant genişliği ya da taş çapı girilmedikçe boyut yaklaşıktır.';

const TIPS = {
  ok: 'Arka plan otomatik kaldırıldı. Kenarlarda arka plan kaldıysa hassasiyeti artırın ya da o yere dokunun.',
  busy: 'Arka plan karmaşık görünüyor. Düz, açık renkli bir zeminde çekilmiş fotoğraf en iyi sonucu verir. Kalan arka plana “Sil” ile dokunarak temizleyebilirsiniz.',
  tiny: 'Yüzük bulunamadı ya da çok küçük. Yüzüğün kadrajın büyük kısmını kapladığı bir fotoğraf deneyin.',
  textured: 'Desenli zemin: kalan parçalara “Sil” ile, yanlışlıkla silinen yerlere “Koru” ile dokunun.',
};

const STYLE = `
.cu-entry { display: flex; padding: 4px 16px 10px; }
.cu-entry .btn { width: 100%; }
.cu-modal { max-width: min(94vw, 560px); }
.cu-card { overflow-y: auto; overscroll-behavior: contain; }
.cu-lede { margin: 0; color: var(--text-dim); font-size: .92rem; line-height: 1.45; }
.cu-drop { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 18px 12px; border-radius: var(--radius-md);
  border: 1.5px dashed var(--line-strong); background: var(--bg-deep, var(--bg)); text-align: center; transition: border-color .2s, background .2s; }
.cu-drop.is-over { border-color: var(--gold); background: var(--surface); }
.cu-drop svg.cu-illus { width: 56px; height: 56px; color: var(--gold); opacity: .85; }
.cu-pick-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; width: 100%; }
.cu-pick-row .btn { width: 100%; padding: 0 12px; }
.cu-drop-hint { margin: 0; font-size: .8rem; color: var(--text-faint); }
.cu-tips { margin: 0; padding-left: 1.1em; color: var(--text-dim); font-size: .84rem; line-height: 1.45; }
.cu-privacy { margin: 0; display: flex; align-items: center; justify-content: center; gap: 7px; font-size: .8rem; color: var(--text-faint); }
.cu-privacy::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); flex: none; }
.cu-stagebox { position: relative; display: grid; place-items: center; border-radius: var(--radius-sm); overflow: hidden;
  background: var(--bg-deep, var(--bg)); min-height: 160px; }
.cu-canvas { display: block; max-width: 100%; max-height: min(42vh, 380px); width: auto; height: auto; touch-action: none; cursor: crosshair;
  background-color: #8d8d8d; background-image: linear-gradient(45deg, #6f6f6f 25%, transparent 25%, transparent 75%, #6f6f6f 75%),
  linear-gradient(45deg, #6f6f6f 25%, transparent 25%, transparent 75%, #6f6f6f 75%); background-size: 16px 16px; background-position: 0 0, 8px 8px; }
.cu-busy { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0, 0, 0, .35); color: var(--text); font-size: .86rem; }
.cu-busy[hidden] { display: none; }
.cu-tip { margin: 0; font-size: .84rem; color: var(--text-dim); line-height: 1.4; min-height: 2.8em; }
.cu-tip[data-kind="busy"], .cu-tip[data-kind="tiny"], .cu-tip[data-kind="textured"] { color: var(--gold-hi); }
.cu-field { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 4px 10px; font-size: .84rem; color: var(--text-dim); }
.cu-field output { font-variant-numeric: tabular-nums; color: var(--text); min-width: 3.2em; text-align: right; font-size: .8rem; }
.cu-field input[type="range"] { grid-column: 1 / -1; width: 100%; min-height: 36px; margin: 0; accent-color: var(--gold); touch-action: pan-y; }
.cu-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cu-tools .seg-btn { min-height: 44px; }
.cu-seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: 999px; background: var(--bg-deep, var(--bg)); box-shadow: inset 0 0 0 1px var(--line); }
.cu-seg button { min-height: 44px; min-width: 44px; padding: 0 14px; border: 0; border-radius: 999px; background: transparent; color: var(--text-faint);
  font: inherit; font-size: .84rem; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.cu-seg button[aria-pressed="true"] { background: var(--surface-2); color: var(--gold-hi); box-shadow: inset 0 0 0 1px var(--line-strong); }
.cu-seg.wide { display: flex; width: 100%; }
.cu-seg.wide button { flex: 1 1 0; }
.cu-actions { display: flex; gap: 10px; justify-content: space-between; flex-wrap: wrap; }
.cu-actions .btn { flex: 1 1 140px; }
.cu-sheet { position: fixed; z-index: 40; left: 0; right: 0; bottom: 0; max-height: 40vh; overflow-y: auto; overscroll-behavior: contain;
  padding: 10px 14px calc(12px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 10px;
  background: var(--surface); border-top: 1px solid var(--line-strong); border-radius: 18px 18px 0 0; box-shadow: 0 -18px 40px -18px #000; }
@supports (height: 1svh) { .cu-sheet { max-height: 40svh; } }
.cu-sheet[hidden] { display: none; }
.cu-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; position: sticky; top: -10px; z-index: 1;
  margin: -10px -14px 0; padding: 4px 14px 6px; background: var(--surface); }
.cu-sheet-head .cu-head-btns { display: flex; gap: 8px; align-items: center; }
.cu-grip { display: block; width: 100%; height: 22px; margin: 0; padding: 0; border: 0; background: transparent; cursor: pointer; touch-action: none; }
.cu-grip::before { content: ""; display: block; width: 44px; height: 5px; margin: 8px auto 0; border-radius: 3px; background: var(--line-strong); }
.cu-toggle { min-height: 44px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--bg-deep, var(--bg)); color: var(--text-dim);
  box-shadow: inset 0 0 0 1px var(--line); font: inherit; font-size: .82rem; cursor: pointer; }
.cu-sheet.is-collapsed { overflow: hidden; }
.cu-sheet.is-collapsed > :not(.cu-sheet-head) { display: none; }
/* while a slider is dragged the sheet turns see-through so the finger under it stays visible */
.cu-sheet.is-scrubbing { background: transparent; border-top-color: transparent; box-shadow: none; }
.cu-sheet.is-scrubbing > :not(.is-active-field) { visibility: hidden; }
.cu-sheet.is-scrubbing .is-active-field { background: color-mix(in srgb, var(--surface) 82%, transparent); border-radius: 12px; padding: 4px 8px; }
.cu-sheet-head strong { font: 400 1.15rem var(--serif); color: var(--gold-hi); }
.cu-sheet .note { margin: 0; }
.cu-fit-top { display: grid; grid-template-columns: 112px 1fr; gap: 10px; align-items: center; }
.cu-mini { width: 112px; height: 84px; border-radius: 10px; touch-action: manipulation; cursor: pointer;
  background-color: #8d8d8d; background-image: linear-gradient(45deg, #6f6f6f 25%, transparent 25%, transparent 75%, #6f6f6f 75%),
  linear-gradient(45deg, #6f6f6f 25%, transparent 25%, transparent 75%, #6f6f6f 75%); background-size: 12px 12px; background-position: 0 0, 6px 6px; }
.cu-mini-cap { margin: 4px 0 0; font-size: .72rem; color: var(--text-faint); }
.cu-rot { display: flex; gap: 8px; align-items: center; }
.cu-rot input { flex: 1 1 auto; }
.cu-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.cu-chip { min-height: 44px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--bg-deep, var(--bg)); color: var(--text-dim);
  box-shadow: inset 0 0 0 1px var(--line); font: inherit; font-size: .84rem; cursor: pointer; }
.cu-chip[aria-pressed="true"] { color: var(--gold-hi); box-shadow: inset 0 0 0 1.5px var(--gold); }
.cu-true { border-radius: var(--radius-sm); box-shadow: inset 0 0 0 1px var(--line); padding: 0 12px; }
.cu-true summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-size: .86rem; color: var(--text); }
.cu-true-row { display: grid; grid-template-columns: 1fr 110px; gap: 8px; padding-bottom: 12px; }
.cu-true select, .cu-true input { min-height: 44px; font-size: 16px; border-radius: 10px; border: 1px solid var(--line-strong);
  background: var(--bg-deep, var(--bg)); color: var(--text); padding: 0 10px; width: 100%; min-width: 0; }
.cu-nohand { display: grid; gap: 8px; padding: 10px; border-radius: var(--radius-sm); background: var(--bg-deep, var(--bg)); box-shadow: inset 0 0 0 1px var(--line); }
.cu-nohand p { margin: 0; font-size: .84rem; color: var(--text-dim); }
.cu-nohand .cu-pick-row .btn { height: 44px; font-size: .84rem; }
.cu-sugg { display: grid; gap: 6px; }
.cu-sugg h3 { margin: 0; font-size: .8rem; font-weight: 600; color: var(--text-dim); }
.cu-sugg-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.cu-sugg-row button { display: grid; gap: 4px; padding: 5px; border: 0; border-radius: 12px; background: var(--bg-deep, var(--bg)); color: var(--text-dim);
  box-shadow: inset 0 0 0 1px var(--line); font: inherit; font-size: .7rem; line-height: 1.2; cursor: pointer; text-align: left; min-height: 44px; min-width: 0; }
.cu-sugg-row img { width: 100%; aspect-ratio: 1; object-fit: contain; border-radius: 8px; background: var(--surface-2); }
.cu-sugg-row span { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.cu-custom-bar { display: flex; gap: 8px; justify-content: center; padding: 8px 16px 0; flex-wrap: wrap; }
.cu-custom-bar[hidden] { display: none; }
.cu-custom-bar .cu-chip { min-width: 96px; }
.cu-metal-note { margin: 8px 0 0; font-size: .78rem; color: var(--text-faint); }
.cu-metal-note[hidden] { display: none; }
.grid-tile.cu-add { align-items: stretch; }
.grid-tile.cu-add .ring-thumb { color: var(--gold); }
.grid-tile.cu-add .gt-name { color: var(--gold-hi); }
.cu-badge { position: absolute; top: 8px; left: 8px; padding: 1px 6px; border-radius: 999px; font-size: .56rem; letter-spacing: .04em;
  background: var(--gold); color: var(--gold-ink); text-transform: uppercase; }
.ring-card .cu-badge { top: 12px; left: 12px; font-size: .6rem; }
body.cu-fitting { --stage-max-h: min(52vh, calc(58vh - 40px)); padding-bottom: 40vh; }
@supports (height: 1svh) { body.cu-fitting { --stage-max-h: min(52svh, calc(58svh - 40px)); padding-bottom: 40svh; } }
.cu-entry.cu-entry-prominent { padding: 6px 16px 14px; }
.cu-entry-prominent .btn { width: 100%; min-height: 58px; justify-content: center; gap: 12px; font-size: 1rem; }
.cu-entry-prominent .btn svg { width: 22px; height: 22px; flex: none; }
.cu-entry-prominent .cu-entry-txt { display: grid; text-align: left; line-height: 1.2; }
.cu-entry-prominent .cu-entry-txt small { font-size: .74rem; font-weight: 400; opacity: .72; letter-spacing: 0; text-transform: none; }
@media (min-width: 900px) {
  .cu-sheet { left: auto; right: 16px; top: calc(var(--head-h) + 12px); bottom: 16px; width: 380px; max-height: none;
    border-radius: var(--radius); border: 1px solid var(--line-strong); }
  .cu-sheet .cu-grip, .cu-sheet .cu-toggle { display: none; }
  .cu-entry-prominent .btn { width: auto; min-width: 100%; }
  @supports (height: 1svh) { .cu-sheet { max-height: none; } }
  body.cu-fitting { padding-bottom: 0; --stage-max-h: min(72vh, calc(100vh - 180px)); }
  body.cu-fitting .panel { visibility: hidden; }
}
`;

const ICON_UPLOAD = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_ROT_L = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 9a7.5 7.5 0 1 1-1 5M5 4v5h5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_ROT_R = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M19 9a7.5 7.5 0 1 0 1 5M19 4v5h-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_UNDO = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 7L4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isImageFile = (f) => !!f && ((f.type && f.type.startsWith('image/')) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name || ''));

/* ------------------------------------------------------------------ image helpers (DOM) */
async function decodeFile(file) {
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
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function toImageData(src, max) {
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  const k = Math.min(1, max / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  const id = g.getImageData(0, 0, w, h);
  return { width: w, height: h, data: id.data };
}
function cutToCanvas(cut, max = 0) {
  const c = document.createElement('canvas');
  c.width = cut.width; c.height = cut.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(cut.data), cut.width, cut.height), 0, 0);
  if (!max || Math.max(cut.width, cut.height) <= max) return c;
  const k = max / Math.max(cut.width, cut.height);
  const d = document.createElement('canvas');
  d.width = Math.max(1, Math.round(cut.width * k)); d.height = Math.max(1, Math.round(cut.height * k));
  const g = d.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, d.width, d.height);
  return d;
}
function thumbOf(cut, size = 160) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const src = cutToCanvas(cut);
  const k = (size * 0.86) / Math.max(cut.width, cut.height);
  const w = cut.width * k, h = cut.height * k;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, (size - w) / 2, (size - h) / 2, w, h);
  return c.toDataURL('image/png');
}
function encodeStored(cut) {
  const c = cutToCanvas(cut, STORE_MAX_PX);
  let url = '';
  try { url = c.toDataURL('image/webp', 0.9); } catch { url = ''; }
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/png');
  return { url, scale: c.width / cut.width };
}
async function decodeStored(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const cut = toImageData(img, 4096);
  CR.pushPullFill(cut);   // the canvas lost the RGB under transparent texels: refill so filtering has no dark fringe
  return cut;
}

/* ------------------------------------------------------------------ catalogue suggestions (part B) */
const METAL_FAMILY = { 'yellow-gold': 'yellow', 'rose-gold': 'rose', 'white-gold': 'white', platinum: 'white', silver: 'white', black: 'black' };
function hexHue(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const v = parseInt(m[1], 16), r = v >> 16, g = (v >> 8) & 255, b = v & 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 25) return null;
  let h;
  if (mx === r) h = ((g - b) / (mx - mn)) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
  h *= 60; return h < 0 ? h + 360 : h;
}
export function suggestSimilar(rec, RINGS, n = 3) {
  const cs = rec.meta?.color;
  if (!cs || !RINGS?.length) return [];
  const fam = METAL_FAMILY[cs.metal] || 'yellow';
  const p = rec.params || {};
  const headRel = p.rImg ? (p.headHalfPx || 0) / p.rImg : 0;   // head width relative to the ring
  const scored = RINGS.map((r) => {
    let s = 0;
    if (METAL_FAMILY[r.metal] === fam) s += 2;
    const st = r.stone;
    const gem = st ? (st.gem || (/^#?f{6}$/i.test(st.color || '') ? 'diamond' : 'colored')) : null;
    const coloured = gem && gem !== 'diamond';
    if (!cs.stone) s += st ? -1.5 : 2;
    else if (cs.stone.kind === 'diamond') s += st && !coloured ? 2.5 : st ? 0.5 : -1;
    else if (cs.stone.kind === 'colored') {
      if (coloured) {
        s += 2;
        const h = hexHue(st.color);
        if (h != null) { let d = Math.abs(h - cs.stone.hue); d = Math.min(d, 360 - d); s += 1.5 * (1 - d / 180); }
      } else s -= 0.5;
    }
    if (st && headRel > 0) {
      const rel = (st.diameterMm || 5) / 20;
      s += 1 - Math.min(1, Math.abs(rel - headRel) * 3);
    } else if (!st && headRel === 0) s += 1;
    return { id: r.id, name: r.name, s };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, n);
}

/* ------------------------------------------------------------------ flow */
export function createCustomFlow(host) {
  if (!document.getElementById('cu-style')) {
    const st = document.createElement('style');
    st.id = 'cu-style';
    st.textContent = STYLE;
    document.head.append(st);
  }
  let records = [];          // { id, name, image (cut-out), thumb, params, meta, src? }
  let persistOk = true;

  /* ---------------------------------------------------------------- DOM: dialog (pick + cut) */
  const modal = document.createElement('dialog');
  modal.className = 'modal cu-modal';
  modal.id = 'cu-modal';
  modal.setAttribute('aria-labelledby', 'cu-title');
  modal.innerHTML = `
  <div class="modal-card cu-card">
    <div class="modal-head">
      <h2 class="modal-title" id="cu-title">Kendi yüzüğünüzü deneyin</h2>
      <button type="button" class="icon-btn" data-cu="close" aria-label="Kapat"><svg aria-hidden="true"><use href="#i-close"/></svg></button>
    </div>
    <section class="cu-step" data-step="pick">
      <p class="cu-lede">Beğendiğiniz yüzüğün fotoğrafını seçin: mağaza ya da Instagram ürün fotoğrafı, ekran görüntüsü veya kendi çektiğiniz bir fotoğraf.</p>
      <div class="cu-drop" data-cu="drop">
        <svg class="cu-illus" aria-hidden="true"><use href="#i-ring"/></svg>
        <div class="cu-pick-row">
          <label class="btn lm file-btn"><input type="file" accept="image/*" capture="environment" class="vh" data-file="custom"><svg aria-hidden="true"><use href="#i-camera"/></svg><span>Fotoğraf çek</span></label>
          <label class="btn lg file-btn"><input type="file" accept="image/*" class="vh" data-file="custom"><svg aria-hidden="true"><use href="#i-image"/></svg><span>Galeriden seç</span></label>
        </div>
        <p class="cu-drop-hint">ya da görseli buraya sürükleyin / yapıştırın</p>
      </div>
      <ul class="cu-tips">
        <li>En iyi sonuç: düz, açık renkli bir zeminde, yüzüğün tamamının göründüğü net bir fotoğraf.</li>
        <li>Taşa üstten bakan ya da hafif açılı ürün fotoğrafları uygundur; yüzük kadrajın büyük kısmını kaplasın.</li>
      </ul>
      <p class="cu-privacy">Fotoğraf cihazınızdan çıkmaz; arka plan bu cihazda temizlenir.</p>
      <p class="cu-tip" data-cu="pick-msg" role="status" hidden></p>
    </section>
    <section class="cu-step" data-step="cut" hidden>
      <div class="cu-stagebox">
        <canvas class="cu-canvas" data-cu="canvas" aria-label="Arka planı temizlenmiş yüzük; düzeltmek için dokunun"></canvas>
        <div class="cu-busy" data-cu="busy" hidden><span>İşleniyor…</span></div>
      </div>
      <p class="cu-tip" data-cu="tip" role="status" aria-live="polite"></p>
      <label class="cu-field"><span>Arka plan hassasiyeti</span><output data-cu="sens-out">50</output><input type="range" min="0" max="100" value="50" data-cu="sens" aria-label="Arka plan hassasiyeti"></label>
      <div class="cu-tools">
        <div class="cu-seg" role="group" aria-label="Dokunma modu">
          <button type="button" data-brush="remove" aria-pressed="true">Sil</button>
          <button type="button" data-brush="keep" aria-pressed="false">Koru</button>
        </div>
        <button type="button" class="icon-btn" data-cu="undo" aria-label="Geri al" title="Geri al" disabled>${ICON_UNDO}</button>
        <button type="button" class="link-btn" data-cu="reset">Sıfırla</button>
      </div>
      <p class="note">Arka plandan kalan bir yere <b>Sil</b> ile, yanlışlıkla silinen bir yere <b>Koru</b> ile dokunun; parmağınızı sürükleyerek fırça gibi de kullanabilirsiniz.</p>
      <div class="cu-actions">
        <button type="button" class="btn lg" data-cu="back"><svg aria-hidden="true"><use href="#i-left"/></svg><span>Başka fotoğraf</span></button>
        <button type="button" class="btn lm" data-cu="next"><span>Parmağımda gör</span><svg aria-hidden="true"><use href="#i-right"/></svg></button>
      </div>
    </section>
  </div>`;
  document.body.append(modal);
  const q = (k, root = modal) => root.querySelector(`[data-cu="${k}"]`);

  /* ---------------------------------------------------------------- DOM: fit sheet (non-modal, stage stays visible) */
  const sheet = document.createElement('section');
  sheet.className = 'cu-sheet';
  sheet.id = 'cu-sheet';
  sheet.hidden = true;
  sheet.setAttribute('aria-label', 'Yüzüğü yerleştirin');
  sheet.innerHTML = `
    <div class="cu-sheet-head" style="flex-wrap: wrap">
      <button type="button" class="cu-grip" data-cu="grip" aria-label="Paneli gizle / göster" aria-expanded="true"></button>
      <strong>Yüzüğü yerleştirin</strong>
      <span class="cu-head-btns">
        <button type="button" class="cu-toggle" data-cu="toggle" aria-expanded="true">Gizle</button>
        <button type="button" class="icon-btn" data-cu="fit-cancel" aria-label="Vazgeç"><svg aria-hidden="true"><use href="#i-close"/></svg></button>
      </span></div>
    <div class="cu-nohand" data-cu="nohand" hidden>
      <p>Önizleme için elinizi gösterin: kamerayı açın ya da elinizin fotoğrafını yükleyin.</p>
      <div class="cu-pick-row">
        <button type="button" class="btn lm" data-cu="cam"><svg aria-hidden="true"><use href="#i-camera"/></svg><span>Kamerayı aç</span></button>
        <label class="btn lg file-btn"><input type="file" accept="image/*" class="vh" data-file="custom-hand"><svg aria-hidden="true"><use href="#i-image"/></svg><span>El fotoğrafı</span></label>
      </div>
    </div>
    <div class="cu-fit-top">
      <div><canvas class="cu-mini" data-cu="mini" width="224" height="168" aria-label="Yüzüğün üst (taş) tarafını işaretlemek için dokunun"></canvas><p class="cu-mini-cap" data-cu="mini-cap">Taşa dokunun</p></div>
      <div class="cu-field" style="grid-template-columns: 1fr">
        <span>Fotoğraf nasıl çekilmiş?</span>
        <div class="cu-seg wide" role="group" aria-label="Fotoğrafın açısı">
          <button type="button" data-view="top" aria-pressed="false">Üstten</button>
          <button type="button" data-view="angled" aria-pressed="false">Açılı</button>
        </div>
      </div>
    </div>
    <label class="cu-field"><span>Boyut</span><output data-cu="size-out"></output><input type="range" min="50" max="170" value="100" data-cu="size"></label>
    <div class="cu-field"><span>Döndür</span><output data-cu="rot-out"></output>
      <div class="cu-rot" style="grid-column: 1 / -1">
        <button type="button" class="icon-btn" data-cu="rot-l" aria-label="90° sola döndür">${ICON_ROT_L}</button>
        <input type="range" min="-180" max="180" step="1" value="0" data-cu="rot" aria-label="Döndür">
        <button type="button" class="icon-btn" data-cu="rot-r" aria-label="90° sağa döndür">${ICON_ROT_R}</button>
      </div></div>
    <label class="cu-field" data-cu="beta-field"><span>Bakış açısı</span><output data-cu="beta-out"></output><input type="range" min="10" max="85" value="35" data-cu="beta"></label>
    <label class="cu-field"><span>Bant kalınlığı</span><output data-cu="band-out"></output><input type="range" min="60" max="250" value="100" data-cu="band" aria-label="Bant kalınlığı"></label>
    <label class="cu-field"><span>Parmak boyunca</span><output data-cu="along-out"></output><input type="range" min="-80" max="80" value="0" data-cu="along"></label>
    <label class="cu-field"><span>Yana</span><output data-cu="around-out"></output><input type="range" min="-45" max="45" value="0" data-cu="around"></label>
    <div class="cu-chips">
      <button type="button" class="cu-chip" data-cu="flip" aria-pressed="false">Ayna</button>
      <button type="button" class="cu-chip" data-cu="flat" aria-pressed="false" hidden>Düz çıkartma</button>
    </div>
    <details class="cu-true" data-cu="true">
      <summary>Gerçek ölçü (isteğe bağlı)</summary>
      <div class="cu-true-row">
        <select data-cu="true-kind" aria-label="Ölçü türü"><option value="band">Bant genişliği (mm)</option><option value="stone">Taş çapı (mm)</option></select>
        <input type="number" inputmode="decimal" min="0.5" max="25" step="0.1" placeholder="ör. 2,5" data-cu="true-mm" aria-label="Milimetre">
      </div>
    </details>
    <p class="note" data-cu="scale-note"></p>
    <p class="note">${esc(HONEST_NOTE)}</p>
    <div class="cu-sugg" data-cu="sugg" hidden><h3>Katalogda benzerleri (3B, öneri)</h3><div class="cu-sugg-row" data-cu="sugg-row"></div></div>
    <div class="cu-actions">
      <button type="button" class="btn lg" data-cu="recut"><svg aria-hidden="true"><use href="#i-left"/></svg><span>Kırpmaya dön</span></button>
      <button type="button" class="btn lm" data-cu="done"><span>Bitti</span><svg aria-hidden="true"><use href="#i-check"/></svg></button>
    </div>`;
  document.body.append(sheet);
  if (new URLSearchParams(location.search).has('debug')) q('flat', sheet).hidden = false;

  /* ---------------------------------------------------------------- state */
  let cur = null;        // { src (ImageData ≤768), sens, ops, cache, matte, cut, recId, editing:{params}|null, isNew }
  let fitRec = null, fitBackup = null, fitIsNew = false;
  let brush = 'remove';
  let lastFocus = null;

  /* ---------------------------------------------------------------- dialog */
  function showStep(step) {
    for (const s of modal.querySelectorAll('.cu-step')) s.hidden = s.dataset.step !== step;
    modal.dataset.step = step;
    modal.querySelector('#cu-title').textContent = step === 'cut' ? 'Arka planı temizleyin' : 'Kendi yüzüğünüzü deneyin';
    if (!modal.open) {
      lastFocus = document.activeElement;
      try { modal.showModal(); } catch { modal.setAttribute('open', ''); modal.classList.add('fallback-open'); }
    }
  }
  function closeModal() {
    try { if (modal.open) modal.close(); } catch { /* ignore */ }
    modal.removeAttribute('open');
    modal.classList.remove('fallback-open');
    try { lastFocus?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
  }
  modal.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  q('close').addEventListener('click', closeModal);

  function open() {
    const msg = q('pick-msg'); msg.hidden = true; msg.textContent = '';
    showStep('pick');
    modal.querySelector('.cu-pick-row .btn')?.focus?.();
  }

  /* ---------------------------------------------------------------- pick */
  for (const input of modal.querySelectorAll('input[data-file="custom"]')) {
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.value = '';           // the same file can be picked again
      if (f) loadRingFile(f);
    });
  }
  const drop = q('drop');
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  modal.addEventListener('dragenter', (e) => { stop(e); drop.classList.add('is-over'); });
  modal.addEventListener('dragover', (e) => { stop(e); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; });
  modal.addEventListener('dragleave', (e) => { e.stopPropagation(); if (e.target === drop) drop.classList.remove('is-over'); });
  modal.addEventListener('drop', (e) => {
    stop(e);
    drop.classList.remove('is-over');
    const f = [...(e.dataTransfer?.files || [])].find(isImageFile);
    if (f) loadRingFile(f); else pickMsg('Lütfen bir görsel dosyası bırakın.');
  });
  document.addEventListener('paste', (e) => {
    if (!modal.open || modal.dataset.step !== 'pick') return;
    const items = [...(e.clipboardData?.items || [])];
    const it = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    const f = it?.getAsFile();
    if (f) { e.preventDefault(); loadRingFile(f); }
  });
  function pickMsg(t) { const m = q('pick-msg'); m.textContent = t; m.hidden = !t; }

  async function loadRingFile(file) {
    if (!isImageFile(file)) { pickMsg('Lütfen bir görsel dosyası seçin (JPG, PNG, WEBP, HEIC…).'); return false; }
    pickMsg('Görsel hazırlanıyor…');
    let bmp;
    try { bmp = await decodeFile(file); } catch (e) {
      console.warn('custom ring decode', e);
      pickMsg('Bu görsel açılamadı. Başka bir fotoğraf deneyin (JPG veya PNG).');
      return false;
    }
    const work = toImageData(bmp, CR.WORK_MAX);
    try { bmp.close?.(); } catch { /* ignore */ }
    pickMsg('');
    startCut(CR.downscale(work, CR.MATTE_MAX));
    return true;
  }

  /* ---------------------------------------------------------------- cut */
  const canvas = q('canvas');
  const ctx = canvas.getContext('2d');
  let srcCanvas = null;
  function startCut(src, keep) {
    cur = { src, sens: keep?.sens ?? 0.5, ops: keep?.ops ? keep.ops.slice() : [], cache: {}, matte: null, cut: null, recId: keep?.recId || null };
    srcCanvas = document.createElement('canvas');
    srcCanvas.width = src.width; srcCanvas.height = src.height;
    srcCanvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(src.data), src.width, src.height), 0, 0);
    q('sens').value = String(Math.round(cur.sens * 100));
    q('sens-out').textContent = String(Math.round(cur.sens * 100));
    showStep('cut');
    runMatte();
  }
  let matteTimer = 0;
  function runMatte(delay = 30) {
    clearTimeout(matteTimer);
    q('busy').hidden = false;
    matteTimer = setTimeout(() => {
      if (!cur) return;
      const t0 = performance.now();
      try {
        cur.matte = CR.computeMatte(cur.src, { sensitivity: cur.sens, ops: cur.ops, cache: cur.cache });
      } catch (e) {
        console.error('matte', e);
        q('busy').hidden = true;
        return;
      }
      cur.ms = performance.now() - t0;
      // near side-on shots: mark the far half of the hoop (hidden on the finger) in the preview
      cur.far = null;
      try {
        const cut = CR.makeCutout(cur.src, cur.matte);
        const fm = CR.farMask(cut, CR.analyzeCutout(cut));
        if (fm) cur.far = { m: fm, box: cut.box, w: cut.width };
      } catch (e) { cur.far = null; }
      drawCut();
      const st = cur.matte.stats;
      const kind = st.tiny ? 'tiny' : st.busy ? 'busy' : st.textured ? 'textured' : 'ok';
      const tip = q('tip');
      tip.dataset.kind = kind;
      tip.textContent = TIPS[kind] + (cur.far ? ' Soluk görünen iç kısım (yüzüğün arka yarısı) parmakta otomatik gizlenir.' : '');
      q('undo').disabled = !cur.ops.length;
      q('busy').hidden = true;
    }, delay);
  }
  /** view box: the ring with generous room around it (so remaining background can still be tapped), fixed per picture */
  function viewBox() {
    const { src, matte } = cur;
    const W = src.width, H = src.height, a = matte.alpha;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || matte.stats.busy) return { x: 0, y: 0, w: W, h: H };
    const m = Math.max(x1 - x0, y1 - y0) * 0.45 + Math.max(W, H) * 0.04;
    let w = Math.min(W, x1 - x0 + 2 * m), h = Math.min(H, y1 - y0 + 2 * m);
    // keep the picture's aspect so the canvas does not jump between layouts
    const ar = W / H;
    if (w / h < ar) w = Math.min(W, h * ar); else h = Math.min(H, w / ar);
    const x = Math.max(0, Math.min(W - w, (x0 + x1) / 2 - w / 2)), y = Math.max(0, Math.min(H - h, (y0 + y1) / 2 - h / 2));
    return { x, y, w, h };
  }
  function drawCut() {
    const { src, matte } = cur;
    const W = src.width, H = src.height;
    if (!cur.view) cur.view = viewBox();
    const v = cur.view, k = Math.min(2, Math.max(1, 640 / Math.max(v.w, v.h)));
    const cw = Math.round(v.w * k), ch = Math.round(v.h * k);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    ctx.clearRect(0, 0, cw, ch);
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 0.18;
    ctx.drawImage(srcCanvas, v.x, v.y, v.w, v.h, 0, 0, cw, ch);
    ctx.globalAlpha = 1;
    const id = new ImageData(W, H);
    const d = id.data, s = src.data, a = matte.alpha;
    for (let i = 0; i < W * H; i++) { d[i * 4] = s[i * 4]; d[i * 4 + 1] = s[i * 4 + 1]; d[i * 4 + 2] = s[i * 4 + 2]; d[i * 4 + 3] = a[i]; }
    const far = cur.far;
    if (far) {
      const { x: bx, y: by, w: bw, h: bh } = far.box;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (far.m[y * bw + x]) d[((y + by) * W + x + bx) * 4 + 3] *= 0.28;
    }
    const t = document.createElement('canvas'); t.width = W; t.height = H;
    t.getContext('2d').putImageData(id, 0, 0);
    ctx.drawImage(t, v.x, v.y, v.w, v.h, 0, 0, cw, ch);
  }
  q('sens').addEventListener('input', () => {
    if (!cur) return;
    cur.sens = Number(q('sens').value) / 100;
    q('sens-out').textContent = q('sens').value;
    runMatte(60);
  });
  for (const b of modal.querySelectorAll('[data-brush]')) {
    b.addEventListener('click', () => {
      brush = b.dataset.brush;
      for (const o of modal.querySelectorAll('[data-brush]')) o.setAttribute('aria-pressed', String(o === b));
    });
  }
  q('undo').addEventListener('click', () => {
    if (!cur || !cur.ops.length) return;
    // a stroke is several ops with the same stroke id: undo it as one
    const sid = cur.ops[cur.ops.length - 1].sid;
    while (cur.ops.length && cur.ops[cur.ops.length - 1].sid === sid) cur.ops.pop();
    runMatte(0);
  });
  q('reset').addEventListener('click', () => {
    if (!cur) return;
    cur.ops = []; cur.sens = 0.5; cur.view = null; q('sens').value = '50'; q('sens-out').textContent = '50';
    runMatte(0);
  });
  // taps = magic wand + small brush; drags = brush strokes
  let stroke = null, sidN = 0;
  const toImg = (e) => {
    const r = canvas.getBoundingClientRect(), v = cur.view || { x: 0, y: 0, w: cur.src.width, h: cur.src.height };
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return { x: (v.x + fx * v.w) / cur.src.width, y: (v.y + fy * v.h) / cur.src.height, fx, fy, r };
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!cur?.matte) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = toImg(e);
    stroke = { id: e.pointerId, sid: ++sidN, x0: e.clientX, y0: e.clientY, pts: [p], moved: false, cssW: p.r.width };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stroke || e.pointerId !== stroke.id) return;
    if (!stroke.moved && Math.hypot(e.clientX - stroke.x0, e.clientY - stroke.y0) < 8) return;
    stroke.moved = true;
    stroke.pts.push(toImg(e));
    // live feedback: draw the brush trail
    const p = stroke.pts[stroke.pts.length - 1];
    const rad = brushR() * Math.max(cur.src.width, cur.src.height) * canvas.width / (cur.view?.w || cur.src.width);
    ctx.fillStyle = brush === 'keep' ? 'rgba(169,201,143,.55)' : 'rgba(229,154,131,.55)';
    ctx.beginPath(); ctx.arc(p.fx * canvas.width, p.fy * canvas.height, rad, 0, Math.PI * 2); ctx.fill();
  });
  const brushR = () => 0.022;
  const endStroke = (e, cancel) => {
    if (!stroke || e.pointerId !== stroke.id) return;
    const s = stroke; stroke = null;
    if (cancel || !cur) return;
    if (!s.moved) cur.ops.push({ mode: brush, x: s.pts[0].x, y: s.pts[0].y, r: 0.012, wand: true, sid: s.sid });
    else {
      // resample the stroke so gaps between move events are covered
      let prev = null;
      for (const p of s.pts) {
        if (prev) {
          const n = Math.ceil(Math.hypot(p.x - prev.x, p.y - prev.y) / (brushR() * 0.6));
          for (let k = 1; k <= n; k++) cur.ops.push({ mode: brush, x: prev.x + (p.x - prev.x) * k / n, y: prev.y + (p.y - prev.y) * k / n, r: brushR(), wand: false, sid: s.sid });
        } else cur.ops.push({ mode: brush, x: p.x, y: p.y, r: brushR(), wand: false, sid: s.sid });
        prev = p;
      }
    }
    runMatte(0);
  };
  canvas.addEventListener('pointerup', (e) => endStroke(e, false));
  canvas.addEventListener('pointercancel', (e) => endStroke(e, true));
  q('back').addEventListener('click', () => { cur = null; open(); });
  q('next').addEventListener('click', () => {
    if (!cur?.matte) return;
    const cut = CR.makeCutout(cur.src, cur.matte);
    const an = CR.analyzeCutout(cut);
    // side-on shot: drop the far half (interior) from the picture itself, keeping the head that hangs in front of it
    const fm = CR.farMask(cut, an);
    if (fm) for (let i = 0; i < fm.length; i++) if (fm[i]) cut.data[i * 4 + 3] = 0;
    const editing = cur.recId ? records.find((r) => r.id === cur.recId) : null;
    const params = {
      view: an.view, beta: Math.round(an.beta), roll: Math.round(an.roll * 10) / 10, flip: false,
      cx: an.cx, cy: an.cy, baseCx: an.view === 'angled' && an.hole ? an.hole.cx : an.cx, baseCy: an.view === 'angled' && an.hole ? an.hole.cy : an.cy,
      rImg: an.rImg, bandPx: an.bandPx, headHalfPx: an.headHalfPx, headTopPx: an.headTopPx, headBotPx: an.headBotPx, headDropPx: an.headDropPx || 0, farV: 3,
      prof: !!an.prof, hideFar: !!an.hideFar, size: 1, along: 0, around: 0, trueKind: editing?.params.trueKind || null, trueMm: editing?.params.trueMm || 0, render: 'wrap',
    };
    const meta = { color: CR.ringColorStats(cut), t: Date.now(), auto: { view: an.view, beta: an.beta, roll: an.roll } };
    let rec;
    if (editing) {
      Object.assign(editing, { image: cut, thumb: thumbOf(cut), params, meta, src: { img: cur.src, sens: cur.sens, ops: cur.ops.slice() } });
      rec = editing;
      host.setCustomRings(records, rec.id);
    } else {
      rec = { id: 'custom:' + Date.now().toString(36), name: nextName(), image: cut, thumb: thumbOf(cut), params, meta, src: { img: cur.src, sens: cur.sens, ops: cur.ops.slice() } };
      records.unshift(rec);
      let dropped = false;
      while (records.length > MAX_RINGS) { records.pop(); dropped = true; }
      host.setCustomRings(records, rec.id);
      if (dropped) note = 'En fazla 6 yüzük saklanır; en eskisi kaldırıldı.';
    }
    closeModal();
    startFit(rec, !editing);
  });
  let note = '';
  function nextName() {
    const used = new Set(records.map((r) => r.name));
    if (!used.has('Benim yüzüğüm')) return 'Benim yüzüğüm';
    for (let i = 2; ; i++) if (!used.has(`Benim yüzüğüm ${i}`)) return `Benim yüzüğüm ${i}`;
  }

  /* ---------------------------------------------------------------- fit */
  const S = (k) => q(k, sheet);
  const mini = S('mini'), mctx = mini.getContext('2d');
  let miniBox = null;
  function startFit(rec, isNew) {
    fitRec = rec; fitIsNew = isNew;
    fitBackup = JSON.parse(JSON.stringify(rec.params));
    sheet.hidden = false;
    document.body.classList.add('cu-fitting');
    S('recut').hidden = !rec.src;
    syncFit();
    host.refresh(rec);
    setCollapsed(false);
    host.revealStage();
    renderSuggestions();
    sheet.scrollTop = 0;
    keepFingerVisible();
  }
  /* phones: the sheet must not hide the finger with the ring — compact sheet, Gizle/Göster, see-through while dragging */
  function setCollapsed(on) {
    sheet.classList.toggle('is-collapsed', on);
    const t = q('toggle', sheet), g = q('grip', sheet);
    t.textContent = on ? 'Göster' : 'Gizle';
    t.setAttribute('aria-expanded', String(!on)); g.setAttribute('aria-expanded', String(!on));
    keepFingerVisible();
  }
  function keepFingerVisible() {
    // scroll the page so the ring finger sits in the free area between the header and the sheet
    setTimeout(() => requestAnimationFrame(() => {
      if (sheet.hidden || matchMedia('(min-width: 900px)').matches) return;
      const fy = host.fingerPoint?.()?.y;
      if (!(fy > -1e6)) return;
      const headB = document.querySelector('.site-head')?.getBoundingClientRect().bottom || 0;
      const top = sheet.getBoundingClientRect().top;
      if (fy > headB + 24 && fy < top - 24) return;
      window.scrollBy({ top: fy - (headB + top) / 2, behavior: 'auto' });
    }), 60);
  }
  q('toggle', sheet).addEventListener('click', () => setCollapsed(!sheet.classList.contains('is-collapsed')));
  q('grip', sheet).addEventListener('click', () => setCollapsed(!sheet.classList.contains('is-collapsed')));
  {
    let gy = null;
    q('grip', sheet).addEventListener('pointerdown', (e) => { gy = e.clientY; });
    q('grip', sheet).addEventListener('pointerup', (e) => {
      if (gy == null) return;
      const dy = e.clientY - gy; gy = null;
      if (Math.abs(dy) > 24) { e.preventDefault(); setCollapsed(dy > 0); }
    });
  }
  const endScrub = () => { sheet.classList.remove('is-scrubbing'); for (const f of sheet.querySelectorAll('.is-active-field')) f.classList.remove('is-active-field'); };
  sheet.addEventListener('pointerdown', (e) => {
    const r = e.target.closest?.('input[type="range"]');
    if (!r || matchMedia('(min-width: 900px)').matches) return;
    (r.closest('.cu-field') || r).classList.add('is-active-field');
    sheet.classList.add('is-scrubbing');
  });
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, endScrub);
  sheet.addEventListener('change', endScrub);
  function endFit(commit) {
    if (!fitRec) return;
    const rec = fitRec;
    fitRec = null;
    sheet.hidden = true;
    document.body.classList.remove('cu-fitting');
    if (!commit) {
      if (fitIsNew) { records = records.filter((r) => r !== rec); host.setCustomRings(records, null); }
      else { rec.params = fitBackup; host.setCustomRings(records, rec.id); host.refresh(rec); }
    } else host.setCustomRings(records, rec.id);
    persist();
  }
  function remeasure(p, rec) {
    const frame = { view: p.view, beta: p.beta, roll: p.roll, cx: p.baseCx ?? p.cx, cy: p.baseCy ?? p.cy, prof: !!p.prof && p.view === 'angled' };
    const m = CR.measureRing(rec.image, frame);
    Object.assign(p, m);
  }
  function update(fn, measure = false) {
    if (!fitRec) return;
    const p = fitRec.params;
    fn(p);
    if (measure) remeasure(p, fitRec);
    syncFit();
    host.refresh(fitRec);
  }
  const fmt = (v, d = 0) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  function syncFit() {
    const p = fitRec.params;
    for (const b of sheet.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === p.view));
    S('size').value = String(Math.round((p.size || 1) * 100));
    S('size-out').textContent = `%${Math.round((p.size || 1) * 100)}`;
    S('size').disabled = !!(p.trueKind && p.trueMm > 0);
    S('band').value = String(Math.round((p.bandScale || 1) * 100));
    S('band-out').textContent = `%${Math.round((p.bandScale || 1) * 100)}`;
    const rot = Math.round(((p.roll + 540) % 360) - 180);
    S('rot').value = String(rot);
    S('rot-out').textContent = `${rot}°`;
    S('beta').value = String(Math.round(p.beta));
    S('beta-out').textContent = `${Math.round(p.beta)}°`;
    S('beta-field').hidden = p.view !== 'angled';
    S('along').value = String(Math.round((p.along || 0) * 10));
    S('along-out').textContent = `${fmt(p.along || 0, 1)} mm`;
    S('around').value = String(Math.round(p.around || 0));
    S('around-out').textContent = `${Math.round(p.around || 0)}°`;
    S('flip').setAttribute('aria-pressed', String(!!p.flip));
    S('flat').setAttribute('aria-pressed', String(p.render === 'flat'));
    S('mini-cap').textContent = p.view === 'angled' ? 'Taşa dokunun (üst taraf)' : 'Bant yatay olmalı';
    if (p.trueKind) S('true-kind').value = p.trueKind;
    if (document.activeElement !== S('true-mm')) S('true-mm').value = p.trueMm > 0 ? String(p.trueMm).replace('.', ',') : '';
    S('nohand').hidden = !!host.hasHand();
    const info = host.info?.()?.custom;
    let sn;
    if (p.trueKind && p.trueMm > 0) sn = `Ölçek girilen ${p.trueKind === 'band' ? 'bant genişliğine' : 'taş çapına'} göre (${fmt(p.trueMm, 1)} mm).`;
    else sn = 'Boyut görseldir: bandın uçları parmağınızın kenarlarına oturacak şekilde ölçeklenir.';
    if (info) sn += ` Bant ≈ ${fmt(info.bandMm, 1)} mm${info.headMm > 0.5 ? `, baş ≈ ${fmt(info.headMm, 1)} mm` : ''}.`;
    if (note) { sn += ' ' + note; note = ''; }
    S('scale-note').textContent = sn;
    drawMini();
  }
  function drawMini() {
    const rec = fitRec; if (!rec) return;
    const W = mini.width, H = mini.height, cut = rec.image, p = rec.params;
    mctx.clearRect(0, 0, W, H);
    const k = Math.min(W / cut.width, H / cut.height) * 0.92;
    const ox = (W - cut.width * k) / 2, oy = (H - cut.height * k) / 2;
    miniBox = { k, ox, oy };
    if (!rec._mini) rec._mini = cutToCanvas(cut);
    mctx.drawImage(rec._mini, ox, oy, cut.width * k, cut.height * k);
    const r = p.roll * Math.PI / 180, e1 = [Math.cos(r), Math.sin(r)], e2 = [Math.sin(r), -Math.cos(r)];
    const c = [ox + p.cx * k, oy + p.cy * k], R = p.rImg * k;
    mctx.lineWidth = 2; mctx.strokeStyle = 'rgba(255,255,255,.85)';
    mctx.setLineDash([5, 4]);
    mctx.beginPath(); mctx.moveTo(c[0] - e1[0] * R, c[1] - e1[1] * R); mctx.lineTo(c[0] + e1[0] * R, c[1] + e1[1] * R); mctx.stroke();
    mctx.setLineDash([]);
    const hl = Math.max(p.headTopPx || 0, p.rImg * 0.6) * k;
    mctx.strokeStyle = getComputedStyle(sheet).getPropertyValue('--gold').trim() || '#d8bf8e';
    mctx.beginPath(); mctx.moveTo(c[0], c[1]); mctx.lineTo(c[0] + e2[0] * hl, c[1] + e2[1] * hl); mctx.stroke();
    mctx.fillStyle = mctx.strokeStyle;
    mctx.beginPath(); mctx.arc(c[0] + e2[0] * hl, c[1] + e2[1] * hl, 4, 0, Math.PI * 2); mctx.fill();
  }
  mini.addEventListener('click', (e) => {
    if (!fitRec || !miniBox) return;
    const rr = mini.getBoundingClientRect();
    const x = ((e.clientX - rr.left) / rr.width * mini.width - miniBox.ox) / miniBox.k;
    const y = ((e.clientY - rr.top) / rr.height * mini.height - miniBox.oy) / miniBox.k;
    update((p) => {
      const bx = p.baseCx ?? p.cx, by = p.baseCy ?? p.cy;
      const dx = x - bx, dy = y - by;
      if (Math.hypot(dx, dy) < 3) return;
      // e2 = (sin r, -cos r) points from the centre to the tapped head
      p.roll = Math.round(Math.atan2(dx, -dy) * 1800 / Math.PI) / 10;
    }, true);
  });
  for (const b of sheet.querySelectorAll('[data-view]')) {
    b.addEventListener('click', () => update((p) => {
      if (p.view === b.dataset.view) return;
      p.view = b.dataset.view;
      if (p.view === 'top') p.beta = 90; else if (!(p.beta < 86)) p.beta = 35;
      if (p.view === 'angled' && p.beta >= 86) p.beta = 35;
    }, true));
  }
  S('size').addEventListener('input', () => update((p) => { p.size = Number(S('size').value) / 100; }));
  S('band').addEventListener('input', () => update((p) => { p.bandScale = Number(S('band').value) / 100; }));
  S('rot').addEventListener('input', () => update((p) => { p.roll = Number(S('rot').value); }, true));
  S('rot-l').addEventListener('click', () => update((p) => { p.roll = ((p.roll - 90 + 540) % 360) - 180; }, true));
  S('rot-r').addEventListener('click', () => update((p) => { p.roll = ((p.roll + 90 + 540) % 360) - 180; }, true));
  S('beta').addEventListener('input', () => update((p) => { p.beta = Number(S('beta').value); }, true));
  S('along').addEventListener('input', () => update((p) => { p.along = Number(S('along').value) / 10; }));
  S('around').addEventListener('input', () => update((p) => { p.around = Number(S('around').value); }));
  S('flip').addEventListener('click', () => update((p) => { p.flip = !p.flip; }));
  S('flat').addEventListener('click', () => update((p) => { p.render = p.render === 'flat' ? 'wrap' : 'flat'; }));
  const trueChanged = () => update((p) => {
    const v = parseFloat(String(S('true-mm').value).replace(',', '.'));
    p.trueKind = S('true-kind').value;
    p.trueMm = Number.isFinite(v) && v >= 0.5 && v <= 25 ? v : 0;
    if (p.trueKind === 'stone' && !(p.headHalfPx > 1)) p.trueMm = 0;
  });
  S('true-mm').addEventListener('input', trueChanged);
  S('true-kind').addEventListener('change', trueChanged);
  S('fit-cancel').addEventListener('click', () => endFit(false));
  S('done').addEventListener('click', () => endFit(true));
  S('recut').addEventListener('click', () => {
    const rec = fitRec;
    if (!rec?.src) return;
    fitRec = null;
    sheet.hidden = true;
    document.body.classList.remove('cu-fitting');
    startCut(rec.src.img, { sens: rec.src.sens, ops: rec.src.ops, recId: rec.id });
  });
  S('cam').addEventListener('click', () => { host.openCamera(); setTimeout(syncFit, 1500); });
  sheet.querySelector('input[data-file="custom-hand"]').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) Promise.resolve(host.loadPhoto(f)).then(() => { if (fitRec) { syncFit(); host.refresh(fitRec); } });
  });
  sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') endFit(false); });

  function renderSuggestions() {
    const box = S('sugg'), row = S('sugg-row');
    row.innerHTML = '';
    const cat = host.catalog?.();
    const list = fitRec && cat ? suggestSimilar(fitRec, cat.RINGS) : [];
    box.hidden = !list.length;
    for (const s of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.ring = s.id;
      const url = host.thumbFor?.(s.id) || '';
      b.innerHTML = `${url ? `<img alt="" src="${url}">` : '<span class="ring-thumb" style="aspect-ratio:1"><svg aria-hidden="true"><use href="#i-ring"/></svg></span>'}<span>${esc(s.name)}</span>`;
      b.addEventListener('click', () => { endFit(true); host.selectCatalog(s.id); });
      row.append(b);
    }
  }

  /* ---------------------------------------------------------------- persistence */
  function persist() {
    try {
      const out = [];
      let total = 0;
      for (const r of records) {
        if (!r._stored || r._storedFor !== r.image) { r._stored = encodeStored(r.image); r._storedFor = r.image; }
        const k = r._stored.scale;
        const params = { ...r.params };
        for (const key of PX_KEYS) if (typeof params[key] === 'number') params[key] *= k;
        const item = { id: r.id, name: r.name, params, meta: r.meta, img: r._stored.url };
        const len = JSON.stringify(item).length;
        if (total + len > STORE_BUDGET) { persistOk = false; break; }
        total += len;
        out.push(item);
      }
      localStorage.setItem(LS_KEY, JSON.stringify(out));
      persistOk = out.length === records.length;
    } catch (e) {
      persistOk = false;
      console.warn('özel yüzükler kaydedilemedi', e);
      try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
    }
    if (!persistOk) note = 'Bu cihazda kaydedilemedi; yüzük yalnızca bu oturumda kalır.';
  }
  async function restore() {
    let list = null;
    try { list = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { list = null; }
    if (!Array.isArray(list) || !list.length) return;
    const out = [];
    for (const it of list.slice(0, MAX_RINGS)) {
      try {
        if (!it || typeof it.img !== 'string' || !String(it.id).startsWith('custom:')) continue;
        const image = await decodeStored(it.img);
        const params = it.params || {};
        let migrated = false;
        if ((params.hideFar || params.view === 'angled') && !(params.farV >= 3)) {
          // saved before the head's lower part was kept: hide the interior in the picture, keep the head
          try {
            const an = CR.analyzeCutout(image);
            params.headDropPx = an.headDropPx || 0; params.farV = 3; params.hideFar = params.hideFar || !!an.hideFar;
            const fm = an.hideFar ? CR.farMask(image, an) : null;
            if (fm) { for (let i = 0; i < fm.length; i++) if (fm[i]) image.data[i * 4 + 3] = 0; CR.pushPullFill(image); }
            migrated = true;
          } catch (e) { params.headDropPx = 0; }
        }
        const r = { id: it.id, name: String(it.name || 'Benim yüzüğüm'), image, thumb: thumbOf(image), params, meta: it.meta || {} };
        if (!migrated) { r._stored = { url: it.img, scale: 1 }; r._storedFor = image; }
        out.push(r);
      } catch (e) { console.warn('özel yüzük okunamadı', e); }
    }
    if (out.length) { records = out; host.setCustomRings(records, null); if (out.some((r) => !r._stored)) persist(); }
  }

  function edit(id) {
    const rec = records.find((r) => r.id === id);
    if (rec) startFit(rec, false);
  }
  function remove(id) {
    if (fitRec?.id === id) { fitRec = null; sheet.hidden = true; document.body.classList.remove('cu-fitting'); }
    records = records.filter((r) => r.id !== id);
    host.setCustomRings(records, null);
    persist();
  }

  restore();
  return {
    open, edit, remove, restore,
    records: () => records,
    get active() { return modal.open || !!fitRec; },
    get fitting() { return !!fitRec; },
    syncFit: () => { if (fitRec) syncFit(); },
    loadRingFile, // tests
    get current() { return cur; },
    get persistOk() { return persistOk; },
  };
}
