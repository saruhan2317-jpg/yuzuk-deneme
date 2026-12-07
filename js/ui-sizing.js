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
const LIVE_TIMEOUT_MS = 45000;
const FRAME_GAP_MS = 90;
// reference-only detection while no hand is in view: throttled, on a downscaled frame, so the customer
// gets "Referans bulundu" before the hand step without slowing the try-on loop on phones
const REF_ONLY_GAP_MS = 400;
const REF_ONLY_MAX_DIM = 480;
const REF_SEEN_TTL_MS = 1500;     // a found reference stays "found" this long without a new hit
const REF_TIP_AFTER_MS = 6000;    // then suggest checking the selected reference type

const FINGER_LABEL = { thumb: 'başparmak', index: 'işaret parmağı', middle: 'orta parmak', ring: 'yüzük parmağı', pinky: 'serçe parmağı' };
const CONF_TEXT = { high: 'Ölçüm güveni: yüksek', medium: 'Ölçüm güveni: orta', low: 'Ölçüm güveni: düşük' };

const REASONS = {
  'no-hand': {
    title: 'Eliniz bulunamadı',
    text: 'Fotoğrafta ya da görüntüde el seçilemedi.',
    tips: ['Elinizin tamamı ve parmaklarınız görünsün.', 'Aydınlık bir yerde, elinizin üstü kameraya dönük olsun.'],
  },
  'no-ref': {
    title: 'Referans bulunamadı',
    text: 'Seçtiğiniz para ya da kart görüntüde bulunamadı.',
    tips: ['Referansı elinizden 2–3 cm uzağa, tamamı görünecek şekilde koyun.', 'Düz, desensiz ve referanstan farklı renkte bir zemin kullanın.', 'Güçlü gölgeden ve parlamadan kaçının; görüntü net olsun.'],
  },
  'ref-size': {
    title: 'Referans boyutu uyuşmuyor',
    text: 'Bulunan nesnenin boyutu elinizin boyutuyla uyuşmuyor.',
    tips: ['Seçtiğiniz para ile kullandığınız para aynı mı? Gerekirse referansı değiştirin.', 'Düğme, kapak gibi başka yuvarlak nesneleri görüntüden çıkarın.', 'Kartın tamamı görünsün.'],
  },
  'hand-on-card': {
    title: 'Kart elinizin altında',
    text: 'Kart elinizin altında ya da elinizle örtüşüyor.',
    tips: ['Kartı elinizin yanına koyun; kenarları görünsün.'],
  },
  'ref-tilt': {
    title: 'Telefon eğik',
    text: 'Referans çok eğik görünüyor.',
    tips: ['Telefonu zemine paralel, tam üstten tutun.'],
  },
  'no-edges': {
    title: 'Parmak ölçülemedi',
    text: 'Parmağınızın kenarları net seçilemedi.',
    tips: ['Parmaklarınızı birbirinden biraz ayırın.', 'Zemin, cildinizden farklı renkte olsun.', 'Seçili parmak görüntünün içinde ve net olsun.'],
  },
  'not-level': {
    title: 'Telefon eğik',
    text: 'Görüntü çok eğik açıdan alınmış; ölçek güvenilir değil.',
    tips: ['Telefonu tam üstten, zemine paralel tutun.', 'Elinizi zemine düz koyun.'],
  },
  timeout: {
    title: 'Ölçüm tamamlanamadı',
    text: 'Yeterli sayıda güvenilir kare toplanamadı.',
    tips: [],
  },
};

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

  /* ---------------------------------------------------------------- HUD (live) */
  const hudMsg = hud.querySelector('#sz-msg'), hudBar = hud.querySelector('#sz-bar');
  function setChip(key, on) { const c = hud.querySelector(`[data-chk="${key}"]`); if (c) c.dataset.on = String(!!on); }
  function hudUpdate(st, progress, n, target) {
    setChip('ref', st.ref); setChip('flat', st.ref && st.flat); setChip('steady', st.ref && st.flat && st.edges && st.steady);
    let msg;
    if (!st.hand) msg = st.ref ? refFoundHint() : (st.tip || placeHint());
    else if (!st.ref) msg = st.reason === 'ref-size' ? 'Bulunan nesnenin boyutu uyuşmuyor: doğru referans mı?' : (st.tip || refHint());
    else if (!st.flat) msg = 'Telefonu tam üstten tutun, elinizi düz koyun';
    else if (!st.edges) msg = 'Parmaklarınızı biraz açın; parmak kenarı seçilemiyor';
    else if (!st.steady) msg = 'Sabit tutun…';
    else msg = `Ölçülüyor… ${n} / ${target}`;
    if (hudMsg.textContent !== msg) hudMsg.textContent = msg;
    hudBar.style.width = `${Math.round(progress * 100)}%`;
  }
  const isCard = () => Sizing.REFERENCES[refId].kind === 'card';
  const refName = () => (isCard() ? 'kart' : `${Sizing.REFERENCES[refId].label} parası`);
  const refHint = () => (isCard() ? 'Kart aranıyor: kartı elinizin yanına koyun' : 'Para aranıyor: parayı elinizin yanına koyun');
  const placeHint = () => (isCard() ? 'Kartı düz zemine koyun; sonra elinizi yanına düz koyun' : `${Sizing.REFERENCES[refId].label} parasını düz zemine koyun; sonra elinizi yanına düz koyun`);
  const refFoundHint = () => (isCard() ? 'Kart bulundu. Şimdi elinizi kartın yanına düz koyun' : 'Para bulundu. Şimdi elinizi paranın yanına düz koyun');
  function refTip(now) {
    if (!active || active.refSeenAt || now - active.started < REF_TIP_AFTER_MS) return null;
    if (active.altSeen) return isCard() ? 'Görüntüde para var gibi; seçili referans kart. Gerekirse ✕ ile çıkıp referansı değiştirin' : `Görüntüde kart var gibi; seçili referans ${refName()}. Gerekirse ✕ ile çıkıp referansı değiştirin`;
    return `Referans bulunamadı. Seçili referans: ${refName()}; tamamı görünsün, elinizden ayrı dursun`;
  }

  /* ---------------------------------------------------------------- live */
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

  function startLive() {
    closeModal();
    result = null;
    active = { kind: 'live', sizer: makeSizer(), started: performance.now(), busy: false, last: 0, reasons: {}, refLast: 0, refSeenAt: 0, altLast: 0, altSeen: false };
    host.setActive(true);
    hud.hidden = false;
    hudUpdate({ hand: false }, 0, 0, active.sizer.target);
    host.revealStage?.();
    // rear camera when there is one (hand on the table, phone above); user activation: call now
    const st = host.state;
    if (st.mode !== 'live' || st.facing !== 'environment') {
      host.openCamera('environment').then((ok) => { if (!ok) stop(); });
    }
  }

  function onLiveFrame(pose) {
    if (!active || active.kind !== 'live' || active.busy) return;
    const st = host.state;
    const now = performance.now();
    if (st.mode !== 'live') return;
    if (now - active.started > LIVE_TIMEOUT_MS) { fail(topReason(active.reasons) || 'timeout', true); return; }
    if (now - active.last < FRAME_GAP_MS || !st.srcW || video.readyState < 2) return;
    if (!pose) { refOnly(now); return; }
    active.last = now;
    active.busy = true;
    try {
      const img = grab(video, st.srcW, st.srcH);
      const r = active.sizer.feed({ imageData: img, source: video, pose, t: now });
      const reason = r.analysis.reason || (!r.status.flat ? 'not-level' : null);
      if (reason) active.reasons[reason] = (active.reasons[reason] || 0) + 1;
      if (r.status.ref) active.refSeenAt = now;
      drawGuide(r.analysis);
      hudUpdate({ ...r.status, tip: r.status.ref ? null : refTip(now) }, r.progress, active.sizer.samples.length, active.sizer.target);
      if (r.done && r.result) finish(r.result);
    } catch (e) {
      console.warn('sizing', e);
    } finally {
      if (active) active.busy = false;
    }
  }
  const topReason = (m) => Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  /** No hand in view: look for the reference alone (no landmarks), throttled and on a downscaled frame. */
  function refOnly(now) {
    const st = host.state;
    if (now - active.refLast < REF_ONLY_GAP_MS) {
      // keep the "found" state for a moment between detections
      if (!active.refSeenAt || now - active.refSeenAt > REF_SEEN_TTL_MS) hudUpdate({ hand: false, ref: false, tip: refTip(now) }, active.sizer.samples.length / active.sizer.target, 0, active.sizer.target);
      return;
    }
    active.refLast = now;
    active.busy = true;
    try {
      const k = Math.min(1, REF_ONLY_MAX_DIM / Math.max(st.srcW, st.srcH));
      const w = Math.max(16, Math.round(st.srcW * k)), h = Math.max(16, Math.round(st.srcH * k));
      const img = grab(video, w, h);
      const t0 = performance.now();
      const r = Sizing.detectReference(img, { ref: Sizing.REFERENCES[refId] });
      // after a few seconds without the chosen reference, check whether the other kind is what lies there
      if (!r.ok && !active.altSeen && now - active.started > REF_TIP_AFTER_MS - 1500 && now - active.altLast > 1500 && !isCard()) {
        active.altLast = now;
        const alt = Sizing.detectReference(img, { ref: Sizing.REFERENCES.card });
        if (alt.ok) active.altSeen = true;
      }
      active.refMs = performance.now() - t0;
      if (r.ok) active.refSeenAt = now;
      const seen = !!active.refSeenAt && now - active.refSeenAt <= REF_SEEN_TTL_MS;
      if (r.ok) drawGuide({ ref: r, overlay: {} }, k);
      else if (!seen) drawGuide(null);
      hudUpdate({ hand: false, ref: seen, tip: seen ? null : refTip(now) }, active.sizer.samples.length / active.sizer.target, 0, active.sizer.target);
    } catch (e) {
      console.warn('sizing ref', e);
    } finally {
      if (active) active.busy = false;
    }
  }

  /* ---------------------------------------------------------------- photo */
  async function startPhoto(file) {
    closeModal();
    result = null;
    active = { kind: 'photo', reasons: {} };
    host.setActive(true);
    const ok = await host.loadPhoto(file);
    if (!active || active.kind !== 'photo') return;
    if (!ok) { stop(); return; }
    const st = host.state;
    if (!st.pose) { fail('no-hand'); return; }
    host.setBusy?.('Ölçülüyor…');
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      const photo = host.els.photo;
      const img = photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, photo.width, photo.height);
      let others = null;
      const tr = host.tracker();
      if (tr && typeof tr.detectAll === 'function') {
        try {
          const all = tr.detectAll(photo, { mode: 'image', finger: st.finger }) || [];
          const L0 = st.pose.landmarks[0];
          others = all.map((p) => p.landmarks).filter((l) => Math.hypot(l[0].x - L0.x, l[0].y - L0.y) > 5);
        } catch { others = null; }
      }
      const sizer = makeSizer();
      const r = sizer.photo({ imageData: img, source: photo, pose: st.pose, otherHands: others });
      drawGuide(r.analysis);
      host.setBusy?.(null);
      if (r.done && r.result) {
        if (r.result.tiltDeg > 22) fail('not-level');
        else finish(r.result);
      } else fail(r.analysis.reason || 'no-ref');
    } catch (e) {
      console.warn('sizing photo', e);
      host.setBusy?.(null);
      fail('no-ref');
    }
  }

  /* ---------------------------------------------------------------- outcome */
  function stop() {
    const was = active;
    active = null;
    hud.hidden = true;
    host.setActive(false);
    return was;
  }
  function fail(reason, keepGuide = false) {
    const was = stop();
    if (!keepGuide && was?.kind === 'live') clearGuide();
    const R = REASONS[reason] || REASONS['no-ref'];
    $('#sz-err-title').textContent = R.title;
    $('#sz-err-text').textContent = R.text;
    const ul = $('#sz-err-tips');
    ul.innerHTML = '';
    const tips = R.tips.length ? R.tips : REASONS['no-ref'].tips;
    for (const t of tips) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
    show('error');
  }
  function finish(res) {
    stop();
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
    $('#sz-details').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    show('result');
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
  const fileInput = modal.querySelector('input[data-file="sizing"]');
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) startPhoto(f);
  });
  hud.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="sizing-cancel"]')) { stop(); clearGuide(); }
  });
  function clearGuideSoon() { if (!active) clearGuide(); }

  return {
    open() { show('ref'); },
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
  };
}
