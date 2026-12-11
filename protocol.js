// Packets for RongYuan-firmware keyboards (MonsGeek/Akko).
// Layout from echtzeit-solutions/monsgeek-akko-linux docs/PROTOCOL.md.
(function (root) {
  'use strict';
  const VENDOR_ID = 0x3151;
  const DONGLE_PIDS = [0x5037, 0x5038, 0x503a];
  const MODE_MUSIC_BARS = 22;
  const MODE_SCREEN = 21;
  // The only commands this app can ever send. No keymap, calibration or firmware commands.
  const CMD = Object.freeze({
    SET_LED: 0x07, AUDIO: 0x0d, GET_LED: 0x87, GET_VERSION: 0x8f, DONGLE_FLUSH: 0xfc,
    SCREEN: 0x0e, DEPTH_REPORT: 0x1b,
  });

  function packet(cmd) {
    const p = new Uint8Array(64);
    p[0] = cmd;
    return p;
  }
  // Checksum over bytes [0, at), stored inverted at `at`.
  function seal(p, at) {
    let sum = 0;
    for (let i = 0; i < at; i++) sum += p[i];
    p[at] = 255 - (sum & 255);
    return p;
  }
  const query = (cmd) => seal(packet(cmd), 7);

  // led = {mode, speed, brightness, option, r, g, b}, raw wire values.
  function setLed(led) {
    const p = packet(CMD.SET_LED);
    p.set([led.mode, led.speed, led.brightness, led.option, led.r, led.g, led.b], 1);
    return seal(p, 8);
  }

  // Finds the echoed command; some platforms prefix the report ID (0).
  function payload(bytes, cmd) {
    if (bytes[0] === cmd) return bytes;
    if (bytes[0] === 0 && bytes[1] === cmd) return bytes.subarray(1);
    return null;
  }
  function parseLed(bytes) {
    const p = payload(bytes, CMD.GET_LED);
    if (!p || p[1] > 25) return null;
    return { mode: p[1], speed: p[2], brightness: p[3], option: p[4], r: p[5], g: p[6], b: p[7] };
  }

  // columns: 8 heights, 0..8. The firmware adds adjacent band pairs into one column.
  // top: band-pair sum sent for a full column. The M1 V5 notes say 8, but on the FUN60 Ultra
  // 8 stops one row short of the number row, so it can go up to 12.
  function bandsFromColumns(columns, top = 8, max = 6) {
    const bands = [];
    for (let i = 0; i < 8; i++) {
      const h = Math.max(0, Math.min(8, Math.round(columns[i] || 0)));
      const sum = Math.round((h * top) / 8);
      bands.push(Math.min(max, Math.ceil(sum / 2)), Math.min(max, Math.floor(sum / 2)));
    }
    return bands;
  }

  // Wired: 16 full bytes at offset 8, checksum at 7.
  // 2.4 GHz: nibble-packed from byte 1, no checksum.
  function audio(columns, dongle, top) {
    const bands = bandsFromColumns(columns, top, dongle ? 5 : 6);
    const p = packet(CMD.AUDIO);
    if (dongle) {
      for (let i = 0; i < 8; i++) p[1 + i] = (bands[2 * i + 1] << 4) | bands[2 * i];
      return p;
    }
    p.set(bands, 8);
    return seal(p, 7);
  }

  // color: '#rrggbb' for a solid colour, or null for the firmware rainbow.
  // Option low nibble 4 = use RGB, 7 = rainbow.
  function musicLed({ style, brightness, color, speed }) {
    const n = color ? parseInt(color.slice(1), 16) : 0;
    return {
      mode: MODE_MUSIC_BARS, speed, brightness, option: (style << 4) | (color ? 4 : 7),
      r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255,
    };
  }

  function screenColor(r, g, b) {
    const p = packet(CMD.SCREEN);
    p.set([r, g, b], 1);
    return seal(p, 7);
  }
  // Turns key travel reporting on or off.
  function depthReport(on) {
    const p = packet(CMD.DEPTH_REPORT);
    p[1] = on ? 1 : 0;
    return seal(p, 7);
  }
  // Input report 0x05 (ID already stripped by WebHID): [0x1B, depth lo, depth hi, key index]
  function parseDepth(reportId, bytes) {
    if (reportId !== 5 || bytes.length < 4 || bytes[0] !== CMD.DEPTH_REPORT) return null;
    return { depth: bytes[1] | (bytes[2] << 8), key: bytes[3] };
  }
  // Settings for a built-in effect. speed 0..4 (4 = fastest; inverted on the wire).
  function effectLed({ mode, speed, brightness, color }) {
    const n = color ? parseInt(color.slice(1), 16) : 0;
    return {
      mode, speed: 4 - speed, brightness, option: color ? 7 : 8,
      r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255,
    };
  }

  const api = {
    MODE_SCREEN, screenColor, depthReport, parseDepth, effectLed, VENDOR_ID, DONGLE_PIDS, MODE_MUSIC_BARS, CMD, query, setLed, parseLed, payload, bandsFromColumns, audio, musicLed };
  root.Protocol = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
