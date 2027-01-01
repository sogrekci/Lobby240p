# EmulatorJS

**Covers:** `system/js/emulatorjsRuntime.js`, `system/js/runtimeState.js`,
`system/runtimeInventory.js`, `system/runtimeInstaller.js`,
`system/emulatorjsReleases.js`,
`system/data/emulatorjs/<version>.json`,
`tools/build-emulatorjs-manifest.js`, the loader in `system/js/player.js`,
`system/js/emulatorAdapter.js`.
**Related:** [player.md](player.md),
[saves.md](saves.md), [security.md](security.md),
[maintenance.md](maintenance.md).

## What Lobby240p takes from EmulatorJS

[EmulatorJS](https://emulatorjs.org) (GPL-3.0) runs libretro/RetroArch
cores compiled to WebAssembly in the browser, with its own on-screen menu
(save and load states, shaders, controls, core options, fullscreen).
Lobby240p configures it through its documented `EJS_*` globals and hooks and
never modifies or bundles it. It is loaded at run time from its CDN or from
a local copy the user installs.

**Principle: a thin integration.** Everything uses documented options and
callbacks, except a few things that only exist as internals; those are
isolated in one feature-detected adapter (below).

## The pinned version

- `REFERENCE_VERSION` (`emulatorjsRuntime.js`) is **4.2.3**, the version
  Lobby240p is tested with. The latest stable release is 4.2.3; a 4.3.0
  pre-release exists (checked 2026-09-23).
- Lobby240p always loads a **versioned** path
  (`https://cdn.emulatorjs.org/4.2.3/data/`), **never** the floating
  `stable` path: a new EmulatorJS release must not change Lobby240p without
  a test. Accepted versions match `4.x.y` with an optional pre-release
  suffix.
- `emulatorjs.version` (global, per system or per game) selects another version: the
  reference, any version with a shipped manifest (4.2.0–4.2.3), an
  installed one, or one CHECK FOR NEW VERSIONS found (below). Versions
  other than the reference are labelled "not tested with Lobby240p".
- EmulatorJS 4.2.3 asks `stable/data/version.json` for updates whenever the
  page runs on localhost; `player.js` answers that request locally (404),
  in every mode, so it never reaches the network.

## Sources: AUTO, ONLINE, OFFLINE

`emulatorjs.source` (global) and `resolveLaunchRuntime` in
`runtimeState.js`:

| Source | Behaviour |
|---|---|
| AUTO (default) | an installed runtime that has the core → local, else the CDN; the other source is tried once if the first fails |
| ONLINE | always the CDN (with no fallback) |
| OFFLINE | local only; PLAY is blocked (badge `⚠ CORE NOT INSTALLED`) when the core is not installed |

- A version whose core table has no core for the system blocks PLAY in
  every mode (`⚠ NO CORE IN EMULATORJS <version>`). The runtime badge opens
  SETTINGS.
- The choice reaches the player as `ejs=<version>&runtime=local|cdn`
  `[&fallback=1]`. `player.js` sets `EJS_pathtodata`, downloads `loader.js`
  and runs it once it is there (as a `blob:` script); a failure or no answer
  within 4 s cancels the download and moves to the next source in the plan,
  and when none is left, a message says what failed and what to do. (Only
  `loader.js` is timed: EmulatorJS fetches the core itself.) A `<script>`
  with its address could not be cancelled: the browser runs one that
  arrives late even after it left the page, and EmulatorJS would start
  twice (code review, 2026-12-12).
- **Offline mode** (`runtime=local` without `fallback`) also gets a
  Content-Security-Policy from the server that allows only this origin plus
  `blob:` and `data:`, so the browser blocks any request leaving the
  machine (verified: zero external requests, no CSP violations).
- Without runtime information from the server, launches fall back to
  AUTO / CDN.

## Choosing a core

`emulatorjs.core` (per system and per game, Phase 7.4d; not global, since
the cores differ by system): DEFAULT, or one of the cores the version's
table lists for the system (`emulatorCoresFor`; for a system Lobby240p
passes as a core name, such as `a5200` or `mame2003`, that core comes
first, then the others of its system). `launchCoreFor(systemId, romPath)`
in `runtimeState.js` resolves the version, the chosen core and the core
that runs; everything that needs the core uses it: the launch, the runtime
badge, the offline check, the save compatibility, GAME INFO, the installs
and LIBRARY HEALTH.

- The player gets the chosen core as `core` (`EJS_core`). EmulatorJS 4.2.3
  (`getCore`) maps a core name back to its system, so it runs that core;
  a core picked in EmulatorJS's own menu for the game (its
  `retroarch_core` setting in the browser) still wins, like the shader.
  Verified 2026-10-02: Master System with `genesis_plus_gx` loaded that
  core from the installed runtime and `getCore()` answered it.
- `EJS_gameID` stays built from the system's EmulatorJS id, so the game's
  identity and EmulatorJS's own settings for it do not change with the
  core. Save states record the core that made them; CONTINUE skips states
  of another core (see [saves.md](saves.md)).
- A chosen core the version lacks (another version selected later) blocks
  PLAY: `⚠ NO <CORE> IN EMULATORJS <version>`. The value is checked only
  for its form in the settings file (`[a-z0-9_]`, 40 characters).

## Threads

EmulatorJS 4.2.3 has a threaded build of every core
(`cores/<core>-thread[-legacy]-wasm.data`; 4.2.0 and 4.2.1 lack one core),
which can use more than one processor core and needs `SharedArrayBuffer`
(the server sends `player.html` with COOP/COEP). It loads it when
`EJS_threads` is true, unless a choice saved in its own menu (Threads,
`ejs_threads`) says otherwise. `emulatorjs.threads` (Phase 7.8b, per
system and game): AUTO leaves it as before (only PSP and DOS), ON sends
`threads=1`, OFF `threads=0`. PSP (`ppsspp`) and DOS (`dosbox_pure`) keep
threads either way: they have no other build, and EmulatorJS
(`requiresThreads()`) stops with "Error for site owner" when `EJS_threads`
is not set for them.
An offline install already holds every build of an installed core.

Not every threaded build runs: 4.2.3's `pcsx_rearmed-thread` starts a game
and stops after four frames (measured 2026-12-04 with a `.chd` and an
`.m3u`), so ON is ignored for that core (`THREADS_BROKEN_CORES` in
`runtimeState.js`) and the Threads row says so. Turning threads on in
EmulatorJS's own menu still loads it and freezes the game.

EmulatorJS also loads a core's legacy (WebGL 1) build unless WebGL 2 is
chosen in its menu or the core's report asks for it (`defaultWebGL2`;
4.2.3's snes9x report does not). The performance readout shows which
build runs; whether WebGL 2 or threads help is for the measuring round
(Phase 7.8c).

## Runtime manifests

`system/data/emulatorjs/<version>.json` (format 1), built by
`tools/build-emulatorjs-manifest.js <version>` (see
[maintenance.md](maintenance.md)) from that version's own sources:

- **shared files:** `loader.js`, the files it loads, the compression
  helpers `emulator.min.js` references, `version.json`;
- **translations:** `data/localization/*.json` from the GitHub release tag;
- **cores:** every core in `getCores()` of `src/emulator.js`, in each of the
  four variants that exists (`<core>-wasm.data`, `-thread`, `-legacy`,
  `-thread-legacy`), plus `cores/reports/<core>.json`;
- **a core's assets:** what `emulator.min.js` loads beside a core. Only the
  PSP has any (`cores/ppsspp-assets.zip`: fonts, languages, the pictures of
  its own windows). In those windows (save, load, messages) the button signs
  are right but the text is drawn as blocks, with the cores of 4.2.0, 4.2.2
  and 4.2.3 alike (Chrome, 2026-12-13): the core draws the whole picture in
  software, and its drawing options change nothing. A game's own text is
  fine;
- each file with its **size and SHA-256**, and the version's system → cores
  table (the first core is the default).

Not every variant exists for every core; DOS (`dosbox_pure`) exists only
from 4.2.2.

## Installing a runtime

The first global row of SETTINGS → EMULATORJS is **OFFLINE AND VERIFIED**
(`offlineSummaryRows`, Phase 4c): *n* OF *m* SYSTEMS with a bar, counted
by `offlineReadiness()` exactly as LIBRARY HEALTH counts OFFLINE READY
(each system with the version and core it runs; demo systems and systems
without a core left out). Only what really starts from verified files
counts: none with the source ONLINE (every game uses the CDN), and not an
installed version without a manifest (a copied version that has one is
verified like a download); the help and LIBRARY HEALTH say so. A system whose
files are missing loads from the CDN with AUTO and does not start with
OFFLINE. Its help says how many start from verified files
and how many load from the CDN unverified, the size still to download,
and how many systems no install can fix (no core in their version). ENTER
runs the first global install row that is not done (INSTALL MY SYSTEMS,
then INSTALL <version> FOR MY GAMES; a MANUAL row explains itself), or
says that everything is ready or what LIBRARY HEALTH shows. The row is
hidden while an install runs and when there is no system to count.

The other SETTINGS rows (for the selected version):

- global: **INSTALL MY SYSTEMS** (the cores the library runs with the
  global version: each system's, the chosen cores included, and each game's
  with a version or core of its own, `libraryCoresUsing`), **INSTALL ALL
  CORES**, and **INSTALL <version> FOR MY GAMES** for every other version
  systems or games use (MANUAL when it cannot be downloaded);
- system level: **INSTALL THIS SYSTEM**; game level: **INSTALL THIS GAME**
  (the core it runs, with its version).

The request names the cores (`systems` accepts EmulatorJS system ids and
core names; a core name stands for itself).

Each shows the remaining download size or INSTALLED. A version without a
manifest shows MANUAL: download the release from GitHub and extract its
`data/` folder into `runtime/emulatorjs/<version>/`; once there it shows
UNVERIFIED.

`runtimeInstaller.js` (`POST /api/runtime/install`), one job at a time:

1. **Plan** the shared files plus the requested cores (every variant and
   report), minus what is already present and verified.
2. **Download** from the versioned CDN into
   `runtime/emulatorjs-downloads/<version>-<job>/`, 4 at a time, checking
   size and SHA-256 (3 tries); nothing unverified is kept.
3. **Move** into `runtime/emulatorjs/<version>/` only when everything
   verified, `loader.js` **last**, so a version is never recognized
   half-installed.
4. The download folder is removed on success, failure and cancel (Enter on
   the INSTALLING row); leftovers of an interrupted process are removed at
   start and never resumed.

### The inventory

`runtimeInventory.js` lists `runtime/emulatorjs/<version>/` folders with a
valid version name that contain `loader.js`. With a manifest, the present
files are hashed once and remembered in
`runtime/emulatorjs/<version>.verified.json` (size + mtime per file), so
later listings only re-hash changed files.

| Label | Meaning |
|---|---|
| reference | the reference version, every present file verified |
| verified | another version with a manifest, every present file verified |
| incomplete | a shared file missing or wrong, or a core partly present |
| unverified | Lobby240p has no manifest for the version |

A version may hold only some cores; a core counts as installed when every
file of it is present and valid. Library Health shows the source, version,
installed runtimes and offline readiness per system.

Known limits of the OFFLINE AND VERIFIED row, when versions other than
4.2.3 are chosen (the counts and PLAY itself are right):

- ENTER starts one install, the first that is not done, while the size in
  the help is the sum of all of them; press it again for the next version.
- With an UNVERIFIED version chosen for all systems there are no rows for
  the other versions systems or games use, and ENTER gives an unfitting
  message. Choose a system and use INSTALL THIS SYSTEM.
- A system without a core in its version: ENTER may download the shared
  files, which does not make it start; with the source ONLINE the help does
  not mention the missing core (the badge by PLAY does).
- A version found by CHECK FOR NEW VERSIONS says "plays from the CDN" with
  the source OFFLINE too, where it starts only once installed.

## CHECK FOR NEW VERSIONS

The last global row of SETTINGS → EMULATORJS. On request only (never in
the background), `system/emulatorjsReleases.js` (`POST
/api/runtime/releases`) reads
`api.github.com/repos/EmulatorJS/EmulatorJS/releases?per_page=30`
(15 s timeout, no token, a generic `User-Agent: Lobby240p`):

- drafts and pre-releases are left out; tags lose their `v` (`v4.2.3`) and
  must be valid `4.x.y` versions newer than the reference;
- the answer, `{ checkedAt, versions: [{ version, publishedAt }] }`, is kept
  in `runtime/emulatorjs-releases.json` and reported by `GET /api/runtime`
  as `releases`, so it is known at the next start; a failed check (no
  network, HTTP 403 rate limit) keeps the last answer and shows the
  reason;
- one check at a time; a second request shares it.

The row's value is NOT CHECKED, CHECKING…, NONE NEWER or *n* NEW. A found
version joins the choices of `emulatorjs.version`; its hint reads
"UNTESTED new release of <date>, plays from the CDN · manual install
only". With no manifest its core table is unknown, so PLAY is allowed and
EmulatorJS picks the core; INSTALL shows MANUAL. Adopting it for real is
the checklist below.

## Trust

- **Offline installs** are verified file by file against the manifest
  shipped with Lobby240p.
- **CDN mode** loads the pinned version's versioned path over HTTPS, but
  the files EmulatorJS fetches itself (cores) cannot be verified by
  Lobby240p. A spot check on 2026-09-23 found the CDN's 4.2.3 files
  (loader, emulator, fceumm, snes9x, a core report) identical to the
  manifest. For verified play, install the runtime.
- If the CDN disappears, installed runtimes keep working; new installs and
  CDN play stop (options are listed under unscheduled work in
  [roadmap.md](roadmap.md)).

## EmulatorJS's own settings

EmulatorJS's menu keeps its own settings **per game in the browser's
storage** (shader, volume, key mapping, core options), keyed by
`EJS_gameID`. They **win** over the defaults Lobby240p sends
(`EJS_defaultOptions`: the shader). Lobby240p does not set
`EJS_disableLocalStorage`, because that would also throw away the user's
key mapping. Consequences:

- Changing `player.shader` in SETTINGS does not affect a game whose shader
  was changed in EmulatorJS's menu. Keeping one in the pause menu (SHADER)
  does: it clears that choice.
- Clearing the browser's site data resets them; they do not move with the
  project folder.

Other EmulatorJS internals worth knowing (4.2.3):

- `getRetroArchCfg` sets `video_smooth = false`; `video_scale_integer`
  cannot be set from outside.
- Its on-screen gamepad shows only when its own start button was touched or
  its `virtual-gamepad` setting says so, and every window resize shows it
  transparent and hides it again 250 ms later. Lobby240p gives it layouts
  (`EJS_VirtualGamepadSettings`) and decides in `css/touchPad.css` when it
  shows ([player.md](player.md#by-touch)); the class names used are in the
  contract list.
- The canvas backing size is the CSS size × `devicePixelRatio`.
- Custom toolbar buttons (`EJS_Buttons` with new entries) are rejected;
  only built-in buttons can be hidden.
- Only `EJS_gameUrl` is downloaded, so a playlist (`.m3u`) arrives without
  its discs. `EJS_externalFiles` adds files to the emulator's file system,
  but one it downloads from a URL is written as 0 bytes (an `ArrayBuffer`
  handed to `FS.writeFile`); data it is given (a `Blob`) is written whole.
  The player therefore downloads the discs itself
  ([player.md](player.md#the-player-page)).

## The adapter

`emulatorAdapter.js` is **the only code that touches EmulatorJS
internals**. Every function is feature-detected at call time: a missing
function makes the capability false, and the feature built on it is hidden
or reports that it is unavailable, instead of breaking.

| Capability | Internals used | Used for |
|---|---|---|
| `state` | `gameManager.getState()`, `loadState(bytes)` | SAVE & EXIT, autosave, CONTINUE, the LOAD STATE overlay |
| `screenshot` | `takeScreenshot(source, format, upscale)` | pictures in the save lists (4.2.3 gives `EJS_onSaveState` no screenshot) |
| `pause` | `pause()`, `play()`, `started` | the game stands still under the dialog and overlay; nothing is called before the game has started (4.2.3's `play()` fails while it downloads) |
| `frames` | `gameManager.getFrameNum()` | CONTINUE waits for 30 running frames |
| `saveFile` | `getSaveFilePath()`, `FS`, `loadSaveFiles()` | Import Save File from disk |
| `storeSaves` | `saveSaveFiles()`, `FS.syncfs()` | the game's own saves are stored before the player closes ([saves.md](saves.md#the-games-own-saves-on-exit)) |
| `mount` | `on('exit')`, `FS.unmount()` | closing or reloading the page does not delete the stored saves of every game (same place) |
| `gameSaves` | `getSaveFilePath()`, `saveSaveFiles()`, `FS.readFile()`, `stat()`, `writeFile()`, `mkdir()`; `startGame()` wrapped | the game's own saves are copied to disk and put back before the core loads them ([saves.md](saves.md#battery-saves-on-disk)) |
| `arcade` | `Module.callMain([])`, `FS.readdir()` | the arcade core writes its scores: its game is unloaded before the player closes ([saves.md](saves.md#arcade-scores)) |
| `gameSaves`, PSP | `fileName`, `FS.open()`, `read()`, `close()`, `readdir()`, `rmdir()` | the PSP game's code is read from its disc, and its save slots are found by it ([saves.md](saves.md#psp-saves)) |
| `core` | `getCore()` | the core that runs, recorded with each save state |
| `gamepads` | `gamepad.gamepads`, `gamepadSelection`, `updateGamepadLabels()` | a pad connected before the game started gets a player (4.2.3 misses it; see [player.md](player.md#the-player-page)) |
| `controls` | `controls`, `defaultControllers` | players 2-4 get player 1's pad buttons: 4.2.x maps none for them (`sharePadControls`; see [player.md](player.md#the-player-page)) |
| `running` | `preGetSetting()`, `config`, `supportsWebgl2`, `webgl2Enabled` | the threads, build and shader the performance readout shows (`runningOptions`, Phase 7.8a) |
| `shader` | `changeSettingOption()`, `enableShader()`, `settings`, `saveSettings()`, `allSettings`, `config.shaders` | the pause menu's SHADER: shown at once without being saved (`showShader`), and EmulatorJS's own saved choice cleared (`forgetSavedShader`; [player.md](player.md#the-shader-strip)) |
| `cheats` | `cheats`, `updateCheatUI()`, `gameManager.resetCheat()`, `setCheat()`, `loadState()` | the pause menu's CHEATS, given beside EmulatorJS's own list and again after it is drawn or a state loaded (`setCheats`; [player.md](player.md#cheats)) |
| `arcadeCheats` | `gameManager.getCoreOptions()`, `setVariable()`, `changeSettingOption()`, `settings`, `saveSettings()` | FBNeo's cheats, which are core options (`arcadeCheats`, `setArcadeCheat`, `clearArcadeCheats`, `writeCheatFiles`; `noteCheats` tells whether any cheat was on, [saves.md](saves.md#cheats-and-saves)) |
| redraw | `paused`, `gameManager.toggleMainLoop()`, `getFrameNum()` | a paused game runs one frame, so that a new shader or window size shows (`redrawPaused`) |
| `disks` | `allSettings` | a game of several discs starts: 4.2.3 builds its disk menu before its settings menu and the first disc choice writes to `allSettings`, which only the settings menu creates ("Failed to start game"); `prepareDisksMenu` makes it on `EJS_ready`, before the game loads |
| `disks` | `handleSpecialOptions()`, `gameManager.getCurrentDisk()` | a game of several discs does not stop on a black screen: building the disk menu right after the start, 4.2.3 chooses the disc already in, and `setCurrentDisk` opens and closes the tray while the PlayStation starts (Metal Gear Solid, Parasite Eve II: a black 640×480 screen); `keepCurrentDisk` wraps `handleSpecialOptions` on `EJS_ready` so choosing the disc already in does nothing (another disc still changes) |

## Adopting a new EmulatorJS version

The checklist:

1. `node tools/build-emulatorjs-manifest.js <version>`; review the file
   set.
2. `node tools/check-emulatorjs.js <version>`: every name Lobby240p relies
   on (`system/data/emulatorjs-contract.json`: the `EJS_*` options and
   callbacks, the adapter's members, the gamepad labels, the update-check
   URL) is still there (see [maintenance.md](maintenance.md)). Then read the
   diff of `src/emulator.js` for what names do not show: BIOS archive
   extraction, `getRetroArchCfg`, the shader names in `settingsSchema.js`,
   changed behaviour. Results on 2026-12-06: 4.2.3 and 4.3.0-pre have every
   name; 4.2.2 lacks `takeScreenshot` (no pictures in the save lists);
   4.2.0 lacks `gamepadSelection`, `allSettings` and
   `EJS_disableAutoLang`.
3. Core table: added or removed cores and each system's **default core**.
4. Core-specific behaviour: PSP and DOS threads (`requiresThreads()`),
   threaded builds that do not run (`THREADS_BROKEN_CORES`), DOS support.
5. Offline CSP and COOP/COEP: any new network request.
6. The core matrix in [testing.md](testing.md), Safari sound,
   save / load / CONTINUE, and loading states saved with the previous
   version.
7. If the shaders changed, update `player.shader` in `settingsSchema.js`
   and rerun `node tools/shader-previews.js --version <version>` (see
   [maintenance.md](maintenance.md)).
8. Decide whether `REFERENCE_VERSION` moves to it (and update this
   document).

## Licenses

EmulatorJS is GPL-3.0, and some cores have their own licenses, some
non-commercial (for example MAME 2003 and FBNeo). Lobby240p does not
redistribute EmulatorJS or its cores: they come from the CDN or are
downloaded by the user, and an installed runtime keeps its own license
files. See [legal/third-party-notices.md](legal/third-party-notices.md).
