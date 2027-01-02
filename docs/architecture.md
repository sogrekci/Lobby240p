# Architecture

**Covers:** the whole application at a high level.
**Read next:** [server-and-api.md](server-and-api.md), [launcher.md](launcher.md).

## What Lobby240p is

Lobby240p is a local, single-user retro game launcher. A small Node.js
server (no npm dependencies) serves the application and a few JSON APIs on
`127.0.0.1`; the browser shows the library (systems, games, artwork, video
previews) and runs the games with [EmulatorJS](https://emulatorjs.org),
which runs RetroArch cores in WebAssembly.

There is no database and no build step. The library is whatever is in
`games/` (folders, ROM files, optional EmulationStation `gamelist.xml`
files and media), read live. The only things Lobby240p writes are its own
settings, the library state (Favorites, play history), save states and
downloads, each in a dedicated folder beside `games/`.

## Principles

These hold for every change (the reasons are in [decisions.md](decisions.md)):

1. **Zero npm dependencies, no build step.** The server uses Node built-ins
   only; browser files are served exactly as written.
2. **Local-first, single user.** The server binds to `127.0.0.1` only,
   unless the user switches on LAN access (`server.lan`, 1.3).
   Network access happens only for EmulatorJS from its CDN (unless an offline
   runtime is installed), for downloads the user starts (EmulatorJS, a new
   version of Lobby240p) and for CHECK FOR NEW VERSIONS and CHECK FOR
   UPDATES (GitHub, when the user asks).
3. **The filesystem is the source of truth for the library.** ROMs,
   gamelists, media and BIOS files are read, never written, moved or deleted.
4. **Writes only in the data areas** `settings/`, `saves/` and `runtime/`,
   through one module (`system/dataStore.js`).
5. **Root-folder independence.** The project folder can be renamed or moved:
   the server finds the root relative to its own file, and browser paths are
   root-relative (`/system/…`, `/games/…`), never containing the folder name.
6. **Thin EmulatorJS integration.** Documented `EJS_*` options and hooks,
   plus one isolated, feature-detected adapter for the few internals needed
   (`system/js/emulatorAdapter.js`).
7. **Input parity.** Every function works with the mouse alone, the keyboard
   alone and a gamepad alone. Known exception (decided 2026-10-04): Safari
   starts sound in the player page only after a click or key there, and
   the cores wait for the sound, so starting a game in Safari needs one
   click or key on PRESS START; everything else, the game itself included,
   works with a gamepad alone. A browser rule no page can lift; whether
   the cores can run without waiting for sound is a research item in
   [roadmap.md](roadmap.md#unscheduled-future-work).
8. **Identity.** Pixel type, CRT feel, the carousel layout and the playful
   copy stay; new UI matches them.

## Folders

```
<project root, any name>/
├── README.md, LICENSE, CHANGELOG.md
├── start.command, start.sh,    start the server (and open the browser):
│   start.bat                   macOS (double-click), Linux, Windows
├── guide/                       the user guide (and its screenshots)
├── docs/                        this documentation
├── .github/workflows/           the tests on GitHub, for every push
├── system/                      the application (served at /system/)
│   ├── start.js                 starts the chosen version's server (and again)
│   ├── versions.js, aboutInfo.js            versions of Lobby240p; its own version
│   ├── appUpdater.js            CHECK FOR UPDATES, UPDATE TO (one-click updates)
│   ├── releasePackage.js, releaseSignature.js   what a release's ZIP must hold; its signature
│   ├── server.js                HTTP server and API routes
│   ├── dataStore.js             the only code that writes to disk
│   ├── accessPolicy.js          what a device on the home network may ask for
│   ├── pairing.js               pairs a device: the code, its token, the list
│   ├── lanListener.js, requestLimits.js     the listener on the home network; its limits
│   ├── controllerSession.js     phones as controllers: the code, who plays which player
│   ├── pad.html                the page of a phone that is a controller (js/padPage.js)
│   ├── webSocket.js             a WebSocket for short messages, with Node alone
│   ├── certificate.js           its certificate for HTTPS, made without a tool
│   ├── pathSafety.js            path containment and symlink checks
│   ├── romPolicy.js             fallback scan: which files are games
│   ├── saveStore.js             save states and save files
│   ├── biosCheck.js, zipReader.js,          BIOS verification and assembly
│   │   zipWriter.js
│   ├── runtimeInventory.js, runtimeInstaller.js   EmulatorJS installs
│   ├── emulatorjsReleases.js    CHECK FOR NEW VERSIONS (GitHub releases)
│   ├── demoLibrary.js           the demo library: install and remove
│   ├── libraryFolders.js        library folders outside games/ (read only)
│   ├── folderBrowser.js         the folder browser of LIBRARY FOLDERS (names only)
│   ├── gameRecognition.js       which game a file is: name, genre, players
│   ├── gameFingerprints.js      what the files of the user's own games hold
│   ├── lostGames.js             own games whose file is gone, and what matches
│   ├── cheatFiles.js            reads cheat files (.cht, .ini)
│   ├── cheatInstaller.js        INSTALL CHEATS: the downloads in runtime/cheats/
│   ├── cheatLibrary.js          the CHEATS FOLDER and installed cheats; a game's
│   ├── joinGame.js              gives a lost game's saves, history … to its file
│   ├── demo/                    the demo pack: pool.txt, media/, placeholder.zip
│   ├── index.html               the launcher page
│   ├── player.html              the game page (EmulatorJS host)
│   ├── pair.html                what a device gets until it is paired (pairPage.js, pair.css)
│   ├── warning.html             the page before it, in plain HTTP (warningPage.js, pair.css)
│   ├── manifest.webmanifest     the web app manifest (install as an app)
│   ├── css/style.css, css/es.css
│   ├── js/                      browser scripts (see launcher.md)
│   ├── data/                    hiscore.dat (MAME); manifests: bios.json,
│   │                            emulatorjs/<version>.json; games/ (names,
│   │                            genres, players: libretro-database)
│   ├── img/                     splash, shader previews, icons/ (tools/icons.js)
│   ├── fonts/                   Press Start 2P
│   └── themes/default/systems_data/   system logos and metadata
├── games/                       the user's library (served at /games/)
│   ├── roms/<system id>/        ROMs, gamelist.xml, media/
│   └── bios/                    BIOS files (flat)
│                                (/games/demo/ is served from system/demo/media/
│                                and runtime/demo/roms/: the demo library)
├── settings/                    written by Lobby240p (never served)
├── saves/                       written by Lobby240p (never served)
├── runtime/                     written by Lobby240p: EmulatorJS versions (served
│                                read-only at /runtime/emulatorjs/), demo/, cheats/,
│                                lobby240p/<version>/ (updates of Lobby240p)
├── tools/                       maintainer tools
└── tests/                       Node test suite and fixtures
```

`settings/`, `saves/` and `runtime/` are tracked only for their README;
everything Lobby240p writes there is ignored by git.

## Components

```mermaid
flowchart LR
  subgraph Browser
    L[Launcher<br/>index.html + js/]
    P[Player<br/>player.html + EmulatorJS]
    L -- iframe or popup --> P
  end
  subgraph Server["Node server (127.0.0.1)"]
    S[server.js<br/>static + /api]
    DS[dataStore.js]
    S --> DS
  end
  L -- /api/systems, /api/scan-folder,<br/>/api/settings, /api/library-state,<br/>/api/collections, /api/bios, /api/runtime --> S
  P -- /api/saves --> S
  L & P -- /system, /games, /runtime --> S
  DS --> D[(settings/ saves/ runtime/)]
  S --> G[(games/)]
  P -. versioned CDN .-> C[cdn.emulatorjs.org]
```

- **Server** (`system/server.js`): static files from three roots and the
  JSON APIs. Stateless apart from a few caches and one install job at a
  time. See [server-and-api.md](server-and-api.md).
- **Launcher** (`system/index.html` + `system/js/`): the library browser.
  Classic scripts that share one global scope, loaded in a fixed order. See
  [launcher.md](launcher.md).
- **Player** (`system/player.html` + `player.js`, `playerSaves.js`, `batterySaves.js`,
  `emulatorAdapter.js`, `savesClient.js`, `popupMenu.js`, `touchPad.js`,
  `playlistReferences.js`): configures and
  loads EmulatorJS for one game. It runs in an iframe inside the launcher
  (default) or in a popup window, which has its own pause menu. See [player.md](player.md) and
  [emulatorjs.md](emulatorjs.md).
- **Shared modules** (UMD: usable by the server with `require` and by the
  browser as globals): `settingsConf.js`, `settingsSchema.js`,
  `libraryState.js`, `customCollections.js`, `systemDefinitions.js`, `emulatorjsRuntime.js`,
  `savesClient.js`, `emulatorAdapter.js`, `playlistReferences.js`,
  `libraryDiscovery.js`, `libraryDiagnostics.js`, `libraryStatistics.js`, `romNames.js`, `genres.js`. One implementation serves
  both sides and the tests.

## Flows

### Start-up

1. `start.command` (macOS, double-clicked; it runs `start.sh`), `start.sh`
   or `start.bat` checks for Node.js and runs `system/start.js`, which
   starts the server of the version to run ([below](#which-version-starts);
   `LOBBY240P_OPEN_BROWSER=1` opens the browser; `=0` keeps it closed).
   `GET /` redirects to `/system/`.
2. The splash screen shows; the launcher loads settings, library state,
   runtime information and `/api/systems` in parallel.
3. The first system (or the remembered one) renders: its game list comes
   from `gamelist.xml` (filtered to files that exist) or from the fallback
   scan. Preview media and the CRT effect start only after the splash is
   dismissed.

### Which version starts

(1.1, `system/start.js` and `system/versions.js`.) The unpacked folder
holds a version of Lobby240p in `system/`. An update is unpacked into
`runtime/lobby240p/<version>/` (its own `system/`, `CHANGELOG.md`, …, and
`installed.json`, written last), and `runtime/lobby240p/current.txt` names
the version to start. The starter runs that version's `server.js`; it runs
the folder's own when

- nothing is chosen, or the chosen version is not whole or is behind a link;
- the folder's own version is not older (a newer ZIP was unpacked by hand);
- the folder is a git clone.

A chosen version that stops before it answers, or gives no answer for a
minute (it is then stopped), is left for the newest installed one before
it, and in the end for the folder's own.

The server runs as a child process. Its exit code 75 asks for another
start (the choice is read again, no new browser tab), 76 says the port is
in use, any other ends the starter too. The two are joined by Node's IPC
channel: the server says on it when it listens, and stops when the starter
is gone.

A server in `runtime/lobby240p/<version>/` takes its pages and manifests
from there and finds `games/`, `settings/`, `saves/` and `runtime/` in the
unpacked folder (`rootFor`).

**An update never changes the unpacked folder**, so the `start.js` that
runs is the one first unpacked, whatever version it starts. The names in
`runtime/lobby240p/`, the exit codes, the `listening` message and the
variables it sets (`LOBBY240P_STARTER`, `LOBBY240P_OPEN_BROWSER`,
`LOBBY240P_FAILED_VERSION`: the version this one starts in place of) must
stay as they are in later versions.

### Updating with one click

(1.1, `system/appUpdater.js`; SETTINGS → ABOUT, `aboutView.js`.)

1. CHECK FOR UPDATES: the server asks GitHub's API for the latest release
   and keeps its version, date and package size while it runs. Nothing is
   asked without the user, and the release's text is not used.
2. UPDATE TO downloads `Lobby240p-X.Y.Z.zip.sig` and `Lobby240p-X.Y.Z.zip`
   (one job at a time; it can be cancelled while it downloads, and ends when
   nothing comes for 30 seconds).
3. The signature is checked over the whole ZIP before anything in it is read
   ([security.md](security.md#signed-releases)), then that it is this
   version's package (`releasePackage.js`).
4. Its files are unpacked into `runtime/lobby240p/<version>/`, without the
   data folders and start scripts; `installed.json` is written last, then
   `current.txt`. The running version goes on; the new one starts with the
   next start. A version downloaded before and not running is removed: the
   running one stays the one to go back to.
5. RESTART WITH (`POST /api/update/restart`): the launcher saves what is
   waiting and holds back new changes and PLAY meanwhile (it stays when a
   setting or collection could not be saved, and during an import or a
   change of the demo); the server writes
   `current.txt`, answers, finishes the requests under way (at most 1.5
   seconds) and ends with exit code 75. The page asks `/api/update` until
   another server process answers (`processId`), at most 75 seconds (longer
   than the starter waits for a version that hangs), then reloads and goes
   on in ABOUT, past the start screen (a note in `sessionStorage`). It is
   refused while a popup game opened from this page is open, or EmulatorJS
   is being installed.

GO BACK TO names the version before the running one, an installed one or the
folder's own, and restarts the same way; the newer one stays, for RESTART
WITH. Once a version started by `start.js` listens, the installed versions
that are no longer needed are removed: all but the running one, the one
before it and newer ones; with a newer ZIP unpacked by hand, also those that
are not newer than it. A version that did not start is removed too, and
ABOUT says so. Started without a start script, there is no RESTART and no
GO BACK TO: ABOUT says to start Lobby240p again. Other launcher tabs are
not reloaded (they already say OPEN IN ANOTHER TAB).

Anything that fails leaves nothing to start: the half-written folder is
removed, and without `installed.json` it would not be started either. A
release without a signature is not offered: X.Y.Z IS NOT SIGNED. In a git
clone the row says GIT PULL.

### Launching a game

1. PLAY resolves the game's system, EmulatorJS core, BIOS, runtime source
   and version, and the player settings for that game
   (`system/js/launcher.js`).
2. It builds `player.html?core=…&rom=…&gameId=…&ejs=…&runtime=…` plus
   presentation and save parameters, and opens it in the in-page player
   (`playerHost.js`) or a popup.
3. `player.js` sets the `EJS_*` globals and loads EmulatorJS from the local
   runtime or the versioned CDN, with a fallback to the other source in
   AUTO mode.
4. The player reports `started`; the launcher records the play and, on
   exit, the play time. Save states go to `/api/saves`.

## The ordered launcher scripts

The launcher is not bundled. Its scripts are classic scripts evaluated one
after another in the global scope, in the order of `index.html`:

1. Helpers (no launcher state): `systemDefinitions.js`, `systemMap.js`,
   `gamelistParser.js`, `gameIdentity.js`, `libraryState.js`,
   `customCollections.js`, `libraryDiscovery.js`, `libraryStatistics.js`, `romNames.js`, `genres.js`, `libraryDiagnostics.js`, `gamepadNavigation.js`,
   `emulatorjsRuntime.js`, `settingsConf.js`, `settingsSchema.js`,
   `savesClient.js`, `qrCode.js`, `tabGuard.js` (one active launcher tab).
2. Launcher scripts: `appState.js`, `deviceView.js`, `uiSounds.js`, `libraryData.js`, `gameFacts.js`, `systemView.js`,
   `gamePanel.js`, `collectionCards.js`, `listView.js`, `virtualList.js`, `libraryHealth.js`, `statisticsView.js`,
   `screenHost.js`, `demoView.js`, `settingsView.js`, `libraryFoldersView.js`, `cheatsView.js`, `lostGamesView.js`, `aboutView.js`, `lanView.js`, `settingsScreen.js`,
   `runtimeState.js`, `saveViews.js`, `gameMenu.js`,
   `searchKeyboard.js`, `systemPicker.js`, `playerHost.js`, `playerCheats.js`, `controllers.js`, `controllersView.js`,
   `attractMode.js`, `helpBar.js`, `launcher.js`, `input.js` (last: it starts the app).
3. Independent: `splash.js`, then `crtVideoEffect.js` (an ES module).

**Rule:** functions may call each other across files at run time, but
**top-level code in a file may only use declarations from itself or earlier
files** (for example `addEventListener('click', fn)` must come in or after
the file that declares `fn`). The test harness evaluates the files in this
order as separate scripts, so a violation fails the tests, and a test pins
the order in `index.html`.

## Writable data areas

| Area | Contents | Served? |
|---|---|---|
| `settings/` | `lobby240p.conf` (settings), `lobby240p.conf.bak` (previous settings after RESET ALL), `library-state.json` (selection, Favorites, play history), `collections.json` (custom collections), `devices.json` (paired devices, with the hash of their token), `certificates.json` (the certificates for the home network, with their private keys), `fingerprints.json` (fingerprints of the user's own games) | no |
| `saves/` | save states, screenshots and save files per game | no (only through `/api/saves`) |
| `runtime/` | installed EmulatorJS versions (`emulatorjs/<version>/`), what CHECK FOR NEW VERSIONS found (`emulatorjs-releases.json`), the demo library (`demo/`), the installed cheats (`cheats/`), the CRCs of recognised games (`recognition/`); a `frames/` folder from before Phase 7.9 is no longer used | read-only at `/runtime/` |

All writes go through `system/dataStore.js`: paths are relative, contained
and symlink-free, files are written to a temporary file, fsynced and renamed
over the target, and each area has a per-file size limit. See
[security.md](security.md).

## Third-party code

| Component | Use | In the repository? |
|---|---|---|
| EmulatorJS (GPL-3.0) | emulation, loaded at run time | no: CDN or `runtime/` |
| CRTFilterWebGL (MIT) | CRT effect on preview videos | `system/js/vendor/` |
| Press Start 2P (OFL 1.1) | the pixel font | `system/fonts/` |
| Canvas-ES / Art Book Next logos and metadata | system logos and names | `system/themes/default/` |

Details and licenses: [legal/third-party-notices.md](legal/third-party-notices.md).
