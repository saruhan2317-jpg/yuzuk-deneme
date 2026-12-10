// Agent D — 3D glass ring carousel (vanilla port of the glass-3d-carousel skill, sized for a phone).
// Cards sit on a curved arc; the front card is the selected ring. Drag / swipe, horizontal trackpad
// scroll, arrow keys, prev/next, dots and tap-on-side-card all select. Loops with shortest offsets.
//
// createRingCarousel({ root, ring, dots, prev, next, live, onSelect, onView })
//   .setItems([{ id, name, sub, title, isNew }])   builds .ring-card buttons (with .ring-thumb / .ring-name / .ring-sub)
//   onView(ids)                             called when the front settles: ids of the cards around the front (lazy thumbnails)
//   .nearIds(k)                             ids of the visible cards within ±k of the front
//   .setActive(id)                          programmatic, no onSelect
//   .setFilter(ids | null, {keepActive})    show only these ids (search / category); returns visible count;
//                                           keepActive:false starts at the first visible item
//   .relayout()

const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');

export function createRingCarousel({ root, ring, dots, prev, next, live, onSelect, onView }) {
  const NEAR = 3;   // cards further than this from the front are taken out of rendering (display: none) — 100 3D layers are too many for a phone
  let cards = [];       // all card elements
  let list = [];        // visible card elements (filter)
  let pos = 0, active = 0;
  let emptyEl = null;
  let counter = null;   // "3 / 20" when there are too many items for dots
  const COUNTER_OVER = 10;

  const n = () => list.length;
  const wrap = (o) => { const m = n(); if (!m) return 0; o = ((o % m) + m) % m; return o > m / 2 ? o - m : o; };
  const stepPx = () => (list[0]?.offsetWidth || 140) * 0.66;

  function layout() {
    const step = stepPx(), m = n();
    for (const el of cards) {
      const i = list.indexOf(el);
      if (i < 0) { el.hidden = true; el._o = undefined; continue; }
      el.hidden = false;
      const o = m > 1 ? wrap(i - pos) : 0, a = Math.abs(o);
      if (el._o !== undefined && Math.abs(o - el._o) > m / 2) {   // wrapped round: jump, don't fly across the front
        el.style.transition = 'none';
        requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = ''; }));
      }
      el._o = o;
      el.style.transform = `translateX(${o * step}px) translateZ(${-a * 120}px) rotateY(${-o * 24}deg)`;
      el.style.opacity = a > 2.6 ? 0 : String(1 - a * 0.2);
      el.style.filter = a < 0.05 ? '' : `brightness(${1 - Math.min(a, 3) * 0.17})`;
      el.style.zIndex = String(100 - Math.round(a * 10));
      el.style.pointerEvents = a > 2.6 ? 'none' : '';
      el.classList.toggle('rc-far', a > NEAR + 0.5);
    }
  }
  function nearIds(k = NEAR) {
    const m = n(), out = [];
    if (!m) return out;
    for (let d = 0; d <= k; d++) for (const s of d ? [1, -1] : [1]) { const i = ((active + s * d) % m + m) % m; const id = list[i]?.dataset.ring; if (id && !out.includes(id)) out.push(id); }
    return out;
  }
  const notifyView = () => { try { onView?.(nearIds()); } catch { /* ignore */ } };

  function syncActive(announce) {
    list.forEach((el, j) => {
      const on = j === active;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-pressed', String(on));
      el.tabIndex = on ? 0 : -1;
    });
    for (const el of cards) if (!list.includes(el)) { el.classList.remove('is-active'); el.setAttribute('aria-pressed', 'false'); el.tabIndex = -1; }
    const id = list[active]?.dataset.ring;
    // many items: a compact "3 / 20" counter instead of a row of dots
    const compact = n() > COUNTER_OVER;
    dots.classList.toggle('is-count', compact);
    for (const d of dots.children) {
      if (d === counter) continue;
      d.hidden = compact || !list.some((el) => el.dataset.ring === d.dataset.ring);
      d.setAttribute('aria-current', String(d.dataset.ring === id));
    }
    if (compact) {
      if (!counter) { counter = document.createElement('span'); counter.className = 'rc-count'; counter.setAttribute('aria-hidden', 'true'); }
      if (counter.parentNode !== dots) dots.append(counter);
      counter.textContent = `${active + 1} / ${n()}`;
    } else counter?.remove();
    if (announce && live && list[active]) live.textContent = `${active + 1} / ${n()}: ${list[active].dataset.name}`;
  }

  function goTo(i, user = true) {
    if (!n()) return;
    const target = active + wrap(i - active);
    pos = target;
    active = ((target % n()) + n()) % n();
    pos = active;  // keep pos normalised so offsets stay small
    layout();
    syncActive(user);
    notifyView();
    if (user) onSelect?.(list[active].dataset.ring);
  }

  function setItems(items) {
    ring.innerHTML = '';
    dots.innerHTML = '';
    cards = items.map((it, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ring-card';
      b.dataset.ring = it.id;
      b.dataset.name = it.name;
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML = '<span class="ring-thumb"><svg aria-hidden="true"><use href="#i-ring"/></svg></span><span class="ring-name"></span><span class="ring-sub"></span>';
      if (it.isNew) { const nb = document.createElement('span'); nb.className = 'ring-badge'; nb.textContent = 'Yeni'; b.append(nb); }
      b.querySelector('.ring-name').textContent = it.name;
      b.querySelector('.ring-sub').textContent = it.sub || '';
      b.title = it.title || it.name;
      ring.append(b);
      const d = document.createElement('button');
      d.type = 'button';
      d.dataset.ring = it.id;
      d.setAttribute('aria-label', it.name);
      d.addEventListener('click', () => goTo(list.findIndex((el) => el.dataset.ring === it.id)));
      dots.append(d);
      b._i = i;
      return b;
    });
    list = cards.slice();
    active = 0; pos = 0;
    layout();
    syncActive(false);
    notifyView();
  }

  function setActive(id) {
    const i = list.findIndex((el) => el.dataset.ring === id);
    if (i < 0) return;
    if (i === active && list[active]?.classList.contains('is-active')) return;
    goTo(i, false);
  }

  function setFilter(ids, { keepActive = true } = {}) {
    const keep = ids ? new Set(ids) : null;
    const activeId = list[active]?.dataset.ring;
    list = cards.filter((el) => !keep || keep.has(el.dataset.ring));
    const i = keepActive ? list.findIndex((el) => el.dataset.ring === activeId) : -1;
    active = i >= 0 ? i : 0;
    g = null; root.classList.remove('dragging');
    pos = active;
    for (const el of list) el._o = undefined;
    if (!list.length) {
      if (!emptyEl) { emptyEl = document.createElement('p'); emptyEl.className = 'rc-empty'; emptyEl.textContent = 'Aramanızla eşleşen yüzük yok'; }
      root.append(emptyEl);
    } else emptyEl?.remove();
    still();
    syncActive(false);
    notifyView();
    return list.length;
  }

  /* ---------------------------------------------------- input
   * Touch / pen / mouse drag with a direction lock: a mostly vertical gesture is left to the browser
   * (page scroll, touch-action: pan-y) and never moves the carousel. A horizontal swipe moves exactly
   * one card; a fast flick at most MAX_FLICK cards. Taps are resolved geometrically (front card vs.
   * left / right side card) instead of trusting DOM hit-testing of preserve-3d transformed cards, which
   * is unreliable in WebKit (a card further back can swallow a tap meant for the front card). */
  const SLOP = 10;          // px before a gesture is classified (tap / horizontal / vertical)
  const MAX_FLICK = 3;
  let g = null;             // { id, x0, y0, sp, dir:null|'x'|'y', track:[{x,t}] }
  let suppressClick = false, suppressTimer = 0;
  const swallowNextClick = () => { suppressClick = true; clearTimeout(suppressTimer); suppressTimer = setTimeout(() => { suppressClick = false; }, 400); };
  // rubber band: follow the finger for one card, then resist so a long drag does not race through the list
  const band = (r) => { const a = Math.abs(r); return Math.sign(r) * (a <= 1 ? a : 1 + (a - 1) * 0.35); };

  const inStage = (x, y) => { const r = root.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
  root.addEventListener('pointerdown', (e) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || !n() || g) return;
    if (e.target.closest?.('.rc-empty')) return;
    // only a touch that really starts on the carousel stage: in WebKit (iPhone Safari) taps on the buttons right
    // above / below it (category chips, "Kendi yüzüğünü yükle") could be routed to the 3D cards and move the carousel
    if (!inStage(e.clientX, e.clientY) || e.target.closest?.('button, a, input, label, select') && !e.target.closest('.ring-card')) return;
    g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, sp: pos, dir: null, track: [{ x: e.clientX, t: e.timeStamp }] };
  });
  root.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.dir) {
      if (Math.hypot(dx, dy) < SLOP) return;
      g.dir = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (g.dir === 'y') return;            // vertical: the page scrolls, the carousel stays put
      try { root.setPointerCapture(g.id); } catch { /* ignore */ }
      root.classList.add('dragging');
    }
    if (g.dir !== 'x') return;
    g.track.push({ x: e.clientX, t: e.timeStamp });
    if (g.track.length > 8) g.track.shift();
    pos = g.sp - band(dx / stepPx());
    layout();
  });
  const finish = (e, cancelled) => {
    if (!g || e.pointerId !== g.id) return;
    const s = g; g = null;
    root.classList.remove('dragging');
    if (s.dir === 'x') {
      swallowNextClick();
      const dx = e.clientX - s.x0;
      if (cancelled) { goTo(Math.round(s.sp), false); return; }
      // release velocity over the last ~100 ms (px/ms)
      const tr = s.track.filter((p) => e.timeStamp - p.t < 120);
      const p0 = tr[0] || s.track[0];
      const dt = Math.max(1, e.timeStamp - p0.t);
      // release velocity, or the whole gesture's mean speed for a short flick (coalesced / late touchend)
      const total = Math.max(1, e.timeStamp - s.t0);
      const v = Math.max(Math.abs(e.clientX - p0.x) / dt, total < 260 ? Math.abs(dx) / total : 0);
      const thr = Math.max(24, stepPx() * 0.2);
      if (Math.abs(dx) < thr && v < 0.35) { goTo(Math.round(s.sp), false); return; }   // too short: snap back
      let k = 1;                 // an ordinary swipe: exactly one card
      if (v > 1.6) k = 2;        // a deliberate fast flick: a few, never more than MAX_FLICK
      if (v > 2.6) k = 3;
      k = Math.min(k, MAX_FLICK, Math.max(1, n() - 1));
      goTo(active + (dx < 0 ? k : -k));
      return;
    }
    if (cancelled || s.dir === 'y') return;
    // a tap (pointer never left the slop circle)
    swallowNextClick();
    if (!inStage(e.clientX, e.clientY)) return;
    tapAt(e.clientX);
  };
  root.addEventListener('pointerup', (e) => finish(e, false));
  root.addEventListener('pointercancel', (e) => finish(e, true));

  /** tap at viewport x: front card selects itself, a side card comes to the front and is selected */
  function tapAt(x) {
    if (!n()) return;
    const r = root.getBoundingClientRect();
    const cw = list[active]?.offsetWidth || 140;
    const off = x - (r.left + r.width / 2);
    let o = 0;
    if (Math.abs(off) > cw * 0.5) o = Math.sign(off) * Math.min(2, Math.max(1, Math.round((Math.abs(off) - cw * 0.5) / stepPx() + 0.5)));
    if (n() < 2) o = 0;
    if (o === 0) { syncActive(true); onSelect?.(list[active].dataset.ring); return; }
    goTo(active + o);
  }
  // keyboard activation (Enter / Space on a focused card) still arrives as a click; pointer taps were handled above
  ring.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
    const card = e.target.closest('.ring-card');
    if (!card) return;
    if (e.detail && !inStage(e.clientX, e.clientY)) return;   // a pointer click from outside the stage (see pointerdown)
    const i = list.indexOf(card);
    if (i < 0) return;
    if (i !== active) goTo(i); else onSelect?.(card.dataset.ring);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(active - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(active + 1); }
    else if (e.key === 'Home') { e.preventDefault(); goTo(0); }
    else if (e.key === 'End') { e.preventDefault(); goTo(n() - 1); }
  });
  let lock = 0;
  root.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 12) return;   // never hijack vertical scroll
    e.preventDefault();
    if (Date.now() < lock) return;
    lock = Date.now() + (reducedMq.matches ? 200 : 420);
    goTo(active + (e.deltaX > 0 ? 1 : -1));
  }, { passive: false });
  prev?.addEventListener('click', () => goTo(active - 1));
  next?.addEventListener('click', () => goTo(active + 1));
  // never let a programmatic re-layout (resize, thumbnails, filter) animate cards across the stage
  const still = () => { root.classList.add('no-anim'); layout(); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('no-anim'))); };
  let lastW = 0;
  const onResize = () => { const w = root.clientWidth; if (w === lastW) return; lastW = w; still(); };
  addEventListener('resize', onResize);
  if (typeof ResizeObserver === 'function') new ResizeObserver(onResize).observe(root);

  return { setItems, setActive, setFilter, nearIds, relayout: layout, get activeId() { return list[active]?.dataset.ring || null; }, get index() { return active; }, get count() { return n(); } };
}
