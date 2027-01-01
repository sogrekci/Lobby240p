# Server and API

**Covers:** `system/server.js` and the modules it wires together
(`pathSafety.js`, `dataStore.js`, `romPolicy.js`, `saveStore.js`,
`biosCheck.js`, `zipReader.js`, `runtimeInventory.js`,
`runtimeInstaller.js`, `emulatorjsReleases.js`, `demoLibrary.js`).
**Related:** [security.md](security.md) for the reasons behind the checks.

## Overview

One Node.js file, built-in modules only (`http`, `https`, `fs`, `path`, `crypto`,
`zlib`, `child_process`, global `fetch`). It listens on `127.0.0.1` at
`PORT` (default 8080), with the setting `server.lan` also on the computer's
address in the home network, over HTTPS
([security.md](security.md#the-listener-on-the-home-network)), and:

- serves static files from three roots,
- answers the JSON APIs under `/api/`,
- never crashes on a bad request: every handler runs inside `try/catch`, and
  a failure answers 500 and is logged while the server keeps running.

Paths are computed from the file's own location, never from the folder
name: `APP_DIR` is the running version's folder (one up from `server.js`),
`ARCHIVE_ROOT` the unpacked folder with the data areas. They are the same
unless an update runs from `runtime/lobby240p/<version>/`
([architecture.md](architecture.md#which-version-starts)). The test-only environment variable `LOBBY240P_TEST_ARCHIVE_ROOT`
redirects `games/` and the data areas to a fixture archive; production never
sets it. `LOBBY240P_OPEN_BROWSER=1` (set by the start scripts) opens the
default browser once the server listens.

## Static serving

| URL prefix | Directory | Notes |
|---|---|---|
| `/system/` | `system/` | the application |
| `/games/demo/roms/` | `runtime/demo/roms/` | an installed demo library's gamelists and placeholders |
| `/games/demo/media/` | `system/demo/media/` | the demo library's pictures and videos |
| `/games/` | `games/` (or the test archive) | ROMs, gamelists, media, BIOS |
| `/runtime/emulatorjs/` | `runtime/emulatorjs/` | installed EmulatorJS versions, read-only; nothing else of `runtime/` is served |

- `GET /` redirects (302) to `/system/`; a path ending in `/` serves its
  `index.html`. Anything else, including project files, `.git`, `settings/`
  and `saves/`, is 404.
- Paths are decoded and joined with `safeJoin` (lexical containment) and
  rejected when a segment is hidden (starts with `.`) or when any component
  is a symbolic link (`isPathSymlinkFree`).
- **A file is sent up to the size it was announced with** (`Content-Length`), also
  when it grows meanwhile: what is over would spoil the connection's next response.
- Only `GET` and `HEAD`. A `HEAD` of a library file that a cloud folder has not
  downloaded answers `X-Not-Downloaded: 1` (1.2, for the attract mode). Responses carry `Cache-Control: no-cache`,
  `Last-Modified` and a weak `ETag` (size + mtime); `If-None-Match` and
  `If-Modified-Since` answer 304. A single byte range (`Range: bytes=…`) is
  answered with 206 (ROM and video streaming); invalid, multiple or
  unsatisfiable ranges answer 416. Range requests skip 304 evaluation;
  `If-Range` is not implemented.
- A device that is not paired gets `pair.html` instead of the launcher, and a
  request from the network in plain HTTP gets `warning.html`, else 403 with
  `code` `needs-https` ([security.md](security.md#who-may-ask-for-what)).
- `index.html` and `player.html` get `Cross-Origin-Opener-Policy:
  same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The player
  needs them for `SharedArrayBuffer` (threaded cores such as PSP); the
  launcher needs the same values so that a popup player keeps its link to
  its opener (see [lessons-and-studies.md](lessons-and-studies.md)).
- `player.html` requested with `runtime=local` and without `fallback=1`
  (offline mode) also gets a Content-Security-Policy that allows only this
  origin plus `blob:` and `data:` (`OFFLINE_PLAYER_CSP`), so the browser
  itself blocks any request leaving the machine.

## API conventions

- JSON in and out (`Content-Type: application/json`), except the binary
  save endpoints.
- Errors: `{ "error": "…" }` (sometimes with a `code`), with 400 (invalid
  request), 403 (a request from another site, see
  [security.md](security.md#other-sites-host-and-origin-checks)), 404, 405
  (with an `Allow` header), 409 (the target file is unsafe or damaged and
  will not be overwritten), 413 (too large) or 500. A request for another
  host name than `127.0.0.1` or `localhost` answers 421 (from the home network:
  than the address it came to), and 429 means too many requests from a device.
- Bodies are size-limited before parsing (`readJsonBody` / `readBinaryBody`).
- Library paths in requests are **raw** root-relative paths such as
  `/games/roms/snes/Game 100%.zip`: not URL-encoded (see
  [library.md](library.md)).
- The browser on the same machine needs no authentication. A device on the home
  network gets only a part
  ([security.md](security.md#who-may-ask-for-what)): 403 with `code`
  `owner-only` for the rest, 401 with `not-paired` for a device that is not
  paired. Unknown `/api/…` paths answer 404.

## Endpoints

### Library

| Endpoint | Purpose |
|---|---|
| `GET /api/systems` | Every folder in `games/roms/` and the systems of the library folders: `[{ id, hasGamelist, hasGames }]`, sorted by id; a system from a library folder adds `source` (`library` or `system`), and one whose own folder is not there `folder` (`missing`, `refused` or `unreadable`) with no games ([library.md](library.md#library-folders)). A folder found by its name, also in `games/roms/`, that may not be read is `folder: 'unreadable'` too, with its `path` (the folder inside it that is closed, when only that keeps its games from being seen). `hasGames` is true with a `gamelist.xml` or when the fallback scan finds at least one game file. An installed demo adds `{ id, hasGamelist: true, hasGames: true, demo: true }` per demo system, unless a folder of that id has games ([library.md](library.md#the-demo-library)). |
| `GET /api/about` | Lobby240p's own version (`aboutInfo.js`), from the first release heading of `CHANGELOG.md`: `{ version, date, git, unreleased, news: [{ kind, title, text }], node, platform, startedFrom }`. `news` is the version's list as plain text, or what stands under *Unreleased* when there is any (`unreleased`); `git` says the copy is a git clone; `version` is null when the file names none. |
| `GET /api/update` | One-click updates (`appUpdater.js`): `{ version, git, latest, ready, earlier, failed, canRestart, processId, job }`. `latest` is what the last check found, `{ version, date, size, oneClick, newer }` (null before one; forgotten when the server stops); `ready` the newer version that is installed (without a start script only the one that starts next time); `earlier` the one GO BACK TO names; `failed` the one that did not start before this one; `canRestart` says `start.js` started the server; `processId` is new with every start; `job` `{ version, status, doneBytes, totalBytes, doneFiles, totalFiles, sha256, error }` with the status `downloading`, `verifying`, `unpacking`, `done`, `failed` or `cancelled`. |
| `POST /api/update/check` | Asks GitHub for the latest release now; answers the same. 502 with `error` (the reason) when GitHub cannot be read, 409 in a git clone. |
| `POST /api/update/install` | Body `{ version }`, the newer one the last check found. Starts the download and answers 202; 409 when there is no such version, while another runs and in a git clone. `DELETE` cancels it while it downloads. |
| `POST /api/update/restart` | Body `{ version }`, the status's `ready` or `earlier`. Answers 202, then the server ends and `start.js` starts that version; 409 for another version, without `start.js`, while an update or an EmulatorJS install runs and in a git clone. |
| `GET /api/demo` | The demo library: `{ installed, systems: { id: games }, poolEntries, installedAt }`. |
| `POST /api/demo` | Body `{ action: "install" }` writes a new demo into `runtime/demo/` (replacing one installed), `{ action: "remove" }` deletes `runtime/demo/`; both answer the new status. 400 for another action. |
| `GET /api/folders` | The folder browser of SETTINGS → LIBRARY FOLDERS ([library.md](library.md#choosing-a-folder-in-settings)): `{ places: [{ label, path }], chosen: { library, systems }, systems: [id] }`; reads the library folders again first. `chosen.library.unknown` names the folders in its `roms/` that no known system is named, `[{ name, suggested }]`. `?chosen` answers `{ chosen }` only (no drives, which can be slow to look at); the launcher asks that at every `init()` before `/api/systems`, so LOOK AGAIN and a new start see a drive plugged in or taken out ([library.md](library.md#a-folder-that-is-not-there)). |
| `GET /api/folders?path=<full path>` | The folders inside a folder: `{ path, parent, place, folders: [name], more, about: { roms, bios, systems, files, lobby240p, suggested } }`. Folder names only; no files, no hidden folders. 400 without a full path, 403 when it may not be read, 404 when it is not a folder that is there, 504 when the answer takes longer than 5 s in all. `&for=cheats` adds `about.cheats` `{ systems: [{ id, files }], arcade }`, what a CHEATS FOLDER there would hold. |
| `GET /api/cheats` | The chosen CHEATS FOLDER, looked at again, and the installed cheats: `{ folder, installed, job, downloadBytes }`. `installed` is null or `{ installedAt, systems, arcade }`, `job` as below, `downloadBytes` about what an install or update downloads. `folder` is null or `{ configured, available, error, systems: [{ id, files }], arcade }` (`error`: `missing`, `refused`, `unreadable`). |
| `POST /api/cheats/count` | Body `{ paths }` as for `/api/recognize`. How many of these games have cheats, by the names of the cheat files: `{ available, folderMissing, games, withCheats, withVersions }` (`available`: there is a CHEATS FOLDER or installed cheats; `games`: those of systems that take cheats; `withVersions`: those where the user has to choose). |
| `GET /api/cheats/install` | The job of INSTALL CHEATS: `{ job }`, null or `{ status, doneBytes, totalBytes, sizes, error }`; `status` is `running`, `checking`, `done`, `failed` or `cancelled`. |
| `POST /api/cheats/install` | Body `{ action }`: `install` (202; also updates), `cancel` or `remove`. Answers `{ job }`; 409 with `code` `busy` while one runs. |
| `GET /api/cheats?rom=<raw path>` | One game's cheats ([library.md](library.md#the-cheats-folder)): `{ match, version, versions: [{ name, count }], items, skipped, files, notDownloaded }`. `match` is `name`, `recognized`, `chosen` or null (none by itself; `versions` may offer some). `&version=<name>` uses the version the user chose: a name from `versions`, never a path. `items` are `{ heading }`, `{ name, codes }` or, for arcade, `{ name, choices, start }`; `files` are the arcade `.ini` texts for the core. 404 for a path that is no library file. |
| `GET /api/scan-folder?system=<id>` | The fallback game list of a folder without a usable gamelist. Scans up to 4 levels deep, skips folders named `media`, classifies files with `romPolicy.js` and matches media by base name in `media/images/` and `media/videos/`. Returns `{ games: [{ name, romPath, image, video, desc, rating, releaseDate, developer, publisher, genre, players }], diagnostics: { filesClassified, ignoredFiles, unsupportedFiles, ignoredByReason, unreadableFolders } }`, sorted by name; a folder inside that may not be read is only counted there. 400 for an invalid id, 403 for a symlinked folder, 404 when missing (with `folder` when the system's own folder is not there). |
| `GET /api/bios/pack/<file>` (and `HEAD`) | An assembled BIOS ([bios.md](bios.md#assembly-from-loose-files)), built in memory from the BIOS folders (`games/bios/`, then a library folder's `bios/`): a ZIP or a one-file BIOS under its expected name. 404 when the file needs no assembly or is not a BIOS of the manifest. |
| `POST /api/exists` | Body `{ paths: [raw path, …] }` (at most 2 000 paths, 1 MB). Returns `{ [path]: true/false }`. Only paths under `/games/` can be true (`/games/demo/roms/` and `/games/demo/media/` are checked in the demo's folders); hidden segments and symlinks are false. Each folder's symlink and containment check runs once per request, then a file costs one `lstat` (40,000 ROMs of one folder: 0.8 s, was 2.6 s). Used to drop gamelist entries whose file is missing and to check media. |
| `POST /api/recognize` | Body `{ paths: [raw path, …] }` (the limits of `/api/exists`; paths of several systems may be mixed). Returns `{ games: { [path]: { by, name, genre, players } or null }, notDownloaded, withData }`: which game each file is ([library.md](library.md#which-game-a-file-is)). `by` is `name`, `crc` or `title` (then `name` is null); `genre` and `players` are null when not known. null for a file that is not recognised, is not there, or is outside `/games/roms/` (the same boundary as `/api/exists`; the demo's games are left out). `notDownloaded` counts the files not opened because a cloud folder has not downloaded them, `withData` the files of systems that have game data. Calls run one after another; one whose client is gone stops. |
| `GET /api/lost-games` | The user's own games whose file is gone: `{ games: [{ systemId, romPath, has, known, match, files: [{ systemId, romPath, has }] }], notConnected, notDownloaded, complete }` ([library.md](library.md#games-not-found)). `has` is what is kept for a game (`favorite`, `playCount`, `playTime`, `collections`, `settings`, `saves`; null for a file without any); `known` says whether it has a fingerprint; `match` is `content`, `name`, `title` or null. `complete` is false when a file that names own games could not be read. Changes nothing. Calls run one after another; one whose client is gone stops. |
| `POST /api/lost-games/join` | Body `{ from: { systemId, romPath }, to: { systemId, romPath } }`: a lost game and one of the files that `GET /api/lost-games` names for it. Moves its saves, places in collections, settings, history and Favorite; returns `{ saves }`, how many came over. 400 `invalid-game`; 409 `not-a-match` (the game is there again, or the file does not match), `damaged` or `damaged-index` (a file of Lobby240p cannot be read; nothing is moved). One after another. |

### Settings and library state

| Endpoint | Purpose |
|---|---|
| `GET /api/settings` | `{ exists, readError, entries: [{ level, systemId, gamePath, key, value }], issues: [{ line, reason, text }], global: { key: { value, source } } }`. Without a file the defaults apply, including the system lines of the default file. |
| `PUT /api/settings` | Body `{ changes: [{ level, systemId?, gamePath?, key, value }] }` (1–100 changes, 64 KB); `value: null` removes the line (back to inheriting). All changes are validated before anything is written; the file is created from the default template on the first change. Returns the new state. 409 when the file is unsafe or unreadable. |
| `POST /api/settings/reset` | Body `{ level: "global" }` rewrites the file with the defaults and keeps the old one as `lobby240p.conf.bak` (response `backup`); `{ level: "system", systemId }` replaces that system's lines with the default file's ones; `{ level: "game", systemId, gamePath }` removes the game's lines. |
| `GET /api/library-state` | `{ exists, state, readError, revision }` from `settings/library-state.json`; `revision` is a hash of the file (`none` without one). An unreadable or unsupported file gives `state: null` and a `readError`; it is never overwritten by the client. |
| `PUT /api/library-state` | For tools and pages of older versions. Body: a complete library state of any supported version (4 MB); normalized to the current schema and written atomically; answers the new `revision`. With `If-Match: "<revision>"`, 412 when the file changed since that revision (another tab or browser saved; nothing is written). 409 while the existing file is damaged (it is never overwritten). |
| `POST /api/library-state/changes` | What the launcher saves with (1.3). Body `{ id, revision, changes }` (4 MB): `changes` is what this page changed, `{ selection?, games: [{ systemId, romPath, favorite?, lastPlayed?, plays?, playTime?, months?, removed? }] }` with plays and times as what came on top (`diffStates` in `libraryState.js`); it goes into the file as it is now, so several pages save side by side. `id` (8 to 64 letters, digits, `-`, `_`) is new for every save: the server remembers the last 1000 while it runs and does not count one twice. Answers `{ revision }`, with the whole `state` when the file was not the page's `revision` any more. 400 when it is no such body, 409 while the existing file is damaged. |
| `GET /api/collections` | `{ exists, collections, readError, revision }` from `settings/collections.json` (the custom collections). A damaged file or an unknown version gives `collections: null` and a `readError`. |
| `PUT /api/collections` | Body: the whole collections document (4 MB), validated by `customCollections.js` (invalid collections and games are dropped); written atomically; `revision` and If-Match (412) as for the library state. 400 when it is not a document, 409 while the existing file is damaged (it is never overwritten). |

Format and semantics: [settings.md](settings.md), [library.md](library.md).

### Devices on the home network

For LAN access (1.3). Rules and limits: [security.md](security.md#pairing).

| Endpoint | Purpose |
|---|---|
| `GET /api/lan` | `{ enabled, url, error }`: `enabled` is the setting, `url` the `https://` address of this computer (null while there is none; the same with `http://` leads there), `error` null, `no-network`, `port-in-use` or `failed`. Switched with `server.lan` (`PUT /api/settings`), which takes a moment. |
| `GET /api/devices` | `{ devices: [{ id, name, pairedAt }], readError, pairing }`; `pairing` is null or `{ code, expiresAt, triesLeft }`, the code to show on the screen. |
| `DELETE /api/devices?id=` | Removes a device; answers the same. 404 when there is none. |
| `POST /api/devices/pairing` | A new code; answers the same. 409 with `code` `full` (20 devices) or `damaged`. `DELETE` takes the code away. |
| `POST /api/pair` | From the device: body `{ code, name? }` (1 KB; spaces and `-` in the code do not matter). Answers `{ device }` and sets the cookie. 403 `wrong-code` with `triesLeft`, 409 `no-code`, `full` or `damaged`. Without a name the device is called what its browser says (an iPad says it is a Mac). |

### EmulatorJS runtime

| Endpoint | Purpose |
|---|---|
| `GET /api/runtime` | `{ reference, downloadable: [{ version, totalBytes, sharedBytes, coreBytes }], installed: [ … inventory entries … ], coreTables: { version: { system: [cores] } }, job, releases }`. |
| `GET /api/runtime/releases` | `{ releases: { checkedAt, versions: [{ version, publishedAt }] } }`: what the last CHECK FOR NEW VERSIONS found (`checkedAt` null before the first). |
| `POST /api/runtime/releases` | Asks GitHub now. 200 with `releases`; 502 with `error` (the reason) and the last `releases` when GitHub cannot be read. |
| `GET /api/runtime/install` | The current install job, or `null`. |
| `POST /api/runtime/install` | Body `{ version, scope: "mine" \| "all", systems: [EmulatorJS system ids or core names] }` (16 KB). Starts a job and answers 202; 409 while another job runs, 404 for a version without a manifest. |
| `DELETE /api/runtime/install` | Cancels the running job. |

Details: [emulatorjs.md](emulatorjs.md).

### BIOS

| Endpoint | Purpose |
|---|---|
| `GET /api/bios` | The full read-only report: `{ verified, files: […], systems: { biosKey: … }, hints: […] }`. |
| `GET /api/bios?system=<biosKey>` | Only that system: `{ verified, system, file, hints }`. |

Details: [bios.md](bios.md).

### Saves

All take `system` (library folder id) and `rom` (raw ROM path) in the query.

| Endpoint | Purpose |
|---|---|
| `GET /api/saves` | `{ folder, states: [{ id, kind, savedAt, bytes, screenshot }], savs: [{ id, savedAt, bytes, fileName }], battery: [{ id, savedAt, files: [{ name, bytes }] }] }`, newest first. |
| `POST /api/saves/state?kind=manual\|autosave&keep=&name=` | Body: optional screenshot bytes (length in `X-Screenshot-Bytes`, type in `X-Screenshot-Type`) followed by the raw state (96 MB + 4 MB). Stored gzip-compressed; manual states beyond `keep` (default 10 when it is missing) are removed oldest first. `ejs`, `core` and `cheats=1` are kept in the entry ([saves.md](saves.md#storage-layout)). The game must exist. Returns `{ entry, states }`. |
| `GET /api/saves/state?id=` | The raw state bytes. |
| `DELETE /api/saves/state?id=` | Deletes one state; returns `{ states }`. |
| `GET /api/saves/screenshot?id=` | The state's screenshot. |
| `POST /api/saves/sav?file=&name=` | Stores an exported save file (16 MB). Returns `{ entry, savs }`. |
| `GET /api/saves/sav?id=` | A stored save file. |
| `GET /api/hiscore.dat` | Where arcade games keep their scores: the user's own from a BIOS folder, else the bundled one ([saves.md](saves.md#arcade-scores)). |
| `POST /api/saves/battery?id=&at=&name=` | Copies the game's own save (64 MB): `[[name, bytes], …]` as JSON, `X-List-Bytes` long, then those files one after another. `id` replaces that copy, which gets a new id; `at` (ms) dates one older than the newest. The newest 5 are kept. Files that a copy holds already make none: `entry` is that copy, with `existing: true`, and it becomes the one in use unless `at` is given. The game need not be there now (its drive is out), but its path must be a library path (else 404). Returns `{ entry, battery }`. No copy is made when the connection was closed before the index names it. |
| `GET /api/saves/battery?id=&file=` | One file of a copy (`file` counts from 0). |
| `POST /api/saves/battery/use?id=` | Goes back to an older copy: the game starts with it the next time ([saves.md](saves.md#battery-saves-on-disk)). Returns `{ battery }`, the one in use first. |

Errors map to 400 (invalid game, id, kind or content), 404, 409 (damaged
index or unsafe path), 413. Details: [saves.md](saves.md).

## Server-side modules

| Module | Responsibility |
|---|---|
| `accessPolicy.js` | Which routes a device on the home network may use, and its answers without the computer's folder paths (see [security.md](security.md#who-may-ask-for-what)). |
| `certificate.js` | Makes and keeps the certificate for the home network, `settings/certificates.json` (see [security.md](security.md#https-with-a-certificate-of-our-own)). |
| `pairing.js` | Pairs devices on the home network: the code, the token's cookie, `settings/devices.json` (see [security.md](security.md#pairing)). |
| `lanListener.js`, `requestLimits.js` | The listener on the home network and the address it takes; how much a device may ask for (see [security.md](security.md#the-listener-on-the-home-network)). |
| `pathSafety.js` | `safeJoin` (decodes an HTTP path and keeps it inside a root), `safeJoinRaw` (the same for raw paths, no decoding), `isPathContained`, `isPathSymlinkFree`, `hasHiddenPathSegment`. |
| `dataStore.js` | The data areas: `areaRoot`, `readFile/readText`, `writeFile/writeText` (atomic), `moveFile`, `removeFile`, `removeDirectory`; per-area size limits. The only code that writes to disk. |
| `romPolicy.js` | Which files are games in the fallback scan (see [library.md](library.md)). |
| `saveStore.js` | Save states and save files (see [saves.md](saves.md)). |
| `biosCheck.js`, `zipReader.js` | BIOS verification (see [bios.md](bios.md)). |
| `runtimeInventory.js`, `runtimeInstaller.js` | Installed EmulatorJS versions and the installer (see [emulatorjs.md](emulatorjs.md)). |
| `emulatorjsReleases.js` | CHECK FOR NEW VERSIONS: GitHub's release list, on request (see [emulatorjs.md](emulatorjs.md#check-for-new-versions)). |
| `appUpdater.js`, `releasePackage.js`, `releaseSignature.js` | One-click updates of Lobby240p: check, download, verify, unpack (see [architecture.md](architecture.md#updating-with-one-click)). |
| `aboutInfo.js`, `versions.js`, `start.js` | The running version; which installed version starts (see [architecture.md](architecture.md#which-version-starts)). |
| `gameRecognition.js` | Which game a file is: name, genre, players (see [library.md](library.md#which-game-a-file-is)). |
| `gameFingerprints.js` | What the files of the user's own games hold, to find a renamed one (see [library.md](library.md#fingerprints)). |
| `lostGames.js` | The user's own games whose file is gone, and the files they may be now (see [library.md](library.md#games-not-found)). |
| `cheatFiles.js` | Reads cheat files: RetroArch's `.cht`, in the code forms each core takes, and the names in FBNeo's `.ini` (see [decisions.md](decisions.md#cheats)). |
| `cheatInstaller.js` | INSTALL CHEATS: downloads, checks and removes the ZIPs in `runtime/cheats/` (see [library.md](library.md#installed-cheats)). |
| `cheatLibrary.js` | The installed cheats and the CHEATS FOLDER (`cheats.folder`): finds libretro's system folders and FBNeo's `.ini` files in it, and the file of a game (see [library.md](library.md#the-cheats-folder)). |
| `joinGame.js` | Joins a lost game with the file it is now (see [library.md](library.md#joining-a-lost-game)). |
| `demoLibrary.js` | The demo library: the pool, the random plan, the generated gamelists, install and remove (see [library.md](library.md#the-demo-library)). |

## Adding an endpoint

1. Add the route in the request handler of `server.js`, next to its
   relatives, answering 405 with the allowed methods for other methods.
2. Parse bodies only through `readJsonBody` / `readBinaryBody` with a size
   limit constant.
3. Resolve library paths with `safeJoinRaw` / `libraryFileExists`; write
   only through `dataStore`.
4. Answer `{ error }` with a meaningful status; never let an exception
   escape the handler.
5. Decide whether a device may use it: `DEVICE_API` in `accessPolicy.js` if
   so, and in either case the list in `tests/access-policy.test.js`, which
   fails until then. Such an answer names no folder of the computer.
6. Test it over HTTP (see the server tests in [testing.md](testing.md)) and
   document it here.
