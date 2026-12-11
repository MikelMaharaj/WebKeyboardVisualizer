# FUN60 Visualizer

Unofficial open-source lighting and visualizer app for the MonsGeek FUN60 Ultra. Runs in the browser, no install, no firmware flashing.

**Status: tested on a Monsgeek fun60 Ultra keyboard.** The protocol was documented on a related board (MonsGeek M1 V5 HE, firmware v407). Please report whether it works on your FUN60 Ultra.

## Features
- **Show:** audio bars, animations, timer, typing meter, screen color sync (one color for the whole board).
- **Extras:** animate when silent, auto color shift, presets, built-in effect switcher, key travel viewer.
- Typing meter: each keypress adds a bar, taller for a deeper press. Key travel arrives only if your firmware reports it.
- Key travel viewer: keys show as numbers until you press them with the page focused.

## Run it
1. Connect the keyboard by USB cable. Fully quit the MonsGeek driver (including the tray icon) and SignalRGB.
2. Unzip, then open `index.html` in desktop Chrome or Edge. If Connect or audio fails, run `python -m http.server 8000` in this folder and open http://localhost:8000.
3. Press **Connect keyboard** and choose your board.
4. Press **Start**. For system audio, pick a screen or tab and tick the share-audio box. Whole-system audio depends on your OS and browser (Windows works with "Entire screen"); otherwise share a tab, or use an input/loopback device.
5. Press **Stop** to restore your previous lighting. Do this before closing the tab.

Try **Demo wave** first: it tests the keyboard without involving audio.

## What it can and can't do
- Uses the firmware's built-in "music bars" mode: 8 columns, 3 styles, rainbow or one solid colour (experimental on FUN60).
- No per-key or per-column custom colours. Streaming those on stock firmware wears the flash.
- **Bar height:** if loud parts stop short of the number row, raise it; if bars sit at the top too much, lower it. **Top row test** lights full height for 5 seconds.
- USB cable is the main path. 2.4 GHz is experimental. Bluetooth is not supported.
- Not for custom or third-party firmware.

## Safety
It sends only these commands: read version (0x8F), read lighting (0x87), set lighting (0x07), bar levels (0x0D), screen color (0x0E), key travel reporting on/off (0x1B), and dongle reply fetch (0xFC). It never changes keymaps, actuation, calibration or firmware. If it cannot read your current lighting, it changes nothing. Lighting changes are saved to flash by the keyboard; bar and screen color frames are streaming data. Auto color shift writes at most once a minute; the firmware rainbow changes color with no writes at all. Use at your own risk.

## Troubleshooting
- **Keyboard not listed:** use the cable; check the vendor ID is 3151.
- **Linux:** copy `99-fun60.rules` to `/etc/udev/rules.d/`, run `sudo udevadm control --reload`, replug.
- **Preview moves, keyboard doesn't:** your firmware may not support this mode or may use a different layout. Open an issue with the "version reply" line shown in the app.
- **Stuck in music mode:** reconnect and press Restore lighting, or change effect with the keyboard's Fn shortcut.

## Development
`node test/test.js` and `python test/browser.py` (needs Playwright; uses a fake keyboard).

## Credits
Protocol documentation: [echtzeit-solutions/monsgeek-akko-linux](https://github.com/echtzeit-solutions/monsgeek-akko-linux) (that project is GPL-3.0; this one is written separately from its protocol notes). Not affiliated with MonsGeek or Akko.

## License
MIT
