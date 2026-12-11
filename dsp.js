// Turns an FFT spectrum (dB per bin) into 8 column heights (0..8).
(function (root) {
  'use strict';
  const COLUMNS = 8;
  function edges(lo = 40, hi = 14000) {
    return Array.from({ length: COLUMNS + 1 }, (_, i) => lo * Math.pow(hi / lo, i / COLUMNS));
  }
  class Analyzer {
    constructor(sampleRate, fftSize) {
      const hz = sampleRate / fftSize;
      const e = edges();
      this.ranges = [];
      for (let i = 0; i < COLUMNS; i++) {
        const a = Math.max(1, Math.round(e[i] / hz));
        const b = Math.min(fftSize / 2, Math.max(a + 1, Math.round(e[i + 1] / hz)));
        this.ranges.push([a, b]);
      }
      this.levels = new Array(COLUMNS).fill(0);
      this.peak = -30; // auto-gain reference, dB
    }
    // sensitivity: 0.5..2, fall: columns lost per second, dt: seconds
    process(db, { sensitivity = 1, fall = 24, dt = 0.02 } = {}) {
      const raw = this.ranges.map(([a, b], i) => {
        let m = -140;
        for (let k = a; k < b; k++) if (db[k] > m) m = db[k];
        return m + i * 2.5; // music loses energy as pitch rises; tilt it back
      });
      const loudest = Math.max(...raw);
      this.peak = Math.max(loudest, this.peak - 6 * dt, -50);
      const floor = this.peak - 36;
      return raw.map((v, i) => {
        let t = loudest < -75 ? 0 : (v - floor) / 36; // silence gate
        t = Math.max(0, Math.min(1, t));
        const target = Math.min(8, Math.pow(t, 1.6) * 8 * sensitivity);
        this.levels[i] = Math.max(target, this.levels[i] - fall * dt, 0);
        return Math.round(this.levels[i]);
      });
    }
  }
  const api = { Analyzer, edges, COLUMNS };
  root.DSP = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
