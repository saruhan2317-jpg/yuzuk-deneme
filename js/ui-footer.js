// Agent D — halftone wordmark footer (vanilla 2D-canvas port of the halftone-wordmark-footer skill).
// The giant YÜZÜK logo (brand/YUZUK_logo_koyu.svg lettering + diamond paths, inlined below so no fetch or
// canvas tainting is involved) is printed as cream dots with the umlaut diamonds in brand gold, cropped by the
// bottom edge; dots part around the pointer on springs and brighten toward gold; a click sends a shock ring.
// The loop sleeps when nothing moves, pauses off screen, and does nothing under prefers-reduced-motion except draw once.

// logo geometry in SVG user units (viewBox of the source file); content box x -20..3459.1, y -930..12
const LOGO = {
  x: -20, y: -930, w: 3479.1, h: 942,
  letters: 'M721.9,-469.8 L720.9,-467.3 L717.6,-457.3 L712.8,-440.6 L708.8,-423.6 L705.5,-406.5 L703.0,-389.3 L701.4,-371.9 L700.5,-354.4 L700.4,-337.0 L701.1,-319.5 L702.6,-302.3 L704.4,-288.3 L707.4,-271.1 L711.1,-254.1 L715.6,-237.3 L720.9,-220.7 L726.8,-204.6 L732.2,-191.7 L739.6,-176.1 L747.6,-160.9 L756.3,-146.2 L765.7,-131.9 L775.6,-118.2 L784.2,-107.5 L795.3,-94.7 L807.0,-82.5 L819.1,-71.1 L829.4,-62.2 L842.6,-51.9 L856.2,-42.3 L870.2,-33.4 L884.6,-25.2 L899.2,-17.9 L911.4,-12.5 L926.7,-6.5 L942.3,-1.3 L958.1,3.0 L974.0,6.5 L990.0,9.1 L1003.1,10.6 L1019.4,11.7 L1035.7,12.0 L1051.9,11.4 L1068.2,9.9 L1084.2,7.6 L1097.2,5.1 L1113.1,1.3 L1128.8,-3.3 L1144.2,-8.8 L1159.4,-15.1 L1174.2,-22.1 L1186.0,-28.4 L1200.3,-36.9 L1214.1,-46.1 L1227.5,-56.0 L1240.5,-66.6 L1252.8,-77.8 L1262.5,-87.4 L1273.9,-99.8 L1284.8,-112.8 L1295.1,-126.4 L1304.7,-140.5 L1313.6,-154.9 L1320.4,-167.1 L1328.2,-182.4 L1333.9,-195.0 L1339.1,-207.8 L1343.8,-220.8 L1348.1,-233.9 L1351.0,-244.1 L1354.4,-257.6 L1357.3,-271.2 L1359.7,-284.9 L1361.6,-298.7 L1363.0,-312.5 L1363.8,-323.1 L1364.3,-337.1 L1364.3,-351.0 L1363.8,-365.0 L1362.7,-379.0 L1361.2,-392.7 L1359.7,-403.2 L1357.9,-413.5 L1355.9,-423.8 L1353.6,-433.9 L1351.0,-444.0 L1348.1,-453.9 L1344.9,-464.0 L1342.3,-471.3 L1253.0,-832.6 L1251.6,-836.3 L1249.3,-839.7 L1246.4,-842.6 L1243.2,-844.5 L1240.6,-845.5 L1238.3,-846.0 L1235.8,-846.2 L1233.1,-846.0 L1230.8,-845.6 L1228.3,-844.7 L1226.2,-843.6 L1224.0,-842.1 L1221.2,-839.1 L1217.2,-832.6 L1215.0,-829.6 L1212.5,-826.8 L1209.1,-823.6 L1193.6,-810.6 L1191.7,-808.7 L1190.0,-806.3 L1188.8,-803.8 L1187.9,-800.9 L1187.5,-798.3 L1187.5,-796.0 L1212.7,-372.1 L1213.6,-362.3 L1214.1,-354.2 L1214.3,-342.1 L1213.9,-330.0 L1212.9,-317.8 L1211.2,-305.8 L1209.3,-295.9 L1207.0,-286.2 L1204.3,-276.5 L1200.5,-265.3 L1196.9,-255.9 L1192.9,-246.9 L1188.5,-238.1 L1182.7,-228.0 L1177.5,-219.7 L1171.9,-211.8 L1166.0,-204.2 L1158.6,-195.6 L1152.0,-188.8 L1145.1,-182.3 L1137.9,-176.2 L1130.4,-170.5 L1122.8,-165.3 L1113.5,-159.6 L1105.3,-155.3 L1095.4,-150.8 L1086.9,-147.5 L1076.7,-144.2 L1067.8,-142.0 L1059.0,-140.2 L1050.2,-139.0 L1039.6,-138.2 L1030.5,-138.0 L1020.0,-138.5 L1011.1,-139.4 L1002.1,-140.9 L991.7,-143.2 L983.0,-145.7 L974.5,-148.7 L966.0,-152.2 L956.2,-156.9 L948.1,-161.4 L938.9,-167.2 L931.3,-172.7 L923.9,-178.6 L915.6,-186.0 L908.9,-192.6 L902.4,-199.8 L895.2,-208.6 L889.5,-216.4 L884.1,-224.4 L879.1,-232.9 L873.6,-243.2 L869.4,-252.3 L864.2,-265.0 L860.4,-276.4 L857.2,-288.0 L854.6,-299.7 L852.6,-311.6 L851.2,-323.7 L850.5,-335.8 L850.4,-347.9 L850.8,-358.0 L852.0,-372.1 L877.1,-796.0 L877.1,-798.3 L876.7,-801.3 L875.7,-804.1 L874.4,-806.8 L872.5,-809.1 L870.7,-810.9 L855.4,-823.8 L852.2,-826.8 L849.2,-830.2 L847.1,-833.2 L844.0,-838.5 L841.5,-841.3 L838.3,-843.8 L834.5,-845.4 L831.0,-846.1 L827.5,-846.1 L823.7,-845.4 L820.4,-844.0 L817.5,-842.0 L815.1,-839.4 L813.2,-836.5 L811.9,-833.2ZM2052.7,-469.8 L2051.6,-467.3 L2048.3,-457.3 L2043.5,-440.6 L2039.5,-423.6 L2036.2,-406.5 L2033.8,-389.3 L2032.1,-371.9 L2031.2,-354.4 L2031.2,-337.0 L2031.9,-319.5 L2033.4,-302.3 L2035.2,-288.3 L2038.1,-271.1 L2041.9,-254.1 L2046.4,-237.3 L2051.6,-220.7 L2057.6,-204.6 L2063.0,-191.7 L2070.3,-176.1 L2078.3,-160.9 L2087.1,-146.2 L2096.5,-131.9 L2106.4,-118.2 L2115.0,-107.5 L2126.1,-94.7 L2137.8,-82.5 L2149.9,-71.1 L2160.2,-62.2 L2173.3,-51.9 L2186.9,-42.3 L2200.9,-33.4 L2215.3,-25.2 L2229.9,-17.9 L2242.1,-12.5 L2257.5,-6.5 L2273.0,-1.3 L2288.8,3.0 L2304.8,6.5 L2320.7,9.1 L2333.9,10.6 L2350.1,11.7 L2366.4,12.0 L2382.7,11.4 L2398.9,9.9 L2414.9,7.6 L2427.9,5.1 L2443.8,1.3 L2459.5,-3.3 L2475.0,-8.8 L2490.2,-15.1 L2504.9,-22.1 L2516.8,-28.4 L2531.0,-36.9 L2544.9,-46.1 L2558.3,-56.0 L2571.2,-66.6 L2583.5,-77.8 L2593.2,-87.4 L2604.7,-99.8 L2615.6,-112.8 L2625.9,-126.4 L2635.5,-140.5 L2644.4,-154.9 L2651.2,-167.1 L2658.9,-182.4 L2664.6,-195.0 L2669.8,-207.8 L2674.6,-220.8 L2678.8,-233.9 L2681.7,-244.1 L2685.1,-257.6 L2688.1,-271.2 L2690.5,-284.9 L2692.4,-298.7 L2693.8,-312.5 L2694.5,-323.1 L2695.0,-337.1 L2695.0,-351.0 L2694.5,-365.0 L2693.5,-379.0 L2692.0,-392.7 L2690.5,-403.2 L2688.7,-413.5 L2686.6,-423.8 L2684.3,-433.9 L2681.7,-444.0 L2678.9,-453.9 L2675.7,-464.0 L2673.0,-471.3 L2583.7,-832.6 L2582.3,-836.3 L2580.1,-839.7 L2577.1,-842.6 L2573.9,-844.5 L2571.4,-845.5 L2569.1,-846.0 L2566.5,-846.2 L2563.8,-846.0 L2561.5,-845.6 L2559.1,-844.7 L2557.0,-843.6 L2554.8,-842.1 L2551.9,-839.1 L2547.9,-832.6 L2545.7,-829.6 L2543.3,-826.8 L2539.8,-823.6 L2524.3,-810.6 L2522.5,-808.7 L2520.9,-806.4 L2519.5,-803.8 L2518.7,-800.9 L2518.3,-798.3 L2518.3,-796.0 L2543.4,-372.1 L2544.4,-362.3 L2544.9,-354.2 L2545.1,-342.1 L2544.7,-330.0 L2543.6,-317.8 L2541.9,-305.8 L2540.1,-295.9 L2537.8,-286.2 L2535.0,-276.5 L2531.3,-265.3 L2527.6,-255.9 L2523.6,-246.9 L2519.2,-238.1 L2513.5,-228.0 L2508.2,-219.7 L2502.6,-211.8 L2496.7,-204.2 L2489.3,-195.6 L2482.7,-188.8 L2475.8,-182.3 L2468.6,-176.2 L2461.2,-170.5 L2453.6,-165.3 L2444.2,-159.6 L2436.0,-155.3 L2426.2,-150.8 L2417.6,-147.5 L2407.4,-144.2 L2398.6,-142.0 L2389.8,-140.2 L2380.9,-139.0 L2370.3,-138.2 L2361.3,-138.0 L2350.7,-138.5 L2341.8,-139.4 L2332.8,-140.9 L2322.5,-143.2 L2313.8,-145.7 L2305.3,-148.7 L2296.7,-152.2 L2287.0,-156.9 L2278.9,-161.4 L2269.6,-167.2 L2262.1,-172.7 L2254.7,-178.6 L2246.4,-186.0 L2239.6,-192.6 L2233.1,-199.8 L2225.9,-208.6 L2220.2,-216.4 L2214.9,-224.4 L2209.8,-232.9 L2204.4,-243.2 L2200.1,-252.3 L2195.0,-265.0 L2191.2,-276.4 L2187.9,-288.0 L2185.3,-299.7 L2183.3,-311.6 L2182.0,-323.7 L2181.2,-335.8 L2181.1,-347.9 L2181.5,-358.0 L2182.7,-372.1 L2207.9,-796.0 L2207.9,-798.3 L2207.4,-801.3 L2206.5,-804.1 L2205.1,-806.8 L2203.3,-809.1 L2201.5,-810.9 L2186.1,-823.8 L2182.9,-826.8 L2180.0,-830.2 L2177.8,-833.2 L2174.7,-838.5 L2172.3,-841.3 L2169.0,-843.8 L2165.2,-845.4 L2161.8,-846.1 L2158.3,-846.1 L2154.4,-845.4 L2151.2,-844.0 L2148.3,-842.0 L2145.8,-839.4 L2143.9,-836.5 L2142.6,-833.2ZM713.0,-700.0 L521.0,-700.0 L354.6,-422.2 L189.0,-700.0 L-20.0,-700.0 L247.0,-253.9 L247.0,0.0 L445.0,0.0 L445.0,-250.8ZM1390.5,-700.0 L1390.5,-543.0 L1734.5,-543.0 L1381.5,-124.0 L1381.5,0.0 L2008.5,0.0 L2008.5,-157.0 L1640.5,-157.0 L1993.5,-576.0 L1993.5,-700.0ZM2955.1,-409.2 L2955.1,-700.0 L2759.1,-700.0 L2759.1,0.0 L2955.1,0.0 L2955.1,-175.4 L3028.6,-254.1 L3229.1,0.0 L3459.1,0.0 L3158.3,-390.4 L3444.1,-700.0 L3226.1,-700.0Z',
  gold: 'M1010.3,-930.0 L944.3,-930.0 L882.3,-856.0 L1010.3,-748.5ZM1054.3,-930.0 L1054.3,-748.5 L1182.3,-856.0 L1120.3,-930.0ZM2341.1,-930.0 L2275.1,-930.0 L2213.1,-856.0 L2341.1,-748.5ZM2385.1,-930.0 L2385.1,-748.5 L2513.1,-856.0 L2451.1,-930.0Z',
};

const hex = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  return m ? [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)) : [216, 195, 154];
};

export function initHalftoneFooter(root, opts = {}) {
  const canvas = root?.querySelector('canvas');
  const ctx = canvas?.getContext('2d');
  if (!root || !ctx) return null;
  // colours come from the footer's CSS custom properties (brand tokens), with brand fallbacks
  const css = getComputedStyle(root);
  const v = (name, fb) => (css.getPropertyValue(name) || '').trim() || fb;
  const o = {
    bg: v('--hwf-bg', '#0E1014'), ink: v('--hwf-ink', '#E4DCCB'), gold: v('--hwf-gold', '#D9B862'),
    warm: '#EAD49C', goldWarm: '#F2EADB',
    crop: 0.12, radius: 80, grain: 0.5, ...opts,
  };
  const ink = hex(o.ink), warm = hex(o.warm), gold = hex(o.gold), goldWarm = hex(o.goldWarm);
  const glowRgb = gold.join(',');
  let lettersPath = null, goldPath = null;
  try { lettersPath = new Path2D(LOGO.letters); goldPath = new Path2D(LOGO.gold); } catch (e) { /* very old engines: no Path2D(d) */ }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, h = 0, dpr = 1, px = -1e5, py = -1e5, raf = 0, visible = false, awake = true;
  let ring = { x: 0, y: 0, t: -1 };
  const S = 8; // floats per dot: x, y, vx, vy, homeX, homeY, radius, isGold
  let dots = new Float32Array(0), count = 0, grainTile = null, laidW = 0, laidH = 0;

  function layout() {
    const r = root.getBoundingClientRect();
    w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
    if (w === laidW && h === laidH) return;
    laidW = w; laidH = h;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const gap = w < 640 ? 4 : w < 1100 ? 5 : 6;
    const mask = document.createElement('canvas');
    mask.width = w; mask.height = h;
    const m = mask.getContext('2d', { willReadFrequently: true });
    // keep the visible part of the logo inside the bottom band (the footer's padding-bottom)
    const band = parseFloat(getComputedStyle(root).paddingBottom) || h * 0.4;
    const k = Math.min((w * 0.96) / LOGO.w, (band + 6) / (LOGO.h * (1 - o.crop)), (h * 0.9) / LOGO.h);
    const lw = LOGO.w * k, lh = LOGO.h * k;
    if (lettersPath) {
      m.setTransform(k, 0, 0, k, (w - lw) / 2 - LOGO.x * k, h + lh * o.crop - lh - LOGO.y * k);
      m.fillStyle = '#f00'; m.fill(lettersPath, 'evenodd');   // lettering -> red channel
      m.fillStyle = '#00f'; m.fill(goldPath, 'evenodd');      // diamonds  -> blue channel
      m.setTransform(1, 0, 0, 1, 0, 0);
    }
    const img = m.getImageData(0, 0, w, h).data;
    const cols = Math.ceil(w / gap), rows = Math.ceil(h / gap), tmp = [];
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        let sum = 0, blue = 0;
        for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
          const x = Math.min(w - 1, Math.floor(gx * gap + ((sx + 0.5) * gap) / 3));
          const y = Math.min(h - 1, Math.floor(gy * gap + ((sy + 0.5) * gap) / 3));
          const q = (y * w + x) * 4;
          sum += img[q + 3]; blue += img[q + 2];
        }
        const cov = sum / (9 * 255);
        if (cov < 0.06) continue;
        const hx = gx * gap + gap / 2, hy = gy * gap + gap / 2;
        tmp.push(hx, hy, 0, 0, hx, hy, Math.sqrt(cov) * gap * 0.56, blue > sum * 0.5 ? 1 : 0);
      }
    }
    dots = new Float32Array(tmp); count = tmp.length / S;
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = 128;
    const g = grainTile.getContext('2d'), id = g.createImageData(128, 128);
    for (let i = 0; i < id.data.length; i += 4) {
      const v = Math.random() * 255;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
      id.data[i + 3] = Math.random() < 0.5 ? 0 : 255;
    }
    g.putImageData(id, 0, 0);
    awake = true;
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, w, h);
    // warm glow behind the word
    const glow = ctx.createRadialGradient(w / 2, h, 0, w / 2, h, Math.max(w, h) * 0.7);
    glow.addColorStop(0, `rgba(${glowRgb},0.09)`);
    glow.addColorStop(1, `rgba(${glowRgb},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    const r = reduced ? 0 : o.radius;
    const age = ring.t < 0 ? 1e9 : now - ring.t, ringR = age * 0.9;
    let moving = false;
    const top = h * 0.35;
    for (let i = 0; i < count; i++) {
      const j = i * S;
      let x = dots[j], y = dots[j + 1], vx = dots[j + 2], vy = dots[j + 3];
      const hx = dots[j + 4], hy = dots[j + 5];
      if (!reduced) {
        if (age < 900) {
          const dx = hx - ring.x, dy = hy - ring.y, d = Math.sqrt(dx * dx + dy * dy) + 0.001;
          const band = 1 - Math.min(1, Math.abs(d - ringR) / 26);
          if (band > 0) { const f = band * 3.2 * (1 - age / 900); vx += (dx / d) * f; vy += (dy / d) * f; }
        }
        const dx = x - px, dy = y - py, d2 = dx * dx + dy * dy;
        if (r > 0 && d2 < r * r) { const d = Math.sqrt(d2) + 0.001, f = (1 - d / r) * 2.6; vx += (dx / d) * f; vy += (dy / d) * f; }
        vx = (vx + (hx - x) * 0.05) * 0.84; vy = (vy + (hy - y) * 0.05) * 0.84;
        x += vx; y += vy;
        if (Math.abs(vx) + Math.abs(vy) > 0.02 || Math.abs(x - hx) + Math.abs(y - hy) > 0.05) moving = true;
        else { x = hx; y = hy; vx = 0; vy = 0; }
        dots[j] = x; dots[j + 1] = y; dots[j + 2] = vx; dots[j + 3] = vy;
      }
      const k = Math.min(1, Math.hypot(x - hx, y - hy) / 28);
      const isGold = dots[j + 7] > 0.5;
      const fade = isGold ? 1 : Math.min(1, Math.max(0.25, (hy - top) / (h - top) + 0.35));
      const c0 = isGold ? gold : ink, c1 = isGold ? goldWarm : warm;
      ctx.globalAlpha = fade;
      ctx.fillStyle = k > 0.02
        ? `rgb(${Math.round(c0[0] + (c1[0] - c0[0]) * k)},${Math.round(c0[1] + (c1[1] - c0[1]) * k)},${Math.round(c0[2] + (c1[2] - c0[2]) * k)})`
        : (isGold ? o.gold : o.ink);
      ctx.beginPath();
      ctx.arc(x, y, dots[j + 6], 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (grainTile && o.grain > 0) {
      ctx.globalAlpha = o.grain * 0.09;
      ctx.globalCompositeOperation = 'overlay';
      const pat = ctx.createPattern(grainTile, 'repeat');
      if (pat) { ctx.fillStyle = pat; ctx.fillRect(0, 0, w, h); }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    awake = moving || age < 900 || px > -1e4;
  }

  const loop = (now) => { raf = 0; if (!visible) return; draw(now); if (awake && !reduced) raf = requestAnimationFrame(loop); };
  const wake = () => { awake = true; if (!raf && visible) raf = requestAnimationFrame(loop); };
  const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  root.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; [px, py] = local(e); wake(); });
  root.addEventListener('pointerleave', () => { px = py = -1e5; wake(); });
  root.addEventListener('pointerdown', (e) => {
    if (reduced || e.target.closest('a,button')) return;
    const [x, y] = local(e);
    ring = { x, y, t: performance.now() };
    wake();
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { layout(); wake(); }).observe(root);
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((es) => { visible = es[0]?.isIntersecting ?? true; if (visible) { layout(); wake(); } }).observe(root);
  } else { visible = true; }
  layout();
  return { wake };
}
