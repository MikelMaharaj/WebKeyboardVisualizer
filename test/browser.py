# End-to-end run in headless Chromium against a fake keyboard (pip install playwright).
import pathlib
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
FAKE = """
window.sent = [];
let last = null;
const dev = { opened: false, productId: 0x5030, productName: 'Fake FUN60',
  async open() { this.opened = true; },
  async sendFeatureReport(id, d) { last = d[0]; window.sent.push([...d]); },
  async receiveFeatureReport() {
    const r = new Uint8Array(64);
    if (last === 0x87) r.set([0x87, 4, 2, 3, 0x07, 10, 20, 30]);
    if (last === 0x8f) r.set([0x8f, 1, 2, 3, 4]);
    return new DataView(r.buffer);
  } };
Object.defineProperty(navigator, 'hid', { value: { requestDevice: async () => [dev] } });
"""

FAKE_SCREEN = """
window.press = (key, depth) => dev.oninputreport({ reportId: 5,
  data: new DataView(Uint8Array.from([0x1b, depth & 255, depth >> 8, key]).buffer) });
navigator.mediaDevices.getDisplayMedia = async () => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const g = c.getContext('2d');
  setInterval(() => { g.fillStyle = '#ff0000'; g.fillRect(0, 0, 64, 36); }, 30);
  return c.captureStream(30);
};
"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 700, 'height': 720})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.add_init_script(FAKE)
    page.goto((root / 'index.html').as_uri())
    page.click('#connect')
    page.wait_for_selector('#start:not([disabled])')
    page.select_option('#source', 'demo')
    page.click('#start')
    page.wait_for_timeout(1500)
    page.screenshot(path='/tmp/claude-0/shot.png')
    page.fill('#color', '#ff0000')
    page.dispatch_event('#color', 'change')
    page.wait_for_timeout(800)
    changed = page.evaluate('window.sent.filter(s => s[0] === 7).pop()')
    assert changed[4:8] == [4, 255, 0, 0], changed[:9]
    assert page.input_value('#height') == '10'
    page.click('#test')
    page.wait_for_timeout(300)
    assert page.evaluate('window.sent.filter(s => s[0] === 13).pop().slice(8, 24)') == [6] * 16
    page.screenshot(path='/tmp/claude-0/shot2.png')
    page.click('#stop')
    page.wait_for_timeout(300)
    sent = page.evaluate('window.sent')
    frames = [s for s in sent if s[0] == 0x0d]
    leds = [s for s in sent if s[0] == 0x07]
    assert len(frames) > 30, len(frames)
    assert leds[0][1] == 22
    assert leds[-1][1:8] == [4, 2, 3, 7, 10, 20, 30], leds[-1][:9]
    assert sent[-1][0] == 0x07, 'nothing may follow the restore'
    assert {s[0] for s in sent} <= {0x07, 0x0d, 0x87, 0x8f}
    # Other modes, presets, effects and key travel
    page = browser.new_page(viewport={'width': 700, 'height': 900})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(FAKE + FAKE_SCREEN)
    page.goto((root / 'index.html').as_uri())
    page.click('#connect')
    page.wait_for_selector('#start:not([disabled])')
    last = lambda cmd: page.evaluate(f'window.sent.filter(s => s[0] === {cmd}).pop()')
    for mode in ['anim', 'timer', 'typing', 'screen']:
        page.evaluate('window.sent.length = 0')
        page.select_option('#mode', mode)
        page.click('#start')
        page.wait_for_selector('#stop:not([disabled])')
        if mode == 'typing':
            assert last(27)[1] == 1
            page.evaluate('window.press(5, 300)')
            page.wait_for_timeout(100)
            assert any(last(13)[8:24]), 'keypress did not reach the bars'
        page.wait_for_timeout(600)
        if mode == 'screen':
            assert last(7)[1] == 21
            assert last(14)[1:4] == [255, 0, 0], last(14)[:4]
            assert not last(13)
        else:
            assert last(7)[1] == 22 and last(13)
        page.click('#stop')
        page.wait_for_timeout(200)
        assert last(7)[1] == 4, mode
        if mode == 'typing':
            assert last(27)[1] == 0
    page.select_option('#mode', 'audio')
    page.select_option('#source', 'demo')
    page.select_option('#colorMode', 'auto')
    page.click('#start')
    page.wait_for_selector('#stop:not([disabled])')
    assert last(7)[4] & 15 == 4, 'auto color must use a solid color'
    page.click('#stop')
    page.wait_for_timeout(200)
    page.check('#viewer')
    page.evaluate('window.press(9, 200)')
    page.wait_for_timeout(200)
    assert 'key 9' in page.inner_text('#keys')
    page.uncheck('#viewer')
    page.wait_for_timeout(100)
    assert last(27)[1] == 0
    page.select_option('#effect', '5')
    page.click('#applyEffect')
    page.wait_for_timeout(100)
    assert last(7)[1:5] == [5, 2, 4, 8]
    page.select_option('#preset', 'Pomodoro')
    assert page.input_value('#mode') == 'timer' and page.input_value('#minutes') == '25'
    page.fill('#presetName', 'mine')
    page.click('#savePreset')
    assert 'mine' in page.inner_text('#preset')
    page.screenshot(path='/tmp/claude-0/shot3.png', full_page=True)
    page.close()
    # Microphone path with Chromium's fake audio device
    browser.close()
    browser = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    page = browser.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(FAKE)
    page.goto((root / 'index.html').as_uri())
    page.click('#connect')
    page.wait_for_selector('#start:not([disabled])')
    page.select_option('#source', 'mic')
    page.click('#start')
    page.wait_for_timeout(2500)
    status = page.inner_text('#status')
    lit = page.evaluate('window.sent.filter(s => s[0] === 13 && s.slice(8, 24).some(v => v)).length')
    browser.close()
    assert not errors, errors
    print('demo frames:', len(frames), '| mic status:', status, '| mic frames with signal:', lit)
    print('browser test passed')
