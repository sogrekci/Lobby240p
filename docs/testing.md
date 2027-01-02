# Testing

**Covers:** `tests/` (the automated suite and its fixtures), the manual
smoke test, the browser and core matrices.
**Related:** [maintenance.md](maintenance.md) (release process),
[emulatorjs.md](emulatorjs.md) (adopting a new version).

Lobby240p has a zero-dependency automated suite and a manual smoke test for
what needs a real browser, real emulator cores or a real controller. Record
every manual run in the tables below.

## Automated tests

```sh
node --test tests/*.test.js
```

Node's built-in test runner (`node:test`, `node:assert`) and nothing else:
no npm packages, no browser. More than 600 tests run in about ten seconds.

The tests use deterministic, non-playable fixtures under `tests/fixtures/`
and temporary directories; they never touch the personal `games/` library
or the `settings/`, `saves/` and `runtime/` folders.

### On GitHub

`.github/workflows/tests.yml` runs the same command for every push and pull
request on macOS, Windows and Linux, each with Node 18 (the oldest version
the README names) and the current LTS. The results are under *Actions* on
GitHub. It may only read the repository and installs nothing but Node.js;
its two ready-made steps (`actions/checkout`, `actions/setup-node`) are fixed
by commit. There is no linter: it would be a dependency.

- When a new Node.js becomes LTS (each October), change the second version.
- When GitHub says that a step's version is too old, take the commit of its
  newest release and write the version behind it.
- `.gitattributes` keeps every file byte for byte as it is stored, also in a
  clone on Windows.
- A test that pretends to be on macOS or Linux with paths such as `/mnt` is
  skipped on Windows, whose path rules make `D:\mnt` of them.

### What runs where

| Kind | How | Examples |
|---|---|---|
| Pure modules | `require` the UMD module | `settingsConf`, `settingsSchema`, `libraryState`, `libraryDiscovery`, `libraryDiagnostics`, `emulatorAdapter`, `savesClient`, `romPolicy`, `playlistReferences`, `pathSafety` |
| Server in-process | `LOBBY240P_TEST_ARCHIVE_ROOT` points the server at a fixture or temporary archive; requests go over real HTTP to an ephemeral port | static serving, headers, ranges, every `/api/…` route |
| Server as a process | `spawn(node system/server.js)`, `spawn(node system/start.js)` | an occupied port, the version that starts |
| Launcher scripts | the launcher harness (below) | generations, collection cards, input, SETTINGS, the in-page player |
| Player scripts | a fake window around `player.js` / `playerSaves.js` | loader fallback, PRESS START, save hooks, CONTINUE |
| Installers | a fake `fetch` serving generated files | runtime installs: verification, retries, cancel, `loader.js` last |
| Tools | the tool's exported functions | `tools/shader-previews.js`, `tools/build-game-data.js` |

### The launcher harness

The launcher is a set of classic scripts sharing one global scope (see
[architecture.md](architecture.md)). `createHarness()` in
`tests/phase1a.test.js`:

- builds a small fake DOM (`FakeElement`, `FakeVideo`, `FakeImage`,
  `FakeDOMParser`, `FakeLocalStorage`) with the element ids `index.html`
  uses;
- evaluates each launcher script as **its own script** in one `vm` context,
  in the order of `index.html`, so a top-level reference to a later file
  fails exactly as in a browser (a test also checks that the order in
  `index.html` matches);
- answers the API in memory (settings, library state, collections, saves,
  the runtime, the demo, the folder browser of LIBRARY FOLDERS);
- replaces `fetch` and `requestAnimationFrame` with controllable fakes (a
  test may also pass its own `setTimeout`), so a test can resolve responses
  in any order and prove that a stale answer is dropped;
- removes the final `init()` call and drives start-up itself.

When a launcher change adds an element id or a global, the harness usually
needs the same addition.

### Test files

The files are named after the phase that introduced them; later phases
extend the older files where the behaviour belongs.

| File | Area |
|---|---|
| `phase0.test.js`, `phase0-http.test.js` | path containment, byte ranges, static serving rules, methods |
| `phase1a.test.js` | the launcher harness: generations, collection cards, search, input, SETTINGS, player host, the launcher on a device (`options.hostname`) (the largest file) |
| `phase1b-crt.test.js` | the preview CRT effect attach/detach and rollback |
| `phase1b-player.test.js` | the EmulatorJS loader, fallback, player parameters |
| `phase1b-server.test.js` | server robustness as a separate process |
| `phase1c.test.js`, `phase1d.test.js` | ROM policy, system definitions and aliases, identities over HTTP |
| `phase2a`–`phase2c` | library state schemas and migrations, play history, Favorites |
| `phase2d-gamepad.test.js` | the gamepad adapter |
| `phase2e-discovery.test.js`, `phase2f-diagnostics.test.js` | the collection card derivations (`libraryDiscovery.js`), Library Health derivations |
| `phase3-datastore.test.js` | the data areas and atomic writes |
| `phase3-library-state.test.js` | the library state file, its API and the changes that launchers send |
| `phase3-settings.test.js` | the settings format, schema, resolution, API, reset |
| `phase3-bios.test.js`, `phase6-bios.test.js` | the BIOS manifest, ZIP reader, checks, hints, report |
| `phase4-*.test.js` | runtime inventory, installer, runtime serving and API |
| `phase5b-saves.test.js`, `phase5b-player-saves.test.js` | the save store and API; the player's save hooks and adapter |
| `phase7-collections.test.js` | the custom collections module and `/api/collections` |
| `phase7-popup-menu.test.js` | the popup player's pause menu (`popupMenu.js`) |
| `touch-pad.test.js` | the touch buttons (`touchPad.js`): every core's layout, nothing overlaps, when they show |
| `genres.test.js` | a gamelist's genre by keyword, which genre goes first, the game data's names |
| `phase7-rom-names.test.js` | ROM name tags and region ranks for 1G1R |
| `phase7-statistics.test.js` | monthly totals in the library state (schema 4) and the statistics derivation |
| `access-policy.test.js` | what a device on the home network may ask for: every route decided, refusals, no folder path in any answer, its saves and library state changes |
| `pairing.test.js` | pairing a device: the code's time and tries, the token and its hash, removal, a damaged or unwritable list; what a stranger gets |
| `certificate.test.js` | the certificate for the home network: its content, a client that trusts it, keeping and renewing it, a damaged file |
| `lan-listener.test.js` | LAN access: which address is the home network's, HTTPS and plain HTTP on one port, switching on and off, a changed address, a port in use, the limits, and the real server behind it (on 127.0.0.1) |
| `controller-session.test.js` | phones as controllers: the WebSocket of our own byte by byte, the code, who plays which player, buttons that never stay down, the limits, and the way there through the real server |
| `pad-page.test.js` | the phone's controller page: no button on another at nine screen sizes, what fingers press, the connection and its refusals |
| `warning-page.test.js` | the page before the browser's warning: the words for each browser, where it goes on to |
| `pair-page.test.js` | the page that pairs a device: typing, refusals, the QR code's fragment; the QR encoder, read back bit by bit |
| `about-info.test.js` | Lobby240p's own version from `CHANGELOG.md` (releases, entries as plain text, a git clone), `/api/about` |
| `start.test.js` | the starter (`start.js`, `versions.js`): which version starts, starting again, an update that fails, an occupied port; the real server from `runtime/lobby240p/`, restarting to another version and back |
| `app-updater.test.js` | one-click updates against a pretended GitHub: the check, the download and its limits, refused signatures and packages, cancelling, what is written; restarting, going back, removing old versions |
| `release-signature.test.js` | signed releases: what a signature holds for, the public keys in the code, `tools/sign-release.js` (with keys of its own) |
| `library-folders.test.js` | library folders outside `games/`: systems, files, scans, BIOS, refusals and links; the folder browser (`/api/folders`) and the system a folder's name suggests |
| `battery-saves.test.js` | the game's own saves between browser and disk, with the real save store: copying, restoring, which one wins, what must never be lost, failures |
| `phase7-demo.test.js` | the demo pool, plan and gamelists; `/api/demo`, the demo systems and the `/games/demo/` paths |
| `game-data.test.js` | the game data tool's reading and joining of `.dat` files; the shape of every `system/data/games/*.json` |
| `game-recognition.test.js` | name, CRC, header and title; files not opened; the kept CRCs; `/api/recognize` and its boundary |
| `game-fingerprints.test.js` | fingerprints of zips, files and disc images; which games have one, when it is kept and dropped; the games with saves |
| `lost-games.test.js` | games whose file is gone: matches by content, name and title, arcade, what each has, folders that are not there; `/api/lost-games` |
| `cheat-library.test.js` | the CHEATS FOLDER: where files are found, match by name, recognised name and title, the chosen version, several files of a game, arcade includes, links, refusals, `/api/cheats`, the count for LIBRARY HEALTH and the folder browser's count |
| `cheat-installer.test.js` | INSTALL CHEATS against a pretended internet: both ZIPs checked and read without unpacking, the user's folder first, update, every failure keeps what was there, cancel, busy; the row in `phase1a.test.js` |
| `cheat-files.test.js` | cheat files: names and headings, the code forms of each core, what is left out and counted, limits, FBNeo's choices and includes; files written for the tests |
| `join-game.test.js` | joining: every save, the two autosaves, a disk failing at each step, collections, settings, added-up histories; `/api/lost-games/join` and what it refuses |
| `phase1a.test.js` (CHEATS in the pause menu) | the list by keyboard and gamepad, the search, WHICH VERSION? and its setting, arcade options, all off at the next start; the adapter's part in `phase5b-player-saves.test.js` |
| `phase1a.test.js` (phones as controllers) | the launcher as the session's host: presses, pause, the pads' players, a lost server, a session that ended; the CONTROLLERS panel and the notices |
| `phase1a.test.js` (the attract mode) | when it starts, stays away and ends; which games it picks and leaves out; its keys |
| `phase1a.test.js` (GAMES NOT FOUND) | the section's rows, the two steps of joining, reading the changed files again, refusals; LIBRARY HEALTH's count |
| `shader-previews.test.js` | the shader preview tool's parser; a preview picture for every shader |
| `icons.test.js` | the icon files against `tools/icons.js`, their sizes and the maskable safe zone; the manifest; the icon links; `/favicon.ico` and the manifest's type |
| `review-security.test.js` | the security fixes of the code review (2026-12-11): links at the roots, Host and other-site checks, sandboxed library files, playlists through a link, a damaged library state, ZIP and download limits |
| `docs-links.test.js` | the links of the README, the user guide (`guide/`) and `docs/`: files, headings and screenshots exist; every guide page is in its index |

### Fixtures

- `tests/fixtures/archive/`: a tiny, non-playable library (every ROM,
  image, video, BIOS and disc track is dummy text): a valid and a malformed
  gamelist, missing and orphaned media, junk files, disc sidecars, an M3U
  playlist, unusual file-name characters, an empty system.
- `tests/fixtures/canonical-archive/`: real folder ids (`nes`, `gb`, `psx`,
  `segacd`, `sfc`, `gba`) so HTTP tests exercise the production alias and
  ROM policy.
- Tests that write (settings, saves, runtimes, frames) create a temporary
  archive and remove it.

### Writing a test

- Put it in the file of its area; use the harness for launcher behaviour
  and real HTTP for server behaviour.
- Test the rule, not the implementation: "a late answer for system A does
  not render over system B" rather than "variable X is 3".
- Keep tests deterministic: fake time, fixed random functions, no network.
- An oversized request body is refused (413) from its declared
  `Content-Length` and the connection closed before the body is read:
  test it with `http.request`, that length and one byte of body, not by
  sending the whole body (the close resets a sender still writing).
- Wait for a spawned process's `'close'` event, not `'exit'`, before
  reading its output (its pipes may still hold data at `'exit'`).
- A test that starts a server ends it with `closeServer()`
  (`tests/helpers/closeServer.js`): under Node 18 a plain `server.close()`
  can wait for ever.
- A file changed right after it was written can keep its time on a fast
  disk; set a later one (`fs.utimesSync`) where the time matters.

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
5. The collection cards: each list and its system tags, PLAY and CONTINUE
   of a game from another system (its BIOS badge names the system), a
   Favorite or a first play making a hidden card appear at the next step,
   SETTINGS → COLLECTIONS (a card off, position end, empty cards shown),
   SURPRISE, PageUp/PageDown paging.
5a. The list: O opens LIST; every sort; a filter of each kind, the
   FILTERED title, a filter that empties the list (the menu keeps LIST),
   CLEAR FILTERS; filters kept per card; Shift+letter and the keyboard's
   JUMP; SEARCH ALL GAMES with the mouse, Enter and A.
5b. Custom collections: NEW COLLECTION with the keyboard, the on-screen
   keyboard and the mouse; IN / OUT; RENAME; delete twice (also the card on
   show); the card and its list; export and import; a damaged
   `collections.json` is reported and left alone.
5c. 1G1R on a No-Intro set: groups and counts, the preferred region, the
   last played version, VERSIONS, grouping off again.
5d. Interface sounds: each sound once by keyboard, mouse and gamepad (a
   gamepad-only start stays silent until a click or key); a held D-pad;
   OFF and the volume; none in a game.
5e. STATISTICS (T): the numbers against a few known plays, this month
   after playing, a library with games that share a ROM.
5f. Search grid: a search of 1–9 results at 1440×900 (and a smaller
   window: 2 columns, fewer rows), the arrows and the D-pad in it, Esc and
   B, tiles without artwork, OFF.
5g. Grid view: AUTO on a scraped and a scanned system, GRID and LIST,
   THIS SYSTEM, L1/R1 and PgUp/PgDn between systems, a long grid (a large
   library from `tools/large-library.js`, see maintenance.md).
5h. BIOS from loose files: a system's ZIP replaced by its files loose, in
   a folder and renamed; the game starts (an NDS and a PSX game), LIBRARY
   HEALTH and the GAME MENU say "assembled"; nothing appears in games/.
6. SETTINGS (M): the level tabs (Tab), every section (PgUp/PgDn), a global,
   a system and a game value, inheriting again (the first value), the
   shader previews, LIBRARY HEALTH (H), export library data and
   import it back; the changes survive a reload; Esc closes it and the
   preview restarts.
7. PLAY opens the in-page player, the game filling the window above the
   help bar; ✕ and holding Escape open the pause menu over the game;
   RESUME returns to the game, EXIT to the launcher with the preview
   restored; FULLSCREEN and ⛶ switch fullscreen, and pausing in
   fullscreen keeps it.
7a. GAME MENU (G): the save cards (start, delete twice), IN-GAME SAVES (an
   older copy twice, then PLAY starts with it), GAME SETTINGS
   (a change reaches only this game), GAME INFO, the ☆; the game panel's
   ☆ after the title and PLAY / CONTINUE ▼.
7b. Space: a tap continues, a hold fills the line and opens the save
   picker; ▼ and L open it too; after switching a game's EmulatorJS
   version, its older states show ⚠ and CONTINUE skips them.
8. `player.fullscreenOnLaunch` ON (with a click or key), a vertical arcade
   game (narrow in the middle) and a DS game (both screens);
   `player.shader` and `player.volume` apply.
9. Safari: a PSP game shows PRESS START and starts after a click or Enter.
10. `player.mode=popup`: PLAY opens the popup; a held Escape and the
    gamepad's Select+Start open its pause menu, whose EXIT (and closing the
    window) restores the preview. Popup blocked: the status message appears and no play is
    recorded.
11. Repeated launch/exit (10×) of a heavy core does not grow memory.
12. Hold Escape 0.8 s in a windowed game: the pause menu opens and stays;
    ↑ ↓ reach every item. SHADER: ← → change the picture of the paused game,
    Escape puts it back, Enter keeps it and the next start has it; a window
    resized during the pause keeps its picture. Safari after GO FULLSCREEN: ⛶ leaves fullscreen.
13. Preview sound on in Safari: CLICK FOR SOUND appears; a click or key turns
    the sound on.
14. Without a mouse: PageUp/PageDown, M, H, G, F, R, Space, L; the help bar
    matches each screen. Its pages turn (8 s, then 4 s; held under the
    pointer); on the main screen page 1 changes with the selected game
    (saves, favourite, a game that cannot start) once the selection rests;
    a narrow window (about 1000 px) moves items to a next page and keeps
    BACK on page 1.
14b. Hold ↓ (keyboard, D-pad, stick) on ALL GAMES, in a grid and a list:
    rows for 1.2 s, then letter by letter about 4 a second, the list
    dimmed and the letter large and white over it; ↑ goes back by letter; YEAR sorting jumps by
    year, PLAY TIME by percent; Home/End reach the first and last game.
    On a system of 250 games or fewer (and after a search that leaves
    that many) holding moves by rows to the end, with no letter.
14a. Without a keyboard: every help bar action is clickable (SETTINGS,
    GAME MENU, SEARCH, SAVES, SECTION, LEVEL, BACK …) and reaches every
    function; "1/2" turns the page. With Controls help bar OFF the bar
    comes when the mouse moves, goes after 3 s or at a key, and the page
    does not jump.
14c. Hold Del on a save, and Enter on RESET ALL SETTINGS: it asks once and
    waits for a new press.
14d. `player.mode` popup: with a game running, selecting another game in the
    launcher shows its picture, no video or sound; closing the popup brings
    the video back.
15. Saves (a light core and PSP): in-game Save State shows STATE SAVED and
    appears with a screenshot in Load State; loading works; SAVE & EXIT;
    `player.autosaveOnExit` on EXIT; CONTINUE and the save picker start
    from the chosen state, also in popup mode;
    deleting needs a second press; Export/Import Save File round-trips;
    saves survive clearing browser data. A save made in the game itself
    (a battery save) is there at the next start after EXIT, SAVE & EXIT, a
    closed popup window and a reload, and so are other games' saves.
    After clearing the browser's data it comes back from `saves/`. An arcade
    game's new high score is on its screen at the next start.
16. RESET THIS GAME / SYSTEM / ALL SETTINGS (the `.bak` file appears).
17. BIOS: with a correct, a partial (e.g. `psx.zip` without the EU file), a
    renamed-member and a damaged ZIP, Library Health shows YOUR LIBRARY and
    ALL SYSTEMS (Enter/A expands) with the right statuses and hints; the
    system badge matches; PLAY still works; nothing under `games/` changes.
18. EmulatorJS core: EMULATORJS CORE for a system and for one game (e.g.
    the DS on DeSmuME, NES on Nestopia): the game boots on that core (GAME
    INFO names it), INSTALL MY SYSTEMS / INSTALL THIS GAME include the core, OFFLINE mode
    plays it after the install; a version without that core shows the badge.
19. Demo library: the question on an empty library (each answer, keyboard,
    gamepad, mouse), INSTALL / REMOVE in LIBRARY DATA (both settings
    answers), PLAY on a demo game in the in-page player and in a popup
    (video with sound, the pause menu, EXIT), STATISTICS fill in.
20. CHECK FOR NEW VERSIONS (SETTINGS → EMULATORJS, with the keyboard, the
    mouse and a gamepad): NOT CHECKED until chosen; online it shows NONE
    NEWER or *n* NEW and the found versions appear in EMULATORJS VERSION
    (UNTESTED in the hint, INSTALL … MANUAL); with the network off it shows
    COULD NOT CHECK… and keeps the last answer; after a restart the row
    shows the last answer without asking.
21. OFFLINE AND VERIFIED (SETTINGS → EMULATORJS, global, first row): the
    count matches LIBRARY HEALTH's OFFLINE READY; Enter (keyboard, click,
    gamepad A) starts the install, the row gives way to INSTALLING and
    comes back with the new count; with everything installed Enter only
    says so; at THIS SYSTEM / THIS GAME there is no such row. With the
    source ONLINE it counts 0 and says why.

### Fresh install

1. A clean copy (a fresh clone or the user package, unzipped somewhere new):
   `settings/`, `saves/` and `runtime/` hold only their README.
2. macOS: double-click `start.command`; Linux: `./start.sh`; Windows:
   `start.bat`. The browser opens on `http://127.0.0.1:8080/`. On macOS and
   Windows with the ZIP downloaded by a browser (a copy made on the same
   computer has no mark of the internet): the warning and the way past it
   are as the guide says ([getting
   started](../guide/getting-started.md#the-first-time-on-macos-and-windows)).
3. Without Node.js on the PATH, the script says so and stops.
4. With port 8080 already taken, the server says so and exits nonzero.
5. The first start with your games: no settings file yet (defaults apply,
   LIBRARY HEALTH says so), the first setting change creates
   `settings/lobby240p.conf`; the first play creates
   `settings/library-state.json`; nothing appears under `games/`.
6. Stopping (closing the window or Ctrl+C) and starting again keeps
   settings, Favorites, history and saves.

### One-click update

From the release before, in a copy started with its start script; on macOS
and on Windows (`start.bat`).

1. SETTINGS → ABOUT shows the version; CHECK FOR UPDATES with the network
   off says COULD NOT CHECK…, with it on `X.Y.Z IS OUT`.
2. UPDATE TO: the bar moves, Enter cancels; again, to RESTART WITH.
3. RESTART WITH: the page comes back to ABOUT by itself, no new tab opens,
   the window with the server stays; games, settings, Favorites and saves are
   there. Once with the mouse alone, once with a gamepad alone.
4. GO BACK TO and RESTART WITH again. Stop and start: the version chosen
   last starts.
5. Started in full screen: what the browser does with it on the reload.

The published 1.1.0 was tried so on macOS (2026-12-20), through the server's
API: a copy whose changelog said 1.0.9 found it, downloaded it, accepted its
signature, started it and went back. Windows has not been tried.

1.2.0 was tried the same way on macOS (2027-01-01), from the published 1.1.0: it
found, downloaded and started 1.2.0, the settings and saves were there, and it
went back to 1.1.0. The buttons of ABOUT and Windows were not tried.

### Gamepad (standard mapping)

1. D-pad, left stick and right stick navigate (an arcade stick on DP, LS
   and RS); the stick does not drift.
1a. A game started with the gamepad takes the gamepad's input (D-pad,
   buttons); Safari's PRESS START is skipped with A or Start and a click
   turns the sound on.
2. A = PLAY, B = BACK, X = SURPRISE, Y = FAVORITE; in SETTINGS, Left/Right
   and A change values.
3. A gamepad PLAY opens the in-page player; pressing Select+Start opens the
   pause menu, D-pad chooses, A confirms, B resumes; on SHADER's strip
   Left/Right change it, A keeps it, B puts the old one back.
4. Start screen with a gamepad only: Up/Down and A in the fullscreen
   question, A enters; in the launcher L1/R1 (page the list), Start (SETTINGS;
   L1/R1 sections, Select levels), Select (GAME MENU), L2 (tap: CONTINUE,
   hold: the save picker), R2 (the on-screen keyboard: type, X deletes,
   Y space, B done); the help bar switches to gamepad labels.
5. In popup mode, a gamepad PLAY either opens the player or shows the
   keyboard/mouse confirmation message (browser-dependent), never a silent
   failure.
6. Two pads, Mario Bros. (NES) "2 PLAYER GAME A": both play; a pad
   connected during the game joins; a pad that disconnects and returns
   plays its player again. With a Joy-Con connected before a DualShock 4,
   the DualShock 4 is player 1 (its Select chooses the game mode). Only
   player 1's Select+Start opens the pause menu.

### Filesystem (Windows)

1. A directory junction under `games/roms/` is not scanned or served.
   Lobby240p only reads real folders inside the project, so a junction
   (a folder that points elsewhere) must be skipped, both inside a system
   folder and as a system folder. In a Command Prompt (`cmd`, not
   PowerShell; a junction needs no administrator), with `<project>` the
   project folder and two copies of a game outside it. Paste the commands
   **one at a time** (pasted together they can run as one `mkdir`), keep
   the game's extension in the copy's name, and make sure `linked` and
   `n64` do not exist yet (`mklink` answers "Cannot create a file when
   that file already exists"):

   ```bat
   mkdir C:\junction-test\inside
   mkdir C:\junction-test\n64
   copy "<project>\games\roms\nes\<a game>.zip" C:\junction-test\inside\test.zip
   copy "<an N64 game>.z64" C:\junction-test\n64\
   mklink /J "<project>\games\roms\nes\linked" C:\junction-test\inside
   mklink /J "<project>\games\roms\n64" C:\junction-test\n64
   ```

   `dir "<project>\games\roms\nes"` then lists `linked` as `<JUNCTION>`.

   (Any system without a folder of its own does instead of `n64`.) Start
   Lobby240p: the NES list has no `test` game, no N64 system appears, and
   `http://127.0.0.1:8080/games/roms/nes/linked/test.zip` answers 404.
   Then stop Lobby240p and remove the two links with `rmdir
   "<project>\games\roms\nes\linked"` and `rmdir
   "<project>\games\roms\n64"` (`rmdir` without `/s` removes only the
   link, never `C:\junction-test`).
2. The project folder can be renamed and still starts: stop Lobby240p,
   rename the folder (for example `Lobby240p` → `Lobby 240p test`), start
   `start.bat` again: the launcher, settings, Favorites and saves are all
   there.

## The live round of 1.2

What headless Chrome and the test suite could not show: **Safari** and a **real
gamepad**. Do part A in Safari with the mouse and the keyboard, part B with the
gamepad alone (Safari or Chrome), part C on Windows. Mark each item ✅, ❌ (with
a note) or n/a. Items 2 to 5 change saves and settings: use a copy of them.

### A. Safari, mouse and keyboard

✅ 2027-01-01 (maintainer, macOS), all six. Found and fixed: UPDATE downloaded the
same cheats again every time (2), and a `segasaturn` folder, like 16 other ids,
had no logo. The display sleeps at the system's own time while the videos play (6).

1. **Genres:** SETTINGS → COLLECTIONS → Genre cards on. ALL SYSTEMS (B) has a
   GENRES heading with logos; a card opens and lists games of several systems.
   O → GENRE filters a list. LIBRARY HEALTH → GENRES has numbers.
2. **INSTALL CHEATS** (SETTINGS → CHEATS, about 43 MB): the progress moves, Enter
   cancels; again, to INSTALLED CHEATS. There UPDATE ends well, and REMOVE
   brings INSTALL CHEATS back. Install once more for the next item.
3. **Cheats in a game:** Super Mario World or another SNES game, then an arcade
   game. Esc held → CHEATS: one on (`CHEATS: 1 ON`), its effect shows, ALL OFF.
   `/` searches a long list, PgUp/PgDn change the heading. ←→ change an arcade
   cheat with several choices.
4. **Saves and cheats:** a state saved with a cheat on has the yellow CHEATS
   mark. CONTINUE starts with every cheat off; a state saved then has the mark
   too.
5. **Renamed game:** in a library that may be changed, play a game that saves by
   itself (unzipped, for example NES or Game Boy), exit, rename its file,
   reload. SETTINGS → GAMES NOT FOUND → the game → the file → JOIN: JOINED, the
   section is gone, and the game goes on from its own save.
6. **Attract mode** set to AFTER 2 MIN (SETTINGS → INTERFACE):
   - It starts by itself after two minutes; the picture is smooth, and there is
     sound when *Preview video sound* is on.
   - → shows another game; Enter goes to it without starting it. Another time a
     moved mouse goes back to where you were.
   - It does not start in a game, in SETTINGS, or with another app in front.
   - Left alone: note whether the display still goes to sleep while the videos
     play, and after they end (30 minutes).

### B. Gamepad alone

✅ 2027-01-01 (maintainer, macOS), all five.

1. **Cheats list:** SELECT+START → CHEATS. A held direction goes on through the
   list, L1/R1 change the heading, A switches, R2 opens the search with the
   on-screen keyboard, B goes back step by step to the game.
2. **INSTALL CHEATS:** install, cancel, UPDATE, REMOVE.
3. **GAMES NOT FOUND:** choose a game, choose a file, B goes back, JOIN.
4. **Genres:** a genre card opens from ALL SYSTEMS (B); the GENRE filter.
5. **Attract mode:** ← → show other games, A goes to one, B goes back, and so
   does any other button, without doing anything else. An analog stick that
   drifts must not keep it from starting.

### C. Windows

Not done before 1.2.0, and the release does not wait for it (maintainer,
2027-01-01): the suite passes on Windows, the start scripts are 1.1.0's, and the
maintainer has no OneDrive to try (2) with.

1. The [first start](#fresh-install) with Smart App Control on.
2. A OneDrive file that is not downloaded: it stays so after its system's list
   was opened, and the attract mode leaves its video out.
3. The [one-click update](#one-click-update) from 1.1.0 (1.2.0 is out).

## Browser matrix

| Date | Browser + version | OS | Launcher | Gamepad | In-page player | Popup launch | Notes |
|---|---|---|---|---|---|---|---|
| 2026-12-06 | Chrome | macOS, Windows | ✅ | ✅ | ✅ | | the release rounds (decisions.md, the last test round) |
| | Edge | | not tested for v1.0.0 (maintainer, 2026-12-11) | | | | |
| 2026-12-13 | Firefox 157 | macOS | | | | | only 1.0.1's in-game saves after every exit, headless ✅; the rest is not tested |
| 2026-12-06 | Safari | macOS | ✅ | ✅ | ✅ | | a click or key per game (PRESS START) |
| 2026-12-20 | Chrome, Safari | macOS | ✅ | ✅ | ✅ | | before 1.1 (maintainer): fullscreen and the shader strip |
| 2026-12-20 | Chrome | Windows 10 | ✅ | | ✅ | | before 1.1 (maintainer): found the white scrollbars and the bar in place of a rating; both tried again after the fix |

## Core matrix (EmulatorJS 4.2.3)

Test one legal game per core, through the CDN and through a local runtime.
"Boots" means the game reaches its title screen; note BIOS used, if any.

Filled on 2026-12-06: the maintainer has played games of every system of
their library (Chrome and Safari on macOS, source AUTO) up to 2026-12-05.
✅ is in the column of the source AUTO uses for that system, by what was
installed on 2026-12-06 (the local runtime when its core is installed,
otherwise the CDN); – is a source not run separately. Both sources serve
the same files (the CDN spot check in [emulatorjs.md](emulatorjs.md#trust)).

| System | Core | BIOS | CDN | Local | Browser | Date | Notes |
|---|---|---|---|---|---|---|---|
| nes | fceumm | — | ✅ | ✅ | Chrome, Safari | 2026-09-21 – 12-05 | CDN and local both in the Phase 4 probe |
| snes | snes9x | — | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| gb / gbc | gambatte | optional | ✅ | – | Chrome, Safari | to 2026-12-05 | |
| gba | mgba | optional | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| megadrive | genesis_plus_gx | optional | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| mastersystem | smsplus | optional | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| gamegear | genesis_plus_gx | optional | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| segacd | genesis_plus_gx | required | | | | | not in the maintainer's library |
| psx | pcsx_rearmed | required | – | ✅ | Chrome, Safari | 2026-12-05 | Tekken 3, two players with the sticks; Metal Gear Solid's two discs: 7.6a, still to test |
| n64 | mupen64plus_next | — | | | | | not in the maintainer's library |
| nds | melonds | required | ✅ | – | Chrome, Safari | to 2026-12-05 | |
| nds | desmume, desmume2015 (`emulatorjs.core`) | required | | | Chrome | 2026-11 | DeSmuME chosen for one game (7.6c); source not recorded |
| psp | ppsspp (threads) | — | – | ✅ | Chrome, Safari | 2026-09-21 – 12-05 | threaded build, intro video in the Phase 4 probe |
| dos | dosbox_pure (threads) | — | – | ✅ | Chrome (headless) | 2027-01-02 | threaded build, a small test program of our own; no real game yet |
| arcade | fbneo | — | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| atari2600 | stella2014 | — | ✅ | – | Chrome, Safari | to 2026-12-05 | |
| atari5200 | a5200 | — | – | ✅ | Chrome, Safari | to 2026-12-05 | |
| lynx | handy | required | | | | | not in the maintainer's library |
