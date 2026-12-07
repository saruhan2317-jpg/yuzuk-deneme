// Agent D — glass/metal interaction helpers (vanilla ports of the owner's skills).
//  * attachLensSeg(el): liquid-glass-tab-bar style lens that springs to the pressed button of a segmented
//    control. Watches aria-pressed, so callers only keep toggling aria-pressed as before.
//  * initButtons(): sivi-metal-buton ripple + hover sheen on .btn (CSS-only chrome rim: no extra WebGL context).
//  * setLoading(btn, on) / flashSuccess(btn): the metal button's busy and success states.

const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');

// damped spring: zeta .53, omega 11.1 -> ~14% overshoot, peak ~0.33 s, settled ~1.2 s (liquid-glass-tab-bar)
const ZT = 0.53, WN = 11.1, WD = WN * Math.sqrt(1 - ZT * ZT), KK = ZT / Math.sqrt(1 - ZT * ZT);
const spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-ZT * WN * t) * (Math.cos(WD * t) + KK * Math.sin(WD * t)));

export function attachLensSeg(seg) {
  if (!seg || seg._lens) return seg?._lens;
  const lens = document.createElement('span');
  lens.className = 'seg-lens';
  lens.setAttribute('aria-hidden', 'true');
  seg.prepend(lens);
  let cur = null, raf = 0;

  const target = () => {
    const b = seg.querySelector('.seg-btn[aria-pressed="true"]');
    if (!b || !b.offsetWidth) return null;
    return { x: b.offsetLeft, w: b.offsetWidth };
  };
  const paint = () => {
    lens.style.width = `${cur.w}px`;
    lens.style.transform = `translateX(${cur.x}px)`;
  };
  const move = (animate) => {
    const to = target();
    cancelAnimationFrame(raf);
    lens.classList.toggle('on', !!to);
    if (!to) { cur = null; return; }
    if (!cur || !animate || reducedMq.matches) { cur = to; paint(); return; }
    const from = { ...cur }, t0 = performance.now();
    const step = (now) => {
      const t = (now - t0) / 1000, p = t > 1.2 ? 1 : spring(t);
      cur = { x: from.x + (to.x - from.x) * p, w: from.w + (to.w - from.w) * p };
      paint();
      if (p !== 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  new MutationObserver(() => move(true)).observe(seg, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => move(false)).observe(seg);
  move(false);
  seg._lens = { relayout: () => move(false) };
  return seg._lens;
}

/* ------------------------------------------------------------ buttons */
function rippleHost(el) {
  let h = el.querySelector(':scope > .riph');
  if (!h) {
    h = document.createElement('span');
    h.className = 'riph';
    h.setAttribute('aria-hidden', 'true');
    el.prepend(h);
  }
  return h;
}

export function initButtons() {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.btn');
    if (!el || el.disabled || reducedMq.matches) return;
    const r = el.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2.2;
    const sp = document.createElement('span');
    sp.className = 'rip';
    sp.style.cssText = `left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px;width:${s}px;height:${s}px`;
    rippleHost(el).appendChild(sp);
    setTimeout(() => sp.remove(), 750);
  }, { passive: true });
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('.btn');
    if (el && !reducedMq.matches) rippleHost(el);
  }, { passive: true });
}

export function setLoading(btn, on) {
  if (!btn) return;
  btn.classList.toggle('is-loading', !!on);
  if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
}

export function flashSuccess(btn) {
  if (!btn) return;
  setLoading(btn, false);
  if (!btn.querySelector('.ok-check')) {
    btn.insertAdjacentHTML('beforeend', '<svg class="ok-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>');
  }
  setTimeout(() => btn.querySelector('.ok-check')?.remove(), 1500);
}
