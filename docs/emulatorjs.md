# EmulatorJS

**Covers:** `system/js/emulatorjsRuntime.js`, `system/js/runtimeState.js`,
`system/runtimeInventory.js`, `system/runtimeInstaller.js`,
`system/data/emulatorjs/<version>.json`,
`tools/build-emulatorjs-manifest.js`, the loader in `system/js/player.js`,
`system/js/emulatorAdapter.js`.
**Related:** [player-and-frames.md](player-and-frames.md),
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
- `emulatorjs.version` (global or per system) selects another version: the
  reference, any version with a shipped manifest (4.2.0–4.2.3), or an
  installed one. Versions other than the reference are labelled "not tested
  with Lobby240p".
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
  `[&fallback=1]`. `player.js` sets `EJS_pathtodata` and adds `loader.js` as
  a script; a failure or no answer within 4 s moves to the next source in
  the plan, and when none is left, a message says what failed and what to
  do. (Only `loader.js` is timed: EmulatorJS fetches the core itself.)
- **Offline mode** (`runtime=local` without `fallback`) also gets a
  Content-Security-Policy from the server that allows only this origin plus
  `blob:` and `data:`, so the browser blocks any request leaving the
  machine (verified: zero external requests, no CSP violations).
- Without runtime information from the server, launches fall back to
  AUTO / CDN.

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
- each file with its **size and SHA-256**, and the version's system → cores
  table (the first core is the default).

Not every variant exists for every core; DOS (`dosbox_pure`) exists only
from 4.2.2.

## Installing a runtime

SETTINGS rows (for the selected version):

- global: **INSTALL MY SYSTEMS** (the default cores of the systems in the
  library) and **INSTALL ALL CORES**;
- system level: **INSTALL THIS SYSTEM**.

Each shows the remaining download size or INSTALLED. A version without a
manifest shows MANUAL: download the release from GitHub and extract its
`data/` folder into `runtime/emulatorjs/<version>/`.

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
| unverified | no manifest (installed by hand) |

A version may hold only some cores; a core counts as installed when every
file of it is present and valid. Library Health shows the source, version,
installed runtimes and offline readiness per system.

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
storage** (shader, volume, key mapping, core options such as the DS screen
gap), keyed by `EJS_gameID`. They **win** over the defaults Lobby240p sends
(`EJS_defaultOptions`: shader, frame core options). Lobby240p does not set
`EJS_disableLocalStorage`, because that would also throw away the user's
key mapping. Consequences:

- Changing `player.shader` in Lobby240p does not affect a game whose shader
  was changed in EmulatorJS's menu (reset it there).
- Clearing the browser's site data resets them; they do not move with the
  project folder.

Other EmulatorJS internals worth knowing (4.2.3):

- `getRetroArchCfg` sets `video_smooth = false`; `video_scale_integer`
  cannot be set from outside.
- The canvas backing size is the CSS size × `devicePixelRatio`.
- Custom toolbar buttons (`EJS_Buttons` with new entries) are rejected;
  only built-in buttons can be hidden.

## The adapter

`emulatorAdapter.js` is **the only code that touches EmulatorJS
internals**. Every function is feature-detected at call time: a missing
function makes the capability false, and the feature built on it is hidden
or reports that it is unavailable, instead of breaking.

| Capability | Internals used | Used for |
|---|---|---|
| `state` | `gameManager.getState()`, `loadState(bytes)` | SAVE & EXIT, autosave, CONTINUE, the LOAD STATE overlay |
| `screenshot` | `takeScreenshot(source, format, upscale)` | pictures in the save lists (4.2.3 gives `EJS_onSaveState` no screenshot) |
| `pause` | `pause()`, `play()` | the game stands still under the dialog and overlay |
| `frames` | `gameManager.getFrameNum()` | CONTINUE waits for 30 running frames |
| `video` | `gameManager.getVideoDimensions('aspect')` (or width/height) | the AUTO arcade monitor |
| `saveFile` | `getSaveFilePath()`, `FS`, `loadSaveFiles()` | Import Save File from disk |
| `core` | `getCore()` | the core that runs, recorded with each save state |

## Adopting a new EmulatorJS version

The checklist (the compatibility-check tool that automates step 2 is
planned for v1.0.0; see [roadmap.md](roadmap.md)):

1. `node tools/build-emulatorjs-manifest.js <version>`; review the file
   set.
2. Check that every name Lobby240p relies on still exists in
   `emulator.min.js` / `src/emulator.js`: the adapter's functions above,
   the `EJS_*` options and callbacks `player.js` and `playerSaves.js` set,
   the update-check URL, BIOS archive extraction, `getRetroArchCfg`, the
   shader names in `settingsSchema.js`. Read the diff of `src/emulator.js`.
3. Core table: added or removed cores and each system's **default core**
   (nds must stay melonDS for the DS frame's screen gap; arcade FBNeo for
   the arcade monitor).
4. Core-specific behaviour: melonDS option names, FBNeo's aspect for
   rotated games, PSP threads, DOS support.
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
