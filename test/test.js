const assert = require('assert');
const P = require('../protocol.js');
const { Analyzer } = require('../dsp.js');

const q = P.query(0x87);
assert.strictEqual(q.length, 64);
assert.strictEqual(q[7], 255 - 0x87);

const led = { mode: 22, speed: 2, brightness: 4, option: 7, r: 1, g: 2, b: 3 };
const s = P.setLed(led);
assert.deepStrictEqual([...s.slice(0, 8)], [7, 22, 2, 4, 7, 1, 2, 3]);
assert.strictEqual(s[8], 255 - ((7 + 22 + 2 + 4 + 7 + 1 + 2 + 3) & 255));

const reply = Uint8Array.from([0x87, 22, 2, 4, 7, 1, 2, 3]);
assert.deepStrictEqual(P.parseLed(reply), led);
assert.deepStrictEqual(P.parseLed(Uint8Array.from([0, ...reply])), led);
assert.strictEqual(P.parseLed(new Uint8Array(64)), null);

const w = P.audio([8, 7, 0, 99, -3, 1, 2, 3], false);
assert.strictEqual(w[0], 0x0d);
assert.strictEqual(w[7], 0xf2);
assert.deepStrictEqual([...w.slice(8, 24)], [4,4, 4,3, 0,0, 4,4, 0,0, 1,0, 1,1, 2,1]);
const d = P.audio([8, 7, 0, 0, 0, 0, 0, 0], true);
assert.deepStrictEqual([...d.slice(0, 10)], [0x0d, 0x44, 0x34, 0, 0, 0, 0, 0, 0, 0]);

assert.deepStrictEqual([...P.audio(Array(8).fill(8), false, 12).slice(8, 24)], Array(16).fill(6));
assert.deepStrictEqual([...P.audio(Array(8).fill(8), true, 12).slice(1, 9)], Array(8).fill(0x55));
assert.deepStrictEqual([...P.audio(Array(8).fill(8), false, 10).slice(8, 10)], [5, 5]);
const solid = P.musicLed({ style: 1, brightness: 4, color: '#ff8001', speed: 2 });
assert.deepStrictEqual([solid.option, solid.r, solid.g, solid.b], [0x14, 255, 128, 1]);
assert.strictEqual(P.musicLed({ style: 2, brightness: 4, color: null, speed: 2 }).option, 0x27);

const a = new Analyzer(48000, 2048);
const silent = new Float32Array(1024).fill(-Infinity);
assert.deepStrictEqual(a.process(silent), [0,0,0,0,0,0,0,0]);
const tone = new Float32Array(1024).fill(-120);
tone[Math.round(1000 / (48000 / 2048))] = -20;
const cols = a.process(tone);
const best = cols.indexOf(Math.max(...cols));
assert.strictEqual(best, 4, `1 kHz landed in column ${best}: ${cols}`);
assert.ok(cols.every((v, i) => i === best || v === 0));
for (let i = 0; i < 100; i++) a.process(silent);
assert.deepStrictEqual(a.process(silent), [0,0,0,0,0,0,0,0]);
const F = require('../features.js');
const sc = P.screenColor(1, 2, 3);
assert.deepStrictEqual([...sc.slice(0, 8)], [14, 1, 2, 3, 0, 0, 0, 255 - 20]);
assert.deepStrictEqual([...P.depthReport(true).slice(0, 8)], [27, 1, 0, 0, 0, 0, 0, 255 - 28]);
assert.deepStrictEqual(P.parseDepth(5, Uint8Array.from([0x1b, 0x69, 0x01, 0x29])), { depth: 361, key: 41 });
assert.strictEqual(P.parseDepth(3, Uint8Array.from([0x1b, 1, 1, 1])), null);
assert.deepStrictEqual(P.effectLed({ mode: 4, speed: 4, brightness: 3, color: null }), { mode: 4, speed: 0, brightness: 3, option: 8, r: 0, g: 0, b: 0 });
for (const kind of ['wave', 'bounce', 'breathe'])
  for (let t = 0; t < 10; t += 0.1) assert.ok(F.animation(kind, t).every((v) => v >= 0 && v <= 8));
assert.deepStrictEqual(F.timerColumns(0, 60), Array(8).fill(0));
assert.deepStrictEqual(F.timerColumns(30, 60), [8, 8, 8, 8, 0, 0, 0, 0]);
assert.deepStrictEqual(F.timerColumns(60, 60), Array(8).fill(8));
assert.deepStrictEqual(F.screenAverage([255, 0, 0, 255, 255, 0, 0, 255]), [255, 0, 0]);
const m = new F.TypingMeter();
m.depth(1, 300); m.depth(1, 0); m.depth(2, 150); m.depth(2, 0);
assert.deepStrictEqual(m.columns(0), [0, 0, 0, 0, 0, 0, 8, 4]);
console.log('all tests passed');
