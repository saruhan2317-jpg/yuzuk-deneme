// Turkish ring size helpers (Agent C).
// Turkish sizing: size number N  ->  inner circumference = 40 + N mm,  inner diameter = circumference / π.

export const SIZE_MIN = 5;
export const SIZE_MAX = 30;
/** Diameter assumed when the customer picks "Bilmiyorum" (average adult finger). */
export const DEFAULT_DIAMETER_MM = 17.0;

export function sizeToCircumferenceMm(size) {
  return 40 + Number(size);
}

export function sizeToDiameterMm(size) {
  return sizeToCircumferenceMm(size) / Math.PI;
}

/** Nearest Turkish size for a given inner diameter (may be fractional before rounding). */
export function diameterToSize(diameterMm, round = true) {
  const s = diameterMm * Math.PI - 40;
  return round ? Math.round(s) : s;
}

/** All selectable sizes: [{ size, circumferenceMm, diameterMm }] */
export const SIZE_TABLE = Array.from({ length: SIZE_MAX - SIZE_MIN + 1 }, (_, i) => {
  const size = SIZE_MIN + i;
  return { size, circumferenceMm: sizeToCircumferenceMm(size), diameterMm: sizeToDiameterMm(size) };
});

export function clampSize(size) {
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size)));
}

/** size === null  => "Bilmiyorum" (estimate). */
export function fingerDiameterFor(size) {
  return size == null ? DEFAULT_DIAMETER_MM : sizeToDiameterMm(size);
}

const nf = (d) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const NF = [nf(0), nf(1), nf(2)];

/** Turkish decimal formatting, e.g. fmt(17.04, 1) -> "17,0" */
export function fmt(value, digits = 1) {
  if (value == null || !Number.isFinite(value)) return '–';
  return (NF[digits] || nf(digits)).format(value);
}
