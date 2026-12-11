(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const P = globalThis.Protocol;
  const F = globalThis.Features;
  const SAVE_KEY = 'fun60-original-lighting';
  const PRESET_KEY = 'fun60-presets', LAST_KEY = 'fun60-settings';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let device = null, original = null, active = false;
  let audioCtx = null, analyser = null, stream = null, dsp = null, spectrum = null, demo = false;
  let testUntil = 0, ledTimer = null;
  let video = null, rgb = [0, 0, 0], timerStart = 0, silentSince = null;
  let inputs = [], depthOn = false, meter = new F.TypingMeter(), lastKey = null;
  const keyNames = new Map();
  let bassAvg = 0, lastColorShift = 0;
  let sending = false, lastTick = performance.now(), lastSend = 0;
  let columns = new Array(8).fill(0);
  let queue = Promise.resolve(); // one HID transaction at a time

  const status = (msg) => { $('status').textContent = msg; };
  const isDongle = () => $('link').value === 'dongle';
  const locked = (fn) => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };
  const send = (p) => device.sendFeatureReport(0, p);

  async function ask(cmd) {
    return locked(async () => {
      await send(P.query(cmd));
      for (let i = 0; i < 6; i++) {
        await sleep(isDongle() ? 250 : 80);
        if (isDongle()) await send(P.query(P.CMD.DONGLE_FLUSH));
        const view = await device.receiveFeatureReport(0);
        const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
        if (P.payload(bytes, cmd)) return bytes;
      }
      return null;
    });
  }

  async function connect() {
    if (!navigator.hid) return status('This browser has no WebHID. Use desktop Chrome or Edge.');
    const picked = await navigator.hid.requestDevice({ filters: [{ vendorId: P.VENDOR_ID }] });
    if (!picked.length) return status('No keyboard chosen. If the list was empty, see Troubleshooting in the README.');
    const isConfig = (d) => (d.collections || []).some((c) => c.usagePage === 0xffff && c.usage === 0x02);
    const config = picked.find(isConfig) || picked.find((d) => !d.collections);
    if (!config) return status('That entry has no settings interface. Press Connect and pick the other one.');
    if (active) await stop();
    if (depthOn) { $('viewer').checked = false; await syncDepth(); }
    device = config;
    if (!device.opened) await device.open();
    // Key travel arrives on a sibling interface of the same product.
    inputs = [];
    const granted = navigator.hid.getDevices ? await navigator.hid.getDevices() : picked;
    for (const d of new Set([...picked, ...granted])) {
      if (d.vendorId !== device.vendorId || d.productId !== device.productId) continue;
      try {
        if (!d.opened) await d.open();
        d.oninputreport = onInput;
        inputs.push(d);
      } catch {} // protected interfaces (the typing one) cannot be opened, which is fine
    }
    $('link').value = P.DONGLE_PIDS.includes(device.productId) ? 'dongle' : 'wired';
    const id = `${device.productName || 'keyboard'} (PID 0x${device.productId.toString(16)})`;
    const version = await ask(P.CMD.GET_VERSION);
    const info = version ? Array.from(version.slice(0, 10), (b) => b.toString(16).padStart(2, '0')).join(' ') : 'no reply';
    $('info').textContent = `${id} · version reply: ${info}`;
    status('Connected. Pick an audio source, then press Start.');
    $('start').disabled = $('restore').disabled = $('applyEffect').disabled = $('viewer').disabled = false;
  }

  const solidColor = () => ($('colorMode').value === 'rainbow' ? null : $('color').value);
  function musicLed() {
    const led = P.musicLed({
      style: Number($('style').value), brightness: Number($('brightness').value),
      color: solidColor(), speed: original.speed,
    });
    return $('mode').value === 'screen' ? { ...led, mode: P.MODE_SCREEN, option: 7 } : led;
  }

  function savedLighting() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
  }

  async function startKeyboard() {
    const reply = await ask(P.CMD.GET_LED);
    const current = reply && P.parseLed(reply);
    // Never change lighting we cannot read back and restore.
    if (!current) throw new Error('Could not read the current lighting, so nothing was changed.');
    // If a previous session died in music mode, keep the older saved setting.
    original = ([P.MODE_MUSIC_BARS, P.MODE_SCREEN].includes(current.mode) && savedLighting()) || current;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(original)); } catch {}
    await locked(() => send(P.setLed(musicLed())));
    await sleep(isDongle() ? 600 : 250);
    active = true;
  }

  async function stopKeyboard() {
    active = false;
    const target = original || savedLighting();
    if (!device || !target) return false;
    await locked(() => send(P.setLed(target)));
    return true;
  }

  async function openAudio() {
    closeAudio();
    const mode = $('mode').value;
    if (mode === 'screen') {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      video = document.createElement('video');
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      stream.getVideoTracks()[0].onended = () => stop('Screen sharing ended.');
      return;
    }
    if (mode !== 'audio') return;
    const source = $('source').value;
    demo = source === 'demo';
    if (demo) return;
    if (source === 'system') {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true, systemAudio: 'include' });
    } else {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    }
    if (!stream.getAudioTracks().length) {
      closeAudio();
      throw new Error('No audio was shared. Choose again and tick "Share audio".');
    }
    audioCtx = new AudioContext();
    await audioCtx.resume();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    audioCtx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(analyser);
    spectrum = new Float32Array(analyser.frequencyBinCount);
    dsp = new DSP.Analyzer(audioCtx.sampleRate, analyser.fftSize);
    stream.getAudioTracks()[0].onended = () => stop('Audio sharing ended.');
  }

  function closeAudio() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (audioCtx) audioCtx.close();
    stream = audioCtx = analyser = video = null;
    silentSince = null;
    demo = false;
    columns = new Array(8).fill(0);
  }

  async function start() {
    $('start').disabled = true;
    try {
      await openAudio(); // first: screen sharing needs the click that is still "fresh"
      await startKeyboard();
      timerStart = performance.now();
      meter = new F.TypingMeter();
      lastColorShift = performance.now();
      $('stop').disabled = false;
      $('mode').disabled = $('source').disabled = true;
      await syncDepth();
      status('Running. You can switch to other apps; keep this tab open.');
    } catch (err) {
      closeAudio();
      await stopKeyboard().catch(() => {});
      $('start').disabled = false;
      $('mode').disabled = $('source').disabled = false;
      status(err.message);
    }
  }

  async function stop(message) {
    closeAudio();
    $('stop').disabled = true;
    $('start').disabled = !device;
    $('mode').disabled = $('source').disabled = false;
    try {
      const restored = await stopKeyboard();
      await syncDepth();
      status((typeof message === 'string' ? message + ' ' : '') + (restored ? 'Previous lighting restored.' : ''));
    } catch (err) {
      status('Could not restore lighting: ' + err.message + '. Reconnect and press Restore.');
    }
  }

  function modeColumns(now, dt) {
    const mode = $('mode').value;
    if (mode === 'anim') return F.animation($('anim').value, now / 1000);
    if (mode === 'typing') return meter.columns(dt);
    if (mode === 'timer') {
      const total = Math.max(1, Number($('minutes').value) || 25) * 60;
      const elapsed = active ? (now - timerStart) / 1000 : 0;
      const left = Math.max(0, Math.ceil(total - elapsed));
      $('timeLeft').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      return F.timerColumns(elapsed, total);
    }
    if (analyser) {
      analyser.getFloatFrequencyData(spectrum);
      const heights = dsp.process(spectrum, { sensitivity: Number($('sensitivity').value), dt });
      if (heights.some(Boolean)) silentSince = null;
      else silentSince = silentSince || now;
      autoColor(heights, now);
      const idle = $('idle').checked && silentSince && now - silentSince > 5000;
      return idle ? F.animation($('anim').value, now / 1000) : heights;
    }
    if (demo) return F.animation('wave', now / 1000);
    return new Array(8).fill(0);
  }

  // Every colour change is a flash write, so at most one per minute, landing on a bass hit.
  function autoColor(heights, now) {
    const bass = (heights[0] + heights[1]) / 2;
    const beat = bass > 4 && bass > bassAvg + 2;
    bassAvg += (bass - bassAvg) * 0.05;
    if (!active || $('colorMode').value !== 'auto' || !beat || now - lastColorShift < 60000) return;
    lastColorShift = now;
    shiftColor();
  }
  function shiftColor() {
    const palette = ['#ff0040', '#ff8000', '#ffe000', '#00ff60', '#00c8ff', '#4040ff', '#c000ff'];
    $('color').value = palette[(palette.indexOf($('color').value) + 1) % palette.length];
    applyLighting();
  }

  const shrink = document.createElement('canvas');
  shrink.width = 32;
  shrink.height = 18;
  function readScreen() {
    if (!video || video.readyState < 2) return;
    const g = shrink.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, 0, 0, 32, 18);
    const next = F.screenAverage(g.getImageData(0, 0, 32, 18).data);
    rgb = rgb.map((v, i) => Math.round(v + (next[i] - v) * 0.5));
  }

  function tick() {
    const now = performance.now();
    const dt = Math.min(0.25, (now - lastTick) / 1000);
    lastTick = now;
    const screen = $('mode').value === 'screen';
    const testing = !screen && now < testUntil;
    if (!screen) columns = testing ? new Array(8).fill(8) : modeColumns(now, dt);
    const top = testing ? 12 : Number($('height').value);
    const gap = screen || isDongle() ? 50 : 20;
    if (!sending && now - lastSend >= gap - 4) {
      if (screen) readScreen();
      if (!active) return;
      sending = true;
      lastSend = now;
      const frame = screen ? P.screenColor(...rgb) : P.audio(columns, isDongle(), top);
      locked(() => (active ? send(frame) : null))
        .catch((err) => { active = false; status('Keyboard stopped responding: ' + err.message); })
        .finally(() => { sending = false; });
    }
  }

  // ---- key travel ----
  function onInput(event) {
    const d = event.data;
    const hit = P.parseDepth(event.reportId, new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
    if (!hit) return;
    meter.depth(hit.key, hit.depth);
    if (hit.depth / meter.maxDepth > 0.15) lastKey = hit.key;
  }
  async function syncDepth() {
    const want = Boolean(device) && ($('viewer').checked || (active && $('mode').value === 'typing'));
    if (want === depthOn) return;
    depthOn = want;
    if (!want) meter.keys.clear();
    await locked(() => send(P.depthReport(want)));
  }
  // Key numbers get names from whatever is typed while this page is focused.
  addEventListener('keydown', (e) => {
    if (depthOn && lastKey !== null && !e.repeat) keyNames.set(lastKey, e.code.replace(/^(Key|Digit)/, ''));
  });
  function drawViewer() {
    if (!$('viewer').checked) { $('keys').textContent = ''; return; }
    const pressed = [...meter.keys].filter(([, k]) => k.depth > 0).sort((a, b) => a[0] - b[0]);
    $('keys').replaceChildren(...pressed.map(([id, k]) => {
      const row = document.createElement('div'), bar = document.createElement('meter');
      bar.max = meter.maxDepth;
      bar.value = k.depth;
      row.append(`${keyNames.get(id) || 'key ' + id} `, bar, ` ${Math.round((100 * k.depth) / meter.maxDepth)}% (raw ${k.depth})`);
      return row;
    }));
    if (!pressed.length) $('keys').textContent = 'Press a key. Percentages are relative to the deepest press seen.';
  }

  // A worker timer keeps running at full speed when the tab is in the background.
  function startClock() {
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 20)'], { type: 'text/javascript' }));
      new Worker(url).onmessage = tick;
    } catch {
      setInterval(tick, 20);
    }
  }

  // On-screen approximation of the bars on a 60% board.
  function draw() {
    const canvas = $('preview'), g = canvas.getContext('2d');
    const rows = 5, w = canvas.width / 8, h = canvas.height / rows;
    g.clearRect(0, 0, canvas.width, canvas.height);
    drawViewer();
    if ($('mode').value === 'screen') {
      g.fillStyle = `rgb(${rgb})`;
      g.fillRect(0, 0, canvas.width, canvas.height);
      return requestAnimationFrame(draw);
    }
    for (let c = 0; c < 8; c++) {
      const lit = Math.round((columns[c] / 8) * rows);
      for (let r = 0; r < rows; r++) {
        g.fillStyle = r < lit ? (solidColor() || `hsl(${c * 40}, 90%, 58%)`) : '#252a33';
        g.fillRect(c * w + 3, canvas.height - (r + 1) * h + 3, w - 6, h - 6);
      }
    }
    requestAnimationFrame(draw);
  }

  $('connect').onclick = () => connect().catch((e) => status('Connect failed: ' + e.message));
  $('start').onclick = start;
  $('stop').onclick = () => stop();
  $('restore').onclick = () => stop();
  // Each lighting write is saved to the keyboard's flash, so wait for the choice to settle.
  function applyLighting() {
    clearTimeout(ledTimer);
    ledTimer = setTimeout(() => {
      if (active) locked(() => (active ? send(P.setLed(musicLed())) : null)).catch((e) => status(e.message));
    }, 400);
  }
  for (const id of ['style', 'brightness', 'colorMode', 'color']) $(id).onchange = applyLighting;
  $('color').addEventListener('change', () => { $('colorMode').value = 'solid'; });
  $('test').onclick = () => {
    if (!active) return status('Press Start first, then run the top row test.');
    testUntil = performance.now() + 5000;
    status('Full height for 5 seconds: check whether the number row lights up.');
  };
  // ---- presets ----
  const FIELDS = ['mode', 'source', 'style', 'colorMode', 'color', 'brightness', 'sensitivity', 'height', 'anim', 'idle', 'minutes'];
  const BUILTIN = {
    Gaming: { mode: 'audio', style: '0', colorMode: 'solid', color: '#ff0040', brightness: '4', sensitivity: '1.4', idle: false },
    Chill: { mode: 'anim', anim: 'breathe', style: '0', colorMode: 'solid', color: '#00c8ff', brightness: '2' },
    Pomodoro: { mode: 'timer', style: '0', minutes: '25', colorMode: 'solid', color: '#ff8000' },
    Break: { mode: 'timer', style: '0', minutes: '5', colorMode: 'solid', color: '#00ff60' },
  };
  const load = (key) => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const snapshot = () => Object.fromEntries(FIELDS.map((id) => [id, id === 'idle' ? $(id).checked : $(id).value]));
  function applySettings(values) {
    for (const id of FIELDS) {
      if (!(id in values) || $(id).disabled) continue;
      if (id === 'idle') $(id).checked = values[id];
      else $(id).value = values[id];
    }
    showMode();
    applyLighting();
  }
  function listPresets() {
    const names = Object.keys({ ...BUILTIN, ...load(PRESET_KEY) });
    $('preset').replaceChildren(new Option('Choose a preset', ''), ...names.map((n) => new Option(n, n)));
  }
  $('preset').onchange = () => {
    const found = { ...BUILTIN, ...load(PRESET_KEY) }[$('preset').value];
    if (found) applySettings(found);
    if (found && active) status('Preset applied. To switch what is shown, press Stop, pick it again, then Start.');
  };
  $('savePreset').onclick = () => {
    const name = $('presetName').value.trim();
    if (!name) return status('Type a name for the preset first.');
    save(PRESET_KEY, { ...load(PRESET_KEY), [name]: snapshot() });
    listPresets();
    status(`Saved preset "${name}".`);
  };

  function showMode() {
    for (const el of document.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes($('mode').value);
  }
  $('mode').addEventListener('change', showMode);
  for (const id of FIELDS) $(id).addEventListener('change', () => save(LAST_KEY, snapshot()));
  $('viewer').onchange = () => syncDepth().catch((e) => status(e.message));

  // ---- built-in effects ----
  $('applyEffect').onclick = async () => {
    try {
      if (active) await stop();
      const led = P.effectLed({
        mode: Number($('effect').value), speed: Number($('fxSpeed').value),
        brightness: Number($('fxBrightness').value), color: $('fxRainbow').checked ? null : $('fxColor').value,
      });
      await locked(() => send(P.setLed(led)));
      original = null; // this is now the lighting to keep
      try { localStorage.removeItem(SAVE_KEY); } catch {}
      status('Effect applied. It stays on the keyboard.');
    } catch (err) {
      status('Could not apply the effect: ' + err.message);
    }
  };
  const EFFECTS = ['Off', 'Constant', 'Breathing', 'Neon', 'Wave', 'Ripple', 'Raindrop', 'Snake', 'Reactive',
    'Converge', 'Sine wave', 'Kaleidoscope', 'Line wave', null, 'Laser', 'Circle wave', 'Rainbow', 'Rain down',
    'Meteor', 'Reactive off', null, null, null, 'Train', 'Fireworks'];
  EFFECTS.forEach((name, i) => name && $('effect').add(new Option(name, i)));

  listPresets();
  applySettings(load(LAST_KEY));

  addEventListener('pagehide', () => {
    if (depthOn) device.sendFeatureReport(0, P.depthReport(false));
    if (active && device && original) { active = false; device.sendFeatureReport(0, P.setLed(original)); }
  });
  startClock();
  draw();
})();
