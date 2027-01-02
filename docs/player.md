# Player

**Covers:** `system/player.html`, `system/js/player.js`,
`system/js/playerHost.js`, the player part of `system/css/es.css`.
**Related:** [emulatorjs.md](emulatorjs.md) (loading EmulatorJS, the
adapter), [saves.md](saves.md), [settings.md](settings.md).

Until Phase 7.9 the game sat in a console + TV picture, a CRT TV or an
arcade cabinet (the frames). They made the game half the screen's height at
most, too small from a couch, and cost frame rate (PlayStation: 59.4 → a
steady 60 without them, the maintainer's measuring round of 2026-12-04), so
they went; how they worked is in
[decisions.md](decisions.md#phase-79--a-player-without-frames-2026-12-04).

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
| `fullscreen` | `1`: popup only, the popup's own fullscreen (`popupMenu.js`, below); in-page fullscreen is done by the host |
| `keep` | manual save states kept (`saves.keepStates`) |
| `state` | start from this save state (CONTINUE, the SAVES list) |
| `demo` | `1`: a game of the demo library; no EmulatorJS (below) |
| `stick` | `dpad`: the system has no analog stick (or, the PlayStation, starts with the digital pad), so the sticks press the D-pad too |
| `threads` | `1` / `0`: `EJS_threads` (`emulatorjs.threads` ON / OFF; absent for AUTO); PSP and DOS get threads either way |
| `perf` | `1`: the performance readout (`player.showPerformance`) |
| `autosave` | `1`: popup only, the popup's EXIT saves the autosave slot first (`player.autosaveOnExit`) |
| `video` | the demo game's preview video, a raw `/games/…` path |

`EJS_defaultOptions` are defaults only: a value the user saves in
EmulatorJS's own menu (kept in the browser per game) wins, until a shader
is kept in [the pause menu](#the-shader-strip).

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
- `EJS_threads = true` for PSP and DOS (it needs `SharedArrayBuffer`, available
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
- **Players 2-4 (2026-12-05):** EmulatorJS (4.2.0-4.2.3) maps buttons for
  player 1 alone, so a second pad got player 2 but moved nothing. When the
  game starts (after EmulatorJS has loaded the game's saved settings) the
  adapter gives each of players 2-4 without a pad mapping a copy of player
  1's default pad buttons (`sharePadControls`): the keyboard stays player
  1's, and a mapping set in EmulatorJS's controls menu is kept. The menu,
  drawn before the copy, is redrawn so it shows it.
- **Player order (2026-12-06):** pads that appear together are ordered
  among the players they hold, those with the standard mapping first
  (`adoptGamepads`, when the game starts and 50 ms after a pad connects),
  so the pad the launcher and the pause menu listen to is player 1. Safari
  shows the pads to the game's page only at the first button press there,
  all at once, and EmulatorJS gives them players in the browser's order: a
  Joy-Con (no mapping in Safari, no Select) had become player 1. A pad that
  already plays keeps its player; one that joins later gets the next free
  player from EmulatorJS itself. Verified
  with a simulated pad on player 2 in Mario Bros.: its buttons reached the
  core as player 2's; then by the maintainer with two real pads in Chrome
  and Safari: both play, a pad connected during the game joins, and a pad
  that comes back gets its player again.
- **Playlists (Phase 7.6a):** EmulatorJS downloads only the game's own
  file, so an `.m3u` reached the core without its discs and no PSX game
  of the maintainer's started. For an `.m3u` the player first reads the
  playlist and downloads each disc it lists (one per line, `file|label`
  and `./file` allowed; only files in the playlist's folder or below it;
  `playlistReferences.js`, the same reading as the scan's), then hands
  them to EmulatorJS as `EJS_externalFiles`, which writes them beside the
  playlist in the emulator's file system. This also covers a playlist a
  gamelist names. The discs live in memory while the game runs (Metal Gear
  Solid's two: about 780 MB). A game of several discs changes discs in
  EmulatorJS's own menu (Disks); the adapter's `prepareDisksMenu` lets
  such a game start at all, and `keepCurrentDisk` keeps it from stopping
  on a black screen (EmulatorJS reinserts the first disc while the
  PlayStation starts; see [emulatorjs.md](emulatorjs.md#the-adapter)).
  A playlist of `.cue` files does not bring their `.bin` tracks: use
  single-file discs (`.chd`, `.pbp`, `.iso`) in a playlist.
- In a game, EmulatorJS's default mapping takes the directions from the
  D-pad buttons; the left stick is the analog stick, which digital consoles
  (NES, SNES …) ignore. On a system without an analog stick the launcher
  sends `stick=dpad` and the adapter makes both sticks press the D-pad as
  well (`stickAsDpad`, Phase 7.5d), so an arcade stick moves in its DP, LS
  and RS positions; N64, PSP, Saturn and 3DS keep their sticks analog
  (`ANALOG_STICK_SYSTEMS` in `launcher.js`). The PlayStation's sticks press
  the D-pad too (2026-12-05): its core starts with the digital pad, where
  the sticks do nothing (Tekken 3 moved only with the D-pad).
- Events for the host: `started` (from `EJS_onGameStart`), `press-start`,
  `press-start-skipped`, `audio-unlocked`, through a direct same-origin call
  (`parent.LobbyPlayerHost.onPlayerEvent`).

## Demo games

A game of the demo library ([library.md](library.md#the-demo-library),
Phase 7.4c) opens the player like any game, but `launchGame` sends
`demo=1` and `video` instead of the runtime, BIOS and save state, and
`player.js` loads no EmulatorJS:

- the screen shows the preview video, looping, with the launcher's CRT effect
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
  saves, so no CONTINUE.

A popup shows the same page. A demo system needs no BIOS (no check, no
badge) and is never blocked by the EmulatorJS source.

## In-page player or popup

`player.mode` chooses:

- **inline** (default): `playerHost.js` puts `player.html` in a same-origin
  iframe (`allow="fullscreen; gamepad; autoplay; screen-wake-lock"`).
  Removing the iframe is the only teardown EmulatorJS needs. The launcher
  suspends itself while the game runs.
- **popup**: a separate window (useful with two monitors). Its exit is the
  pause menu's EXIT or closing the window (see [the pause menu](#the-pause-menu)).

The rest of this document is mostly about the in-page player.

## The screen

The player fills the window over the launcher on black (`position: fixed`,
leaving the help bar's height at the bottom while it shows), and the
iframe fills the player: EmulatorJS scales the game inside it to the
largest size its aspect allows, so a 4:3 game gets black bars at its
sides, a vertical arcade game stands narrow in the middle and the DS shows
melonDS's two screens one above the other as the core draws them. The
launcher is hidden and suspended while a game runs.

## Controls while playing

| Action | Keyboard | Gamepad | Mouse |
|---|---|---|---|
| Pause menu | hold Esc 0.8 s (1.5 s until Phase 7.7a); in fullscreen, Esc (it leaves fullscreen) | Select + Start together (no hold since Phase 7.5d; both must be down at the same time) | ✕ |
| Fullscreen | pause menu | pause menu | ⛶ |
| Pause menu: items / confirm / resume | ↑ ↓ / Enter / Esc | D-pad or either stick / A / B | click |

- The ✕ and ⛶ buttons appear in the top right corner when the mouse moves
  (2.5 s).
- Every other key and button goes to the game. The host listens to key
  events inside the iframe (same origin, capture phase) only to time the
  held Esc; while the pause menu is open, its keys are consumed.
- The gamepad is polled by the host itself (`requestAnimationFrame`, first
  standard pad). A Select + Start still held when the menu closes cannot
  reopen it.
- A hint ("HOLD ESC OR PRESS SELECT+START FOR THE PAUSE MENU"; "TO EXIT"
  before 2026-12-11, though it opened the same menu) shows for 4 s when
  the help bar is off and when the player goes fullscreen, which hides the
  bar.

### By touch

On a touch screen (1.3a) the player shows buttons for the running system and
a pause button (❚❚, top right) that opens the pause menu. `touchPad.js` in
the player page decides when:

- **On** from the start when the page's main pointer is a finger
  (`pointer: coarse`) and no gamepad is connected; else at the first touch.
- **Off** at a key or a gamepad button, until the next touch.

It sets the `touch` class of the page's body, sends a `resize` (the picture's
room changes) and tells the launcher (`onPlayerEvent('touch', on)`), whose
player element then has the `touch` class too: its ✕ becomes the pause
button and stays, ⛶, the hint and the help bar go, and the menus' buttons
are at least 44 px high. The popup's ✕ does the same. A demo game has the
pause button alone.

The buttons are **EmulatorJS's own on-screen gamepad**, which handles the
presses, with Lobby240p's layouts (`EJS_VirtualGamepadSettings`, one per core
in `touchPad.js`) and look (`css/touchPad.css`). EmulatorJS's layouts lack
L1, L2, R1 and R2 on the PlayStation and the fifth and sixth button of arcade
games. It also shows and hides its gamepad by itself, and its bar would open
over SELECT and START, so the stylesheet alone decides what shows; the bar
and its ≡ button are not there by touch. The buttons come once the game runs
(before that there is nothing to press).

- Lengths count in `--u`: 1 px on a phone, 1.35 on a tablet, less on a small
  phone. Held upright, the picture stands above the buttons
  (`--pad-height`); held sideways, they lie at the sides, half transparent
  where the picture reaches.
- Arcade: the lower row is 1 2 5 and the upper 3 4 6 (RetroPad B A R and Y X
  L), so a six-button fighting game has its punches above its kicks.
- The PlayStation has its digital pad, no sticks; the Nintendo 64 and the PSP
  have a stick and a small D-pad. Home computers get the Super Nintendo's
  buttons and no keyboard.

## The pause menu

Holding Esc, pressing Select + Start together, ✕, or leaving fullscreen
opens the pause menu in the middle of the game. The game is paused beneath
it when the adapter allows it; opened while the game loads, it pauses the
game as it starts. Over the LOAD STATE list ([saves.md](saves.md#in-the-game))
the menu alone gets the keys and the pad, and the list keeps the game paused
when the menu closes.

- **menu:** PAUSED and the game's name, then RESUME · SAVE & EXIT (only
  when save states work for this core and `player.autosaveOnExit` is off,
  see [saves.md](saves.md)) · EXIT · FULLSCREEN (LEAVE FULLSCREEN when
  fullscreen; the ⛶ corner button, reachable without a mouse) · SHADER:
  and the name of the one in use ([below](#the-shader-strip)). RESUME is
  selected first; ↑ ↓ walk the items and wrap around (one column since
  Phase 7.9a), and a line under the menu explains the selected item.
  FULLSCREEN closes the menu and switches fullscreen.
- **shader:** the strip, in the menu's place.
- **saving:** no items; the emulator is resumed first, because some cores
  (PSP) write states only between frames.
- **failed:** SAVE FAILED, EXIT without saving · RESUME; the game is paused
  again.
- **unstored:** NOT STORED, when the game's own save or score could not be
  stored at the exit, or that of another game the browser still held (the
  text names it): the player may hold the only copy of it, so it stays open,
  the game paused. EXIT tries once more and then leaves either way (the launcher says
  when it failed again); RESUME goes back to the game, and the next exit asks
  again. An arcade game closed for its scores has EXIT alone, and Esc / B do
  nothing. The popup asks the same.

With `player.autosaveOnExit` on, EXIT saves the autosave slot first (its
explanation says so). The menu is inside the fullscreen player, so pausing
leaves fullscreen as it is.

**The popup** (Phase 7.9c) has a pause menu of its own in the player page
(`popupMenu.js`), since the launcher's is not around it: a held Escape
(0.8 s), Select + Start, its ✕ or leaving fullscreen opens RESUME · SAVE &
EXIT · EXIT · FULLSCREEN over the game, paused beneath; ↑ ↓, the D-pad or
either stick choose, Enter / A confirm, Esc / B resume. EXIT closes the
window (saving the autosave slot first with `autosave=1`, sent when
`player.autosaveOnExit` is on), and the launcher restores itself as when
the window is closed by hand. Before it a gamepad alone could not leave a
popup. PLAY in the launcher reuses the popup's window, but not while a save
is on its way to the disk: it says so instead (`isSaving` in
`playerSaves.js`). Since 2026-12-11 the popup also shows the hint when the game starts
and when the mouse moves, with a ✕ in the top right corner that opens the
menu: before, nothing in a popup said how to reach it, and a mouse alone
could not.

The menu replaced the exit dialog in Phase 7.0d; `player.confirmExit` and
its DON'T ASK AGAIN toggle went with it (the menu is not a question). A
leftover `player.confirmExit` line in the settings file is ignored without
an issue (`RETIRED_KEYS` in `settingsSchema.js`).

On close the iframe is removed, the play time is recorded (from `started`,
sessions under 3 s ignored; see [library.md](library.md)) and the launcher
resumes.

### Cheats

CHEATS (1.2, `playerCheats.js`) is in the pause menu under SHADER when the
game has cheats in the [CHEATS FOLDER](library.md#the-cheats-folder) or the
[installed ones](library.md#installed-cheats) and its
core takes them, and says how many are on (`CHEATS: 2 ON`). Its list takes the
menu's place:

| | Keyboard | Gamepad |
|---|---|---|
| a row | ↑ ↓, Tab | D-pad, stick (held: goes on) |
| on or off | Enter, Space, ← → | A, ← → |
| a cheat with more than two choices (arcade) | ← → | ← → |
| the next heading, or ten rows where there is none | PgUp PgDn | L1 R1 |
| search, in a list of more than 30 | `/`, then type | R2: an on-screen keyboard (X deletes, Y is a space) |
| a step back | Esc | B |

With the mouse a click on a row switches it, ✕ goes back and a click on the
search field shows the on-screen keyboard. The Escape that leaves fullscreen
is a step back too. ALL OFF is the first row.

- **All are off at every start.** What is on is kept in the launcher's page,
  with the player, and never written. EmulatorJS keeps its own list (codes
  typed into its menu) in the browser, so ours never goes into it: the
  adapter gives them to the core after that list (`setCheats`).
- **WHICH VERSION?** comes first when no file has the game's own name; the
  choice is the game's setting `cheats.version`. OTHER VERSION…, the last
  row, changes it. Choosing another file switches off what was on, and the
  file with the game's own name removes the setting.
- **After a loaded state** DS and PSP lose their cheats: the adapter gives
  them again 0.4 and 1.5 seconds later, on every system.
- **Arcade:** the core reads `<game>.ini` as it starts, so the player page
  asks the launcher for the file (`LobbyPlayerHost.cheatFiles`) and writes it
  to `/fbneo/cheats/` before the game does. Each cheat becomes a core option,
  found by its name in the file's order; one the core did not take is not
  shown. One left on in EmulatorJS's own menu is off at the next start too.
- **Saves** made once a cheat was on are marked CHEATS, and arcade scores of
  that play are not kept ([saves.md](saves.md#cheats-and-saves)).
- Known limits: a code that changes a number only at the start of a game
  ("Start with 9 lives") shows with the next new game. Switched off, a cheat
  leaves the last value until the game changes it. The popup's own menu has
  no CHEATS.

### The shader strip

SHADER (1.1) takes the menu and its dimming away and shows a strip at the
bottom of the paused game: ◀ CRT ZFAST ▶ UNDO OK. ← →, the D-pad or a
stick show the next shader at once; Enter, A or OK keeps it; Esc, B or UNDO
(and the Escape that leaves fullscreen) puts the one before back. The button
is there for the mouse in fullscreen, which hides the help bar. Both return to the
menu, on SHADER. The choices are those of `player.shader`; one the running
EmulatorJS lacks is skipped.

- **Kept for this game:** as `player.shader` at the THIS GAME level, written
  on each OK, also when nothing changed. The shader the game would have
  without a line of its own removes that line instead. A shader chosen in
  EmulatorJS's menu, which would win at the next start, is cleared
  (`forgetSavedShader`): at once, as the player may close before the answer
  comes. When the setting could
  not be saved and the player is still open, it is put back, the menu says
  so under SHADER, and OK on the strip tries again; after the player closed,
  the launcher says that the settings could not be saved, and the next start
  uses the shader of the settings file. A shader that only EmulatorJS's menu
  held is saved too; one that `player.shader` does not know stays a choice
  of that menu. Known limits: the levels above are those the launcher
  read last, so when the settings file is edited by hand while a game runs,
  OK may take the old value for the inherited one and write no line, and the
  next start uses the edited one. And PLAY pressed before the answer to a
  save starts the game with the new shader, also when that save then fails.
- **On a paused game** nothing is drawn, so the adapter lets one frame run
  after each change (`redrawPaused`): the game moves on by a sixtieth of a
  second. The same frame draws the picture again when the window changes
  its size during a pause, which left it black before (`player.js`; also in
  the popup and under the LOAD STATE list). One frame runs at a time, and
  quick steps share the next one. From the moment the state is taken or the
  saves are stored for an exit none runs until SAVE FAILED or RESUME: an
  arcade game is unloaded by then.
  SAVE & EXIT runs the game only until its state and picture are taken, not
  while they go to the disk, in the popup too. A window that changes its
  size meanwhile is drawn again under SAVE FAILED; under NOT STORED only
  after RESUME.
- **EmulatorJS 4.2.0** does not say which shader is in use; there the
  adapter notes each one set from its first own step on, EmulatorJS's menu
  included (`watchShaderChoice`).
- The button is there only when EmulatorJS has the functions
  (`capabilities().shader`) and the game runs: not for demo games, and not
  in a menu opened while the game loads. The popup's own menu does not have
  it.

## Phones as controllers

(1.3b, `system/js/controllers.js`, `controllersView.js`; the phone's page
`system/pad.html`, `js/padPage.js`, `css/pad.css`; the server's side:
[security.md](security.md#phones-as-controllers).)

- **CONTROLLERS** is in the pause menu of every game EmulatorJS runs, on the server's own
  computer. A panel over the paused game shows the QR code, the code, the
  address and players 1 to 4; a light goes on when a phone presses a button, so each
  finds out who they are (the phones keep their buttons meanwhile). The session
  starts when the panel first opens and lasts over the next games until CLOSE
  FOR PHONES. With LAN ACCESS off the panel says what it is for and offers to
  switch it on.
- **Over the game** a notice says for 3.5 seconds that a phone joined or is back
  (green), lost the connection or left (red).
- **The phone's page** (`/pad`) has the same buttons as a game played on that phone
  (`touchPad.js`), as large as the screen allows (`arrange`): held sideways
  the shoulder buttons are in the upper corners, upright above the others. A finger slides from button to
  button; one that began on the cross or the stick holds it beyond its edge.
  The cross is drawn as a stick at first, with the same eight directions; the
  switch ✚ / ◉ at the top changes it, and the phone remembers the choice. The
  N64 and the PSP have both already, and no switch.
  Its other pages: the code, which player (BACK leaves it as it is), paused, no game runs, connection
  lost, closed. It is made for fingers and a mouse; the code can be typed too.
- **The connection:** while a game runs the phone sends something every 50 ms,
  because a radio that rests answers late. A phone that hears nothing for 4
  seconds says CONNECTION LOST and tries every second; its key, kept in the
  browser, brings it back to its player. A page that is closed says so at once.

- **The launcher is the session's host,** not the player page: its WebSocket
  outlives a game, and the player page may connect to nothing more than before.
  It tells the server which buttons the running game has (`nameFor` in
  `touchPad.js`), whether it is paused, and the players of the computer's pads
  (looked at twice a second). A reload of the tab goes on with the session; a
  lost server is tried again every 2 seconds.
- **A press** goes to `pressFor` of the adapter and so to EmulatorJS's
  `simulateInput`, for players 1 to 4. Inputs over 23 are refused there too:
  those are EmulatorJS's own functions, such as loading a state.
- **No clash with pads:** a phone's player is marked as taken in EmulatorJS's list
  (`reservePlayers`), before the pads get theirs. So with one phone and two
  pads the pads are players 1 and 3. The keyboard is always player 1, also when
  a phone is. EmulatorJS 4.2.0 has no such list: a second pad is player 2 there
  even when a phone is.
- **No button stays down** when a phone drops (the server lets go) or the
  server does (`releasePlayers`).
- **PAUSE on a phone** opens the pause menu, going on closes it, but only
  from the menu's first page.

## Fullscreen

- **⛶** (or FULLSCREEN in the pause menu) puts the player, with its pause
  menu and corner buttons, in fullscreen; `player.fullscreenOnLaunch` = ON
  does it at PLAY. Until Phase 7.9a there were two, TV + GAME (with the
  frame) and GAME ONLY; an old `tv`, `game` or `true` reads as ON.
- A page already fullscreen (GO FULLSCREEN on the start screen) counts as
  fullscreen: ⛶ then leaves it. A gamepad press is no user activation for
  the Fullscreen API, so after one the player stays as it is, filling the
  window.
- **Leaving fullscreen opens the pause menu** (2026-12-11). In fullscreen
  the browser takes the first Escape to leave it; no page can stop that
  (Chrome's and Edge's Keyboard Lock could, Safari has nothing like it), so
  in Safari a held Escape never reached the menu. Now leaving fullscreen
  while a game plays opens the menu, in the page and in the popup, unless
  Lobby240p left it itself (LEAVE FULLSCREEN, ⛶, closing the player). An
  Escape within 0.5 s of that is ignored by the menu, in case the browser
  passed the key that left fullscreen on to the page.
- **The popup's fullscreen is its own** (2026-12-11): the whole player
  page, so its pause menu, hint and ✕ show in it. It used EmulatorJS's
  (`EJS_fullscreenOnLoaded`), which made only the game fullscreen and so
  hid the menu. It is asked for when the game starts; a browser that
  refuses it there (no click or key in the window yet) is asked again at
  the first click or key that is not Escape. EmulatorJS's own fullscreen
  button is hidden (`EJS_Buttons.fullscreen: false`) for the same reason,
  in the page and in the popup.

## Known limits

- Super Nintendo games hear players 1 and 2 only: EmulatorJS cannot connect a
  multitap (tried 2027-01-02). That holds for pads and phones alike.
- The game is scaled smoothly to the window, not in integer steps; the
  study that shelved integer scaling is in
  [lessons-and-studies.md](lessons-and-studies.md).
- Timers and key events are delayed while the in-app test browser's pane is
  hidden; test timing with the pane visible.

Checked in the code review (2026-12-12) and left as they are, being edge
cases (see [code-review.md](code-review.md)):

- The D-pad and a stick holding the same direction at once: letting go of
  the D-pad lets go of the direction (the two sticks are followed together,
  the D-pad's own events go straight to EmulatorJS).
- A popup left open while `player.mode` is changed to in-page, a game played
  there and the mode changed back: PLAY no longer knows that popup and may
  replace it while it saves.
- A pause menu opened while the game loads may lack SAVE & EXIT until it is
  opened again (in the popup, until the selection moves).
