// Agent G — guided "Ölçümü otomatik bul" flow: reference choice -> instructions -> live guidance on the
// stage (or one photo) -> result card. Measurement maths lives in js/sizing.js; this file is UI only.
//
// createSizingFlow(host) -> { open(), onLiveFrame(pose), cancel(), get active }
// host: {
//   state,                         app state (mode, finger, facing, srcW, srcH, mirrored, pose)
//   openCamera(facing) -> Promise<boolean>,  loadPhoto(file) -> Promise<boolean>,
//   trackerModule() -> { measureWidth, createWorkCanvas } | null,  tracker() -> tracker | null,
//   applySize(size, result),  setActive(bool)  (app hides its own hints while active),
//   els: { modal, hud, guide, video, photo, stage }
// }

import * as Sizing from './sizing.js';
import { fmt } from './sizes.js';

const LS_KEY = 'yuzuk-deneme-ref';
// Live: a result normally arrives after ~8 consistent frames (3–6 s). If the frames keep disagreeing, a
// lower-confidence result (wider range) is given after SOFT_DEADLINE_MS from what was collected; only when
// no usable frame at all came in by LIVE_TIMEOUT_MS does the flow stop, naming the dominant blocker.
const LIVE_TIMEOUT_MS = 45000;
const SOFT_DEADLINE_MS = 20000;
const SOFT_MIN_SAMPLES = 3;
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
const CONF_TEXT = { high: 'Ölçüm güveni: yüksek', medium: 'Ölçüm güveni: orta', low: 'Ölçüm güveni: düşük' };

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
    tips: ['Parmaklarınızı birbirinden biraz ayırın.', 'Zemin, cildinizden farklı renkte olsun.', 'Seçili parmak görüntünün içinde ve net olsun.'],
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
  'hand-on-card': 'Kart elinizin altında: kartı elinizin yanına koyun',
  'no-edges': 'Parmak kenarı net değil: parmaklarınızı biraz açın',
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
`;

export function createSizingFlow(host) {
  const { modal, hud, guide, video } = host.els;
  const $ = (s) => modal.querySelector(s);
  const steps = [...modal.querySelectorAll('.sz-step')];
  const refsBox = $('#sz-refs');
  let refId = 'card';
  try { const v = localStorage.getItem(LS_KEY); if (v && Sizing.REFERENCES[v]) refId = v; } catch { /* ignore */ }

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
    if (save) { try { localStorage.setItem(LS_KEY, id); } catch { /* ignore */ } }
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
  buildRefs();

  /* ---------------------------------------------------------------- dialog */
  function show(step) {
    for (const s of steps) s.hidden = s.dataset.step !== step;
    modal.dataset.step = step;
    $('#sz-title').textContent = step === 'result' ? 'Ölçüm sonucu' : step === 'error' ? 'Ölçüm' : 'Otomatik ölçü';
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
  function sizeGuide() {
    const { srcW, srcH } = host.state;
    if (srcW && (guide.width !== srcW || guide.height !== srcH)) { guide.width = srcW; guide.height = srcH; }
  }
  function clearGuide() {
    guide.getContext('2d').clearRect(0, 0, guide.width, guide.height);
    guide.hidden = true;
  }
  function label(ctx, text, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    if (host.state.mirrored) ctx.scale(-1, 1);
    ctx.font = `600 ${Math.round(11 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12 * s;
    ctx.fillStyle = 'rgba(18,14,11,.82)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-w / 2, -10 * s, w, 20 * s, 10 * s) : ctx.rect(-w / 2, -10 * s, w, 20 * s);
    ctx.fill();
    ctx.fillStyle = '#efdcb2';
    ctx.fillText(text, 0, 0.5 * s);
    ctx.restore();
  }
  function drawGuide(an, ds = 1) {
    sizeGuide();
    guide.hidden = false;
    const ctx = guide.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, guide.width, guide.height);
    if (!an) return;
    // ds: analysis made on a frame downscaled by ds (reference-only pass) -> draw in full-frame pixels
    if (ds !== 1) ctx.setTransform(1 / ds, 0, 0, 1 / ds, 0, 0);
    // source pixels per CSS pixel, so strokes and labels keep a readable on-screen size
    const cssW = guide.getBoundingClientRect().width || guide.width;
    const s = Math.max(0.5, guide.width / Math.max(1, cssW)) * ds;
    const r = an.ref;
    if (r && (r.ellipse || r.corners)) {
      const good = !!r.ok;
      ctx.lineWidth = 2.2 * s;
      ctx.strokeStyle = good ? '#efdcb2' : 'rgba(229,154,131,.9)';
      ctx.setLineDash(good ? [] : [6 * s, 5 * s]);
      ctx.shadowColor = 'rgba(0,0,0,.6)';
      ctx.shadowBlur = 4 * s;
      ctx.beginPath();
      if (r.ellipse) ctx.ellipse(r.ellipse.cx, r.ellipse.cy, r.ellipse.a, r.ellipse.b, r.ellipse.angle, 0, Math.PI * 2);
      else r.corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      if (good) {
        const ref = r.ref;
        const txt = ref.kind === 'card' ? `${ref.short} · ${fmt(ref.widthMm, 1)} mm` : `${ref.short} · Ø ${fmt(ref.diameterMm, 2)} mm`;
        const top = r.ellipse ? { x: r.ellipse.cx, y: r.ellipse.cy - Math.max(r.ellipse.a, r.ellipse.b) - 16 * s } : { x: r.center.x, y: Math.min(...r.corners.map((p) => p.y)) - 16 * s };
        label(ctx, txt, top.x, Math.max(14 * s, top.y), s);
      }
    }
    const f = an.overlay?.finger;
    if (f) {
      ctx.lineWidth = 2.4 * s;
      ctx.strokeStyle = an.ok ? '#9fe0a0' : '#efdcb2';
      ctx.shadowColor = 'rgba(0,0,0,.7)';
      ctx.shadowBlur = 3 * s;
      ctx.beginPath(); ctx.moveTo(f.a.x, f.a.y); ctx.lineTo(f.b.x, f.b.y); ctx.stroke();
      // end ticks
      const dx = f.b.x - f.a.x, dy = f.b.y - f.a.y, l = Math.hypot(dx, dy) || 1, tx = -dy / l * 6 * s, ty = dx / l * 6 * s;
      ctx.beginPath();
      ctx.moveTo(f.a.x - tx, f.a.y - ty); ctx.lineTo(f.a.x + tx, f.a.y + ty);
      ctx.moveTo(f.b.x - tx, f.b.y - ty); ctx.lineTo(f.b.x + tx, f.b.y + ty);
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (an.ok && an.sample) label(ctx, `${fmt(an.sample.widthMm, 1)} mm`, (f.a.x + f.b.x) / 2 + tx * 4, (f.a.y + f.b.y) / 2 + ty * 4, s);
    }
    const k = an.overlay?.knuckle;
    if (k) {
      ctx.lineWidth = 1.4 * s;
      ctx.strokeStyle = 'rgba(239,220,178,.55)';
      ctx.setLineDash([3 * s, 3 * s]);
      ctx.beginPath(); ctx.moveTo(k.a.x, k.a.y); ctx.lineTo(k.b.x, k.b.y); ctx.stroke();
      ctx.setLineDash([]);
    }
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
  const placeHint = () => (isCard() ? 'Kartı düz zemine koyun; sonra elinizi yanına düz koyun' : `${Sizing.REFERENCES[refId].label} parasını düz zemine koyun; sonra elinizi yanına düz koyun`);
  const refFoundHint = () => (isCard() ? 'Kart bulundu. Şimdi elinizi kartın yanına düz koyun' : 'Para bulundu. Şimdi elinizi paranın yanına düz koyun');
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
    if (st.modelLoading) msg = st.ref ? 'Referans bulundu. El modeli yükleniyor…' : 'El modeli yükleniyor…';
    else if (!st.hand) msg = st.ref ? refFoundHint() : (st.tip || placeHint());
    else if (st.blocker) msg = (st.blocker === 'no-ref' && st.tip) || blockerText(st) || 'Bekleniyor…';
    else msg = 'Ölçülüyor… sabit tutun';
    const dh = st.ref && !st.modelLoading ? distanceHint(st) : null;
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
    const r = a.result || result;
    if (r) lines.push(`sonuç ${r.sizeTR} (${f1(r.sizeExact, 2)}) aralık ${r.range.join('–')} · güven ${r.confidence} ${f1(r.confidenceScore, 2)} · n ${r.n}/${r.rawN ?? r.n}${r.partial ? ' · kısmi' : ''} · genişlik ${f1(r.widthMm, 2)} mm · eğim ${f1(r.tiltDeg)}°`);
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
  function makeSizer() {
    const tm = host.trackerModule();
    return Sizing.createSizer({ refId, finger: host.state.finger, measureWidth: tm?.measureWidth, createWorkCanvas: tm?.createWorkCanvas });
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
    active = { kind: 'live', sizer: makeSizer(), started: 0, busy: false, last: 0, reasons: {}, frames: 0, refLast: 0, refSeenAt: 0, altLast: 0, altSeen: false, lastMs: 0 };
    const me = active;
    host.setActive(true);
    hud.hidden = false;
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
    if (!a.started) a.started = now;
    const el = now - a.started;
    if (el > SOFT_DEADLINE_MS && a.sizer.samples.length >= SOFT_MIN_SAMPLES) { const r = a.sizer.finishEarly(SOFT_MIN_SAMPLES); if (r) { finish(r); return; } }
    if (el > LIVE_TIMEOUT_MS) {
      const r = a.sizer.finishEarly(2);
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
      const s2 = { ...r.status, palmMm: r.analysis.ref?.palmMm ?? null };
      bump(a, s2.blocker || 'ok');
      a.lastStatus = s2;
      if (s2.ref) a.refSeenAt = now;
      drawGuide(r.analysis);
      hudUpdate({ ...s2, tip: s2.ref ? null : refTip(now) }, r.n, r.target);
      if (r.done && r.result) finish(r.result);
    } catch (e) {
      console.warn('sizing', e);
      a.error = String(e?.message || e);
      bump(a, 'error');
    } finally {
      a.busy = false;
    }
  }
  const topReason = (m) => Object.entries(m).filter(([k]) => k !== 'ok' && k !== 'moving').sort((a, b) => b[1] - a[1])[0]?.[0] || null;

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
      if (r.ok) drawGuide({ ref: r, overlay: {} }, k);
      else if (!seen) drawGuide(null);
      if (r.ok) a.refTilt = r.tiltDeg;
      const level = seen && a.refTilt != null && a.refTilt <= Sizing.MAX_TILT_DEG;
      hudUpdate({ hand: false, ref: seen, level, steady: true, modelLoading, pxPerMm: a.lastStatus.pxPerMm, tip: seen ? null : refTip(now) }, n, target);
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
      const sizer = makeSizer();
      me.sizer = sizer;
      const t0 = performance.now();
      const r = sizer.photo({ imageData: img, source: photo, pose, otherHands: others });
      me.lastMs = performance.now() - t0;
      me.frames = 1;
      me.lastStatus = { ...r.status, palmMm: r.analysis.ref?.palmMm ?? null };
      bump(me, r.status.blocker || 'ok');
      drawGuide(r.analysis);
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
    hud.hidden = true;
    host.setActive(false);
    return was;
  }
  function fail(reason, keepGuide = false, status = null) {
    const was = stop();
    if (!keepGuide && was?.kind === 'live') clearGuide();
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
  function finish(res) {
    const was = stop();
    if (was) was.result = res;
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
      ['Ölçüm', `${res.n > 1 ? `${res.n} kare` : 'Tek fotoğraf'} · ${fmt(res.pxPerMm, 1)} px/mm`],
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
    note.textContent = notes.join(' ');
    note.hidden = !notes.length;
    show('result');
    renderDiag();
  }

  /* ---------------------------------------------------------------- events */
  modal.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'sizing-next') show('guide');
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
