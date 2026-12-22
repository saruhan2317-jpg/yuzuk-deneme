// js/exact.js — maths for the exact ring size (screen used as a ruler). No DOM: unit-testable.
//
// Why this exists: a camera sees only the WIDTH of a finger. Fingers of equal width differ in depth, and the
// circumference with it (17 mm wide: depth ratio 0.80 -> TR 8, 0.95 -> TR 12), so no camera correction can be
// exact. A paper strip wrapped around the finger, or a ring that already fits, contains the circumference
// itself; the phone screen, checked once against an ISO/IEC 7810 card, is the ruler that reads it.
import { diameterToSize, clampSize, SIZE_MIN, SIZE_MAX } from './sizes.js?v=202612220522';

export const CARD_SHORT_MM = 53.98;
export const PX_PER_MM = { min: 3, max: 9, step: 0.01, fallback: 6.3 };
/** what the ruler can read, mm */
export const STRIP_MM = { min: 43, max: 72, step: 0.25, start: 54 };
export const RING_MM = { min: 14, max: 23, step: 0.05, start: 14 };
/** Estimated reading error of the inner circumference, mm: wrapping tightness + mark / inner edge read by eye. */
export const TOLERANCE_MM = { strip: 1, ring: 0.6 };

/**
 * First guess of CSS px per mm; the card check confirms or corrects it.
 * iPhones: 3x OLED models are 458–460 ppi, 2x models 326 ppi. Everything else: a typical phone value.
 */
export function guessPxPerMm({ iphone = false, dpr = 1 } = {}) {
  if (iphone) return dpr >= 3 ? 460 / 3 / 25.4 : 326 / 2 / 25.4;
  return PX_PER_MM.fallback;
}

/** A calibration holds only for the same screen and page zoom (iOS page zoom changes innerWidth, not dpr). */
export function screenKey({ w, h, dpr, innerWidth, touch, pinch = 1 }) {
  const zoom = (touch ? `|${innerWidth}` : '') + (Math.abs(pinch - 1) > 0.005 ? `|x${pinch.toFixed(2)}` : '');
  return `${Math.min(w, h)}x${Math.max(w, h)}@${dpr}${zoom}`;
}

const inside = (v, r) => Math.min(r.max, Math.max(r.min, v));
export const clampTo = inside;

/** @param {'strip'|'ring'} method  @param {number} mm strip length (= circumference) or ring inner diameter */
export function exactResult(method, mm, finger) {
  const circumferenceMm = method === 'ring' ? mm * Math.PI : mm;
  const diameterMm = circumferenceMm / Math.PI;
  const sizeExact = diameterToSize(diameterMm, false);
  const tol = TOLERANCE_MM[method];
  const sizeTR = clampSize(sizeExact);
  return {
    method, finger, circumferenceMm, diameterMm, sizeExact, sizeTR,
    range: [Math.min(sizeTR, clampSize(sizeExact - tol)), Math.max(sizeTR, clampSize(sizeExact + tol))],
    confidence: 'high', exact: true,
    clamped: Math.round(sizeExact) < SIZE_MIN || Math.round(sizeExact) > SIZE_MAX,
  };
}
