// js/scene.js — transparent Three.js overlay that poses a ring on a finger (Agent B)
// Orthographic camera in source pixels. Image space (+x right, +y down, +z away from camera) -> three
// (+x right, +y up, +z toward camera) by flipping y and z: three = (x, -y, -z). Two flips = a proper rotation,
// so handedness is preserved.
import * as THREE from 'three';
import { buildRing, getEnvironment, applyEnvironment, addStudioLights, disposeObject, disposeEnvironments, setSkinReflection, ringFootprintMm } from './rings.js';

const FIT_BASE = 1.02;          // ring inner diameter = finger width × 1.02 × fitEase (a ring is a hair bigger than the finger)
const OCCLUDER_SCALE = 0.975;   // occluder radius relative to finger radius (keeps it safely inside the ring)
const SHADOW_SCALE = 0.99;      // contact-shadow shell radius relative to finger radius (in front of occluder)
const MAX_BUFFER = 2048;        // cap on drawing-buffer long side
const SKIN_REFLECTION = 0.5;    // how strongly polished metal mirrors the finger along the finger axis (0..1)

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
    specKey = spec ? JSON.stringify(spec) : '';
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
    if (!spec) return;
    ring = applyEnvironment(buildRing(spec, inner), renderer);
    root.add(ring);
    const rf = fingerDiameterMm / 2;
    // footprint along the finger (double / chevron / bypass bands are wider than bandWidthMm)
    const foot = typeof ringFootprintMm === 'function' ? ringFootprintMm(spec) : spec.bandWidthMm;
    const halfLen = Math.max(foot * 0.5 + 6, fingerDiameterMm * 1.3);
    occluder.scale.set(rf * OCCLUDER_SCALE, halfLen * 2, rf * OCCLUDER_SCALE);
    const shadowHalf = foot * 0.5 + 4.0;
    shadow.scale.set(rf * SHADOW_SCALE, shadowHalf * 2, rf * SHADOW_SCALE);
    // shader works in the geometry's unit space: y in [-0.5, 0.5] -> convert band half-width / falloff
    shadowMat.uniforms.halfWidth.value = (foot * 0.5 - 0.15) / (shadowHalf * 2);
    shadowMat.uniforms.falloff.value = 1.3 / (shadowHalf * 2);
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
      info.pxPerMm = pxPerMm;
      info.visible = true;
    } else {
      root.visible = false;
      info.visible = false;
    }
    renderer.render(scene, camera);
  }

  function getInfo() {
    return { pxPerMm: info.pxPerMm, innerDiameterMm: info.innerDiameterMm, visible: info.visible };
  }

  function dispose() {
    if (ring) { disposeObject(ring); ring = null; }
    occGeo.dispose(); occMat.dispose(); shadowGeo.dispose(); shadowMat.dispose();
    disposeEnvironments(renderer);
    renderer.dispose();
  }

  return { setSize, setRing, update, getInfo, dispose, renderer, three: { scene, camera, root } };
}
