// Pure logic for the non-audio modes. Columns are 8 heights, 0..8.
(function (root) {
  'use strict';
  const flat = (v) => new Array(8).fill(v);

  function animation(kind, t) { // t in seconds
    if (kind === 'bounce') {
      const pos = Math.abs(((t * 6) % 14) - 7);
      return flat(0).map((_, i) => Math.max(0, Math.round(8 - Math.abs(i - pos) * 3)));
    }
    if (kind === 'breathe') return flat(Math.round(4 - 4 * Math.cos(t * 2)));
    return flat(0).map((_, i) => Math.round(4 + 3.5 * Math.sin(t * 3 + i * 0.8))); // wave
  }

  // Fills left to right; blinks when done.
  function timerColumns(elapsed, total) {
    if (elapsed >= total) return flat(Math.floor((elapsed - total) * 2) % 2 ? 0 : 8);
    const filled = (elapsed / total) * 8;
    return flat(0).map((_, i) => Math.round(Math.max(0, Math.min(1, filled - i)) * 8));
  }

  // Average colour of RGBA pixels, weighted toward saturated ones so grey UI does not wash it out.
  function screenAverage(px) {
    let r = 0, g = 0, b = 0, total = 0;
    for (let i = 0; i < px.length; i += 4) {
      const max = Math.max(px[i], px[i + 1], px[i + 2]);
      const min = Math.min(px[i], px[i + 1], px[i + 2]);
      const w = 0.05 + (max - min) / 255;
      r += px[i] * w; g += px[i + 1] * w; b += px[i + 2] * w; total += w;
    }
    return total ? [r, g, b].map((v) => Math.round(v / total)) : [0, 0, 0];
  }

  // Scrolling history of keystrokes: height = how deep, new presses enter on the right.
  class TypingMeter {
    constructor() { this.levels = flat(0); this.keys = new Map(); this.maxDepth = 1; }
    depth(key, depth) {
      this.maxDepth = Math.max(this.maxDepth, depth);
      const k = this.keys.get(key) || { down: false, depth: 0, level: 0 };
      k.depth = depth;
      const ratio = depth / this.maxDepth;
      if (!k.down && ratio > 0.15) {
        k.down = true;
        this.levels.shift();
        this.levels.push(0);
        k.level = 0;
        k.slot = 7;
        k.stamp = this.presses = (this.presses || 0) + 1;
      } else if (k.down && ratio < 0.08) {
        k.down = false;
      }
      if (k.down) {
        const slot = 7 - (this.presses - k.stamp); // follows its bar as it scrolls
        if (slot >= 0) this.levels[slot] = Math.max(this.levels[slot], ratio * 8);
      }
      this.keys.set(key, k);
    }
    columns(dt) {
      this.levels = this.levels.map((v) => Math.max(0, v - 3 * dt));
      return this.levels.map(Math.round);
    }
  }

  const api = { animation, timerColumns, screenAverage, TypingMeter };
  root.Features = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
