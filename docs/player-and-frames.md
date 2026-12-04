# Player and frames

**Covers:** `system/player.html`, `system/js/player.js`,
`system/js/playerHost.js`, `system/js/consoleFrames.js`,
`system/js/frameState.js`, `system/frameInstaller.js`,
`system/data/frames.json`, `system/img/frames/`, the player and frame parts
of `system/css/es.css`.
**Related:** [emulatorjs.md](emulatorjs.md) (loading EmulatorJS, the
adapter), [saves.md](saves.md), [settings.md](settings.md),
[maintenance.md](maintenance.md) (measuring frames).

## The player page

`player.html` + `player.js` run one game. The launcher builds the URL at
PLAY (`launchGame` in `launcher.js`); the player never reads the settings
file, so everything it needs is in the query string and every value is
validated again:

| Parameter | Meaning |
|---|---|
| `core` | EmulatorJS core (`EJS_core`) |
| `system` | library folder id (saves, identity) |
| `rom` | raw ROM path; encoded with `encodeUrlPath` for `EJS_gameUrl` |
| `name` | game name (title, `EJS_gameName`) |
| `gameId` | `EJS_gameID` (see [library.md](library.md)) |
| `ejs`, `runtime`, `fallback` | EmulatorJS version and source (see [emulatorjs.md](emulatorjs.md)) |
| `bios` | `/games/bios/<file>`, only when the file exists (a 404 BIOS URL stops EmulatorJS) |
| `host` | `inline` (in the launcher's iframe) or `popup` |
| `shader` | `EJS_defaultOptions.shader` (`none` sends nothing) |
| `volume` | 0–100 → `EJS_volume` |
| `fullscreen` | `1`: popup only, `EJS_fullscreenOnLoaded`; in-page fullscreen is done by the host |
| `keep` | manual save states kept (`saves.keepStates`) |
| `state` | start from this save state (CONTINUE, the SAVES list) |
| `coreopt` | `key=value`, repeatable: core options a frame needs (e.g. the DS screen gap); merged into `EJS_defaultOptions` |
| `demo` | `1`: a game of the demo library; no EmulatorJS (below) |
| `stick` | `dpad`: the system has no analog stick, so the sticks press the D-pad too |
| `threads` | `1` / `0`: `EJS_threads` (`emulatorjs.threads` ON / OFF; absent for AUTO); PSP gets threads either way |
| `perf` | `1`: the performance readout (`player.showPerformance`) |
| `video` | the demo game's preview video, a raw `/games/…` path |

`EJS_defaultOptions` are defaults only: a value the user saves in
EmulatorJS's own menu (kept in the browser per game) wins.

**The performance readout** (`perf=1`, Phase 7.8a) sits in the game's top
left corner, above the game and under the pause menu, and is updated once
a second: the game's frame rate (frames the core ran, from
`gameManager.getFrameNum()`), the screen's (this page's animation frames),
the core, threads, the core's build (WebGL 2 or legacy WebGL 1), the shader
and the canvas's backing size (the CSS size × `devicePixelRatio`). Threads,
build and shader are what EmulatorJS decided, its own menu included
(`runningOptions` in the adapter). Threads and build are read when the game
starts: a change in EmulatorJS's menu applies at the next start, and the
readout shows the core that runs; the shader changes at once. A game below its system's rate (60, or
50 for PAL) is running slow: the sound then breaks up as well.

Other things `player.js` sets up:

- `EJS_Buttons = { exitEmulation: false }`: EmulatorJS's own exit ends on an
  "EmulatorJS has exited" page; Lobby240p has its own exit. (4.2.3 rejects
  custom toolbar buttons, so there is no "back to Lobby" button in its bar.)
- `EJS_language = 'en-US'` (it would otherwise guess from the OS and request
  missing translation files).
- `EJS_threads = true` for PSP (it needs `SharedArrayBuffer`, available
  because the server sends COOP/COEP).
- The EmulatorJS update check is answered locally.
- **PRESS START:** Safari keeps Web Audio suspended in the iframe until it
  gets a click or key of its own (a click in the launcher does not count),
  and some cores (PSP) wait on a black screen until then. When the game
  starts, a test `AudioContext` tells whether this browser needs it; if so a
  PRESS START layer asks for Enter, Space or a click. Chrome never shows it.
  The cores wait for the sound (a NES game as much as a PSP one, tested in
  Safari 26 on 2026-10-04), so the game does not run until then. A gamepad
  press is no user activation, so the gamepad's **A** or **Start** (read by
  the host, which polls the pad) only makes the layer say that a click or
  key is needed (`window.LobbyPressStart.explainGamepad()`; Phase 7.5a let
  the pad skip the layer, which left a frozen game). Select+Start still
  opens the pause menu, so a gamepad alone can leave.
- **Select + Start must be down at the same time.** A press of one after
  the other is no combination: games press Select, then Start (choosing 1
  or 2 players). Measured 2026-10-04 with the console (`pollPlayerPad`
  wrapped): Chrome on macOS reported an 8BitDo Arcade Stick's Select
  530–550 ms after Start every time, though both were pressed together,
  so a quick press arrived as two presses; holding both works. Safari had
  no such delay. Likely macOS, which gives Select (Share) and Home system
  shortcuts. A time window was considered and declined (maintainer,
  2026-10-04): it would have to be about 0.65 s and would open the menu
  when a game's Select and Start follow each other quickly.
- **The host reads the pad through the player page** while a game runs
  (`playerGamepads`): that page has the focus, and Chrome let the
  launcher's own view miss a quick Select+Start (Phase 7.5d).
- **Gamepads:** EmulatorJS 4.2.3 registers its "gamepad connected" listener
  only after its first poll, so a pad the page already sees when the
  emulator starts (a game started with the pad) never gets a player and
  EmulatorJS ignores all of its input. When the game starts, and when a pad
  connects, `player.js` gives such pads the first free player through the
  adapter (`adoptGamepads`; verified 2026-10-03 with a simulated pad: before,
  no input reached the core; after, the D-pad and buttons did). EmulatorJS
  also looks a pad up in its compact pad list by the browser's gamepad
  index, so a pad whose index is not its place there lost every input:
  Chrome gave the maintainer's 8BitDo Arcade Stick index 1 with nothing at
  0 (Phase 7.5d). The adapter wraps those listeners
  (`alignGamepadEvents`) so they get the place in the list.
- **Playlists (Phase 7.6a):** EmulatorJS downloads only the game's own
  file, so an `.m3u` reached the core without its discs and no PSX game
  of the maintainer's started. For an `.m3u` the player first reads the
  playlist and downloads each disc it lists (one per line, `file|label`
  allowed; only files in the playlist's folder or below it), then hands
  them to EmulatorJS as `EJS_externalFiles`, which writes them beside the
  playlist in the emulator's file system. This also covers a playlist a
  gamelist names. The discs live in memory while the game runs (Metal Gear
  Solid's two: about 780 MB). A game of several discs changes discs in
  EmulatorJS's own menu (Disks); the adapter's `prepareDisksMenu` lets
  such a game start at all (see [emulatorjs.md](emulatorjs.md#the-adapter)).
  A playlist of `.cue` files does not bring their `.bin` tracks: use
  single-file discs (`.chd`, `.pbp`, `.iso`) in a playlist.
- In a game, EmulatorJS's default mapping takes the directions from the
  D-pad buttons; the left stick is the analog stick, which digital consoles
  (NES, SNES …) ignore. On a system without an analog stick the launcher
  sends `stick=dpad` and the adapter makes both sticks press the D-pad as
  well (`stickAsDpad`, Phase 7.5d), so an arcade stick moves in its DP, LS
  and RS positions; N64, PlayStation, PSP, Saturn and 3DS keep their
  sticks analog (`ANALOG_STICK_SYSTEMS` in `launcher.js`).
- Events for the host: `started` (from `EJS_onGameStart`), `press-start`,
  `press-start-skipped`, `audio-unlocked`, through a direct same-origin call
  (`parent.LobbyPlayerHost.onPlayerEvent`).

## Demo games

A game of the demo library ([library.md](library.md#the-demo-library),
Phase 7.4c) opens the player like any game, with its layout and frame,
but `launchGame` sends `demo=1` and `video` instead of the runtime, BIOS,
save state and frame core options, and `player.js` loads no EmulatorJS:

- the TV shows the preview video, looping, with the launcher's CRT effect
  (`crtVideoEffect.js`, imported on demand) and a small DEMO label; the
  volume follows `player.volume`. When the browser will not start it with
  sound, it plays muted behind PRESS START, which turns the sound on;
- without a video, or when it cannot play, a test screen (colour bars,
  INSERT CARTRIDGE, "… is a demo game");
- `started` is reported when the video plays (or the test screen shows),
  so play time counts; the launch counts as a play;
- the pause menu pauses and resumes the video through
  `window.LobbyDemoPlayer` (`playerPauseTarget` in `playerHost.js`);
  SAVE & EXIT never shows (there is no adapter), and a demo game has no
  saves, so no CONTINUE;
- the AUTO arcade monitor follows the video's aspect.

A popup shows the same page. A demo system needs no BIOS (no check, no
badge) and is never blocked by the EmulatorJS source.

## In-page player or popup

`player.mode` chooses:

- **inline** (default): `playerHost.js` puts `player.html` in a same-origin
  iframe (`allow="fullscreen; gamepad; autoplay; screen-wake-lock"`).
  Removing the iframe is the only teardown EmulatorJS needs. The launcher
  suspends itself while the game runs.
- **popup**: a separate window (useful with two monitors). It has none of
  the frames, and its exit is closing the window.

The rest of this document is about the in-page player.

## Layouts

`player.layout`:

- **scene** (FULL SCENE, default): the player fills the window over the
  launcher (`position: fixed`), with a dark background around the frame.
- **panel** (GAME PANEL): the player takes the place of the game panel; the
  sidebar stays visible.

The frame keeps its aspect ratio (`--frame-ratio`) and is as large as the
container allows (`min(width, height × ratio)`, container query units).

## Controls while playing

| Action | Keyboard | Gamepad | Mouse |
|---|---|---|---|
| Pause menu | hold Esc 0.8 s (1.5 s until Phase 7.7a) | Select + Start together (no hold since Phase 7.5d; both must be down at the same time) | ✕ |
| Fullscreen with the frame | pause menu | pause menu | ⛶ |
| Fullscreen game only | pause menu | pause menu | GAME |
| Pause menu: items / the pair / confirm / resume | ↑ ↓ / ← → / Enter / Esc | D-pad or either stick / A / B | click |

- The ✕ ⛶ GAME buttons appear in the frame's corner when the mouse moves
  (2.5 s).
- Every other key and button goes to the game. The host listens to key
  events inside the iframe (same origin, capture phase) only to time the
  held Esc; while the pause menu is open, its keys are consumed.
- The gamepad is polled by the host itself (`requestAnimationFrame`, first
  standard pad). A Select + Start still held when the menu closes cannot
  reopen it.
- A hint shows the exit keys for 4 s when the help bar is off.

## The pause menu

Holding Esc, pressing Select + Start together, or ✕ opens the pause menu over the frame's
screen (centred on the TV glass by `placePauseMenu`; on the whole player
when that screen is under 300 px). The game is paused beneath it when the
adapter allows it.

- **menu:** PAUSED and the game's name, then RESUME · SAVE & EXIT (only
  when save states work for this core and `player.autosaveOnExit` is off,
  see [saves.md](saves.md)) · EXIT,
  then the FULLSCREEN pair TV + GAME · GAME ONLY (the ⛶ and GAME corner
  buttons, reachable without a mouse). RESUME is selected first; ↑ ↓ walk
  every item in order, the pair's two included (Phase 7.7a), ← → switch
  within the pair, and a line under the menu explains
  the selected item. The pair closes the menu and switches that fullscreen.
- **saving:** no items; the emulator is resumed first, because some cores
  (PSP) write states only between frames.
- **failed:** SAVE FAILED, EXIT without saving · RESUME.

With `player.autosaveOnExit` on, EXIT saves the autosave slot first (its
explanation says so). Opening the menu from GAME fullscreen leaves that
fullscreen first, so the menu is visible, and RESUME goes back to it
(Phase 7.7a): real fullscreen after a click or key, the game filling the
window after a gamepad press or Escape, which give a page no permission
for fullscreen. Choosing TV + GAME or GAME ONLY in the menu replaces it.

The menu replaced the exit dialog in Phase 7.0d; `player.confirmExit` and
its DON'T ASK AGAIN toggle went with it (the menu is not a question). A
leftover `player.confirmExit` line in the settings file is ignored without
an issue (`RETIRED_KEYS` in `settingsSchema.js`).

On close the iframe is removed, the play time is recorded (from `started`,
sessions under 3 s ignored; see [library.md](library.md)) and the launcher
resumes.

## Fullscreen

- **⛶** puts the whole player (frame and game) in fullscreen;
  `player.fullscreenOnLaunch` = `tv` does it at PLAY (`game` does GAME ONLY
  below; `off` neither).
- **GAME** puts only the iframe in fullscreen: the game without the frame,
  scaled by EmulatorJS.
- The Fullscreen API is used only when nothing else is fullscreen. When the
  page is already fullscreen (GO FULLSCREEN on the start screen) Safari
  refuses a nested request, and a gamepad press is not a user activation
  for the API; in these cases the player (or the game) **fills the window**
  instead (`.is-filled`, `.is-game-filled`), which looks the same.

## Frames

`player.frame` (global, system or game):

| Value | What is drawn |
|---|---|
| `console` (CONSOLE + TV, default) | the system's console, pads and a TV, when the console frame pack is installed; otherwise the arcade cabinet for arcade systems and the CRT TV for the rest |
| `crt-tv` | the bundled CRT TV |
| `arcade` | the bundled arcade cabinet |
| `none` | the game alone (4:3 box) |

### Bundled frames

Three project-made pictures in `system/img/frames/` (AI-generated for
Lobby240p; see [legal/third-party-notices.md](legal/third-party-notices.md)):

| File | Size | Screen box |
|---|---|---|
| `crt-tv.jpg` | 1448×1086 | x135 y158 w945 h709 |
| `arcade-horizontal.jpg` | 1448×1086 | x302 y116 w840 h630 |
| `arcade-vertical.jpg` | 1448×1086 | x478 y116 w489 h652 |

The screen boxes are percentages in `es.css`; changing a picture means
measuring its screen again and updating the CSS. The TV and cabinet edges
fade into the scene with a CSS mask (a horizontal and a vertical gradient,
intersected); the mask is removed in GAME fullscreen, where it would clip
the game.

### The arcade monitor

The cabinet has a horizontal and a vertical monitor. `player.arcadeScreen`:

- `horizontal` / `vertical`: fixed.
- `auto` (default): the horizontal monitor shows first; after the game
  starts the host asks the core for its output aspect ratio
  (`adapter.videoAspect()`, from `gameManager.getVideoDimensions`) every
  250 ms, up to 20 times, since some cores report it only after their first
  frames. An aspect below 1 switches to the vertical monitor (preloaded, so
  the switch does not flash).
- Verified with FBNeo: *dino* (384×224, aspect 1.33) stays horizontal,
  *1942* (256×224 frames, aspect 0.75) turns vertical. If AUTO picks wrong
  for a game, set it per game.

Arcade systems are those whose core is `arcade` (FBNeo) or `mame2003`.

## Console frames

Photos of each console with its pads and a TV, from the ckau-book
EmulationStation theme (CC BY-NC-SA 4.0), drawn around the game with the TV
enlarged. They are **not bundled**: the license is non-commercial and
share-alike, and the pictures are about 55 MB. SETTINGS → INSTALL CONSOLE
FRAMES downloads them.

### The manifest: `system/data/frames.json`

```json
{
  "version": 1,
  "pack": { "id": "ckau", "repo": "CkauNui/ckau-book-addons-Colorful-4K-Images",
            "commit": "5a23cf5e…", "path": "ckau-book-addons/_inc/arts/4K/",
            "license": "CC BY-NC-SA 4.0", "credit": "…" },
  "imageSize": [2160, 2160],
  "tvAlias": { "nes": "famicom" },
  "files": { "nes.png": { "size": 1626059, "sha256": "…" }, … },
  "frames": {
    "nes": { "file": "nes.png", "systems": ["nes"],
             "screen": [715, 624, 643, 484], "tv": [649, 524, 952, 711],
             "content": [236, 524, 1758, 1142], "occluders": [ … ] },
    …
  }
}
```

A frame entry, in image pixels (`[x, y, w, h]` boxes, `[[x, y], …]`
polygons):

| Field | Meaning |
|---|---|
| `file`, `systems` | the picture and the library folder ids it serves |
| `screen` | the TV's picture area (where the game goes, before scaling) |
| `tv` | the TV box |
| `content` | the visible part of the picture (console, pads, TV) |
| `occluders` | polygons of objects standing in front of the TV (a pad cable, a console corner); optionally `{ points, patch: [x, y] }` |
| `remove` | boxes of objects left out (cartridges that would stand in front of the enlarged screen: 2600, 32X) |
| `scale` | the TV enlargement (default 1.7; PC Engine 1.45) |
| `handheld` | the device is its own frame (below) |
| `overlays` | boxes of the picture drawn **in front of** the game (the DS hinge) |
| `coreOptions` | EmulatorJS core options the frame needs (sent as `coreopt`) |
| `core` | the core the picture is measured for: with another core (`emulatorjs.core`) the picture is not used |

27 pictures: 19 TV consoles (nes, famicom, fds, snes, sfc, n64,
megadrive, genesis, sega32x, mastersystem, segacd, saturn, psx, 3do,
pcengine, pcfx, atari2600, atari5200, atari7800), 7 handhelds (gb, gbc,
gba, gamegear, ngp, psp, lynx) and the Nintendo DS. Not planned: Jaguar,
ColecoVision, WonderSwan (Color).

### Layers

The photo is one flat picture. Nothing is edited: `consoleFrames.layout()`
draws it as layers of the same image, each a `div` with the picture as a
positioned background and, where needed, an SVG mask:

```
 back ─────────────────────────────────────────────── front
 patch    tv          screen (iframe)   glass        front
 ▲        ▲           ▲                 ▲            ▲
 mirrored the TV box, the game          the photo's  console, pads,
 pieces   scaled up                     own screen   everything else at
 filling  about its                     glass at 30% its original size,
 holes    bottom centre,                over the     with the TV cut out
          occluders cut                 game         (and `remove` boxes)
          out                                        plus overlays
```

1. **patch:** where an occluder covers part of the TV, the TV's opposite
   side is mirrored into the hole (or a `patch` source is used when that
   side is covered too), so the enlarged TV has no hole.
2. **tv:** the TV box, scaled up (`scale`) about its bottom centre, with
   the occluders cut out (an SVG mask).
3. **screen:** not a layer; the host places the iframe on the scaled screen
   box.
4. **glass:** the photo's own screen, scaled like the TV, at 30 % opacity
   (`--frame-glass-opacity`) over the game. Its reflections keep the game
   from looking pasted on.
5. **front:** the `content` box at its original size, with the original TV
   cut out (3 px wider than its box, `TV_CUT_MARGIN`, so no anti-aliased TV
   edge remains) and the `remove` boxes cut out, and the occluders added
   back, so a pad cable in front of the TV stays in front.
6. **overlays:** extra front layers (the DS hinge).

The canvas is the union of the scaled TV and the content; its ratio becomes
the frame's ratio, and every layer is placed in percent of it
(`applyConsoleFrame` in `playerHost.js`).

**The mask:** holes are drawn black inside an inner SVG `<mask>` and shapes
white on top. Holes therefore form a union: two overlapping holes stay a
hole. (An earlier even-odd polygon fill cancelled overlapping holes, and a
cartridge strip reappeared.) `layout()` also returns the same cuts as
polygons (`cut`), which the measuring tool uses to draw frames itself.

### One TV for every system

The TVs differ in size from picture to picture, so some games looked small.
`player.consoleTv` chooses the television:

- `nes` (default) or `mastersystem`: that picture's TV for every console,
  so the screen has the same size everywhere; the console and pads still
  come from the system's own picture. A **borrowed TV** stands where the
  system's own TV stood (bottom centres aligned) at a scale of
  `max(its own scale, own TV width / borrowed width, own TV height /
  borrowed height)`, so it always covers the TV it replaces.
- `own`: each system's own TV.

What stands in front of a borrowed TV is cut out of it and would show as a
hole, so `tvAlias` points a choice at another photo of the same TV with
less in front of it: `nes` uses the Famicom picture's TV. A shared TV whose
picture is not installed falls back to the system's own. A shared TV also
hides brand names on some TVs.

### Handhelds

A handheld frame is the device itself: `tv` = `content` = the device,
scale 1 (its photographed size), never a borrowed TV, and no front layer
(nothing is outside the device). The cartridge or box beside it in the
photo is cropped away, so the screen is as large as the device allows.

### Nintendo DS

The DS frame shows **both screens** (a top-screen crop was planned; both
screens keep touch games playable). melonDS draws the two screens in one
picture; the frame sends `melonds_screen_layout=Top/Bottom` and
`melonds_screen_gap=98`, which makes melonDS's gap as tall as the hinge in
the photo (98 DS pixels), and draws the hinge over the gap as an overlay.
This depends on the DS core being melonDS: the frame says so (`"core":
"melonds"`), and with DeSmuME or DeSmuME 2015 (`emulatorjs.core`) the DS
uses the CRT TV without the options; SETTINGS (the frame's picture) and
GAME INFO explain it (`consoleFrameCoreNote` in `frameState.js`). The rule
itself ("needs the MELONDS core; other cores use the CRT TV",
`consoleFrameCoreRule`) shows at every level in FRAMES and with the
EMULATORJS CORE row, whatever core that level runs (Phase 7.6c: a core
chosen for one game had hidden it at the other levels).

### Installing, verifying, removing

`frameInstaller.js` (server) with the routes in
[server-and-api.md](server-and-api.md):

- **Install** (`POST /api/frames`, SETTINGS → INSTALL CONSOLE FRAMES):
  downloads the missing files from
  `raw.githubusercontent.com/<repo>/<pinned commit>/<path><file>`, checks
  size and SHA-256 against the manifest, retries 3 times, and writes each
  file atomically into `runtime/frames/<pack>/`. One job at a time; Enter
  on the INSTALLING row cancels. When it is done and the global
  `player.frame` is not `console`, it becomes `console` (installing the
  pictures is asking for them; system and game values stay; Phase 7.5c). When the pack is installed, the row reads
  INSTALLED and Enter re-checks every picture, downloading damaged ones
  again.
- **Installed** means present with the manifest's size (each file was
  SHA-checked when written); `GET /api/frames/verify` re-hashes them all.
  Library Health shows the result and the frame each system uses.
- **Remove** (REMOVE CONSOLE FRAMES, a second Enter within 4 s): deletes
  `runtime/frames/<pack>/`; consoles use the CRT TV again.

The pinned commit keeps the files from changing under Lobby240p; if the
source repository disappears, installed packs keep working but new
installs fail (see [roadmap.md](roadmap.md), unscheduled work).

## Known limits

- The bundled CRT TV and the `none` box have a 4:3 screen; other shapes are
  letterboxed by EmulatorJS.
- The game is scaled smoothly to the screen box, not in integer steps; the
  study that shelved integer scaling is in
  [lessons-and-studies.md](lessons-and-studies.md).
- AUTO arcade orientation depends on the core reporting its aspect;
  mame2003 was not verified.
- Timers and key events are delayed while the in-app test browser's pane is
  hidden; test timing with the pane visible.
