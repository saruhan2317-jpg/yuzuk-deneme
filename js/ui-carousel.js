// Agent D — 3D glass ring carousel (vanilla port of the glass-3d-carousel skill, sized for a phone).
// Cards sit on a curved arc; the front card is the selected ring. Drag / swipe, horizontal trackpad
// scroll, arrow keys, prev/next, dots and tap-on-side-card all select. Loops with shortest offsets.
//
// createRingCarousel({ root, ring, dots, prev, next, live, onSelect })
//   .setItems([{ id, name, sub, title }])   builds .ring-card buttons (with .ring-thumb / .ring-name / .ring-sub)
//   .setActive(id)                          programmatic, no onSelect
//   .setFilter(ids | null)                  show only these ids (search); returns visible count
//   .relayout()

const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');

export function createRingCarousel({ root, ring, dots, prev, next, live, onSelect }) {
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
    }
  }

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
  }

  function setActive(id) {
    const i = list.findIndex((el) => el.dataset.ring === id);
    if (i < 0) return;
    if (i === active && list[active]?.classList.contains('is-active')) return;
    goTo(i, false);
  }

  function setFilter(ids) {
    const keep = ids ? new Set(ids) : null;
    const activeId = list[active]?.dataset.ring;
    list = cards.filter((el) => !keep || keep.has(el.dataset.ring));
    const i = list.findIndex((el) => el.dataset.ring === activeId);
    active = i >= 0 ? i : 0;
    pos = active;
    for (const el of list) el._o = undefined;
    if (!list.length) {
      if (!emptyEl) { emptyEl = document.createElement('p'); emptyEl.className = 'rc-empty'; emptyEl.textContent = 'Aramanızla eşleşen yüzük yok'; }
      root.append(emptyEl);
    } else emptyEl?.remove();
    layout();
    syncActive(false);
    return list.length;
  }

  /* ---------------------------------------------------- input */
  let sx = 0, sp = 0, dragging = false, moved = 0, pid = null, suppressClick = false;
  root.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !n()) return;
    dragging = true; moved = 0; sx = e.clientX; sp = pos; pid = e.pointerId;
  });
  root.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pid) return;
    const dx = e.clientX - sx;
    if (moved < 6 && Math.abs(dx) >= 6) {
      try { root.setPointerCapture(pid); } catch { /* ignore */ }
      root.classList.add('dragging');
    }
    moved = Math.max(moved, Math.abs(dx));
    if (moved >= 6) { pos = sp - dx / stepPx(); layout(); }
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('dragging');
    if (moved >= 6) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); goTo(Math.round(pos)); }
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  // a tap (no drag) arrives as a click on the card itself
  ring.addEventListener('click', (e) => {
    const card = e.target.closest('.ring-card');
    if (!card || suppressClick) return;
    const i = list.indexOf(card);
    if (i >= 0 && i !== active) goTo(i);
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
  addEventListener('resize', layout);
  if (typeof ResizeObserver === 'function') new ResizeObserver(layout).observe(root);

  return { setItems, setActive, setFilter, relayout: layout, get activeId() { return list[active]?.dataset.ring || null; } };
}
