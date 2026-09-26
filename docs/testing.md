# Testing Lobby240p

Lobby240p has a zero-dependency automated suite and a short manual smoke test
for the parts that need a real browser, real emulator cores or a real
controller. Record every manual run in the tables below.

## Automated tests

```sh
node --test tests/*.test.js
```

The tests use deterministic, non-playable fixtures under `tests/fixtures/` and
temporary directories; they never touch the personal `games/` library or the
`settings/`, `saves/` and `runtime/` folders.

## EmulatorJS reference version

Lobby240p is tested against one EmulatorJS release at a time. Change this
table (and re-run the core matrix) whenever the reference version changes.

| Item | Value |
|---|---|
| Reference version | **4.2.3** (latest stable; `v4.3.0-pre` exists as a pre-release) |
| Versioned CDN path | `https://cdn.emulatorjs.org/4.2.3/data/` (verified 2026-09-21; used by the player) |
| Update check | EmulatorJS 4.2.3 fetches `https://cdn.emulatorjs.org/stable/data/version.json` on localhost; `player.js` answers it locally (no network request) |
| CDN isolation headers | `Cross-Origin-Resource-Policy: cross-origin` and `Access-Control-Allow-Origin: *` on both paths, so the CDN works under Lobby240p's COEP `require-corp` |
| Release artifact | `4.2.3.7z` on GitHub releases (7-Zip, not extractable with Node built-ins); the installer downloads files individually from the versioned CDN |
| Manifests | `system/data/emulatorjs/4.2.0–4.2.3.json`, built with `node tools/build-emulatorjs-manifest.js <version>` (rebuild when adding a version) |
| Frame geometry | `system/data/frames.json` and the bundled frames in `es.css`, measured with `node tools/frame-measure.js`; review an entry with `check <frame>` and all of them with `review` (needs the pack in `runtime/frames/`) |
| BIOS archives | 4.2.3 `emulator.js` (`downloadGameFile`) decompresses a BIOS archive and writes each member by base name next to the core, unless `EJS_dontExtractBIOS` is set |

## Manual smoke test

Run against `node system/server.js` with a small legal library (or the demo
library for launcher-only checks). Mark each item ✅, ❌ (with a note) or
n/a.

### Launcher

1. Splash, fullscreen prompt (both buttons, "Never Lecture Me Again!" survives
   a reload), entering the launcher.
2. System arrows and Left/Right, including fast repeated presses.
3. Up/Down game selection, `/` search, Escape behavior.
4. Preview: video plays once and falls back to art; CRT effect visible; art
   fallback for a game without video.
5. RECENT, FAVORITES, MOST PLAYED, NEVER PLAYED, FORGOTTEN, SURPRISE, LIBRARY
   HEALTH, and BACK from each.
6. SETTINGS: change a global and a per-system value, INHERIT, export library
   data, import it back; the changes survive a reload.
7. PLAY opens the in-page player in the game panel (CRT TV frame); ✕,
   holding Escape and EXIT return to the launcher and restore the preview;
   CANCEL returns to the game.
8. `player.layout=scene` with both frames, the ⛶ button, and
   `player.fullscreenOnLaunch`; `player.shader` and `player.volume` apply.
9. Safari: a PSP game shows PRESS START and starts after a click or Enter.
10. `player.mode=popup`: PLAY opens the popup; closing it restores the
    preview. Popup blocked: the status message appears and no play is
    recorded.
11. Repeated launch/exit (10×) of a heavy core does not grow memory.
12. Hold Escape 1.5 s in a windowed game: the exit dialog opens and stays.
    Safari after GO FULLSCREEN: ⛶ fills the window.
13. Preview sound on in Safari: CLICK FOR SOUND appears; a click or key turns
    the sound on.
14. Without a mouse: PageUp/PageDown, M, H, F, R; the help bar matches each
    screen; DON'T ASK AGAIN skips the next exit question.
15. Saves (a light core and PSP): in-game Save State shows STATE SAVED and
    appears with a screenshot in Load State; loading works; SAVE & EXIT;
    `player.autosaveOnExit` on EXIT and with DON'T ASK AGAIN; CONTINUE and
    the SAVES list (L / R2) start from the chosen state, also in popup mode;
    deleting needs a second press; Export/Import Save File round-trips;
    saves survive clearing browser data.
16. BIOS: with a correct, a partial (e.g. `psx.zip` without the EU file), a
    renamed-member and a damaged ZIP, Library Health shows YOUR LIBRARY and
    ALL SYSTEMS (Enter/A expands) with the right statuses and hints; the
    system badge matches; PLAY still works; nothing under `games/` changes.

### Gamepad (standard mapping)

1. D-pad and left stick navigate; the stick does not drift.
2. A = PLAY, B = BACK, X = SURPRISE, Y = FAVORITE; in SETTINGS, Left/Right
   and A change values.
3. A gamepad PLAY opens the in-page player; holding Select+Start opens the
   exit dialog, D-pad chooses, A confirms, B cancels.
4. Start screen with a gamepad only: Up/Down and A in the fullscreen
   question, A enters; L1/R1, Start and Select in the launcher; the help bar
   switches to gamepad labels.
5. In popup mode, a gamepad PLAY either opens the player or shows the
   keyboard/mouse confirmation message (browser-dependent), never a silent
   failure.

### Filesystem (Windows)

1. A directory junction under `games/roms/` is not scanned or served.
2. The project folder can be renamed and still starts.

## Browser matrix

| Date | Browser + version | OS | Launcher | Gamepad | In-page player | Popup launch | Notes |
|---|---|---|---|---|---|---|---|
| | Chrome | | | | | | |
| | Edge | | | | | | |
| | Firefox | | | | | | |
| | Safari | | | | | | |

## Core matrix (EmulatorJS 4.2.3)

Test one legal game per core, through the CDN and through a local runtime.
"Boots" means the game reaches its title screen; note BIOS used, if any.

| System | Core | BIOS | CDN | Local | Browser | Date | Notes |
|---|---|---|---|---|---|---|---|
| nes | fceumm | — | | | | | |
| snes | snes9x | — | | | | | |
| gb / gbc | gambatte | optional | | | | | |
| gba | mgba | optional | | | | | |
| megadrive | genesis_plus_gx | optional | | | | | |
| mastersystem | smsplus | optional | | | | | |
| gamegear | genesis_plus_gx | optional | | | | | |
| segacd | genesis_plus_gx | required | | | | | |
| psx | pcsx_rearmed | required | | | | | |
| n64 | mupen64plus_next | — | | | | | |
| nds | melonds | required | | | | | |
| psp | ppsspp (threads) | — | | | | | |
| arcade | fbneo | — | | | | | |
| atari2600 | stella2014 | — | | | | | |
| atari5200 | a5200 | — | | | | | |
| lynx | handy | required | | | | | |
