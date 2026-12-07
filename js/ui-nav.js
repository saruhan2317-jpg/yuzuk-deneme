// Agent D — glass navbar (vanilla port of the glass-navbar skill).
// Gliding highlight pill under hovered / focused / current link, scroll-spy for the current section,
// and a search button that expands into the collection search field.
//
// initNav({ onSearch(query), onSubmit(query) }) -> { setSearchCount(n|null) }

export function initNav({ onSearch, onSubmit } = {}) {
  const items = document.querySelector('.gn-items');
  const pill = items?.querySelector('.gn-pill');
  if (!items || !pill) return {};
  const links = [...items.querySelectorAll('a')];
  const current = () => items.querySelector('a[aria-current="page"]') || links[0];
  const moveTo = (a) => {
    if (!a || !a.offsetWidth) return;
    pill.style.width = `${a.offsetWidth}px`;
    pill.style.transform = `translateX(${a.offsetLeft}px)`;
  };
  for (const a of links) {
    a.addEventListener('mouseenter', () => moveTo(a));
    a.addEventListener('focus', () => moveTo(a));
    a.addEventListener('click', () => setCurrent(a.dataset.sec));
  }
  items.addEventListener('mouseleave', () => moveTo(current()));
  items.addEventListener('focusout', (e) => { if (!items.contains(e.relatedTarget)) moveTo(current()); });
  addEventListener('resize', () => moveTo(current()));
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => moveTo(current())).observe(items);
  moveTo(current());

  function setCurrent(sec) {
    const a = links.find((l) => l.dataset.sec === sec);
    if (!a || a.getAttribute('aria-current') === 'page') return;
    for (const l of links) l.removeAttribute('aria-current');
    a.setAttribute('aria-current', 'page');
    if (!items.matches(':hover') && !items.contains(document.activeElement)) moveTo(a);
  }

  // scroll-spy: the section whose top passed ~40% of the viewport is current
  const secs = links.map((l) => document.getElementById(l.dataset.sec)).filter(Boolean);
  let spyRaf = 0;
  const spy = () => {
    spyRaf = 0;
    const line = innerHeight * 0.4;
    // the lowest section top that has passed the line wins; on desktop the collection panel sits beside
    // the sticky stage, so "Dene" stays current there until "Nasıl çalışır" arrives.
    let best = secs[0], bestTop = -Infinity;
    for (const s of secs) {
      const top = s.getBoundingClientRect().top;
      if (top <= line && top > bestTop) { best = s; bestTop = top; }
    }
    if (best) setCurrent(best.id);
  };
  addEventListener('scroll', () => { if (!spyRaf) spyRaf = requestAnimationFrame(spy); }, { passive: true });

  // expanding search
  const box = document.getElementById('gn-search');
  const btn = document.getElementById('search-toggle');
  const input = document.getElementById('ring-search');
  if (!box || !btn || !input) return { setCurrent };
  const setOpen = (open) => {
    box.dataset.open = String(open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Aramayı kapat' : 'Koleksiyonda ara');
    input.tabIndex = open ? 0 : -1;
    if (open) setTimeout(() => input.focus({ preventScroll: true }), 180);
    else if (input.value) { input.value = ''; onSearch?.(''); }
    requestAnimationFrame(() => moveTo(current()));
  };
  btn.addEventListener('click', () => setOpen(box.dataset.open !== 'true'));
  let t = 0;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => onSearch?.(input.value.trim()), 180);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.focus(); }
    else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); onSearch?.(input.value.trim()); onSubmit?.(input.value.trim()); }
  });
  box.addEventListener('focusout', (e) => {
    if (!box.contains(e.relatedTarget) && !input.value) setOpen(false);
  });
  return { setCurrent, setOpen };
}
