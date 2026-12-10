// js/scene.js — transparent Three.js overlay that poses a ring on a finger (Agent B)
// Orthographic camera in source pixels. Image space (+x right, +y down, +z away from camera) -> three
// (+x right, +y up, +z toward camera) by flipping y and z: three = (x, -y, -z). Two flips = a proper rotation,
// so handedness is preserved.
import * as THREE from 'three';
import { buildRing, getEnvironment, applyEnvironment, addStudioLights, disposeObject, disposeEnvironments, setSkinReflection, ringFootprintMm } from './rings.js?v=202612102329';

const FIT_BASE = 1.02;          // ring inner diameter = finger width × 1.02 × fitEase (a ring is a hair bigger than the finger)
const OCCLUDER_SCALE = 0.975;   // occluder radius relative to finger radius (keeps it safely inside the ring)
const SHADOW_SCALE = 0.99;      // contact-shadow shell radius relative to finger radius (in front of occluder)
const MAX_BUFFER = 2048;        // cap on drawing-buffer long side
const SKIN_REFLECTION = 0.5;    // how strongly polished metal mirrors the finger along the finger axis (0..1)
// Custom (photo) rings — Agent L. A customer's cut-out picture is projected onto a proxy of a worn ring: the band part
// of the picture is wrapped around a cylinder just outside the finger (so it curves away and its ends disappear behind
// the finger edges like a real band) and the head / stone part sits on a card at the top of the ring that turns
// towards the viewer. Texture coordinates come from a virtual "photo camera" (elevation beta above the ring plane),
// so a top view (beta 90°) and a 3/4 product shot (beta ~20–45°) are both re-projected consistently.
const CUSTOM_BAND_LIFT = 0.8;   // band surface radius = finger radius × fit + this (mm)
const CUSTOM_TILT = 0;          // extra tilt of photo rings (the whole scene now gets VIEW_TILT)
const CUSTOM_BAND_MIN = 1.9;    // mm, minimum drawn band width of a photo ring
const VIEW_TILT_KEEP = 0.08;   // measured tilt towards the camera above this is used as is
const VIEW_TILT = 0.24;         // sin of the minimum finger tilt (tip away from the camera) used for drawing
const CUSTOM_HEAD_FACE = 0.85;  // how far the head card turns towards the viewer (0 = fixed at the photo angle)
const CUSTOM_NT = 112, CUSTOM_NY = 4;
const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export function createTryOnScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Slightly lower than the product thumbnails (1.05 / 1.15): over real, mid-grey photos the brighter
  // setting made yellow gold look saturated/glowing and white metals a flat, pasted-on white.
  renderer.toneMappingExposure = 0.92;
  renderer.sortObjects = true;

  const scene = new THREE.Scene();
  scene.environment = getEnvironment(renderer);
  scene.environmentIntensity = 0.9;
  addStudioLights(scene);

  let W = canvas.width || 640, H = canvas.height || 480;
  const camera = new THREE.OrthographicCamera(0, W, 0, -H, 1, 10);

  // Root posed every frame: matrix = T(center) * R(basis) * S(pxPerMm). Children are in millimetres.
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  root.visible = false;
  scene.add(root);

  // occluder: depth-only finger cylinder (unit radius / unit height, scaled per build)
  const occMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
  const occGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, false);
  const occluder = new THREE.Mesh(occGeo, occMat);
  occluder.name = 'finger-occluder';
  occluder.renderOrder = -10;
  root.add(occluder);

  // contact shadow: thin shell around the finger, darkest right next to the band, fading with distance and at the silhouette
  const shadowMat = new THREE.ShaderMaterial({
    uniforms: {
      halfWidth: { value: 1.0 }, falloff: { value: 1.2 }, strength: { value: 0.42 },
    },
    vertexShader: /* glsl */`
      varying float vY; varying vec3 vN;
      void main() {
        vY = position.y;
        vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float halfWidth; uniform float falloff; uniform float strength;
      varying float vY; varying vec3 vN;
      void main() {
        float d = max(abs(vY) - halfWidth, 0.0) / falloff;
        float a = strength * exp(-d * d * 2.2) ;
        float facing = clamp(abs(vN.z), 0.0, 1.0);
        a *= smoothstep(0.05, 0.55, facing);
        gl_FragColor = vec4(0.06, 0.03, 0.02, a);
      }`,
    transparent: true, depthWrite: false, depthTest: true,
  });
  const shadowGeo = new THREE.CylinderGeometry(1, 1, 1, 64, 24, true);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.name = 'contact-shadow';
  shadow.renderOrder = 1;
  root.add(shadow);

  /* ---------------------------------------------------------------- custom photo ring (Agent L) */
  const customVert = /* glsl */`
    attribute vec2 aImg; attribute float aEdge;
    varying vec2 vImg; varying float vEdge;
    void main() {
      vImg = aImg; vEdge = aEdge;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const customFrag = /* glsl */`
    uniform sampler2D map; uniform mat3 uImg2Uv; uniform vec3 uGain; uniform float uPart;
    uniform float uAi; uniform float uCb; uniform float uSb; uniform float uHalfW; uniform float uFeather;
    uniform float uHeadBelow; uniform float uHX; uniform float uBelow; uniform float uHide; uniform float uCoreF; uniform float uDrop;
    varying vec2 vImg; varying float vEdge;
    void main() {
      vec2 uv = (uImg2Uv * vec3(vImg, 1.0)).xy;
      vec4 c = texture2D(map, uv);
      float inb = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
      float a = c.a * vEdge * inb;
      if (uPart > 0.5 && uPart < 1.5) {
        // head card: only the picture outside the band strip (the band is drawn by the wrapped cylinder)
        float mid = uCb * sqrt(max(uAi * uAi - vImg.x * vImg.x, 0.0));
        float hi = mid + uHalfW * uSb, lo = mid - uHalfW * uSb;
        // keep the picture's own band rows under the head (down to one band width below the strip), so there is never
        // a see-through seam between the head and the wrapped band
        float cutLow = lo - uBelow * uHalfW * uSb;
        // far half hidden: away from the head core the card keeps only what rises above the band (the wrapped band
        // draws the strip there), so the planar card and the curved band never show the strip twice
        float core = uCoreF * uHX;
        cutLow = mix(cutLow, hi + 0.6 * uHalfW * uSb, uHide * smoothstep(core + 2.0 * uFeather + 0.3, core + 4.0 * uFeather + 0.3, abs(vImg.x)));
        // the head's lower part hangs below the band in front of the (hidden) interior: keep it, shaped like the head
        float hq = abs(vImg.x) / max(uHX, 1e-3);
        cutLow = min(cutLow, lo - uDrop * sqrt(max(1.0 - hq * hq, 0.0)));
        float w = smoothstep(cutLow - uFeather, cutLow + uFeather, vImg.y);
        w = max(w, uHeadBelow * (1.0 - smoothstep(lo - uFeather, lo + uFeather, vImg.y)));
        w *= 1.0 - smoothstep(uHX, uHX + 2.0 * uFeather + 0.4, abs(vImg.x));
        a *= w;
      }
      if (uPart < 0.5) {
        // wrapped band: solid metal. Cut-outs often lose bits of a thin band (white metal on a white background);
        // the colour under those texels is filled from the neighbours, so showing them closes the gaps
        a = max(a, 0.97 * vEdge * inb);
      }
      if (uPart < 0.5 && uHX > 0.25) {
        // wrapped band: under the head the card draws the picture's band itself
        a *= smoothstep(uHX * uCoreF, uHX * uCoreF + 2.0 * uFeather + 0.3, abs(vImg.x));
      }
      if (a < 0.004) discard;
      gl_FragColor = vec4(c.rgb * uGain, a);
      #include <colorspace_fragment>
      gl_FragColor.rgb *= gl_FragColor.a;
    }`;
  const customUniforms = () => ({
    map: { value: null }, uImg2Uv: { value: new THREE.Matrix3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uPart: { value: 0 },
    uAi: { value: 10 }, uCb: { value: 0 }, uSb: { value: 1 }, uHalfW: { value: 1 }, uFeather: { value: 0.3 }, uHeadBelow: { value: 0 }, uHX: { value: 0 }, uBelow: { value: 2 }, uHide: { value: 0 }, uCoreF: { value: 0.85 }, uDrop: { value: 0 },
  });
  const mkCustomMat = (part) => {
    const m = new THREE.ShaderMaterial({
      uniforms: customUniforms(), vertexShader: customVert, fragmentShader: customFrag,
      transparent: true, depthWrite: false, depthTest: true, premultipliedAlpha: true, side: part ? THREE.DoubleSide : THREE.FrontSide,
    });
    m.uniforms.uPart.value = part;
    return m;
  };
  const custom = (() => {
    const group = new THREE.Group(); group.name = 'custom-ring'; group.visible = false;
    const bandGeo = new THREE.BufferGeometry();
    const nB = (CUSTOM_NT + 1) * (CUSTOM_NY + 1);
    bandGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nB * 3), 3));
    bandGeo.setAttribute('aImg', new THREE.BufferAttribute(new Float32Array(nB * 2), 2));
    bandGeo.setAttribute('aEdge', new THREE.BufferAttribute(new Float32Array(nB), 1));
    const idx = [];
    for (let i = 0; i < CUSTOM_NT; i++) for (let j = 0; j < CUSTOM_NY; j++) {
      const a = i * (CUSTOM_NY + 1) + j, b = a + CUSTOM_NY + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    bandGeo.setIndex(idx);
    const cardGeo = new THREE.BufferGeometry();
    cardGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
    cardGeo.setAttribute('aImg', new THREE.BufferAttribute(new Float32Array(6 * 2), 2));
    cardGeo.setAttribute('aEdge', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1]), 1));
    // rows: 0-1 lowest (band strip under the head), 2-3 band top (pivot), 4-5 top of the head
    cardGeo.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
    const bandMat = mkCustomMat(0), cardMat = mkCustomMat(1);
    const band = new THREE.Mesh(bandGeo, bandMat); band.renderOrder = 2; band.frustumCulled = false; band.name = 'custom-band';
    const pivot = new THREE.Group();
    const card = new THREE.Mesh(cardGeo, cardMat); card.renderOrder = 3; card.frustumCulled = false; card.name = 'custom-head';
    pivot.add(card);
    group.add(band, pivot);
    root.add(group);
    return { group, band, card, pivot, bandGeo, cardGeo, bandMat, cardMat, tex: null, image: null, faceOn: true, phi0: 0, info: null };
  })();
  const customGain = new THREE.Vector3(1, 1, 1);

  function setCustomTexture(image) {
    if (custom.image === image && custom.tex) return;
    custom.tex?.dispose();
    custom.tex = null; custom.image = image;
    if (!image) return;
    const data = image.data instanceof Uint8Array ? image.data : new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
    const tex = new THREE.DataTexture(data, image.width, image.height, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
    tex.flipY = false;
    tex.needsUpdate = true;
    custom.tex = tex;
    custom.bandMat.uniforms.map.value = tex;
    custom.cardMat.uniforms.map.value = tex;
  }

  /** Lay out the proxy geometry for picture params p on a finger of diameter fingerDiameterMm. Returns footprint mm. */
  function layoutCustom(p, fingerDiameterMm, fit) {
    const img = custom.image;
    const W = img?.width || 1, H = img?.height || 1;
    const R = (fingerDiameterMm / 2) * fit + CUSTOM_BAND_LIFT;
    const flat = p.render === 'flat';
    const top = p.view === 'top';
    const beta = (top || flat ? 90 : Math.min(85, Math.max(8, p.beta || 35))) * Math.PI / 180;
    const cb = flat ? 0 : Math.cos(beta), sb = flat ? 1 : Math.sin(beta);
    const rImg = Math.max(2, p.rImg || W / 2), bandPx = Math.max(1, p.bandPx || rImg * 0.2);
    let mmPerPx;
    if (p.trueKind === 'band' && p.trueMm > 0) mmPerPx = p.trueMm / bandPx;
    else if (p.trueKind === 'stone' && p.trueMm > 0 && p.headHalfPx > 1) mmPerPx = p.trueMm / (2 * p.headHalfPx);
    else mmPerPx = (R * (p.size > 0 ? p.size : 1)) / rImg;
    const Ai = rImg * mmPerPx, w = Math.min(bandPx * mmPerPx, 14), hX = (p.headHalfPx || 0) * mmPerPx;
    const headTop = (p.headTopPx || 0) * mmPerPx, headBot = (p.headBotPx || 0) * mmPerPx, headDrop = (p.headDropPx || 0) * mmPerPx;
    // picture (a, v) [mm] -> texture uv
    const r = (p.roll || 0) * Math.PI / 180, s = p.flip ? -1 : 1;
    const e1x = Math.cos(r), e1y = Math.sin(r), e2x = Math.sin(r), e2y = -Math.cos(r);
    const cx = p.cx ?? W / 2, cy = p.cy ?? H / 2;
    const feather = Math.max(0.12, 0.06 * w + 0.1);
    for (const m of [custom.bandMat, custom.cardMat]) {
      const u = m.uniforms;
      u.uImg2Uv.value.set(s * e1x / (mmPerPx * W), e2x / (mmPerPx * W), cx / W, s * e1y / (mmPerPx * H), e2y / (mmPerPx * H), cy / H, 0, 0, 1);
      u.uAi.value = Ai; u.uCb.value = cb; u.uSb.value = sb; u.uHalfW.value = w / 2; u.uFeather.value = feather;
      u.uHeadBelow.value = top || flat ? 1 : 0; u.uHX.value = hX;
      // far half / interior hidden (hoop seen side-on): the card stops just under the near arc
      const hide = !!p.hideFar && !top && !flat;
      u.uBelow.value = hide ? 0.15 : 2; u.uHide.value = hide ? 1 : 0; u.uCoreF.value = hide ? 0.5 : 0.85;
      u.uDrop.value = hide ? headDrop : 0;
    }
    custom.cardMat.uniforms.uPart.value = flat ? 2 : 1;
    // band: across-finger picture coordinate a wraps onto the cylinder; the head keeps its true width, the rest of the
    // band is stretched / compressed so its ends always reach the sides of the finger
    const hh = Math.min(hX * 1.05, 0.9 * Math.min(R, Ai));
    const mapX = (X) => {
      const ax = Math.abs(X);
      if (Ai <= hh + 1e-3 || R <= hh + 1e-3) return X * Ai / R;
      if (ax <= hh) return X;
      return Math.sign(X) * (hh + (ax - hh) * (Ai - hh) / (R - hh));
    };
    const pos = custom.bandGeo.attributes.position.array, aImg = custom.bandGeo.attributes.aImg.array, aEdge = custom.bandGeo.attributes.aEdge.array;
    // drawn band width along the finger: photos of thin bands (and cut-outs that lost part of the band) measure
    // too thin; real bands are rarely under ~1.8 mm. The picture's strip (w) is stretched over the drawn width.
    const wDraw = Math.min(14, Math.max(w, CUSTOM_BAND_MIN) * (p.bandScale > 0 ? p.bandScale : 1));
    const yh = wDraw / 2 + 0.06, ys = w / wDraw;
    // the picture only shows the front of the band: towards the finger edges (and all around the back, visible when
    // the palm faces the camera) the band continues with the picture's band texture sampled near its ends
    const aSide = 0.8 * Ai;
    for (let i = 0, k = 0; i <= CUSTOM_NT; i++) {
      const th = -Math.PI + (i / CUSTOM_NT) * 2 * Math.PI;
      const X = R * Math.sin(th), Z = R * Math.cos(th);
      const at = Math.abs(th);
      let a = at < Math.PI / 2 ? mapX(X) : Math.sign(th) * aSide;
      const blend = smoothstep(1.25, Math.PI / 2, at);
      if (at < Math.PI / 2 && Math.abs(a) > aSide) a = a + (Math.sign(th) * aSide - a) * blend;
      const va = cb * Math.sqrt(Math.max(Ai * Ai - a * a, 0));
      const edge = 1;
      for (let j = 0; j <= CUSTOM_NY; j++, k++) {
        const Y = -yh + (j / CUSTOM_NY) * 2 * yh;
        pos[k * 3] = X; pos[k * 3 + 1] = Y; pos[k * 3 + 2] = Z;
        aImg[k * 2] = a; aImg[k * 2 + 1] = va + Y * ys * sb;
        aEdge[k] = edge;
      }
    }
    custom.bandGeo.attributes.position.needsUpdate = true;
    custom.bandGeo.attributes.aImg.needsUpdate = true;
    custom.bandGeo.attributes.aEdge.needsUpdate = true;
    custom.band.visible = !flat;
    // head card: plane facing the photo camera, spanned by X and u = (0, sinβ, cosβ); picture v = Ai·cosβ + t
    const L = headTop + headBot;
    const lift = flat ? 0 : Math.min(2.5, Math.max(0.4, 0.3 * L)) * smoothstep(50, 85, beta * 180 / Math.PI);
    const hasHead = flat || hX > 0.25;
    custom.card.visible = hasHead;
    let x0, x1, v0, v1;
    if (flat) { x0 = -Ai - 0.5; x1 = Ai + 0.5; v0 = -Math.max(headBot, w / 2) - 1; v1 = Math.max(headTop, w / 2) + 1; }
    else {
      const hx2 = Math.min(Ai, hX * 1.3 + 0.6);
      x0 = -hx2; x1 = hx2;
      v1 = Math.max(headTop, Ai * cb + w * sb) + 0.8;
      v0 = top ? -(Math.max(headBot, w / 2) + 0.8) : Ai * cb - (w / 2) * sb - (p.hideFar ? Math.max(0.15 * w * sb, headDrop) : 2 * w * sb) - 2 * feather - 0.3;
    }
    const base = Ai * cb, tP = (w / 2) * sb;
    // pivot (band top under the head) in ring space; card vertices relative to it
    custom.pivot.position.set(0, tP * sb, R + lift + tP * cb);
    const cp = custom.cardGeo.attributes.position.array, ci = custom.cardGeo.attributes.aImg.array;
    const vMid = Math.min(Math.max(base + tP, v0), v1);
    const corners = [[x0, v0], [x1, v0], [x0, vMid], [x1, vMid], [x0, v1], [x1, v1]];
    corners.forEach(([X, v], k) => {
      const t = v - base - tP;
      // above the band top the card leans with the photo's view angle; below it, it lies along the finger (no dip into
      // the finger, where the occluder would hide it)
      cp[k * 3] = X; cp[k * 3 + 1] = t * sb; cp[k * 3 + 2] = Math.max(t, 0) * cb;
      ci[k * 2] = X; ci[k * 2 + 1] = v;
    });
    custom.cardGeo.attributes.position.needsUpdate = true;
    custom.cardGeo.attributes.aImg.needsUpdate = true;
    custom.cardGeo.computeBoundingSphere();
    custom.bandGeo.computeBoundingSphere();
    custom.faceOn = !flat;
    custom.phi0 = Math.atan2(sb, -cb);     // card normal (0, -cosβ, sinβ) angle in the ring's YZ plane
    // a little tilt (finger tip slightly away from the camera, as in most hand photos) so the band reads as an arc
    // around the finger instead of a straight bar
    custom.group.rotation.set(flat ? 0 : -CUSTOM_TILT, (p.around || 0) * Math.PI / 180, 0);
    custom.group.position.set(0, p.along || 0, 0);
    custom.info = { mmPerPx, bandMm: wDraw, headMm: 2 * hX, trueScale: !!(p.trueKind && p.trueMm > 0), R };
    return Math.max(wDraw, 0.8);
  }

  let spec = null, specKey = '', builtKey = '', ring = null;
  let info = { pxPerMm: 0, innerDiameterMm: 0, visible: false };

  // preallocated temporaries (no per-frame allocations in update)
  const vA = new THREE.Vector3(), vN = new THREE.Vector3(), vX = new THREE.Vector3(), vS = new THREE.Vector3();

  function setSize(sourceWidth, sourceHeight) {
    W = Math.max(1, sourceWidth | 0); H = Math.max(1, sourceHeight | 0);
    const k = Math.min(1, MAX_BUFFER / Math.max(W, H));
    renderer.setSize(Math.round(W * k), Math.round(H * k), false);
    const depth = 8 * Math.max(W, H) + 1000;
    camera.left = 0; camera.right = W; camera.top = 0; camera.bottom = -H;
    camera.position.set(0, 0, depth);
    camera.near = 1; camera.far = depth * 2;
    camera.updateProjectionMatrix();
  }
  setSize(W, H);

  function setRing(s) {
    spec = s || null;
    if (spec && spec.custom) {
      // photo ring: the picture (ImageData-like, straight alpha) becomes one texture; params are cheap to change
      setCustomTexture(spec.custom.image || null);
      specKey = 'custom|' + (spec.id || '') + '|' + JSON.stringify(spec.custom.params || {});
    } else specKey = spec ? JSON.stringify(spec) : '';
    builtKey = ''; // force rebuild on next update
  }

  let builtInner = NaN, builtFinger = NaN;
  function rebuild(fingerDiameterMm, fit) {
    const inner = fingerDiameterMm * fit;
    // cheap per-frame check first (no string building every frame)
    if (builtKey && Math.abs(inner - builtInner) < 0.005 && Math.abs(fingerDiameterMm - builtFinger) < 0.005) return;
    const key = specKey + '|' + inner.toFixed(2) + '|' + fingerDiameterMm.toFixed(2);
    builtInner = inner; builtFinger = fingerDiameterMm;
    if (key === builtKey) return;
    builtKey = key;
    if (ring) { root.remove(ring); disposeObject(ring); ring = null; }
    custom.group.visible = false;
    if (!spec) return;
    let foot;
    if (spec.custom) {
      foot = layoutCustom(spec.custom.params || {}, fingerDiameterMm, fit);
      custom.group.visible = !!custom.tex;
    } else {
      ring = applyEnvironment(buildRing(spec, inner), renderer);
      root.add(ring);
      // footprint along the finger (double / chevron / bypass bands are wider than bandWidthMm)
      foot = typeof ringFootprintMm === 'function' ? ringFootprintMm(spec) : spec.bandWidthMm;
    }
    const rf = fingerDiameterMm / 2;
    const halfLen = Math.max(foot * 0.5 + 6, fingerDiameterMm * 1.3);
    occluder.scale.set(rf * OCCLUDER_SCALE, halfLen * 2, rf * OCCLUDER_SCALE);
    const shadowHalf = foot * 0.5 + 4.0;
    shadow.scale.set(rf * SHADOW_SCALE, shadowHalf * 2, rf * SHADOW_SCALE);
    // shader works in the geometry's unit space: y in [-0.5, 0.5] -> convert band half-width / falloff
    shadowMat.uniforms.halfWidth.value = (foot * 0.5 - 0.15) / (shadowHalf * 2);
    shadowMat.uniforms.falloff.value = 1.3 / (shadowHalf * 2);
    // a photo ring band sits a little off the skin: its shadow is softer and lighter
    shadowMat.uniforms.strength.value = spec.custom ? 0.34 : 0.42;
    if (spec.custom) shadow.position.y = (spec.custom.params?.along || 0); else shadow.position.y = 0;
    info.innerDiameterMm = inner;
  }

  function update(pose, opts = {}) {
    const fingerDiameterMm = opts.fingerDiameterMm > 0 ? opts.fingerDiameterMm : 17.0;
    const fit = FIT_BASE * (opts.fitEase > 0 ? opts.fitEase : 1.0);
    const ok = !!(pose && spec && pose.widthPx > 0 && pose.axis && pose.normal && pose.center);
    if (ok) {
      rebuild(fingerDiameterMm, fit);
      // image space -> three: flip y and z
      vA.set(pose.axis[0], -pose.axis[1], -(pose.axis[2] || 0));
      if (vA.lengthSq() < 1e-12) vA.set(0, 1, 0);
      vA.normalize();
      // a finger lying flat in the picture would show the band as a straight bar; real hand photos almost always
      // see the finger tip slightly away from the camera, so the band reads as an arc. Smoothly add that tilt when
      // the measured one is small (monotonic in the measured z, so live tracking never jumps).
      {
        // tip away (z <= 0): at least VIEW_TILT; tip clearly towards the camera (z >= VIEW_TILT_KEEP, e.g. a hand
        // held up to a front camera) is kept as measured, so the ring is never seen from the wrong side; linear
        // (continuous, monotonic) in between
        const z = vA.z, s0 = VIEW_TILT;
        const zt = z <= 0 ? -Math.sqrt(z * z + s0 * s0) : z >= VIEW_TILT_KEEP ? z : -s0 + z * (VIEW_TILT_KEEP + s0) / VIEW_TILT_KEEP;
        const xy = Math.hypot(vA.x, vA.y);
        if (xy > 1e-6) {
          const k = Math.sqrt(Math.max(0, 1 - zt * zt)) / xy;
          vA.set(vA.x * k, vA.y * k, zt);
        }
      }
      vN.set(pose.normal[0], -pose.normal[1], -(pose.normal[2] || 0));
      // Gram-Schmidt: normal ⟂ axis
      vN.addScaledVector(vA, -vN.dot(vA));
      if (vN.lengthSq() < 1e-10) {
        // degenerate: pick any perpendicular, preferring toward the camera
        vN.set(0, 0, 1).addScaledVector(vA, -vA.z);
        if (vN.lengthSq() < 1e-10) vN.set(1, 0, 0).addScaledVector(vA, -vA.x);
      }
      vN.normalize();
      vX.crossVectors(vA, vN); // X = Y × Z
      const pxPerMm = pose.widthPx / fingerDiameterMm;
      vS.set(pxPerMm, pxPerMm, pxPerMm);
      root.matrix.makeBasis(vX, vA, vN).scale(vS).setPosition(pose.center.x, -pose.center.y, 0);
      root.matrixWorldNeedsUpdate = true;
      root.visible = true;
      // metal reflects the finger (skin tone) for reflection directions along the finger axis (view space == world here)
      setSkinReflection(vA.x, vA.y, vA.z, SKIN_REFLECTION);
      if (spec.custom && custom.group.visible) {
        // camera direction (world +Z) in the custom group's frame: root basis rows, then undo the group's turn about Y
        const ph = custom.group.rotation.y, tx = custom.group.rotation.x;
        const dx = vX.z, dy0 = vA.z, dz0 = vN.z;
        const dy = dy0 * Math.cos(tx) + dz0 * Math.sin(tx), dz = -dy0 * Math.sin(tx) + dz0 * Math.cos(tx);
        const lz = dx * Math.sin(ph) + dz * Math.cos(ph);
        let d = Math.atan2(lz, dy) - custom.phi0;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        custom.pivot.rotation.x = custom.faceOn ? Math.max(-1.2, Math.min(1.2, d)) * CUSTOM_HEAD_FACE : 0;
        const L = opts.light;
        if (L && L.length === 3) customGain.set(L[0], L[1], L[2]); else customGain.set(1, 1, 1);
        custom.bandMat.uniforms.uGain.value.copy(customGain);
        custom.cardMat.uniforms.uGain.value.copy(customGain);
      }
      info.pxPerMm = pxPerMm;
      info.visible = true;
    } else {
      root.visible = false;
      info.visible = false;
    }
    renderer.render(scene, camera);
  }

  function getInfo() {
    const out = { pxPerMm: info.pxPerMm, innerDiameterMm: info.innerDiameterMm, visible: info.visible };
    if (spec?.custom && custom.info) out.custom = { ...custom.info };
    return out;
  }

  function dispose() {
    if (ring) { disposeObject(ring); ring = null; }
    occGeo.dispose(); occMat.dispose(); shadowGeo.dispose(); shadowMat.dispose();
    custom.tex?.dispose(); custom.bandGeo.dispose(); custom.cardGeo.dispose(); custom.bandMat.dispose(); custom.cardMat.dispose();
    disposeEnvironments(renderer);
    renderer.dispose();
  }

  return { setSize, setRing, update, getInfo, dispose, renderer, three: { scene, camera, root } };
}
