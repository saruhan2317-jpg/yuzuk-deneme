// Agent G — guided "Ölçümü otomatik bul" flow: reference choice -> instructions -> live guidance on the
// stage (or one photo) -> result card. Measurement maths lives in js/sizing.js; this file is UI only.
//
// createSizingFlow(host) -> { open(), onLiveFrame(pose), cancel(), get active }
// host: {
//   state,                         app state (mode, finger, facing, srcW, srcH, mirrored, pose)
//   openCamera(facing) -> Promise<boolean>,  loadPhoto(file) -> Promise<boolean>,
//   trackerModule() -> { measureWidth, createWorkCanvas } | null,  tracker() -> tracker | null,
//   applySize(size, result),  openExact() (paper strip / own ring dialog),  setActive(bool)  (app hides its own hints while active),
//   els: { modal, hud, guide, video, photo, stage }
// }

import * as Sizing from './sizing.js?v=202612220522';
import { fmt } from './sizes.js?v=202612220522';
import { savedExact } from './ui-exact.js?v=202612220522';

const LS_KEY = 'yuzuk-deneme-ref';
const LS_SIDE = 'yuzuk-deneme-el';   // placement template: 'right' | 'left' hand
// Live: a result normally arrives after ~8 consistent frames (3–6 s). If the frames keep disagreeing, a
// lower-confidence result (wider range) is given after SOFT_DEADLINE_MS from what was collected; only when
// no usable frame at all came in by LIVE_TIMEOUT_MS does the flow stop, naming the dominant blocker.
const LIVE_TIMEOUT_MS = 45000;
const SOFT_DEADLINE_MS = 20000;
const SOFT_MIN_SAMPLES = 3;
// Scan (2026-12): card first, then the phone moves slowly over the hand; more frames, more time
const SCAN_TIMEOUT_MS = 60000;
const SCAN_SOFT_MS = 42000;
const SCAN_SOFT_MIN = 8;
const SCAN_DIR_TEXT = {
  center: 'Telefonu yüzük parmağınızın tam üstüne getirin',
  left: 'Telefonu yavaşça sola kaydırın',
  right: 'Telefonu yavaşça sağa kaydırın',
  up: 'Telefonu yavaşça yukarı, karta doğru kaydırın',
  down: 'Telefonu yavaşça aşağı, bileğinize doğru kaydırın',
};
const FRAME_GAP_MS = 90;          // minimum gap between analysed frames (adaptive: ≥ 1.2 × last analysis time)
// reference-only detection while no hand is in view: throttled, on a downscaled frame, so the customer
// gets "Referans bulundu" before the hand step without slowing the try-on loop on phones
const REF_ONLY_GAP_MS = 400;
const REF_ONLY_MAX_DIM = 480;
const REF_SEEN_TTL_MS = 1500;     // a found reference stays "found" this long without a new hit
const REF_TIP_AFTER_MS = 6000;    // then suggest checking the selected reference type
const MODEL_WAIT_MS = 60000;      // photo path: wait this long for the hand model before giving up
const DIAG_TAPS = 5;              // taps on the HUD message / dialog title that open the diagnostics panel

const FINGER_LABEL = { thumb: 'başparmak', index: 'işaret parmağı', middle: 'orta parmak', ring: 'yüzük parmağı', pinky: 'serçe parmağı' };
// image quality only: the finger's unseen depth is a bigger error and does not show in it
const CONF_TEXT = { high: 'Görüntü kalitesi: yüksek', medium: 'Görüntü kalitesi: orta', low: 'Görüntü kalitesi: düşük' };

const REASONS = {
  'no-hand': {
    title: 'Eliniz bulunamadı',
    text: 'Görüntüde el seçilemedi.',
    tips: ['Elinizin tamamı ve parmaklarınız görünsün; elinizin üstü kameraya dönük olsun.', 'Aydınlık bir yerde deneyin.'],
  },
  'no-ref': {
    title: 'Referans bulunamadı',
    text: 'Seçtiğiniz kart ya da para görüntüde bulunamadı.',
    tips: ['Referansı elinizden 2–3 cm uzağa, tamamı görünecek şekilde koyun.', 'Referanstan farklı renkte, düz bir zemin kullanın.', 'Güçlü gölgeden ve parlamadan kaçının; görüntü net olsun.'],
  },
  'ref-size': {
    title: 'Referans boyutu uyuşmuyor',
    text: 'Bulunan nesnenin boyutu elinizin boyutuyla uyuşmuyor.',
    tips: ['Seçtiğiniz referans ile kullandığınız aynı mı? Gerekirse “Referansı değiştir”e dokunun.', 'Düğme, kapak gibi benzer nesneleri görüntüden çıkarın.', 'Referansın tamamı görünsün.'],
  },
  'ref-shape': {
    title: 'Kart tam seçilemedi',
    text: 'Kartın şekli tam okunamadı: bir kısmı kapalı, kesik ya da görüntü çok eğik.',
    tips: ['Kartın dört köşesi de görünsün; üzerinde parmak ya da nesne olmasın.', 'Telefonu zemine daha paralel tutun.'],
  },
  'hand-on-card': {
    title: 'Kart elinizin altında',
    text: 'Kart elinizin altında ya da parmaklarınız kartın üzerinde.',
    tips: ['Kartı elinizin yanına koyun; dört köşesi de görünsün.'],
  },
  'no-edges': {
    title: 'Parmak kenarı net değil',
    text: 'Seçili parmağın kenarları net seçilemedi.',
    tips: ['Parmaklarınızı birbirinden biraz ayırın.', 'Açık renkli, düz bir zemin kullanın (örneğin beyaz bir kâğıt): koyu ya da desenli zeminde parmağın gölgeli kenarı seçilemez.', 'Seçili parmak görüntünün içinde ve net olsun.'],
  },
  'finger-cut': {
    title: 'Parmak görüntünün dışında',
    text: 'Ölçülecek parmak görüntünün kenarında kalmış.',
    tips: ['Elinizin tamamı görüntüde, kenarlardan uzak olsun.', 'Gerekirse telefonu biraz uzaklaştırın.'],
  },
  'not-level': {
    title: 'Telefon çok eğik',
    text: 'Görüntü çok yandan alınmış; ölçek güvenilir değil.',
    tips: ['Telefonu tam üstten, zemine paralel tutun.'],
  },
  'not-flat': {
    title: 'El düz değil',
    text: 'Eliniz yan duruyor ya da parmağınız kameraya doğru bakıyor.',
    tips: ['Elinizi avuç içi zemine gelecek şekilde düz koyun.', 'Parmaklarınızı uzatın, hafifçe açın.'],
  },
  moving: {
    title: 'Görüntü sabit değil',
    text: 'Telefon ya da el çok hareket etti.',
    tips: ['Telefonu iki elle değil, bir elle sabit tutup dirseğinizi masaya dayayın.'],
  },
  camera: {
    title: 'Kamera açılamadı',
    text: 'Kameraya erişilemedi.',
    tips: ['Tarayıcı ayarlarından kamera iznini verin ve tekrar deneyin.', 'Ya da “Fotoğraf çek” / “Galeriden seç” ile tek fotoğrafla ölçün.'],
  },
  'photo-load': {
    title: 'Fotoğraf açılamadı',
    text: 'Seçilen dosya açılamadı ya da bir görsel değil.',
    tips: ['JPG ya da PNG bir fotoğraf seçin.', 'Ya da “Fotoğraf çek” ile yeni bir fotoğraf çekin.'],
  },
  model: {
    title: 'El modeli yüklenemedi',
    text: 'El algılama modeli yüklenemedi.',
    tips: ['Bağlantınızı kontrol edip sayfayı yenileyin.'],
  },
  error: {
    title: 'Ölçüm yapılamadı',
    text: 'Beklenmeyen bir hata oluştu.',
    tips: ['Tekrar deneyin; sorun sürerse sayfayı yenileyin.'],
  },
  timeout: {
    title: 'Ölçüm tamamlanamadı',
    text: 'Yeterli sayıda güvenilir kare toplanamadı.',
    tips: [],
  },
};
// short live-HUD texts per blocker
const HUD_TEXT = {
  'no-hand': 'El görünmüyor: elinizi referansın yanına düz koyun',
  'ref-size': 'Bulunan nesnenin boyutu uyuşmuyor: doğru referans mı?',
  'ref-shape': 'Kartın 4 köşesi görünsün; telefonu daha dik tutun',
  'hand-on-card': 'Kart parmaklarınıza çok yakın: kartı parmak uçlarınızdan 3 cm öteye koyun',
  oblique: 'Telefonu yüzük parmağınızın üstüne doğru getirin',
  'no-edges': 'Parmak kenarı net değil: parmakları açın, açık renk zemin kullanın',
  'finger-cut': 'Parmak görüntünün kenarında: elinizi ortaya alın',
  'not-flat': 'Elinizi zemine düz koyun, parmaklarınızı uzatın',
  moving: 'Sabit tutun…',
};
const REF_REASON_TEXT = {
  'no-quad': 'kartın kenarları seçilemedi', 'no-lines': 'kartın kenarları seçilemedi', 'no-edges': 'görüntü bulanık ya da çok karanlık',
  'no-circle': 'para seçilemedi', aspect: 'kartın şekli uyuşmuyor', 'size-mismatch': 'boyut elinizle uyuşmuyor',
  'hand-on-card': 'kart elin altında', 'ring-like': 'yüzük/halka gibi bir nesne', 'skin-like': 'ten rengi bir nesne', degenerate: 'kenarlar geçersiz',
};

const STYLE = `
.sz-chip .sz-i-mark { font-weight: 700; min-width: .8em; text-align: center; }
.sz-chip[data-on="true"] .sz-i-mark { color: var(--ok, #a9c98f); }
.sz-chip[data-on="false"] .sz-i-mark { color: rgba(229,154,131,.95); }
.sz-hud .sz-msg { pointer-events: auto; -webkit-user-select: none; user-select: none; }
.sz-i-count { margin-left: .5em; font-variant-numeric: tabular-nums; opacity: .85; }
.sz-i-diag { pointer-events: auto; margin: 6px 0 0; max-height: 38vh; overflow: auto; padding: 8px 10px; border-radius: 10px;
  background: rgba(10,8,6,.9); border: 1px solid rgba(232,214,182,.25); color: #efdcb2; font: 11px/1.35 ui-monospace, Menlo, monospace;
  white-space: pre-wrap; word-break: break-word; -webkit-user-select: text; user-select: text; text-align: left; }
.sz-i-diag[hidden] { display: none; }
.sz-hud .sz-i-diag { position: absolute; left: 10px; right: 10px; top: 48px; }
.sz-i-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.sz-i-row .btn { width: 100%; }
.sz-i-partial { margin: 0; color: var(--text-dim, #bba); font-size: .84rem; text-align: center; }
/* placement template: compact HUD so the template stays visible between the chips (top) and the message (bottom) */
.sz-hud .sz-chip { height: 28px; }
.sz-hud .sz-msg { padding: 7px 12px 9px; }
.sz-i-hside { pointer-events: auto; position: relative; flex: none; display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 10px;
  border-radius: 999px; border: 1px solid var(--line-strong, rgba(242,234,219,.24)); background: rgba(var(--bg-rgb, 20,22,28), .84);
  color: var(--text, #F2EADB); font: inherit; font-size: .76rem; white-space: nowrap; cursor: pointer; }
.sz-i-hside::after { content: ""; position: absolute; inset: -8px -4px; } /* 44 px touch target */
.sz-i-hside svg { width: 14px; height: 14px; color: var(--gold, #D9B862); }
.sz-i-ex { display: grid; grid-template-columns: minmax(0, 40%) minmax(0, 1fr); gap: 14px; align-items: center; }
.sz-i-ex-pic { line-height: 0; }
.sz-i-ex-svg { display: block; width: 100%; height: auto; max-height: 34vh; }
.sz-i-ex-side { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sz-i-ex-title { margin: 0; font: 400 1.05rem/1.2 var(--serif, Georgia, serif); color: var(--gold-hi, #EAD49C); }
.sz-i-ex-note { margin: 0; color: var(--text-dim, #BDB6A9); font-size: .82rem; line-height: 1.4; }
.sz-i-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: 999px; background: rgba(var(--ink-rgb, 10,11,15), .55); box-shadow: inset 0 0 0 1px var(--line, rgba(242,234,219,.12)); }
.sz-i-seg button { min-height: 44px; border: 0; border-radius: 999px; background: none; color: var(--text-dim, #BDB6A9); font: inherit; font-size: .84rem; cursor: pointer; }
.sz-i-seg button[aria-pressed="true"] { color: var(--gold-ink, #14161C); background: linear-gradient(180deg, var(--gold-hi, #EAD49C), var(--gold, #D9B862)); }
.sz-i-cmp { margin: 0; padding: 10px 12px; border-radius: 12px; background: rgba(var(--gold-rgb, 217,184,98), .08); border: 1px solid var(--line, rgba(242,234,219,.12)); color: var(--text-dim, #BDB6A9); font-size: .84rem; line-height: 1.4; display: grid; gap: 8px; }
.sz-i-cmp[hidden] { display: none; }
.sz-i-cmp .btn { width: 100%; }
.sz-i-shot { display: block; margin: 0 auto; max-width: 100%; max-height: 170px; border-radius: 12px; box-shadow: inset 0 0 0 1px var(--line, rgba(242,234,219,.12)); }
.sz-i-shot[hidden] { display: none; }
@media (max-width: 400px) { .sz-hud .sz-chip { padding: 0 8px; gap: 5px; font-size: .72rem; } .sz-i-hside { padding: 0 8px; font-size: .72rem; } .sz-i-ex { gap: 10px; } }
@media (prefers-reduced-motion: reduce) { .sz-i-seg button, .sz-i-hside { transition: none; } }
`;

export function createSizingFlow(host) {
  const { modal, hud, guide, video } = host.els;
  const $ = (s) => modal.querySelector(s);
  const steps = [...modal.querySelectorAll('.sz-step')];
  const refsBox = $('#sz-refs');
  let refId = 'card';
  try { const v = localStorage.getItem(LS_KEY); if (v && Sizing.REFERENCES[v]) refId = v; } catch { /* ignore */ }
  let handSide = 'right';
  try { const v = localStorage.getItem(LS_SIDE); if (v === 'left' || v === 'right') handSide = v; } catch { /* ignore */ }
  let prevResult = null;  // the previous result of this page visit ("Tekrar ölç" comparison)

  let active = null;      // { kind:'live'|'photo', sizer, started, busy, last, reasons:{} }
  let result = null;
  let lastFocus = null;
  let workCanvas = null, workCtx = null;

  /* ---------------------------------------------------------------- reference picker */
  function buildRefs() {
    refsBox.innerHTML = '';
    for (const r of Sizing.referenceList()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sz-ref';
      b.setAttribute('role', 'radio');
      b.dataset.ref = r.id;
      const size = r.kind === 'card' ? `${fmt(r.widthMm, 2)} × ${fmt(r.heightMm, 2)} mm` : `Ø ${fmt(r.diameterMm, 2)} mm`;
      b.innerHTML = `<svg aria-hidden="true"><use href="#${r.kind === 'card' ? 'i-card' : 'i-coin'}"/></svg><span class="sz-ref-name"></span><span class="sz-ref-size"></span>${r.kind === 'card' ? '<span class="sz-ref-badge">Önerilen</span>' : ''}`;
      b.querySelector('.sz-ref-name').textContent = r.kind === 'card' ? 'Banka / kimlik kartı' : r.label;
      b.querySelector('.sz-ref-size').textContent = size;
      b.addEventListener('click', () => pickRef(r.id));
      refsBox.append(b);
    }
    pickRef(refId, false);
  }
  function pickRef(id, save = true) {
    refId = id;
    for (const b of refsBox.children) {
      const on = b.dataset.ref === id;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    const ref = Sizing.REFERENCES[id];
    modal.dataset.refKind = ref.kind;
    $('#sz-ref-instr').textContent = ref.kind === 'card' ? 'Kartı' : `${ref.label} parasını`;
    const li1 = modal.querySelectorAll('.sz-step[data-step="guide"] .sz-steps li')[1];
    if (li1) li1.innerHTML = `<span id="sz-ref-instr">${ref.kind === 'card' ? 'Kartı' : `${ref.label} parasını`}</span> parmak uçlarınızın yaklaşık 3 cm ötesine, zemine düz koyun; parmaklarınız ona değmesin.`;
    if (save) { try { localStorage.setItem(LS_KEY, id); } catch { /* ignore */ } }
    renderExample?.();
  }
  refsBox.addEventListener('keydown', (e) => {
    const ids = Sizing.referenceList().map((r) => r.id);
    let i = ids.indexOf(refId);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') i = (i + 1) % ids.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') i = (i - 1 + ids.length) % ids.length;
    else return;
    e.preventDefault();
    pickRef(ids[i]);
    refsBox.querySelector(`[data-ref="${ids[i]}"]`)?.focus();
  });
  // (buildRefs runs after the example box exists, see below)

  /* ---------------------------------------------------------------- example picture + hand side */
  // instruction step: the same template as on the camera view, as a static example ("Fotoğrafı böyle çekin")
  const SVGNS = 'http://www.w3.org/2000/svg';
  const illus = modal.querySelector('.sz-step[data-step="guide"] .sz-illus');
  let exampleBox = null, sideSeg = null, hudSide = null;
  function exampleSVG() {
    const W = 360, H = 640;
    const L = Sizing.templateLayout({ W, H, side: handSide, refId, finger: host.state.finger || 'ring' });
    const sl = L.slot, k = 1 / L.pxPerMm;
    const ref = Sizing.REFERENCES[refId];
    const slot = sl.kind === 'card'
      ? `<rect x="${sl.cx - sl.w / 2}" y="${sl.cy - sl.h / 2}" width="${sl.w}" height="${sl.h}" rx="${sl.rx}"/>`
      : `<circle cx="${sl.cx}" cy="${sl.cy}" r="${sl.r}"/>`;
    const refArt = sl.kind === 'card'
      ? `<g transform="translate(${sl.cx} ${sl.cy}) rotate(${sl.angle ? 90 : 0})"><rect x="${-sl.longPx / 2}" y="${-sl.longPx * 0.315}" width="${sl.longPx}" height="${sl.longPx * 0.63}" rx="${sl.rx}" fill="#3b5f9e" opacity=".55"/><rect x="${-sl.longPx * 0.38}" y="${-sl.longPx * 0.08}" width="${sl.longPx * 0.13}" height="${sl.longPx * 0.1}" rx="2" fill="#D9B862" opacity=".8"/></g>`
      : `<circle cx="${sl.cx}" cy="${sl.cy}" r="${sl.r}" fill="url(#szx-coin)" opacity=".8"/>`;
    const txt = sl.kind === 'card'
      ? `<text x="${sl.cx}" y="${sl.cy - 12}">Kartı</text><text x="${sl.cx}" y="${sl.cy + 7}">buraya</text><text x="${sl.cx}" y="${sl.cy + 26}">koyun</text>`
      : `<text x="${sl.cx}" y="${sl.cy + sl.r + 20}">${ref.short}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" class="sz-i-ex-svg" role="img" aria-label="Örnek: elinizi şablona, ${sl.kind === 'card' ? 'kartı' : 'parayı'} çerçeveye koyun">
  <defs><linearGradient id="szx-table" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A2E38"/><stop offset="1" stop-color="#191C23"/></linearGradient>
  <radialGradient id="szx-coin" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="#FBF0CF"/><stop offset=".6" stop-color="#D9B862"/><stop offset="1" stop-color="#8F7330"/></radialGradient>
  <linearGradient id="szx-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".72" stop-color="#F2EADB"/><stop offset=".86" stop-color="#F2EADB" stop-opacity="0"/></linearGradient></defs>
  <rect x="0" y="0" width="${W}" height="${H}" rx="34" fill="url(#szx-table)"/>
  ${refArt}
  <g transform="translate(${L.origin.x} ${L.origin.y}) scale(${L.sx * L.pxPerMm} ${L.pxPerMm})"><path d="${L.outline}" fill="rgba(242,234,219,.1)" stroke="url(#szx-fade)" stroke-width="${2.2 * k}" stroke-linejoin="round"/></g>
  <line x1="${L.seat.a.x}" y1="${L.seat.a.y}" x2="${L.seat.b.x}" y2="${L.seat.b.y}" stroke="#D9B862" stroke-width="5" stroke-linecap="round"/>
  <g fill="none" stroke="#F2EADB" stroke-width="2.2" stroke-dasharray="9 6">${slot}</g>
  <g fill="#F2EADB" font-family="system-ui, sans-serif" font-size="17" font-weight="600" text-anchor="middle">${txt}</g>
  <rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="32" fill="none" stroke="rgba(242,234,219,.35)" stroke-width="3"/>
</svg>`;
  }
  function renderExample() {
    if (!exampleBox) return;
    exampleBox.querySelector('.sz-i-ex-pic').innerHTML = exampleSVG();
    const ref = Sizing.REFERENCES[refId];
    exampleBox.querySelector('.sz-i-ex-note').textContent = ref.kind === 'card'
      ? 'Önce kartı parmak uçlarınızın önüne koyun, sonra telefonu elinizin üzerinde yavaşça gezdirerek tarayın. Kart ve eliniz hep görünsün.'
      : `Önce ${ref.label} parasını parmak uçlarınızın önüne koyun, sonra telefonu elinizin üzerinde yavaşça gezdirerek tarayın.`;
  }
  function setSide(side, save = true) {
    if (side !== 'left' && side !== 'right') return;
    handSide = side;
    if (save) { try { localStorage.setItem(LS_SIDE, side); } catch { /* ignore */ } }
    for (const b of sideSeg?.querySelectorAll('button') || []) b.setAttribute('aria-pressed', String(b.dataset.side === side));
    if (hudSide) {
      hudSide.querySelector('span').textContent = side === 'right' ? 'Sağ el' : 'Sol el';
      hudSide.setAttribute('aria-label', `Şablon: ${side === 'right' ? 'sağ' : 'sol'} el. ${side === 'right' ? 'Sol' : 'Sağ'} ele geçmek için dokunun`);
    }
    renderExample();
    if (active) { layoutNow(); paintGuide(); }
  }
  if (illus) {
    exampleBox = document.createElement('div');
    exampleBox.className = 'sz-i-ex';
    exampleBox.innerHTML = '<div class="sz-i-ex-pic"></div><div class="sz-i-ex-side"><p class="sz-i-ex-title">Böyle yerleştirin</p><p class="sz-i-ex-note"></p>'
      + '<div class="sz-i-seg" role="group" aria-label="Hangi el"><button type="button" data-side="left">Sol el</button><button type="button" data-side="right">Sağ el</button></div></div>';
    illus.replaceWith(exampleBox);
    sideSeg = exampleBox.querySelector('.sz-i-seg');
    sideSeg.addEventListener('click', (e) => { const b = e.target.closest('button[data-side]'); if (b) setSide(b.dataset.side); });
    // the instruction list follows the template
    const lis = modal.querySelectorAll('.sz-step[data-step="guide"] .sz-steps li');
    if (lis[0]) lis[0].textContent = 'Elinizi aydınlık, açık renkli düz bir zemine (örneğin beyaz kâğıt) koyun; parmaklarınızı hafifçe açın.';
    if (lis[2]) lis[2].textContent = 'Kamerayı açın: kart bulununca telefonu elinizin üzerinde 25–35 cm yükseklikte yavaşça sola, sağa ve yukarı gezdirin. Ekrandaki ok nereye gideceğinizi gösterir; tarama dolunca ölçü çıkar.';
  }
  // HUD: hand-side switch next to the chips
  {
    const top = hud.querySelector('.sz-top');
    hudSide = document.createElement('button');
    hudSide.type = 'button';
    hudSide.className = 'sz-i-hside';
    hudSide.innerHTML = '<span>Sağ el</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 5.5h9.5L10 3M13 10.5H3.5L6 13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    hudSide.addEventListener('click', () => setSide(handSide === 'right' ? 'left' : 'right'));
    const cancel = top?.querySelector('.sz-cancel');
    if (cancel) cancel.before(hudSide); else top?.append(hudSide);
  }

  buildRefs();
  setSide(handSide, false);

  /* ---------------------------------------------------------------- dialog */
  function show(step) {
    for (const s of steps) s.hidden = s.dataset.step !== step;
    modal.dataset.step = step;
    $('#sz-title').textContent = step === 'result' ? 'Ölçüm sonucu' : step === 'error' ? 'Ölçüm' : 'Kamerayla tahmin';
    if (!modal.open) {
      lastFocus = document.activeElement;
      try { modal.showModal(); } catch { modal.setAttribute('open', ''); modal.classList.add('fallback-open'); }
    }
    const first = modal.querySelector(`.sz-step[data-step="${step}"] [aria-checked="true"], .sz-step[data-step="${step}"] .btn`);
    first?.focus?.();
  }
  function closeModal() {
    try { if (modal.open) modal.close(); } catch { /* ignore */ }
    modal.removeAttribute('open');
    modal.classList.remove('fallback-open');
    // restoring focus must not scroll the page (it used to jump down to the size card, away from the stage)
    try { lastFocus?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
  }
  modal.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  /* ---------------------------------------------------------------- guide drawing */
  // The guide canvas has the source frame's pixel size and sits exactly over the video / photo box (same
  // object-fit as the overlay), so everything is drawn in SOURCE pixels; the CSS mirror of the stage flips it
  // like the video. Layers: placement template (cached offscreen, redrawn only when frame size, hand side,
  // reference, finger, mirror or a part's colour state changes) + per-analysis overlay (detected reference,
  // finger width line, hand skeleton in the photo path, arrows).
  let tplLayout = null, tplKey = '', tplCanvas = null, tplCacheKey = '';
  let showTemplate = false;   // live sizing: template visible
  let lastOverlay = null;     // { an, ds, fit, skeleton }
  function sizeGuide() {
    const { srcW, srcH } = host.state;
    if (srcW && (guide.width !== srcW || guide.height !== srcH)) { guide.width = srcW; guide.height = srcH; }
  }
  function clearGuide() {
    guide.getContext('2d').clearRect(0, 0, guide.width, guide.height);
    guide.hidden = true;
    showTemplate = false;
    lastOverlay = null;
  }
  /** source px per CSS px, so strokes and labels keep a readable on-screen size */
  function cssScale() {
    const cssW = guide.getBoundingClientRect().width || guide.width;
    return Math.max(0.5, guide.width / Math.max(1, cssW));
  }
  function layoutNow() {
    const { srcW, srcH } = host.state;
    if (!srcW || !srcH) return null;
    const key = `${srcW}x${srcH}|${handSide}|${refId}|${host.state.finger}`;
    if (key !== tplKey) {
      tplKey = key;
      tplLayout = Sizing.templateLayout({ W: srcW, H: srcH, side: handSide, refId, finger: host.state.finger });
      if (active?.sizer?.setLayout) active.sizer.setLayout(tplLayout);
    }
    return tplLayout;
  }
  const COL = { none: '242,234,219', off: '217,184,98', near: '217,184,98', ok: '169,201,143' };
  function label(ctx, text, x, y, s, o = {}) {
    ctx.save();
    ctx.translate(x, y);
    if (host.state.mirrored) ctx.scale(-1, 1);
    ctx.font = `600 ${Math.round((o.size || 11) * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = Array.isArray(text) ? text : [text];
    const lh = (o.size || 11) * 1.25 * s;
    if (o.plain) {
      // text straight on the picture: soft dark shadow under light letters (legible over bright and dark scenes)
      ctx.shadowColor = 'rgba(10,11,15,.9)';
      ctx.shadowBlur = 4 * s;
      ctx.fillStyle = o.color || '#F2EADB';
      lines.forEach((t, i) => ctx.fillText(t, 0, (i - (lines.length - 1) / 2) * lh));
      lines.forEach((t, i) => ctx.fillText(t, 0, (i - (lines.length - 1) / 2) * lh));
    } else {
      const w = Math.max(...lines.map((t) => ctx.measureText(t).width)) + 12 * s;
      const h = lh * lines.length + 6 * s;
      ctx.fillStyle = 'rgba(20,22,28,.84)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(h / 2, 10 * s)) : ctx.rect(-w / 2, -h / 2, w, h);
      ctx.fill();
      ctx.fillStyle = o.color || '#F2EADB';
      lines.forEach((t, i) => ctx.fillText(t, 0, (i - (lines.length - 1) / 2) * lh + 0.5 * s));
    }
    ctx.restore();
  }
  /** wrap a label into lines that fit maxW (source px) at the label font */
  function wrap(ctx, text, maxW, s, size = 11) {
    ctx.font = `600 ${Math.round(size * s)}px system-ui, sans-serif`;
    const words = text.split(' '), lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  /** stroke a path twice: dark halo, then the light line (thin, elegant, legible on any background) */
  function haloStroke(ctx, path, color, w, dash = null) {
    // thin light line over a soft dark shadow: legible on a white desk and on a dark one
    ctx.save();
    ctx.setLineDash(dash || []);
    ctx.shadowColor = 'rgba(10,11,15,.75)';
    ctx.shadowBlur = w * 2.2;
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    path ? ctx.stroke(path) : ctx.stroke();
    ctx.restore();
  }
  /**
   * Draw the placement template (source px) on ctx.
   * st: { hand: 'none'|'off'|'near'|'ok', ref: same } colour states; o.example: dialog example (no states)
   */
  function drawTemplate(ctx, L, st, s) {
    const ref = Sizing.REFERENCES[L.refId];
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // ---- hand silhouette (mm space -> px), forearm fades out
    ctx.save();
    ctx.translate(L.origin.x, L.origin.y);
    ctx.scale(L.sx * L.pxPerMm, L.pxPerMm);
    const k = 1 / L.pxPerMm;
    const hc = COL[st.hand] || COL.none;
    const path = new Path2D(L.outline);
    const gFill = ctx.createLinearGradient(0, 0, 0, 70);
    gFill.addColorStop(0, `rgba(${hc},${st.hand === 'ok' ? 0.14 : 0.09})`); gFill.addColorStop(0.4, `rgba(${hc},.05)`); gFill.addColorStop(1, `rgba(${hc},0)`);
    ctx.fillStyle = gFill;
    ctx.fill(path);
    const gLine = ctx.createLinearGradient(0, 18, 0, 70);
    gLine.addColorStop(0, `rgba(${hc},.95)`); gLine.addColorStop(1, `rgba(${hc},0)`);
    const gHalo = ctx.createLinearGradient(0, 18, 0, 70);
    gHalo.addColorStop(0, 'rgba(10,11,15,.5)'); gHalo.addColorStop(1, 'rgba(10,11,15,0)');
    void gHalo;
    ctx.shadowColor = 'rgba(10,11,15,.75)';
    ctx.shadowBlur = 3.5 * s; // shadowBlur is in canvas px, not affected by the transform
    ctx.strokeStyle = gLine; ctx.lineWidth = 1.7 * s * k; ctx.stroke(path);
    ctx.shadowBlur = 0;
    ctx.restore();
    // ---- ring seat of the measured finger: a small gold band
    const se = L.seat;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(se.a.x, se.a.y); ctx.lineTo(se.b.x, se.b.y);
    haloStroke(ctx, null, '#D9B862', 2.6 * s);
    // ---- reference slot
    const sl = L.slot;
    const rc = COL[st.ref] || COL.none;
    const dash = st.ref === 'ok' ? null : [7 * s, 5 * s];
    ctx.beginPath();
    if (sl.kind === 'card') {
      const x = sl.cx - sl.w / 2, y = sl.cy - sl.h / 2;
      ctx.roundRect ? ctx.roundRect(x, y, sl.w, sl.h, sl.rx) : ctx.rect(x, y, sl.w, sl.h);
    } else ctx.arc(sl.cx, sl.cy, sl.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rc},${st.ref === 'ok' ? 0.14 : 0.08})`;
    ctx.fill();
    haloStroke(ctx, null, `rgba(${rc},.95)`, 1.6 * s, dash);
    if (sl.kind === 'card') {
      const lines = wrap(ctx, 'Kartı buraya koyun', sl.w * 0.84, s, 12);
      label(ctx, lines, sl.cx, sl.cy, s, { plain: true, size: 12, color: `rgb(${rc})` });
    } else if (2 * sl.r > 34 * s) label(ctx, ref.short, sl.cx, sl.cy, s, { plain: true, size: 11, color: `rgb(${rc})` });
    else label(ctx, ref.short, sl.cx, sl.cy + sl.r + 12 * s, s, { plain: true, size: 11, color: `rgb(${rc})` });
    ctx.restore();
  }
  function tplStates(fit) {
    const f = fit || {};
    return { hand: f.hand?.state || 'none', ref: f.ref?.state === 'near' ? 'off' : f.ref?.state || 'none' };
  }
  /** offscreen template layer, rebuilt only when its look changes */
  function templateLayer(L, st, s) {
    const key = `${tplKey}|${st.hand}|${st.ref}|${host.state.mirrored ? 1 : 0}|${s.toFixed(2)}`;
    if (!tplCanvas) tplCanvas = document.createElement('canvas');
    if (key !== tplCacheKey || tplCanvas.width !== guide.width || tplCanvas.height !== guide.height) {
      tplCacheKey = key;
      tplCanvas.width = guide.width; tplCanvas.height = guide.height;
      const c = tplCanvas.getContext('2d');
      c.clearRect(0, 0, tplCanvas.width, tplCanvas.height);
      drawTemplate(c, L, st, s);
    }
    return tplCanvas;
  }
  function arrow(ctx, from, to, s, color = '#D9B862') {
    const dx = to.x - from.x, dy = to.y - from.y, l = Math.hypot(dx, dy);
    if (l < 24 * s) return;
    const ux = dx / l, uy = dy / l;
    const a = { x: from.x + ux * l * 0.12, y: from.y + uy * l * 0.12 }, b = { x: to.x - ux * l * 0.12, y: to.y - uy * l * 0.12 };
    const hs = Math.min(14 * s, l * 0.3);
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.moveTo(b.x - ux * hs - uy * hs * 0.65, b.y - uy * hs + ux * hs * 0.65); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x - ux * hs + uy * hs * 0.65, b.y - uy * hs - ux * hs * 0.65);
    haloStroke(ctx, null, color, 2.6 * s);
    ctx.restore();
  }
  const palmCentre = (lm) => [0, 5, 9, 13, 17].reduce((a, i) => ({ x: a.x + lm[i].x / 5, y: a.y + lm[i].y / 5 }), { x: 0, y: 0 });
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
  function drawSkeleton(ctx, lm, s) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of BONES) { ctx.moveTo(lm[a].x, lm[a].y); ctx.lineTo(lm[b].x, lm[b].y); }
    haloStroke(ctx, null, 'rgba(242,234,219,.8)', 1.4 * s);
    ctx.fillStyle = '#EAD49C';
    for (const p of lm) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.2 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  function drawAnalysis(ctx, an, ds, s0, fit) {
    if (!an) return;
    ctx.save();
    // ds: analysis made on a frame downscaled by ds (reference-only pass) -> draw in full-frame pixels
    if (ds !== 1) ctx.setTransform(1 / ds, 0, 0, 1 / ds, 0, 0);
    const s = s0 * ds;
    const r = an.ref;
    if (r && (r.ellipse || r.corners)) {
      const good = !!r.ok;
      const inSlot = fit?.ref?.state === 'ok';
      ctx.beginPath();
      if (r.ellipse) ctx.ellipse(r.ellipse.cx, r.ellipse.cy, r.ellipse.a, r.ellipse.b, r.ellipse.angle, 0, Math.PI * 2);
      else r.corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      haloStroke(ctx, null, !good ? 'rgba(229,154,131,.9)' : inSlot ? '#a9c98f' : '#F2EADB', 2 * s, good ? null : [6 * s, 5 * s]);
      if (good && !showTemplate) {
        const ref = r.ref;
        const txt = ref.kind === 'card' ? `${ref.short} · ${fmt(ref.widthMm, 1)} mm` : `${ref.short} · Ø ${fmt(ref.diameterMm, 2)} mm`;
        const top = r.ellipse ? { x: r.ellipse.cx, y: r.ellipse.cy - Math.max(r.ellipse.a, r.ellipse.b) - 16 * s } : { x: r.center.x, y: Math.min(...r.corners.map((p) => p.y)) - 16 * s };
        label(ctx, txt, top.x, Math.max(14 * s, top.y), s);
      }
    }
    if (lastOverlay?.skeleton && an.landmarks) drawSkeleton(ctx, an.landmarks, s);
    const f = an.overlay?.finger;
    if (f) {
      ctx.lineCap = 'round';
      const dx = f.b.x - f.a.x, dy = f.b.y - f.a.y, l = Math.hypot(dx, dy) || 1, tx = -dy / l * 6 * s, ty = dx / l * 6 * s;
      ctx.beginPath();
      ctx.moveTo(f.a.x, f.a.y); ctx.lineTo(f.b.x, f.b.y);
      ctx.moveTo(f.a.x - tx, f.a.y - ty); ctx.lineTo(f.a.x + tx, f.a.y + ty);
      ctx.moveTo(f.b.x - tx, f.b.y - ty); ctx.lineTo(f.b.x + tx, f.b.y + ty);
      haloStroke(ctx, null, an.ok ? '#9fe0a0' : '#F2EADB', 2.2 * s);
      if (an.ok && an.sample) label(ctx, `${fmt(an.sample.widthMm, 1)} mm`, (f.a.x + f.b.x) / 2 + tx * 4, (f.a.y + f.b.y) / 2 + ty * 4, s);
    }
    const kn = an.overlay?.knuckle;
    if (kn) {
      ctx.lineWidth = 1.4 * s;
      ctx.strokeStyle = 'rgba(239,220,178,.55)';
      ctx.setLineDash([3 * s, 3 * s]);
      ctx.beginPath(); ctx.moveTo(kn.a.x, kn.a.y); ctx.lineTo(kn.b.x, kn.b.y); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  /** Compose the guide canvas: template layer + last analysis + direction arrows. */
  function paintGuide() {
    sizeGuide();
    const ctx = guide.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, guide.width, guide.height);
    const o = lastOverlay;
    if (!showTemplate && !o) { guide.hidden = true; return; }
    guide.hidden = false;
    const s = cssScale();
    const fit = o?.fit || null;
    const L = showTemplate ? layoutNow() : null;
    const fx = L && fit?.follow && o?.an?.landmarks ? fit.follow : null;
    if (fx) {
      // template follows the hand: drawn through the hand's similarity transform (no cache: it moves every frame)
      ctx.save();
      ctx.transform(fx.a, fx.b, fx.c, fx.d, fx.e, fx.f);
      drawTemplate(ctx, L, tplStates(fit), s / Math.max(0.2, fx.scale));
      ctx.restore();
    } else if (L) ctx.drawImage(templateLayer(L, tplStates(fit), s), 0, 0);
    if (o) drawAnalysis(ctx, o.an, o.ds || 1, s, fit);
    // scan: arrow from the measured finger towards where the phone should move next
    const fg = o?.an?.overlay?.finger;
    if (o?.scanDir && fg) {
      const c = { x: (fg.a.x + fg.b.x) / 2, y: (fg.a.y + fg.b.y) / 2 };
      const len = Math.min(guide.width, guide.height) * 0.22;
      const D = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[o.scanDir];
      // the stage may be mirrored by CSS: "left" on screen is +x in source pixels then
      const mx = host.state.mirrored ? -1 : 1;
      if (D) arrow(ctx, c, { x: c.x + D[0] * mx * len, y: c.y + D[1] * len }, s, '#EAD49C');
      else if (o.scanDir === 'center') arrow(ctx, { x: guide.width / 2, y: guide.height / 2 }, c, s, '#EAD49C');
    }
    if (L && fit && !fx && o?.an?.landmarks) {
      // hand far from its place: arrow from the palm centre to the template's palm centre
      const h = fit.hand;
      if ((h.state === 'off' || h.state === 'near') && h.offN > Sizing.FIT_TOL.hand.off * 0.8) arrow(ctx, palmCentre(o.an.landmarks), palmCentre(L.lm), s);
      const rf = fit.ref;
      if (rf.found && rf.state !== 'ok' && rf.offN > Sizing.FIT_TOL.ref.off * 0.8 && o.an.ref?.center) arrow(ctx, o.an.ref.center, { x: L.slot.cx, y: L.slot.cy }, s, '#EAD49C');
    }
  }
  /** keep the old entry point: draw an analysis (null = template only) */
  function drawGuide(an, ds = 1, fit = null, opts = {}) {
    lastOverlay = an ? { an, ds, fit, skeleton: !!opts.skeleton, scanDir: opts.scanDir || null } : (fit ? { an: null, ds, fit } : null);
    paintGuide();
  }

  /* ---------------------------------------------------------------- injected UI (style, chips, gallery, diagnostics) */
  if (!document.getElementById('sz-i-style')) {
    const st = document.createElement('style');
    st.id = 'sz-i-style';
    st.textContent = STYLE;
    document.head.append(st);
  }
  // chips: Referans ✓/✗ · El ✓/✗ · Açı ✓/✗ (the existing "El düz" / "Sabit" chips are relabelled)
  const CHIP_LABEL = { ref: 'Referans', flat: 'El', steady: 'Açı' };
  for (const key of Object.keys(CHIP_LABEL)) {
    const c = hud.querySelector(`[data-chk="${key}"]`);
    if (!c) continue;
    const spans = c.querySelectorAll('span:not(.sz-dot):not(.sz-found)');
    if (spans[0]) spans[0].textContent = CHIP_LABEL[key];
    c.querySelector('.sz-found')?.remove();
    const m = document.createElement('span');
    m.className = 'sz-i-mark';
    m.setAttribute('aria-hidden', 'true');
    c.append(m);
  }
  // photo: "Fotoğraf çek" (camera, capture attribute) + "Galeriden seç" (no capture: iOS then offers the library)
  const camInput = modal.querySelector('input[data-file="sizing"]');
  const camLabel = camInput?.closest('label');
  let galInput = null;
  if (camLabel) {
    const txt = camLabel.querySelector('span');
    if (txt) txt.textContent = 'Fotoğraf çek';
    camLabel.querySelector('use')?.setAttribute('href', '#i-camera');
    const gal = camLabel.cloneNode(true);
    galInput = gal.querySelector('input');
    galInput.removeAttribute('capture');
    galInput.dataset.file = 'sizing';
    galInput.dataset.src = 'gallery';
    const gtxt = gal.querySelector('span');
    if (gtxt) gtxt.textContent = 'Galeriden seç';
    const row = document.createElement('div');
    row.className = 'sz-i-row';
    camLabel.replaceWith(row);
    row.append(camLabel, gal);
  }
  // diagnostics: ?debug or 5 quick taps on the HUD message / dialog title; selectable text, no clipboard API
  let diagOn = new URLSearchParams(location.search).has('debug');
  const hudDiag = document.createElement('pre');
  hudDiag.className = 'sz-i-diag';
  hudDiag.hidden = true;
  hud.append(hudDiag);
  const modalDiag = document.createElement('pre');
  modalDiag.className = 'sz-i-diag';
  modalDiag.hidden = true;
  (modal.querySelector('.sz-card') || modal).append(modalDiag);
  let lastDiag = '';
  function tapCounter(el) {
    let n = 0, t0 = 0;
    el?.addEventListener('click', () => {
      const now = performance.now();
      if (now - t0 > 2500) { n = 0; t0 = now; }
      if (++n >= DIAG_TAPS) { n = 0; diagOn = !diagOn; renderDiag(); }
    });
  }
  tapCounter(hud.querySelector('.sz-msg'));
  tapCounter($('#sz-title'));

  /* ---------------------------------------------------------------- HUD (live) */
  const hudMsg = hud.querySelector('#sz-msg'), hudBar = hud.querySelector('#sz-bar');
  function setChip(key, on, title) {
    const c = hud.querySelector(`[data-chk="${key}"]`);
    if (!c) return;
    c.dataset.on = String(!!on);
    const m = c.querySelector('.sz-i-mark');
    if (m) m.textContent = on ? '✓' : '✗';
    if (title) c.title = title;
  }
  const isCard = () => Sizing.REFERENCES[refId].kind === 'card';
  const refName = () => (isCard() ? 'kart' : `${Sizing.REFERENCES[refId].label} parası`);
  const refHint = () => (isCard() ? 'Kart aranıyor: kartın tamamı görünsün, elinizden ayrı dursun' : 'Para aranıyor: paranın tamamı görünsün, elinizden ayrı dursun');
  const placeHint = () => (isCard() ? 'Elinizi ve kartı görüntüye alın' : `Elinizi ve ${Sizing.REFERENCES[refId].label} parasını görüntüye alın`);
  const refFoundHint = () => (isCard() ? 'Kart bulundu. Şimdi elinizi kartın yanına koyun' : 'Para bulundu. Şimdi elinizi paranın yanına koyun');
  const refPlaceHint = () => (isCard() ? 'Kartı elinizin yanına, tamamı görünecek şekilde koyun' : `${Sizing.REFERENCES[refId].short} parasını elinizin yanına koyun`);
  /**
   * ONE short instruction from the template fit, in priority order: hand into the template, distance, phone
   * level, reference into its slot. null = nothing to say about the placement.
   */
  function templateHint(st) {
    const f = st.fit;
    if (!f || !st.hand) return null;
    const T = Sizing.FIT_TOL, h = f.hand;
    if (h.follow && h.state !== 'ok') return h.scale < Sizing.FOLLOW_SCALE.ok[0] ? 'Telefonu biraz yaklaştırın' : 'Telefonu biraz uzaklaştırın';
    if (!h.follow && h.state !== 'none' && h.state !== 'ok') {
      if (h.offN > T.hand.nearOff) return 'Elinizi şablonun içine yerleştirin';
      if (h.scale < T.hand.scale[0]) return 'Biraz yaklaşın';
      if (h.scale > T.hand.scale[1]) return 'Biraz uzaklaşın';
      if (h.offN > T.hand.off) return 'Elinizi şablonun içine yerleştirin';
      if (Math.abs(h.rotDeg) > T.hand.rot) return 'Elinizi şablonla aynı yöne çevirin';
    }
    if (f.tilt.state === 'off' || f.tilt.state === 'near') return `Telefonu düz tutun${f.tilt.deg != null ? ` (${Math.round(f.tilt.deg)}° eğik)` : ''}`;
    if (f.ref.state === 'none' || f.ref.state === 'off' || f.ref.state === 'near') return refPlaceHint();
    return null;
  }
  function refTip(now) {
    if (!active || active.refSeenAt || now - active.started < REF_TIP_AFTER_MS) return null;
    if (active.altSeen) return isCard() ? 'Görüntüde para var gibi; seçili referans kart. Gerekirse ✕ ile çıkıp referansı değiştirin' : `Görüntüde kart var gibi; seçili referans ${refName()}. Gerekirse ✕ ile çıkıp referansı değiştirin`;
    return `Referans bulunamadı. Seçili referans: ${refName()}; tamamı görünsün, elinizden ayrı dursun`;
  }
  /** distance hint from the reference's pixel size: a small card / coin -> closer, very large -> farther */
  function distanceHint(st) {
    const ppm = st.pxPerMm;
    if (!ppm) return null;
    const minDim = Math.min(host.state.srcW || 0, host.state.srcH || 0) || 720;
    if (ppm < 2.2 * (minDim / 720)) return 'Biraz yaklaşın';
    if (ppm > 9 * (minDim / 720)) return 'Biraz uzaklaşın; elinizin ve referansın tamamı görünsün';
    return null;
  }
  function blockerText(st) {
    const b = st.blocker;
    if (!b) return null;
    if (b === 'no-ref') {
      const why = REF_REASON_TEXT[st.refReason];
      return why ? `${isCard() ? 'Kart' : 'Para'} bulunamadı (${why})` : refHint();
    }
    if (b === 'not-level') return `Telefonu daha dik tutun${st.tiltDeg != null ? ` (şu an ${Math.round(st.tiltDeg)}° eğik)` : ''}`;
    return HUD_TEXT[b] || null;
  }
  function hudUpdate(st, n = 0, target = 8) {
    const handOk = !!(st.hand && st.flat !== false && st.edges);
    setChip('ref', st.ref, st.ref ? 'Referans bulundu' : 'Referans bulunamadı');
    setChip('flat', handOk, !st.hand ? 'El görünmüyor' : st.flat === false ? 'El düz değil' : !st.edges ? 'Parmak kenarı net değil' : 'El uygun');
    setChip('steady', !!(st.ref && st.level && st.steady !== false), st.level === false ? 'Telefon eğik' : 'Açı uygun');
    let msg;
    const HARD = { 'hand-on-card': 1, 'ref-size': 1, 'ref-shape': 1 };
    const th = templateHint(st);
    const sc = st.scan;
    if (sc && !st.modelLoading) {
      msg = scanMessage(st, sc, HARD);
      // a hint stays at least ~1.2 s on screen: single frames that miss the card must not make it flicker
      const tNow = performance.now();
      if (hudMsg.dataset.msg && msg !== hudMsg.dataset.msg && !st.note && tNow - (hudMsg._t || 0) < 1200) msg = hudMsg.dataset.msg;
      else if (msg !== hudMsg.dataset.msg) hudMsg._t = tNow;
      const pct = Math.round(Math.min(1, sc.progress || 0) * 100);
      const count = sc.phase === 'scan' ? `%${pct}` : '1/2';
      if (hudMsg.dataset.msg !== msg || hudMsg.dataset.count !== count) {
        hudMsg.dataset.msg = msg; hudMsg.dataset.count = count;
        hudMsg.textContent = msg;
        const c = document.createElement('span'); c.className = 'sz-i-count'; c.textContent = count; hudMsg.append(c);
      }
      hudBar.style.width = `${sc.phase === 'scan' ? pct : 0}%`;
      renderDiag();
      return;
    }
    if (st.modelLoading) msg = st.ref ? 'Referans bulundu. El modeli yükleniyor…' : 'El modeli yükleniyor…';
    else if (st.note) msg = st.note;
    else if (!st.hand) msg = st.ref ? refFoundHint() : (st.tip || placeHint());
    // a wrong / covered reference first (the customer must change something), then the template, then the gates
    else if (st.blocker && HARD[st.blocker]) msg = blockerText(st);
    // a hand far outside the template first (the card slot moves with the template: placing the hand often
    // brings the card into view too), then the no-reference tip
    else if (th && st.fit?.hand?.state === 'off') msg = th;
    else if (st.blocker === 'no-ref' && st.tip) msg = st.tip;
    else if (th) msg = th;
    else if (st.blocker) msg = blockerText(st) || 'Bekleniyor…';
    else msg = 'Sabit tutun…';
    // without a template (no frame size yet) the old reference-size distance hint still helps
    const dh = !st.fit && st.ref && !st.modelLoading ? distanceHint(st) : null;
    if (dh && (st.blocker === 'no-edges' || st.blocker === 'finger-cut' || st.blocker === 'no-hand' || !st.hand || st.blocker == null)) msg = `${msg} · ${dh}`;
    const count = active?.kind === 'live' ? `${n}/${target}` : '';
    if (hudMsg.dataset.msg !== msg || hudMsg.dataset.count !== count) {
      hudMsg.dataset.msg = msg; hudMsg.dataset.count = count;
      hudMsg.textContent = msg;
      if (count) { const c = document.createElement('span'); c.className = 'sz-i-count'; c.textContent = count; hudMsg.append(c); }
    }
    hudBar.style.width = `${Math.round(Math.min(1, n / Math.max(1, target)) * 100)}%`;
    renderDiag();
  }

  /** scan HUD text: step 1 places the card, step 2 guides the phone over the hand */
  function scanMessage(st, sc, HARD) {
    if (st.note) return st.note;
    if (st.blocker && HARD[st.blocker]) return blockerText(st);
    const mirror = host.state.mirrored;
    const dirText = (d) => SCAN_DIR_TEXT[mirror && (d === 'left' || d === 'right') ? (d === 'left' ? 'right' : 'left') : d];
    if (sc.phase === 'card') {
      if (!st.hand && !st.ref) return '1. adım: Kartı parmak uçlarınızın 3 cm ötesine koyun, eliniz ve kart görünsün';
      if (!st.ref) return st.tip || '1. adım: Kart görünmüyor. Kartın dört köşesi de görünsün';
      if (!st.hand) return '1. adım: Kart bulundu ✓ Elinizi kartın altına, düz koyun';
      if (st.blocker) return blockerText(st) || '1. adım: Bekleniyor…';
      return '1. adım: Sabit tutun…';
    }
    // step 2: scanning
    if (!st.hand) return 'Eliniz görünmüyor: elinizi ve kartı görüntüde tutun';
    if (st.blocker === 'no-ref') return 'Kart görüntüden çıktı: kart da görünsün, biraz uzaklaşın';
    if (st.blocker === 'not-level') return 'Telefonu biraz daha düz tutun';
    if (st.blocker === 'oblique') return dirText('center');
    if (st.blocker === 'finger-cut') return 'Parmak kenarda kaldı: elinizi görüntünün ortasına alın';
    if (st.blocker === 'moving') return 'Biraz daha yavaş gezdirin…';
    const dh = distanceHint(st);
    if (dh) return dh;
    if (sc.cover?.ok) return 'Harika, son kareler… yavaşça devam edin';
    if (sc.cover?.next) return dirText(sc.cover.next);
    return 'Telefonu elinizin üzerinde yavaşça gezdirin';
  }

  /* ---------------------------------------------------------------- diagnostics */
  const f1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
  function diagText() {
    const a = active || lastRun;
    if (!a) return 'Ölçüm tanılama: henüz ölçüm yok';
    const now = performance.now();
    const el = a.started ? ((a.ended || now) - a.started) / 1000 : 0;
    const st = a.lastStatus || {};
    const hist = Object.entries(a.reasons || {}).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k}:${v}`).join(' ') || '–';
    const sz = a.sizer;
    const samples = sz ? sz.samples : [];
    const ws = samples.slice(-10).map((x) => x.widthMm.toFixed(1)).join(' ');
    const v = host.els.video;
    const lines = [
      `ölçüm tanılama · ${a.kind} · ${refId} · parmak ${host.state.finger}`,
      `süre ${f1(el)} s · analiz edilen kare ${a.frames || 0} · ${f1(a.frames && el ? a.frames / el : null)} kare/s · analiz ${f1(a.lastMs, 0)} ms · ref ${f1(a.refMs, 0)} ms`,
      `video ${v?.videoWidth || 0}×${v?.videoHeight || 0} · kaynak ${host.state.srcW}×${host.state.srcH} · mod ${host.state.mode}`,
      `model ${host.tracker() ? 'hazır' : 'yükleniyor'}`,
      `durum el:${st.hand ? 1 : 0} ref:${st.ref ? 1 : 0} düz:${st.flat ? 1 : 0} açı:${st.level ? 1 : 0} kenar:${st.edges ? 1 : 0} sabit:${st.steady === false ? 0 : 1}`,
      `engel ${st.blocker || '–'} · ref nedeni ${st.refReason || '–'}`,
      `eğim ${f1(st.tiltDeg)}° · ${f1(st.pxPerMm, 2)} px/mm · ${f1(st.pxPerMm ? 1 / st.pxPerMm : null, 4)} mm/px · avuç ${f1(st.palmMm)} mm · elNz ${f1(st.flatNz, 2)} · genişlik kaynağı ${st.widthSource || '–'}`,
      `kareler ${samples.length}${sz && a.kind === 'live' ? `/${sz.target}` : ''} · son genişlikler (mm) ${ws || '–'}`,
      `neden dağılımı ${hist}`,
    ];
    // placement template: hand scale ratio / offsets / rotation, reference fit, tilt
    const ft = a.lastFit;
    if (ft) {
      const h = ft.hand, r2 = ft.ref;
      lines.push(`şablon ${handSide === 'right' ? 'sağ' : 'sol'} el · ${tplLayout ? `${tplLayout.orient} ${f1(tplLayout.pxPerMm, 2)} px/mm` : '–'}`);
      lines.push(`  el ${h.state}${h.scale ? ` · ölçek ${f1(h.scale, 2)} · kayma ${f1(h.offN, 2)} (x ${f1(h.dx, 2)}, y ${f1(h.dy, 2)}) · dönme ${f1(h.rotDeg, 0)}° · şekil ${f1(h.shapeErr, 2)}${h.wrongSide ? ' · diğer el?' : ''}` : ''}`);
      lines.push(`  ref ${r2.state}${r2.scale ? ` · boyut ${f1(r2.scale, 2)} · kayma ${f1(r2.offN, 2)} · açı ${f1(r2.rotDeg, 0)}°` : ''} · eğim ${ft.tilt.state} ${f1(ft.tilt.deg)}°`);
    }
    if (samples.length > 1) {
      const wv = samples.map((x) => x.widthMm);
      const md = Sizing.median(wv), sp = 1.4826 * Sizing.mad(wv, md);
      lines.push(`genişlik örnekleri ${samples.length}: medyan ${f1(md, 2)} mm · yayılım (1.48·MAD) ${f1(sp, 2)} mm · min–max ${f1(Math.min(...wv), 2)}–${f1(Math.max(...wv), 2)}${sz.stableInfo ? ` · ${sz.stableInfo}` : ''}`);
    }
    const r = a.result || result;
    if (r) lines.push(`sonuç ${r.sizeTR} (${f1(r.sizeExact, 2)}) aralık ${r.range.join('–')} · güven ${r.confidence} ${f1(r.confidenceScore, 2)} · n ${r.n}/${r.rawN ?? r.n}${r.partial ? ' · kısmi' : ''} · genişlik ${f1(r.widthMm, 2)} mm · eğim ${f1(r.tiltDeg)}°`);
    const ex = r && savedExact(r.finger);
    if (ex) lines.push(`kesin ölçü ${f1(ex.sizeExact, 2)} (${ex.method}) · kamera farkı ${f1(r.sizeExact - ex.sizeExact, 2)}`);
    if (a.error) lines.push(`hata ${a.error}`);
    return lines.join('\n');
  }
  function renderDiag() {
    if (!diagOn) { hudDiag.hidden = true; modalDiag.hidden = true; return; }
    const t = diagText();
    lastDiag = t;
    if (!hud.hidden) { hudDiag.hidden = false; if (hudDiag.textContent !== t) hudDiag.textContent = t; } else hudDiag.hidden = true;
    modalDiag.hidden = false;
    if (modalDiag.textContent !== t) modalDiag.textContent = t;
  }

  /* ---------------------------------------------------------------- live */
  let lastRun = null;     // the last finished / failed run (diagnostics)
  function makeSizer(withLayout = true, scan = false) {
    const tm = host.trackerModule();
    return Sizing.createSizer({ refId, finger: host.state.finger, measureWidth: tm?.measureWidth, createWorkCanvas: tm?.createWorkCanvas, layout: withLayout ? layoutNow() : null, rule: scan ? { mode: 'scan' } : undefined });
  }
  function grab(src, w, h) {
    if (!workCanvas) {
      workCanvas = document.createElement('canvas');
      workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (workCanvas.width !== w || workCanvas.height !== h) { workCanvas.width = w; workCanvas.height = h; }
    workCtx.drawImage(src, 0, 0, w, h);
    return workCtx.getImageData(0, 0, w, h);
  }
  const bump = (a, k) => { a.reasons[k] = (a.reasons[k] || 0) + 1; };

  function startLive() {
    if (active) stop();
    closeModal();
    result = null;
    // the clock starts with the first camera frame (not while the permission prompt is up)
    active = { kind: 'live', scan: true, phase: 'card', okStreak: 0, cover: null, progress: 0, sizer: makeSizer(true, true), started: 0, busy: false, last: 0, reasons: {}, frames: 0, refLast: 0, refSeenAt: 0, altLast: 0, altSeen: false, lastMs: 0, wrongSide: 0, noteUntil: 0, note: null };
    const me = active;
    host.setActive(true);
    hud.hidden = false;
    // the placement template is on screen from the first moment (drawn again once the camera frame size is known)
    showTemplate = true;
    lastOverlay = null;
    tplKey = '';
    if (host.state.mode === 'live' && host.state.srcW) { me.sizer.setLayout?.(layoutNow()); paintGuide(); }
    hudUpdate({ hand: false }, 0, me.sizer.target);
    host.revealStage?.();
    // rear camera when there is one (hand on the table, phone above); user activation: call now
    const st = host.state;
    if (st.mode !== 'live' || st.facing !== 'environment') {
      Promise.resolve(host.openCamera('environment')).then((ok) => { if (!ok && active === me) fail('camera'); }, () => { if (active === me) fail('camera'); });
    }
  }

  function onLiveFrame(pose) {
    const a = active;
    if (!a || a.kind !== 'live' || a.busy) return;
    const st = host.state;
    const now = performance.now();
    if (st.mode !== 'live' || !st.srcW || video.readyState < 2) return;
    if (!a.started) {
      a.started = now;
      // first camera frame: the frame size is known now -> template + sizer layout
      a.sizer.setLayout?.(layoutNow());
      paintGuide();
    } else if (tplKey !== `${st.srcW}x${st.srcH}|${handSide}|${refId}|${st.finger}`) { layoutNow(); paintGuide(); }
    const el = now - a.started;
    const softMs = a.scan ? SCAN_SOFT_MS : SOFT_DEADLINE_MS, softMin = a.scan ? SCAN_SOFT_MIN : SOFT_MIN_SAMPLES;
    if (el > softMs && a.sizer.samples.length >= softMin) { const r = a.sizer.finishEarly(softMin); if (r) { finish(r); return; } }
    if (el > (a.scan ? SCAN_TIMEOUT_MS : LIVE_TIMEOUT_MS)) {
      const r = a.sizer.finishEarly(Sizing.LIVE_TIMING?.timeoutMin ?? 2);
      if (r) finish(r); else fail(topReason(a.reasons) || 'timeout', true);
      return;
    }
    const gap = Math.max(FRAME_GAP_MS, 1.2 * (a.lastMs || 0));
    if (now - a.last < gap) return;
    const modelLoading = !host.tracker();
    if (!pose) { refOnly(now, modelLoading); return; }
    a.last = now;
    a.busy = true;
    try {
      const img = grab(video, st.srcW, st.srcH);
      const t0 = performance.now();
      const r = a.sizer.feed({ imageData: img, source: video, pose, t: now });
      a.lastMs = performance.now() - t0;
      a.frames++;
      const s2 = { ...r.status, palmMm: r.analysis.ref?.palmMm ?? null, fit: r.fit || null };
      bump(a, s2.blocker || 'ok');
      a.lastStatus = s2;
      a.lastFit = r.fit || null;
      if (r.fit) bump(a, `fit:${r.fit.hand.state}/${r.fit.ref.state}`);
      if (s2.ref) a.refSeenAt = now;
      r.analysis.landmarks = pose.landmarks;
      if (r.analysis.ok) { a.lastOk = { an: r.analysis, fit: r.fit }; }
      // the other hand in the template: after a few consistent frames switch the template to that hand
      if (r.fit?.hand?.wrongSide) a.wrongSide++; else a.wrongSide = 0;
      if (a.wrongSide >= 5) {
        a.wrongSide = 0;
        setSide(handSide === 'right' ? 'left' : 'right');
        a.note = `Şablon ${handSide === 'right' ? 'sağ' : 'sol'} elinize göre çevrildi`;
        a.noteUntil = now + 2500;
      }
      if (a.scan) {
        // step 1: card + hand found together on a few frames -> step 2: scanning
        if (a.phase === 'card') {
          a.okStreak = s2.ref && s2.hand && s2.edges ? a.okStreak + 1 : 0;
          if (a.okStreak >= 2) { a.phase = 'scan'; a.note = 'Kart bulundu ✓ Şimdi telefonu elinizin üzerinde yavaşça gezdirin'; a.noteUntil = now + 2200; }
        }
        a.cover = r.cover || a.cover;
        a.progress = Math.max(a.progress * 0.98, r.progress || 0);
      }
      drawGuide(r.analysis, 1, r.fit, a.scan && a.phase === 'scan' && r.cover?.next ? { scanDir: r.cover.next } : {});
      hudUpdate({ ...s2, tip: s2.ref ? null : refTip(now), note: now < a.noteUntil ? a.note : null, scan: a.scan ? { phase: a.phase, cover: a.cover, progress: a.progress } : null }, r.n, r.target);
      if (r.done && r.result) finish(r.result);
    } catch (e) {
      console.warn('sizing', e);
      a.error = String(e?.message || e);
      bump(a, 'error');
    } finally {
      a.busy = false;
    }
  }
  const topReason = (m) => Object.entries(m).filter(([k]) => k !== 'ok' && k !== 'moving' && !k.startsWith('fit:')).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  /** reference result found on a frame downscaled by 1/f -> the same result in full-frame pixels (for the fit) */
  function scaleRef(r, f) {
    const P = (p) => ({ x: p.x * f, y: p.y * f });
    return { ...r, center: r.center && P(r.center), corners: r.corners && r.corners.map(P), ellipse: r.ellipse && { ...r.ellipse, cx: r.ellipse.cx * f, cy: r.ellipse.cy * f, a: r.ellipse.a * f, b: r.ellipse.b * f }, mmPerPx: r.mmPerPx && r.mmPerPx / f };
  }

  /** No hand in view: look for the reference alone (no landmarks), throttled and on a downscaled frame. */
  function refOnly(now, modelLoading) {
    const a = active;
    const st = host.state;
    const n = a.sizer.samples.length, target = a.sizer.target;
    if (now - a.refLast < REF_ONLY_GAP_MS) {
      // keep the "found" state for a moment between detections
      if (!a.refSeenAt || now - a.refSeenAt > REF_SEEN_TTL_MS) hudUpdate({ hand: false, ref: false, modelLoading, tip: refTip(now) }, n, target);
      return;
    }
    a.refLast = now;
    a.busy = true;
    try {
      const k = Math.min(1, REF_ONLY_MAX_DIM / Math.max(st.srcW, st.srcH));
      const w = Math.max(16, Math.round(st.srcW * k)), h = Math.max(16, Math.round(st.srcH * k));
      const img = grab(video, w, h);
      const t0 = performance.now();
      const r = Sizing.detectReference(img, { ref: Sizing.REFERENCES[refId] });
      // after a few seconds without the chosen reference, check whether the other kind is what lies there
      if (!r.ok && !a.altSeen && now - a.started > REF_TIP_AFTER_MS - 1500 && now - a.altLast > 1500 && !isCard()) {
        a.altLast = now;
        const alt = Sizing.detectReference(img, { ref: Sizing.REFERENCES.card });
        if (alt.ok) a.altSeen = true;
      }
      a.refMs = performance.now() - t0;
      bump(a, modelLoading ? 'model-loading' : 'no-hand');
      if (r.ok) a.refSeenAt = now;
      const seen = !!a.refSeenAt && now - a.refSeenAt <= REF_SEEN_TTL_MS;
      a.lastStatus = { hand: false, ref: seen, blocker: 'no-hand', refReason: r.ok ? null : r.reason, tiltDeg: r.ok ? r.tiltDeg : null, pxPerMm: r.ok ? (1 / r.mmPerPx) / k : null };
      const fit = r.ok && tplLayout ? Sizing.templateFit(tplLayout, null, scaleRef(r, 1 / k)) : null;
      a.lastFit = fit;
      if (r.ok) drawGuide({ ref: r, overlay: {} }, k, fit);
      else if (!seen) drawGuide(null);
      if (r.ok) a.refTilt = r.tiltDeg;
      const level = seen && a.refTilt != null && a.refTilt <= Sizing.MAX_TILT_DEG;
      hudUpdate({ hand: false, ref: seen, level, steady: true, modelLoading, pxPerMm: a.lastStatus.pxPerMm, tip: seen ? null : refTip(now), fit }, n, target);
    } catch (e) {
      console.warn('sizing ref', e);
      a.error = String(e?.message || e);
    } finally {
      a.busy = false;
    }
  }

  /* ---------------------------------------------------------------- photo */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  async function waitForTracker(me) {
    const t0 = performance.now();
    while (!host.tracker()) {
      if (active !== me) return null;
      if (host.state.trackerError || performance.now() - t0 > MODEL_WAIT_MS) return null;
      host.setBusy?.('El modeli yükleniyor…');
      await sleep(250);
    }
    return host.tracker();
  }
  async function startPhoto(file) {
    if (active?.kind === 'photo') return; // one at a time (a second pick while busy is ignored)
    if (active) stop();
    closeModal();
    result = null;
    const me = { kind: 'photo', reasons: {}, started: performance.now(), frames: 0 };
    active = me;
    host.setActive(true);
    let ok = false;
    try { ok = await host.loadPhoto(file); } catch (e) { me.error = String(e?.message || e); ok = false; }
    if (active !== me) return;
    if (!ok) { host.setBusy?.(null); fail('photo-load'); return; }
    const st = host.state;
    try {
      let pose = st.pose;
      const photo = host.els.photo;
      if (!pose) {
        // the hand model may still be loading (photo taken right after opening the page): wait for it
        const tr = await waitForTracker(me);
        if (active !== me) return;
        if (!tr) { host.setBusy?.(null); fail(host.state.trackerError ? 'model' : 'no-hand'); return; }
        host.setBusy?.('El aranıyor…');
        await paint();
        if (active !== me) return;
        pose = st.pose;
        if (!pose) {
          let r = tr.detect(photo, { timestampMs: performance.now(), mode: 'image', finger: st.finger });
          if (r && typeof r.then === 'function') r = await r;
          pose = r || null;
        }
        if (active !== me) return;
      }
      if (!pose) { host.setBusy?.(null); bump(me, 'no-hand'); me.lastStatus = { hand: false }; fail('no-hand'); return; }
      host.setBusy?.('Ölçülüyor…');
      await paint();
      if (active !== me) return;
      const img = photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, photo.width, photo.height);
      let others = null;
      const tr = host.tracker();
      if (tr && typeof tr.detectAll === 'function') {
        try {
          const all = tr.detectAll(photo, { mode: 'image', finger: st.finger }) || [];
          const L0 = pose.landmarks[0];
          others = all.map((p) => p.landmarks).filter((l) => Math.hypot(l[0].x - L0.x, l[0].y - L0.y) > 5);
        } catch { others = null; }
      }
      const sizer = makeSizer(false); // a photo is not taken through the template: no fit weighting
      me.sizer = sizer;
      const t0 = performance.now();
      const r = sizer.photo({ imageData: img, source: photo, pose, otherHands: others });
      me.lastMs = performance.now() - t0;
      me.frames = 1;
      me.lastStatus = { ...r.status, palmMm: r.analysis.ref?.palmMm ?? null };
      bump(me, r.status.blocker || 'ok');
      // show what was measured: hand skeleton, reference outline, finger width line
      r.analysis.landmarks = pose.landmarks;
      me.lastOk = { an: r.analysis, fit: null };
      showTemplate = false;
      drawGuide(r.analysis, 1, null, { skeleton: true });
      host.setBusy?.(null);
      if (r.done && r.result) finish(r.result);
      else fail(r.analysis.reason || 'no-ref', true, r.status);
    } catch (e) {
      console.warn('sizing photo', e);
      me.error = String(e?.message || e);
      host.setBusy?.(null);
      if (active === me) fail('error');
    }
  }

  /* ---------------------------------------------------------------- outcome */
  function stop() {
    const was = active;
    active = null;
    if (was) { was.ended = performance.now(); lastRun = was; }
    showTemplate = false;
    hud.hidden = true;
    host.setActive(false);
    return was;
  }
  function fail(reason, keepGuide = false, status = null) {
    const was = stop();
    if (!keepGuide && was?.kind === 'live') clearGuide(); else paintGuide();
    const R = REASONS[reason] || REASONS.error;
    const st = status || was?.lastStatus || {};
    let text = R.text;
    if (reason === 'no-ref' && REF_REASON_TEXT[st.refReason]) text = `${R.text} (${REF_REASON_TEXT[st.refReason]})`;
    if (reason === 'not-level' && st.tiltDeg != null) text = `${R.text} Ölçülen eğim: ${Math.round(st.tiltDeg)}°.`;
    if (was?.kind === 'live' && reason !== 'camera') {
      const total = Object.values(was.reasons).reduce((x, y) => x + y, 0);
      if (total) text = `${text} ${Math.round(LIVE_TIMEOUT_MS / 1000)} saniyede ölçüme uygun kare gelmedi; en sık engel bu.`;
    }
    $('#sz-err-title').textContent = R.title;
    $('#sz-err-text').textContent = text;
    const ul = $('#sz-err-tips');
    ul.innerHTML = '';
    const tips = R.tips.length ? R.tips : REASONS['no-ref'].tips;
    for (const t of tips) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
    show('error');
    renderDiag();
  }
  /** small picture of what was measured (frame + detected outlines), shown on the result card */
  function snapshot(was) {
    let img = $('.sz-i-shot');
    if (!img) {
      img = document.createElement('canvas');
      img.className = 'sz-i-shot';
      img.setAttribute('role', 'img');
      img.setAttribute('aria-label', 'Ölçülen görüntü: bulunan referans ve parmak genişliği');
      $('.sz-result')?.after(img);
    }
    img.hidden = true;
    const src = was?.kind === 'photo' ? host.els.photo : video;
    const W = host.state.srcW, H = host.state.srcH;
    if (!src || !W || !H || guide.hidden) return;
    try {
      const k = Math.min(1, 340 / Math.max(W, H));
      img.width = Math.round(W * k); img.height = Math.round(H * k);
      const c = img.getContext('2d');
      c.save();
      if (host.state.mirrored) { c.translate(img.width, 0); c.scale(-1, 1); }
      c.drawImage(src, 0, 0, img.width, img.height);
      c.drawImage(guide, 0, 0, img.width, img.height);
      c.restore();
      img.hidden = false;
    } catch { img.hidden = true; }
  }
  function finish(res) {
    const was = stop();
    if (was) was.result = res;
    // keep the measured outlines (last frame that gave a sample) on the stage, without the template
    if (was?.lastOk) { lastOverlay = { ...was.lastOk, ds: 1, skeleton: was.kind === 'photo' }; }
    paintGuide();
    snapshot(was);
    const prev = prevResult && prevResult.finger === res.finger ? prevResult : null;
    prevResult = { ...res, refId };
    showResult(res, prev);
  }
  function showResult(res, prev = null, combined = false) {
    result = { ...res, refId, at: Date.now() };
    $('#sz-size').textContent = String(res.sizeTR);
    const [lo, hi] = res.range;
    $('#sz-range').textContent = lo === hi ? `Olası aralık: ${lo}` : `Olası aralık: ${lo}–${hi} numara`;
    const conf = $('#sz-conf');
    conf.dataset.level = res.confidence;
    $('#sz-conf-text').textContent = CONF_TEXT[res.confidence] || CONF_TEXT.medium;
    const ref = Sizing.REFERENCES[refId];
    const rows = [
      ['İç çap', `≈ ${fmt(res.diameterMm, 1)} mm`],
      ['İç çevre', `≈ ${fmt(res.circumferenceMm, 0)} mm`],
      ['Avrupa (EU) / ABD (US)', `${res.eu} / ${fmt(res.us, res.us % 1 ? 1 : 0)}`],
      ['Parmak genişliği', `${fmt(res.widthMm, 1)} mm · ${FINGER_LABEL[res.finger] || ''}`],
      ['Referans', ref.kind === 'card' ? 'Banka / kimlik kartı' : ref.label],
      ['Ölçüm', `${res.scan ? `Tarama, ${res.n} kare` : res.n > 1 ? `${res.n} kare` : 'Tek fotoğraf'} · ${fmt(res.pxPerMm, 1)} px/mm`],
    ];
    if (res.clamped) rows.push(['Not', 'Sonuç ölçü tablosunun sınırında']);
    const dl = $('#sz-details');
    dl.innerHTML = '';
    for (const [k, v] of rows) {
      const d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = v; d.append(dt, dd); dl.append(d);
    }
    let note = $('.sz-i-partial');
    if (!note) {
      note = document.createElement('p');
      note.className = 'sz-i-partial';
      $('#sz-conf')?.after(note);
    }
    const notes = [];
    if (res.partial) notes.push('Az sayıda kareyle ölçüldü; aralık bu yüzden geniş tutuldu.');
    if (res.unusual) notes.push('Sonuç olağan dışı; ölçümü tekrarlamanızı öneririz.');
    if (combined) notes.push('İki ölçümün ortalaması gösteriliyor.');
    note.textContent = notes.join(' ');
    note.hidden = !notes.length;
    // "Tekrar ölç": compare with the previous measurement of this visit; offer the average when they disagree
    let cmp = $('.sz-i-cmp');
    if (!cmp) {
      cmp = document.createElement('div');
      cmp.className = 'sz-i-cmp';
      cmp.setAttribute('role', 'status');
      $('#sz-details')?.before(cmp);
      cmp.addEventListener('click', (e) => {
        if (!e.target.closest('[data-action="sizing-combine"]') || !cmp._pair) return;
        const [a, b] = cmp._pair;
        const c = Sizing.combineResults([a, b]);
        if (c) { prevResult = { ...c, refId }; showResult(c, null, true); }
      });
    }
    cmp.hidden = true;
    cmp._pair = null;
    if (prev && !combined) {
      const d = Math.abs(res.sizeExact - prev.sizeExact);
      const c = Sizing.combineResults([prev, res]);
      cmp.innerHTML = '';
      const p = document.createElement('p');
      p.style.margin = '0';
      if (d > 1 && c) {
        p.textContent = `Önceki ölçüm ${prev.sizeTR}, bu ölçüm ${res.sizeTR} numara: iki ölçüm 1 numaradan fazla farklı. Telefonu sabit tutup bir kez daha ölçebilir ya da iki ölçümün ortalamasını kullanabilirsiniz.`;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn lg';
        b.dataset.action = 'sizing-combine';
        b.textContent = `İki ölçümün ortalaması: ${c.sizeTR}`;
        cmp.append(p, b);
        cmp._pair = [prev, res];
      } else {
        p.textContent = `Önceki ölçümünüz (${prev.sizeTR}) ile uyumlu.`;
        cmp.append(p);
      }
      cmp.hidden = false;
    }
    if (!res.scan && Number.isFinite(res.tiltDeg) && res.tiltDeg > 8) {
      const t = document.createElement('p');
      t.style.margin = cmp.hidden ? '0' : '8px 0 0';
      t.textContent = `Telefon zemine göre ${Math.round(res.tiltDeg)}° eğik tutulmuş. Bu eğim sonucu 1–2 numara kaydırabilir: telefonu masaya paralel tutup bir kez daha ölçerseniz sonuç daha güvenilir olur.`;
      if (cmp.hidden) cmp.innerHTML = '';
      cmp.append(t);
      cmp.hidden = false;
    }
    const ex = savedExact(res.finger);
    const exNote = $('#sz-exact');
    exNote.hidden = !ex;
    if (ex) exNote.textContent = `Bu parmak için ${ex.method === 'ring' ? 'yüzükle' : 'kâğıt şeritle'} ölçtüğünüz numara: ${ex.sizeTR}. Onu kullanmanızı öneririz.`;
    show('result');
    renderDiag();
  }

  /* ---------------------------------------------------------------- events */
  modal.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'sizing-next') show('guide');
    else if (a === 'sizing-exact') { closeModal(); clearGuide(); host.openExact(); }
    else if (a === 'sizing-back') show('ref');
    else if (a === 'sizing-live') startLive();
    else if (a === 'sizing-close') { closeModal(); clearGuideSoon(); }
    else if (a === 'sizing-retry') show('guide');
    else if (a === 'sizing-apply') {
      if (result) host.applySize(result.sizeTR, result);
      closeModal();
      clearGuide();
    }
  });
  for (const inp of [camInput, galInput]) {
    if (!inp) continue;
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      inp.value = ''; // the same file can be picked again (second attempt without reload)
      if (f) startPhoto(f);
    });
  }
  hud.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="sizing-cancel"]')) { stop(); clearGuide(); }
  });
  function clearGuideSoon() { if (!active) clearGuide(); }
  renderDiag();

  return {
    open() { show('ref'); renderDiag(); },
    onLiveFrame,
    /** photo flow without the dialog (tests / programmatic): file -> result */
    runPhoto: (file, id) => { if (id && Sizing.REFERENCES[id]) pickRef(id, false); return startPhoto(file); },
    cancel() { if (active) { stop(); clearGuide(); } },
    clearGuide,
    get active() { return !!active; },
    get result() { return result; },
    get refId() { return refId; },
    /** test hook: last reference-only detection time (ms) */
    get refMs() { return active?.refMs ?? null; },
    /** diagnostics text (same as the hidden panel) */
    diagnostics: () => diagText(),
    set debug(v) { diagOn = !!v; renderDiag(); },
  };
}
