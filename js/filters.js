// js/filters.js — temporal filters (Agent A)
//
// One Euro filter (Casiez, Roussel, Vogel 2012): an adaptive low-pass filter whose cutoff frequency
// rises with the signal's speed, so slow motion is smoothed hard (no jitter) and fast motion has low lag.
//   minCutoff : cutoff (Hz) at zero speed  -> lower = smoother when still
//   beta      : speed coefficient          -> higher = less lag when moving
//   dCutoff   : cutoff (Hz) for the derivative estimate
// Time is given in milliseconds (same as the tracker's timestampMs).

function alpha(cutoffHz, dtSec) {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
}

export class OneEuroFilter {
  constructor({ minCutoff = 1.0, beta = 0.0, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.x = null; // last filtered value
    this.dx = 0; // last filtered derivative (units / s)
    this.t = null; // last timestamp (ms)
  }

  /** Filter one scalar sample taken at time `tMs` (ms). Returns the filtered value. */
  filter(value, tMs) {
    if (this.x === null || !Number.isFinite(this.x)) {
      this.x = value;
      this.dx = 0;
      this.t = tMs;
      return value;
    }
    let dt = (tMs - this.t) / 1000;
    if (!(dt > 0) || dt > 1) dt = 1 / 30; // non-monotonic or long gap: assume one nominal frame
    this.t = tMs;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/**
 * One Euro filter for a fixed-length vector. The speed used for the adaptive cutoff is the
 * magnitude of the vector derivative (so all components share one cutoff and the direction of a
 * unit vector is not distorted component-wise).
 */
export class OneEuroVector {
  constructor(n, { minCutoff = 1.0, beta = 0.0, dCutoff = 1.0 } = {}) {
    this.n = n;
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.x = null;
    this.dx = new Float64Array(this.n);
    this.t = null;
  }

  /** @param {ArrayLike<number>} v  @param {number} tMs  @returns {number[]} */
  filter(v, tMs) {
    const n = this.n;
    if (this.x === null) {
      this.x = Array.from({ length: n }, (_, i) => v[i]);
      this.dx.fill(0);
      this.t = tMs;
      return this.x.slice();
    }
    let dt = (tMs - this.t) / 1000;
    if (!(dt > 0) || dt > 1) dt = 1 / 30;
    this.t = tMs;
    const ad = alpha(this.dCutoff, dt);
    let speed2 = 0;
    for (let i = 0; i < n; i++) {
      const raw = (v[i] - this.x[i]) / dt;
      this.dx[i] += ad * (raw - this.dx[i]);
      speed2 += this.dx[i] * this.dx[i];
    }
    const a = alpha(this.minCutoff + this.beta * Math.sqrt(speed2), dt);
    for (let i = 0; i < n; i++) this.x[i] += a * (v[i] - this.x[i]);
    return this.x.slice();
  }
}
