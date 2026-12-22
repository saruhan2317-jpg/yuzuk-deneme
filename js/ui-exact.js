// js/ui-exact.js — "Ölçümü bul" dialog: choose a method, check the screen scale with a bank card, then read a
// paper strip or an existing ring laid on the screen. Maths in js/exact.js; the camera estimate stays in ui-sizing.js.
//
// createExactFlow(host) -> { open() }
// host: { finger() -> id, openCamera(), applySize(size, result) }
import * as X from './exact.js?v=202612220522';
import { sizeEquivalents } from './sizing.js?v=202612220522';
import { fmt } from './sizes.js?v=202612220522';

const LS_SCALE = 'yuzuk-deneme-ekran';
const LS_EXACT = 'yuzuk-deneme-kesin';
const FINGER = { thumb: 'başparmak', index: 'işaret parmağı', middle: 'orta parmak', ring: 'yüzük parmağı', pinky: 'serçe parmağı' };

function read(key) { try { return JSON.parse(localStorage.getItem(key) || 'null') || {}; } catch { return {}; } }
function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }
/** last exact result of a finger on this device, or null (shown next to camera estimates) */
export const savedExact = (finger) => read(LS_EXACT)[finger] || null;

const icon = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const fine = (name, label) => `<div class="ex-fine">
  <button type="button" class="icon-btn" data-ex="${name}-dec" aria-label="${label}: azalt">${icon('i-minus')}</button>
  <input type="range" data-ex-range="${name}" aria-label="${label}">
  <button type="button" class="icon-btn" data-ex="${name}-inc" aria-label="${label}: artır">${icon('i-plus')}</button></div>`;

const HTML = `<div class="modal-card ex-card">
  <div class="modal-head"><h2 class="modal-title" id="ex-title"></h2>
    <button type="button" class="icon-btn" data-ex="close" aria-label="Kapat">${icon('i-close')}</button></div>

  <section class="ex-step" data-step="choose">
    <p class="sz-lede">Ölçülecek parmak: <strong class="ex-finger"></strong>. Nasıl ölçelim?</p>
    <button type="button" class="ex-opt" data-ex="strip">${icon('i-ruler')}<span><b>Kâğıt şeritle</b><small>En doğrusu. Şeridi parmağınıza sarın, uzunluğunu ekrandaki cetvelde okuyun. Yaklaşık ±1 numara.</small></span></button>
    <button type="button" class="ex-opt" data-ex="ring">${icon('i-ring')}<span><b>Parmağınıza olan bir yüzükle</b><small>Yüzüğü ekrana koyun, iç çapını eşleştirin. Yaklaşık ±1 numara.</small></span></button>
    <button type="button" class="ex-opt" data-ex="camera">${icon('i-camera')}<span><b>Kamerayla tahmin</b><small>Hızlı, ama kamera parmağın kalınlığını göremez. 2 numara ve üzeri sapabilir.</small></span></button>
    <p class="note">İlk iki yöntemde ekranı bir kez ayarlamak için banka ya da kimlik kartı gerekir.</p>
  </section>

  <section class="ex-step" data-step="calib" hidden>
    <p class="sz-lede">Kartı <strong>dik</strong> tutup ekrana koyun, kısa kenarını üst çizgiye yaslayın. Yandaki altın çizgiler kartın iki kenarına tam değene kadar ayarlayın.</p>
    ${fine('scale', 'Kart genişliği')}
    <button type="button" class="btn lm" data-ex="calib-ok">${icon('i-check')}<span>Kart tam oturdu</span></button>
    <div class="ex-stage ex-cardstage"><div class="ex-cardbox"><span>Kart</span></div></div>
  </section>

  <section class="ex-step" data-step="strip" hidden>
    <div class="ex-lab">
      <div class="ex-lane" data-ex-lane><div class="ex-zero"><span>0</span></div><div class="ex-ticks" aria-hidden="true"></div><div class="ex-mark"><i></i></div></div>
      <div class="ex-side">
        <ol class="sz-steps">
          <li>İnce bir kâğıt şeridi parmağın dibine, yüzüğün duracağı yere sarın. Sıkmasın, boşluk da kalmasın.</li>
          <li>Ucun üst üste geldiği yeri kalemle çizin.</li>
          <li>O halkayı bozmadan boğumdan geçirin. Geçmiyorsa biraz gevşetip yeniden çizin.</li>
          <li>Şeridi açıp ucunu <b>0</b> çizgisine koyun, altın çizgiyi işaretinize sürükleyin.</li>
        </ol>
        <p class="ex-read" aria-live="polite"></p>
        <div class="ex-pair"><button type="button" class="icon-btn" data-ex="strip-dec" aria-label="Çizgiyi yukarı al">${icon('i-minus')}</button><button type="button" class="icon-btn" data-ex="strip-inc" aria-label="Çizgiyi aşağı al">${icon('i-plus')}</button></div>
        <button type="button" class="btn lm" data-ex="done"><span>Sonucu gör</span></button>
        <button type="button" class="link-btn" data-ex="recalib">Ekranı yeniden ayarla</button>
      </div>
    </div>
  </section>

  <section class="ex-step" data-step="ring" hidden>
    <p class="sz-lede">Yüzüğü dairenin üstüne düz koyun, tam yukarıdan bakın. Daireyi, yüzüğün içindeki <strong>koyu boşluk tam kaybolana</strong> kadar büyütün ve orada durun.</p>
    <div class="ex-stage ex-ringstage"><div class="ex-disc"></div></div>
    ${fine('ring', 'İç çap')}
    <p class="ex-read" aria-live="polite"></p>
    <button type="button" class="btn lm" data-ex="done"><span>Sonucu gör</span></button>
    <button type="button" class="link-btn" data-ex="recalib">Ekranı yeniden ayarla</button>
  </section>

  <section class="ex-step" data-step="result" hidden>
    <div class="sz-result"><p class="sz-kicker">Yüzük ölçünüz</p>
      <p class="sz-big"><span class="ex-size"></span><small>numara</small></p><p class="sz-range ex-range"></p></div>
    <dl class="sz-details ex-details"></dl>
    <p class="sz-warn ex-note"></p>
    <div class="modal-actions">
      <button type="button" class="btn lm" data-ex="apply">${icon('i-check')}<span>Bu ölçüyü kullan</span></button>
      <button type="button" class="btn lg" data-ex="again"><span>Tekrar ölç</span></button>
    </div>
  </section>
</div>`;

const TITLES = { choose: 'Ölçümü bul', calib: 'Ekranı kartla ayarla', strip: 'Kâğıt şeritle ölç', ring: 'Yüzükle ölç', result: 'Ölçüm sonucu' };

export function createExactFlow(host) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal ex-modal';
  dlg.id = 'exact-modal';
  dlg.setAttribute('aria-labelledby', 'ex-title');
  dlg.innerHTML = HTML;
  document.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  const step = (name) => $(`.ex-step[data-step="${name}"]`);
  const lane = $('[data-ex-lane]');
  const ranges = { scale: $('[data-ex-range="scale"]'), ring: $('[data-ex-range="ring"]') };

  let method = 'strip', result = null, lastFocus = null;
  let scale = 0;                                   // CSS px per mm
  const value = { strip: X.STRIP_MM.start, ring: X.RING_MM.start };

  /* ------------------------------------------------------------ screen scale */
  const touch = matchMedia('(pointer: coarse)').matches;
  const key = () => X.screenKey({ w: screen.width, h: screen.height, dpr: devicePixelRatio, innerWidth, touch, pinch: window.visualViewport?.scale });
  const savedScale = () => { const s = read(LS_SCALE); return s.key === key() && s.pxPerMm > 0 ? s.pxPerMm : 0; };
  const guess = () => X.guessPxPerMm({ iphone: /iPhone/.test(navigator.userAgent), dpr: devicePixelRatio });

  /* ------------------------------------------------------------ painting */
  function setRange(el, r, v) { el.min = r.min; el.max = r.max; el.step = r.step; el.value = v; }
  function paint() {
    dlg.style.setProperty('--mm', `${scale}px`);
    ranges.scale.value = scale;
    lane.style.setProperty('--at', value.strip);
    $('.ex-disc').style.setProperty('--d', value.ring);
    ranges.ring.value = value.ring;
    step('strip').querySelector('.ex-read').textContent = `${fmt(value.strip, 1)} mm`;
    step('ring').querySelector('.ex-read').textContent = `İç çap ${fmt(value.ring, 1)} mm`;
  }
  {
    const ticks = $('.ex-ticks');
    for (let mm = 5; mm <= X.STRIP_MM.max; mm++) {
      const t = document.createElement('i');
      t.style.setProperty('--at', mm);
      if (mm % 10 === 0) { t.className = 'ten'; t.textContent = String(mm); } else if (mm % 5 === 0) t.className = 'five';
      ticks.append(t);
    }
  }
  setRange(ranges.scale, X.PX_PER_MM, X.PX_PER_MM.fallback);
  setRange(ranges.ring, X.RING_MM, value.ring);

  /* ------------------------------------------------------------ steps */
  function show(name) {
    for (const s of dlg.querySelectorAll('.ex-step')) s.hidden = s.dataset.step !== name;
    $('#ex-title').textContent = TITLES[name];
    $('.ex-finger').textContent = FINGER[host.finger()] || '';
    paint();
    if (!dlg.open) { lastFocus = document.activeElement; dlg.showModal(); }
    $('.ex-card').scrollTop = 0;
  }
  function close() {
    dlg.close();
    lastFocus?.focus?.({ preventScroll: true });
  }
  function measure(m) {
    method = m;
    const s = savedScale();
    scale = s || guess();
    show(s ? m : 'calib');
  }
  function nudge(name, dir) {
    if (name === 'scale') scale = X.clampTo(scale + dir * 0.02, X.PX_PER_MM);
    else { const r = name === 'ring' ? X.RING_MM : X.STRIP_MM; value[name] = X.clampTo(value[name] + dir * r.step, r); }
    paint();
  }
  function finish() {
    // the page was zoomed or rotated since the card check: the ruler no longer has the checked scale
    if (!savedScale()) { show('calib'); return; }
    result = { ...X.exactResult(method, value[method], host.finger()), at: Date.now() };
    const all = read(LS_EXACT);
    all[result.finger] = { sizeTR: result.sizeTR, sizeExact: result.sizeExact, circumferenceMm: result.circumferenceMm, method, at: result.at };
    write(LS_EXACT, all);
    const eq = sizeEquivalents(result.circumferenceMm);
    $('.ex-size').textContent = String(result.sizeTR);
    $('.ex-range').textContent = `Olası aralık: ${result.range[0]}–${result.range[1]} numara`;
    $('.ex-details').replaceChildren(...[
      ['İç çevre', `${fmt(result.circumferenceMm, 1)} mm`], ['İç çap', `${fmt(result.diameterMm, 1)} mm`],
      ['Avrupa (EU) / ABD (US)', `${eq.eu} / ${fmt(eq.us, eq.us % 1 ? 1 : 0)}`],
      ['Ölçülen', method === 'strip' ? `Kâğıt şerit · ${FINGER[result.finger]}` : 'Mevcut yüzük'],
    ].map(([k, v]) => {
      const d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = v; d.append(dt, dd); return d;
    }));
    $('.ex-note').textContent = result.clamped
      ? 'Sonuç ölçü tablosunun dışında kaldı. Ekran ayarını ve ölçümü tekrarlayın.'
      : 'Bir kez daha ölçün: iki sonuç aynıysa numaranız budur. 6 mm ve daha geniş bantlarda genellikle bir büyük numara rahat eder.';
    show('result');
  }

  /* ------------------------------------------------------------ events */
  dlg.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ex]')?.dataset.ex;
    if (!a) return;
    const n = a.match(/^(scale|ring|strip)-(dec|inc)$/);
    if (n) nudge(n[1], n[2] === 'inc' ? 1 : -1);
    else if (a === 'close') close();
    else if (a === 'strip' || a === 'ring') measure(a);
    else if (a === 'camera') { close(); host.openCamera(); }
    else if (a === 'calib-ok') { write(LS_SCALE, { key: key(), pxPerMm: scale }); show(method); }
    else if (a === 'recalib') show('calib');
    else if (a === 'done') finish();
    else if (a === 'again') { value[method] = (method === 'ring' ? X.RING_MM : X.STRIP_MM).start; show(method); }
    else if (a === 'apply') { host.applySize(result.sizeTR, result); close(); }
  });
  ranges.scale.addEventListener('input', () => { scale = Number(ranges.scale.value); paint(); });
  ranges.ring.addEventListener('input', () => { value.ring = Number(ranges.ring.value); paint(); });

  // the reading line moves by the finger's travel, so it stays visible instead of hiding under the fingertip
  let drag = null;
  lane.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, from: value.strip }; lane.setPointerCapture(e.pointerId); });
  lane.addEventListener('pointermove', (e) => {
    if (!drag) return;
    value.strip = X.clampTo(drag.from + (e.clientY - drag.y) / scale, X.STRIP_MM);
    paint();
  });
  for (const t of ['pointerup', 'pointercancel']) lane.addEventListener(t, () => { drag = null; });

  return { open: () => show('choose') };
}
