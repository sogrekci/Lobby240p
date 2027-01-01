# Library

**Covers:** `system/js/systemDefinitions.js`, `system/js/systemMap.js`,
`system/romPolicy.js`, `system/js/gamelistParser.js`,
`system/js/libraryData.js`, `system/js/gameIdentity.js`,
`system/js/libraryState.js`, `system/js/libraryDiscovery.js`,
`system/js/libraryDiagnostics.js`, `system/js/collectionCards.js`,
`system/js/customCollections.js`, `system/js/libraryHealth.js`,
`system/gameRecognition.js`, `system/gameFingerprints.js`, `system/lostGames.js`, `system/js/genres.js`, `system/js/gameFacts.js`,
`system/data/games/`,
`system/demoLibrary.js`, `system/js/demoView.js`, the library routes of
`system/server.js`.
**Related:** [launcher.md](launcher.md) (the carousel and the sidebar),
[bios.md](bios.md).

## The library on disk

```
games/
├── roms/
│   └── <system id>/            e.g. snes, megadrive, psx
│       ├── gamelist.xml         optional (EmulationStation format)
│       ├── media/images/, media/videos/
│       └── <game files, also in subfolders>
└── bios/                        BIOS files, flat
```

The library is read live on every request and never written. A system is
a folder in `games/roms/`; its name is the **system id**.

### Library folders

The setting `library.folder` (see [settings.md](settings.md#the-settings))
brings in games from elsewhere, read where they are (1.1;
`system/libraryFolders.js`):

- **`global.library.folder`:** a library folder for everything. Its systems
  are `roms/<system id>/` when it has `roms/`, else its own folders named
  after a system Lobby240p knows (`snes/`, not `Documents/`); BIOS files
  come from its `bios/`, after `games/bios/`
  ([bios.md](bios.md#what-a-bios-is-here)).
- **`<system>.library.folder`:** a folder of one system, whatever its name
  (`snes.library.folder=/Volumes/USB/Nintendo - SNES (Set) - [Scraped]`).
  The id is the one written; a line for `megadrive` makes the system
  `megadrive`, not its other ids.

A system's games are in its own folder, else in the library folder, else
in `games/roms/`: the first found replaces the others, they are never mixed.
A system's own folder that is not there (a stick not plugged in) still
replaces `games/roms/<system>/`: the system is listed with `folder:
'missing'` and no games. A library folder that is not there adds nothing:
a system in `games/roms/` then shows its games there (a game of the same
name in both places shares its saves, a known limit).

Paths keep their form: a game in a library folder is
`/games/roms/<system>/<file>` like any other, so Favorites, history,
settings and saves stay with it when the folder moves. The server maps the
path to the folder for static files, `/api/exists`, `/api/scan-folder` and
`/api/systems` (`mapGamesTarget` in `server.js`).

A chosen folder is used by its real path: a link on the way to it (such as
`~/Dropbox`) is fine, links inside it are refused as in `games/`. Folders
inside Lobby240p's own (code, `settings/`, `saves/`, `runtime/`) are
refused, `games/` excepted; a system folder may not contain Lobby240p's
folder either. A library folder may (a stick with Lobby240p and `roms/` on
it, or Lobby240p in `roms/` beside the systems), and Lobby240p's folder is
then no system, also when it is the one named `roms`, `bios` or after a
system. The setting is read again when the
settings file changes.

#### A folder that is not there

A chosen folder that is not there is no empty library and no missing
games (1.1, `libraryFoldersView.js`). It stays in the carousel as a card
of its own, its logo dimmed: the system's card for a system's own folder,
among the systems by its id, and one LIBRARY FOLDER card after the systems
for the library folder (which systems it holds cannot be known). The card's
list says NOT CONNECTED (NOT USED for a refused folder, NOT READABLE for one
that is there but may not be listed, as when macOS was told not to let
Terminal read the drive: server error `unreadable`) with the folder's
path, and has one row, **LOOK AGAIN**; Enter, A, a click on the row or the
panel's ↻ LOOK AGAIN button, and the help bar's LOOK AGAIN do the same.
Such a card keeps the library from counting as empty: no demo offer. A
system folder found by its name (in the library folder or `games/roms/`)
that may not be read gets its NOT READABLE card too, and LIBRARY HEALTH
names it under SYSTEMS. When only a folder inside it may not be read, its
other games are listed as usual; without any, the card names that folder.

LOOK AGAIN clears the cached game lists and reads the library again;
`init()` always asks `GET /api/folders?chosen` first (the chosen folders'
state only), which makes the server look at the folders again
(`libraryFolders.reload()`), so a drive plugged in or
taken out since is seen, at every start too. The same card is shown again
when its folder is still not there; when it came back, the system's games,
with the remembered game selected. A Favorite or a play still waiting for its
save (300 ms) is saved before `library-state.json` is read again, and one
made while it is read stays; when the file cannot be read, what the launcher
has in memory stays. The card writes no selection, Favorite
or history: the games of a missing folder keep everything, and the
collection cards only leave them out meanwhile. SETTINGS → LIBRARY FOLDERS
starts with a LOOK AGAIN row once a folder is chosen (how many are NOT
CONNECTED, or ALL HERE), and LIBRARY HEALTH lists the chosen folders.

Without LOOK AGAIN the launcher notices a change too, whenever the chosen
folders are read for something else: a step to another system (◀ ▶ asks
`/api/folders?chosen`), SETTINGS → LIBRARY FOLDERS and LIBRARY HEALTH. When
they are not as at the library's last reading (a folder's state, or the
library folder's systems), the library is read again as with LOOK AGAIN,
so what SETTINGS shows the carousel shows too (`noticeChosenFolders`). Not
while a game plays, and nothing looks by itself in between: a stick taken
out while the list is shown keeps that list until one of these.

#### Choosing a folder in SETTINGS

SETTINGS → LIBRARY FOLDERS ([settings.md](settings.md#the-settings-screen))
chooses the folders with a folder browser that works with the mouse, the
keyboard or a gamepad alone. `GET /api/folders` (`system/folderBrowser.js`)
answers it:

- Without `path`: the **places** to start from (HOME, START DISK, which is
  `/` on macOS and Linux, and the drives:
  `/Volumes/*` on macOS but its own volumes such as Recovery, `/media/<user>/*`, `/run/media/<user>/*` and
  `/mnt/*` on Linux, the drive letters on Windows), what is chosen (the
  report of `libraryFolders.js`, read again first: a stick may have been
  plugged in) and the systems to choose from (one id per playable system,
  the one with a theme logo: `psx` rather than `ps1`). The drives, and the
  folders they are mounted in, are asked without holding the server up; one
  that gives no answer in 1.5 s (a network drive that is gone) is left out.
- With `path` (a full path): the folders inside, by name only, sorted; no
  files and no hidden folders (`.` or `$` first, Windows' own system
  folders), at most 2,000. Links to folders are listed (`~/Dropbox` is one);
  one that gives no answer in 1.5 s (a share that is gone) is left out. All
  that opening a folder asks has 5 s together. Links that do not answer
  leave a place for opening other folders. Known limit: three drives that do
  not answer at once hold every place until the system gives them up (on
  Windows about half a minute); folders opened meanwhile give no answer.
  SETTINGS shows the last folder asked for, whatever answers first. A folder
  whose name ends with a space cannot be used (NOT HERE): `lobby240p.conf`
  has no spaces at the end of a value, and would name another folder.
  With them `about`: `roms` and `bios` (whether they are there), `systems`
  (the folders named after a system id, in `roms/` when there is one),
  `files` (how many are directly in it), `lobby240p` (`own` for Lobby240p's
  own folders, `contains` for a folder that holds it) and `suggested` (a
  system for the folder's name: `Nintendo - SNES (Set) - [Scraped]` is
  `snes`, `Sony - PS (Collection)` is `psx`, after the No-Intro and Redump
  names). 400 without a full path, 404 when it is not a folder that is
  there, 403 when it may not be read, 504 without an answer.

The browser only reads, and only when SETTINGS asks; nothing is listed
before the section is opened. The launcher refuses to use Lobby240p's own
folders, and a folder holding Lobby240p for one system (the server refuses
both anyway).

Known limit: a **chosen** folder on a network drive that no longer answers
holds the server up while the system waits for it, at a start and at LOOK
AGAIN.

Checked with the maintainer's library (2026-12-18, 14 systems, about
33,000 files): `/api/systems` 0.03 s, the 7,521 arcade games of its
gamelist checked by `/api/exists` in 0.35 s, an arcade game played, and a
PlayStation game with the BIOS from its `bios/`; the BIOS report found 18
systems' files there.

### The cheats folder

The setting `cheats.folder` (1.2; SETTINGS → CHEATS) names a folder of cheat
files the user has. `system/cheatLibrary.js` only reads it; the two formats and
the codes each core takes are in `system/cheatFiles.js`.

- **Where files are looked for:** in folders with libretro's names (`Nintendo -
  Game Boy Advance`…) for `.cht`, and in the folder with the most `.ini` files
  for arcade games. The chosen folder may be RetroArch's `cheats/`, one
  system's folder, or a folder that holds them up to two levels down. On the
  way only folders are entered whose name has `cheat`, `fbneo` or `libretro` in
  it, or is `cht`: the home folder chosen by mistake must not make macOS ask
  about Documents.
- **Game Boy and Game Boy Color** look in each other's folder after their own.
- **By name:** `<game>.cht` with the game's file name, without the device at
  its end (`(Game Genie)`, `(Action Replay)`…), the disc's number, and with `_`
  for the characters libretro replaces (`&`, `:`…). Several files of a game are
  one list, each under its device.
- **By the recognised name** ([below](#which-game-a-file-is)) when the file is
  named otherwise.
- **By the title alone** nothing is used: codes differ between regions and
  revisions. The versions with usable cheats are offered, and the user chooses.
- **Arcade:** `<rom>.ini`, with the files it takes in (`include`).
- A file that is only in the cloud is not opened (it would be downloaded).

The list of names is kept in memory and read again when a folder changes.
Nothing is read before SETTINGS → CHEATS is open or a game's cheats are asked
for.

### Installed cheats

INSTALL CHEATS (1.2; `system/cheatInstaller.js`) downloads two ZIPs in one job
into `runtime/cheats/`: libretro's console cheats (`console.zip`, 39 MB, rebuilt
by them every day) and FBNeo's arcade cheats (`arcade.zip`, 5 MB, from the last
commit that had `.ini` files). Both are downloaded and checked before the first
takes its place, and `install.json` is written last. UPDATE asks for the
console cheats with the ETag of the installed ones and downloads them only when
the server has others; the arcade ones are fixed and stay.

The ZIPs are not unpacked: `cheatLibrary.js` lists them once and reads a game's
file out of them, with the same rules as above. A game that has nothing in the
CHEATS FOLDER (or whose folder is not there) has the installed cheats.

LIBRARY HEALTH, CHEATS (`analyzeDiagnosticCheats`, `POST /api/cheats/count`) says
how many games of the systems that take cheats have some, and how many more when
the user chooses a version. It goes by the files' names and opens none, so a
file without a usable code counts too: on the maintainer's library 8,230 of
20,248 games in 1 s, where reading every file gives 8,114 and takes 12 s.

## System ids and EmulatorJS cores

A folder id is a Lobby240p identity (it matches EmulationStation / Batocera
theme names); an EmulatorJS core id is another namespace with its own
casing. `systemDefinitions.js` is the one table between them:

```js
define(['megadrive', 'genesis', 'segamd'], 'segaMD', 'segaMd', 'megadrive');
//      folder ids (aliases)               core     rom policy  BIOS key
```

- `core`: what the player passes as `EJS_core`; `null` means the folder is
  shown but cannot be launched (e.g. `segacd32x`, which EmulatorJS does not
  support). Unknown folder ids are browsable but PLAY stays disabled; a
  folder name is never passed through as a core.
- `romPolicy`: the extension group of the fallback scan (below).
- `biosKey`: the key in `system/data/bios.json` (see [bios.md](bios.md)).
- `aliases`: every folder id of the same system, used by BIOS reports and
  labels.

`systemMap.js` builds `getSystemInfo(id)` on top: the display label (from
`system/themes/default/systems_data/metadata/<id>.xml`, `<systemName>`),
the core, the aliases and the BIOS entry loaded from `bios.json`. System
logos are `systems_data/logo/<id>.svg` (`SYSTEM_LOGO_NAMES` in `appState.js`
for ids that the theme names otherwise); a missing logo falls back to text,
shown only once the logo is known to be missing (it never flashes before
a logo that loads).

The server's `/api/systems` lists every folder; the launcher shows those
with `hasGames` and remembers the others for Library Health. An installed
demo adds its systems, marked `demo: true` (see
[The demo library](#the-demo-library)).

## The demo library

An optional set of fictional games (Phase 7.4b) for looking around before
the library has games of its own. The **pack** ships in `system/demo/`:

- `pool.txt`: the entries, blocks of `NAME:`, `DESC:`, `GENRE:`,
  `DEVELOPER:`, `PUBLISHER:`, `RELEASED:` (YYYY-MM-DD), `RATING:` (0–1)
  and `PLAYERS:` lines, each block ended by `---` (`#` starts a comment;
  an entry needs a name and a description). The 115 entries are unique by
  name and description.
- `media/1.png` … `5.png`, `1.mp4` … `5.mp4`: the pictures and videos
  ([legal/demo-media-sources.md](legal/demo-media-sources.md)).
- `placeholder.zip`: 24 bytes, not a game.

**Installing** (`POST /api/demo {"action":"install"}`, `demoLibrary.js`)
writes `runtime/demo/` through the data store: for each of the ten demo
systems (`arcade`, `atari5200`, `gb`, `gba`, `mastersystem`, `megadrive`,
`nds`, `nes`, `psx`, `snes`) a `roms/<id>/gamelist.xml` of 20 entries
picked at random from the pool (an entry may appear on several systems,
a name once per system), each with a random picture and video, and a copy
of the placeholder per game; `install.json` last (a demo without it is not
installed). Installing again replaces the demo with a new pick.

**Serving:** the server maps two prefixes before `/games/`:
`/games/demo/roms/` → `runtime/demo/roms/` and `/games/demo/media/` →
`system/demo/media/`, for files and for `/api/exists`. A demo game
therefore has a library path of its own
(`/games/demo/roms/snes/<name>.zip`) and Favorites, history,
collections, settings and STATISTICS work as for any game; the gamelists'
media paths (`../../media/2.png`) resolve to the media folder. `games/` is
never written.

**Systems:** `/api/systems` adds each installed demo system as
`{id, hasGamelist: true, hasGames: true, demo: true}`, unless a folder of
that id has games of its own: a system with real games hides its demo (an
empty folder does not). The launcher loads a demo system's gamelist from
`/games/demo/roms/<id>/` (`systemFolderUrl`).

**In the launcher** (`demoView.js`):

- An empty library asks once per page, after the splash: CHOOSE MY GAMES
  FOLDER / TRY THE DEMO / NOT NOW / NEVER ASK (a screen; arrows or the
  D-pad choose, Enter / A confirms, Esc / B is NOT NOW). CHOOSE MY GAMES
  FOLDER opens SETTINGS → LIBRARY FOLDERS with the folder browser at the
  places ([choosing a folder](#choosing-a-folder-in-settings)); TRY THE
  DEMO is left out when the demo cannot be installed. NEVER ASK sets
  `ui.demoPrompt` to off; the sidebar's empty message points to LIBRARY
  FOLDERS and LIBRARY DATA either way.
- SETTINGS → LIBRARY DATA → DEMO LIBRARY: INSTALL, or REMOVE, which asks
  first (a question screen like the one above): with settings of the
  user's own, REMOVE · KEEP MY SETTINGS / REMOVE · RESET MY SETTINGS /
  CANCEL, else REMOVE / CANCEL with a line saying the settings are all at
  their defaults (Phase 7.7b). CANCEL (or Esc / B) returns to the row.
  "Settings of the user's own" are the settings file's lines except the
  default file's system lines and the demo games' lines
  (`userSettingsEntries`). Both reload the library (`init()`).
- **Removing** deletes `runtime/demo/` and forgets the demo games: library
  state records and the last selection under `/games/demo/` or on a demo
  system, their entries in custom collections and their game-level
  settings lines. RESET MY SETTINGS then runs RESET ALL SETTINGS
  (`POST /api/settings/reset`, the old file kept as
  `settings/lobby240p.conf.bak`).
- LIBRARY HEALTH shows the installed demo, the demo systems hidden by
  real games, and suggests removing it once the library has games of its
  own.
- **PLAY** (Phase 7.4c) opens the player with its layout and frame, but the
  TV shows the game's preview video with the CRT effect and a DEMO label
  instead of EmulatorJS (see
  [player.md](player.md#demo-games)). A demo system
  needs no BIOS and no runtime; demo games have no saves. A launch counts
  as a play and the time counts, so Last Played, Most Played and
  STATISTICS fill in the demo.

## Game lists

`libraryData.js` loads a system's games once per session (`state.cache`):

1. **With `gamelist.xml`:** fetch `/games/roms/<id>/gamelist.xml`, parse it
   with the browser's `DOMParser` (`parseGamelist`), then keep only entries
   whose ROM file exists (`POST /api/exists`, in batches). The gamelist is
   **authoritative**: its entries are not filtered by extension, and it may
   describe a larger collection than what is on disk (only present files
   appear). A fetch, parse or existence-check failure shows a message that
   offers to scan the folder instead.
2. **Without a gamelist:** `GET /api/scan-folder` (below).

Parsed fields: `path`, `name` (the file name when missing), `desc`, `image`,
`video`, `thumbnail`, `marquee`, `rating` (0–1), `releasedate`,
`developer`, `publisher`, `genre`, `players`. Relative paths (`./media/…`)
resolve against `/games/roms/<id>/`; home-relative paths (`~/…`) are
dropped.

Every loaded game also carries `systemId`, the folder it was loaded from
(`stampGameSystem`, set once and never overwritten). A game's core, BIOS,
runtime, settings, saves and Favorite follow this id, not the carousel
card, so a card that mixes systems (the collections of Phase 7.1) needs
nothing else; see [launcher.md](launcher.md#the-selected-games-system).

### Raw paths and URLs

A ROM or media path exists in two forms, and mixing them was a real bug
(see [lessons-and-studies.md](lessons-and-studies.md)):

- **Raw** (`/games/roms/snes/Game 100%.zip`): what the parser returns and
  what the APIs expect (`/api/exists`, saves, settings, identities).
- **URL** (each segment percent-encoded): only where a browser fetches it
  (`img.src`, `video.src`, `EJS_gameUrl`), made at the last moment with
  `encodeUrlPath(rawPath)`.

## The fallback scan and ROM policy

`GET /api/scan-folder?system=<id>` (server) finds game files when there is
no gamelist:

- recursive up to 4 levels, skipping folders named `media`, hidden entries
  and symlinks;
- each file is classified by `romPolicy.js`: the system's extension group
  from `systemDefinitions.js` decides; an unknown system accepts only
  `.zip` and `.7z`, so documents, patches and checksums never become games;
- disc systems accept descriptors and single-file images (`.cue`, `.ccd`,
  `.chd`, `.m3u`, `.iso`, and per system `.pbp`, `.cso` …) but not track
  files such as `.bin` / `.img`; an `.m3u` hides the discs it lists (a
  playlist that cannot be read hides nothing; one that also names a missing
  disc, or spells a name in another case, still hides the discs found), and
  the player loads them with it: both read it with `playlistReferences.js`
  ([player.md](player.md#the-player-page));
- media is matched by base name, case-insensitively, in `media/images/` and
  `media/videos/`;
- the game name is the file name without its extension; the list is sorted
  by name;
- `diagnostics` counts classified and ignored files by reason for Library
  Health, and the folders inside that may not be read: the games beside them
  are listed, and LIBRARY HEALTH names the system under ROM CHECK.

## Which game a file is

`system/gameRecognition.js` (1.2) finds a file's No-Intro name, genre and
number of players; `POST /api/recognize` answers with them. The launcher asks
for the genres ([below](#genres)). The first that fits counts:

1. **`name`:** the file's name without its extension is a known game's,
   whatever its case. The file is not opened.
2. **`crc`:** a CRC is a known dump's: the ones a `.zip` stores for its first
   16 files, or that of a file up to 64 MB. NES and FDS games are also tried
   without their 16-byte header, SNES games without a copier's 512 bytes.
   `.7z` files and disc images (`.iso`, `.chd`, `.cue` …) are never opened.
3. **`title`:** the name without its tags ([1G1R](launcher.md#the-list-sort-filters-az-search))
   is a known title whose versions all have the same genre: that genre, and
   no name. A title not known as written is compared without case, accents,
   punctuation, spaces and articles, then without the number of a numbered set
   (`0012_legend_of_foo` is `Legend of Foo, The`). Only the genre comes this
   way: a game's identity needs its exact name or CRC.

- A system without game data (arcade, PlayStation …) has nothing to
  recognise.
- **A file a cloud folder has not downloaded is not opened**, as that would
  download it: it has a size but takes no place on the disk
  (`isNotDownloaded`). Its name and title still count. Not tried with OneDrive
  on Windows (the maintainer has none).
- The CRCs of opened files are kept in `runtime/recognition/<system>.json`
  (`{ "version": 1, "files": { "<raw path>": [size, time, CRC …] } }`), at most
  50,000 a system: a file is opened again only when its size or time changes.
  The results are not kept, so new game data needs no new reading. Deleting
  the folder costs one slower look.
- One list of files is read at a time. Only the game being started, whose cheats
  are asked for, does not wait for it: a list of large unzipped files takes
  longer than the 5 seconds the player waits.
- A name goes before the CRC: a hack or a bad dump named like the original
  counts as the original.
- The maintainer's library (2027-01-01; 13,964 console games and 7,521 arcade
  games): 97.8% of the console games recognised by name or CRC, 96.6% with a
  genre; 1.9 s the first time, 0.5 s after that. Another request waited 35 ms
  at most.
- Other names and no gamelist, tried with the same games (2027-01-01): with
  meaningless names, 94% of the zips have a genre by their CRC; with the files
  closed, 93% by title, whether `Game`, `Game (U) [!]`, `game_name` or
  `0001 - Game`. Of 25,285 names of the data rewritten as `0001_-_game_name`
  none got another genre than its own.

### Genres

One set of 28 names for every system (`system/js/genres.js`, shared), those
of the game data. A game has one genre (`chooseGenre`), or none:

1. the recognised game's, except when it is Action: the data says so of many
   games it knows nothing narrower about (Sonic, Street Fighter II), so there
   the gamelist's goes first if it names another one (not Various);
2. else the gamelist's `<genre>`, matched by keyword (`genreFromText`), as
   scrapers write one genre in many ways. Where it names several
   (`Shooter / Run and Gun-Platform`), the first in the table's order counts:
   the narrow ones come before the wide ones.

- `gameFacts.js` asks the server in the background when a list first opens,
  for the games of each system in it, once per loaded list; ALL GAMES asks for
  every system. The answer is kept in `game.facts` (`{ genre, players, recognized }`):
  the gamelist's own fields are not changed and go first in the game panel and the
  GAME MENU. A failed request leaves the gamelist's genres, and the next list
  asks again. Demo games are not asked about.
- When the answer comes, a list filtered by genre or players is listed again;
  otherwise only the panel's chips and an open GAME MENU are drawn again, so
  the preview plays on.
- The maintainer's library (2027-01-01): 21,490 games, 373 without a genre; of
  650 ways its gamelists write one, none is unknown. In 13,092 games with both,
  the gamelist and the data agree on 80%; the data says Action in 1,774 where the
  gamelist is narrower.
- LIBRARY HEALTH, GENRES (`analyzeDiagnosticGenres`) recognises every system
  and counts the games with a genre, and the files recognised by name or CRC
  (not by title) among those of systems with game data. It names the systems
  where more than half of the games have no genre, and counts the files a
  cloud folder has not downloaded.

### Game data

`system/data/games/<system>.json` names the games Lobby240p can recognise.

```json
{
 "version": 1, "source": "…", "license": "CC BY-SA 4.0", "changes": "…",
 "genres": ["Action", "Platform"],
 "games": [
["Super Game (USA)",1,2,"3577AB04","A2C2C172"]
]}
```

- A file is named after the first id of its system in
  `systemDefinitions.js`, so `gb.json` serves `gbc` too. There is none for
  arcade, PlayStation and the other systems the source has no genres for.
- A game is its No-Intro file name without the extension, the index of its
  genre (-1: not known), its players (0: not known), then the CRC of every
  dump with that name. NES games have two: with the header and without it.
  A game only older dumps are known of may have a name that is no longer
  No-Intro's; nine PSP games have no CRC.
- The data is libretro-database's, joined by `tools/build-game-data.js`
  ([maintenance.md](maintenance.md#tools)). A game without a
  genre of its own takes the one its other versions agree on.

## Game identity

- **Library key:** the pair `[systemId, rawRomPath]` (serialized as JSON).
  It identifies a game for Favorites, history, settings per game and saves.
  It does not change when the project folder is renamed or moved.
- **EmulatorJS game id:** `LobbyGameIdentity.createGameId(core, rawRomPath)`,
  a 64-bit FNV-1a hash reduced to a safe integer (never 0), passed as
  `EJS_gameID`. EmulatorJS keys its own browser storage (cache, menu
  settings) with it.

### Fingerprints

A renamed or moved file is another game by its key. So that it can be found
again, `system/gameFingerprints.js` (1.2) keeps what the files of the user's
own games hold, in `settings/fingerprints.json`:

```json
{ "version": 1, "games": {
  "[\"snes\",\"/games/roms/snes/Game.zip\"]": {
    "print": "crc:3577AB04:524288", "size": 301222, "time": 1790000000000 } } }
```

| Fingerprint | Of |
|---|---|
| `crc:<CRC>:<bytes>` | one file: the CRC its zip stores, or that of a file up to 64 MB; the same zipped or not |
| `set:<hash>` | a zip of several files: their CRCs and sizes, whatever their names and order |
| `ends:<hash>:<bytes>` | a larger file, a disc image, a `.7z` or a damaged zip: its first and last 64 KB |

- **Which games:** those with a play history, a Favorite, a place in a custom
  collection, settings of their own or saves (`listOwnGames` in `server.js`).
  Not the demo's.
- **When:** in the background, 5 s after the server starts (then also whether
  a known file changed: its size and time are kept) and 5 s after one of these
  was saved (then only games not known yet).
- A game whose file is gone keeps its fingerprint. One with nothing left loses
  it, unless a file that may name it could not be read.
- A file that a cloud folder has not downloaded is not opened and has none.
- A damaged `fingerprints.json` is reported in the console and left alone. It
  is not in EXPORT LIBRARY DATA.

### Games not found

`system/lostGames.js` (1.2, `GET /api/lost-games`) lists the user's own games
whose file is gone and the files each may be now. It changes nothing. Files of
every folder of the same system are compared (`segaMD` and `megadrive`, `gb`
and `gbc`: the aliases of `systemDefinitions.js`); the first kind of match that
there is counts, with all its files:

| `match` | The file |
|---|---|
| `content` | has the fingerprint kept for the game |
| `name` | has the same name, in another folder or with another extension |
| `title` | has the same title, compared as loosely as for genres; also another version of the game |

- An arcade game matches only a file of its own name, by `content` or `name`:
  its core knows a game by the name of its zip.
- Not lost but only counted (`notConnected`): a game whose chosen folder is not
  there or cannot be read. Without the library folder this is every game of a
  system that has no folder of its own.
- Only files that can have a wanted fingerprint are opened, by their size and
  extension. Their fingerprints stay in memory until the server ends.
- **Known limits:** a name of which only the case changed is not seen on macOS
  and Windows, where the old path still opens the file. `mame` and `arcade` are
  two systems.

#### Joining a lost game

`POST /api/lost-games/join` gives everything of a lost game to one of the files
found for it (`system/joinGame.js`). The server looks for the match again
first, so a game that is back or a file that is gone is refused.

1. **Saves** ([saves.md](saves.md#a-renamed-game)).
2. **Collections:** the file takes the game's place; once where both were in.
3. **Settings of the game:** the lines stay where they are in the file and
   get the new name. Where the file has the same setting already, that one stays.
4. **History and Favorite:** plays, times and months are added up, the later
   `lastPlayed` counts, and Favorite is kept when either has it. The selection
   follows.

If one of the three files in `settings/` is damaged, nothing is moved. After a
failure half-way the game is still listed with what is left, and joining it
again goes on; each part is written at once, so nothing counts twice.

The launcher does this in SETTINGS → GAMES NOT FOUND (`lostGamesView.js`,
[settings.md](settings.md#the-settings-screen)). It holds the same files as the
server, so it first saves what waits to be saved (if that fails, nothing is
joined), and afterwards, also after a failure, reads the library state, the
collections and the settings again; then the cards. Another open tab or browser
with the old collections has its next save of them refused.

## Library state: selection, Favorites, play history

`libraryState.js` (shared with the server) owns the schema; the file is
`settings/library-state.json`.

```json
{
  "version": 4,
  "selection": { "systemId": "snes", "romPath": "/games/roms/snes/Game.sfc" },
  "games": {
    "[\"snes\",\"/games/roms/snes/Game.sfc\"]": {
      "systemId": "snes", "romPath": "/games/roms/snes/Game.sfc",
      "lastPlayed": 1790000000000, "playCount": 4, "playTime": 5400,
      "months": { "2026-09": [3, 3600], "2026-10": [1, 1800] },
      "favorite": true
    }
  }
}
```

- `selection` is the carousel card and its game. On a collection card it
  also keeps the game's own system, `gameSystemId`
  (`{ "systemId": "auto-favorites", "romPath": "…", "gameSystemId": "snes" }`);
  an older version ignores the extra field.
- A record holds aggregates only: `lastPlayed` (ms since the epoch),
  `playCount`, `playTime` (seconds, added on exit for a session measured
  from the game's start; sessions under 3 s are ignored; only games that
  already have a play record get time), `months`, `favorite`. A record with
  nothing left is removed.
- `months` (version 4, Phase 7.3b): plays and seconds per local calendar
  month (`"YYYY-MM": [plays, seconds]`), for STATISTICS. A play counts in
  the month it starts, play time in the month the session ends; only the
  newest 24 months are kept; a merge keeps the larger plays and seconds
  per month.
- Versions 1–3 migrate to 4; version 3 has no months, so they start with
  the next play. A Lobby240p older than 7.3 cannot read a version 4 file
  (it reports it as unsupported and changes nothing).
- **Sync:** the launcher keeps the state in memory (a synchronous API) and
  sends what changed with `POST /api/library-state/changes`, coalesced (300 ms)
  and serialized, with `keepalive` when the page closes. On load, data found
  in the browser's old `localStorage` is merged in once.
- **Several launchers at once (1.3):** a save is the difference between the
  state the page last had in common with the server (`libraryStateSync.base`)
  and its state now. The server puts it into the file as it is then: plays and
  times are added, the later `lastPlayed` counts, and a Favorite is set or
  taken back as it was done last. When the file held something the page did
  not know, the answer has the whole state and the page goes on with it, with
  what it changed meanwhile on top; its own selection stays. What is on the
  screen shows it when it is drawn the next time. A save without an answer is
  sent again under the same `id`, which the server counts once. The custom
  collections are still saved whole; see
  [launcher.md](launcher.md#one-active-tab).
- **Merge rule** (import, old browser data, failed-save fallback): per game
  the larger `playCount` and `playTime`, the newer `lastPlayed`, Favorite if
  either side has it; the primary selection wins.
- If the file exists but cannot be used (invalid JSON, unknown version), the
  launcher works from the browser only (`mode = 'local'`), says so at start
  and in Library Health, and never overwrites the file.
- **Export / import** (global SETTINGS: EXPORT LIBRARY DATA, IMPORT LIBRARY
  DATA): export downloads the state as JSON; import merges a file with the
  rule above (nothing is removed). IMPORTED is shown only when the state,
  and the collections the file brings, reached `settings/`; otherwise the
  message says what was not saved.
- A play is recorded when the in-page player starts or a player window is
  created (`recordLaunch` in `launcher.js`); selecting, previewing, Surprise
  and blocked popups never count.

### Known limits of the library state

Checked in the code review (2026-12-11) and left as they are, being edge
cases (see [code-review.md](code-review.md)):

- A Favorite removed while `settings/` cannot be written comes back after
  a reload: the browser copy and the file are merged, and a merge keeps a
  Favorite either side has.
- A file that is valid JSON with a supported version but a damaged
  structure (`games` made a list by hand) reads as empty and is replaced
  at the next save.
- A game's identity is its raw path: a gamelist that spells the same file
  differently (`./a/../Game.nes`) makes it a new game.
- A play is counted when the player opens, so a game that then fails to
  load (no network for the CDN) counts as played.
- A change still waiting when a newer tab opens is sent at once but not
  as a `keepalive` request: closing the old tab in that instant may lose
  it.
- An import into 100 collections, or into a collection of 10,000 games,
  leaves out what does not fit and still says IMPORTED.
- When neither `settings/` nor the browser's storage takes the state (a
  merged state over 4 MB and a full browser storage), the message still
  says it is kept in the browser; it is kept only until the page reloads.
- A collections save that fails reloads the file; a second change queued
  before that failure is then sent with the reloaded revision, and may
  replace what another browser saved meanwhile (it needs a failed write
  first).
- Removing the demo from a page after another browser changed the collections:
  the demo files go and its records are forgotten, but the page stops (OPEN IN
  ANOTHER TAB OR BROWSER) before its games leave the collections.
- A play is counted twice when the answer to its save is lost and the server
  starts again before the page sends it once more.
- A Favorite taken back in one browser comes back when another one holds
  changes it could not save, and is reloaded (the merge rule above).

## Collection cards

`collectionCards.js` adds six virtual "systems" to the carousel (Phase 7.1;
they replaced the sidebar's discovery views). Their games come from every
system and are browsed with the same list, search, PLAY, CONTINUE, GAME
MENU and Favorite as a console. `libraryDiscovery.js` derives the history
cards from the library state; nothing extra is stored:

| Card id | Content and order |
|---|---|
| `auto-allgames` | every game of the systems with a core, by name |
| `auto-favorites` | Favorite games, by name |
| `auto-lastplayed` | played games, newest first, at most 50 |
| `auto-mostplayed` | by `playCount`, then `lastPlayed`, then identity |
| `auto-neverplayed` | games of the systems with a core that were never launched, by name |
| `auto-forgotten` | played, not for 90 days, oldest first |

The **genre cards** (1.2, `GENRE_CARDS`) come after these and the custom
collections: Action, Adventure, Beat'em Up, Fighting, Platform, Puzzle,
Racing, Role-Playing, Shoot'em Up, Shooter, Sports and Strategy, the genres
with the most games, and 2+ PLAYERS (`auto-at2players`: a maximum of two or
more, taking turns included, which the data does not tell apart). Each lists
the games of the systems with a core whose [genre](#genres) it is, by name.
The other genres are in the LIST filter only. Opening one loads every system
and waits until their games are recognised (`recognizeSystemsOf`); without an
answer it uses the gamelists' genres. `collections.show.genres` shows them
all and is off by default (13 more cards). Their ids are the theme's logos,
so a logo may say a little more than the filter (PLATFORMER).

- A card is an entry of `state.systems` marked `collection: true`;
  `librarySystems()` gives the real systems (runtime and frame reports,
  SURPRISE, the library loads).
- Its list is derived again on every visit (`loadCollectionGames`), from
  the systems' cached game lists. History cards load only the systems their
  records name and leave out games that no longer exist, removed systems
  and systems without a core (keeping their history). A
  change in the play history or the Favorites shows the next time the card
  opens (unfavoriting a game on FAVORITES leaves its row until then). ALL
  GAMES and NEVER PLAYED load every system with a core the first time.
- Each row names the game's system (its folder id, e.g. `SNES`), and
  everything about the selected game follows that system (see
  [launcher.md](launcher.md#the-selected-games-system)).
- Labels are built in (`COLLECTION_CARDS` in `collectionCards.js`,
  through `setFallbackSystemLabel`); the theme's metadata is asked for the
  systems only. Until 2026-12-11 the cards' `auto-*.xml` were asked for
  too, and the two the theme lacks (Most Played, Forgotten) logged a 404
  on every start; the others named the cards as the built-in labels do.
  The logos of Most Played and Forgotten were composed for Lobby240p from the other card logos'
  letters (Phase 7.10c; see
  [legal/third-party-notices.md](legal/third-party-notices.md)).
- **Reserved names:** a `games/roms/` folder named `auto-…` or `custom-…`
  is not a system: it is left out of the carousel and LIBRARY HEALTH names
  it under SYSTEMS.
- Without a remembered card the launcher starts on the first real system,
  so the start never has to load the whole library.
- **Settings** (global, SETTINGS → COLLECTIONS; see
  [settings.md](settings.md)): `collections.show.<name>` switches a card
  on or off (NEVER PLAYED and FORGOTTEN are off by default),
  `collections.position` puts the cards before or after the systems (after
  by default; both defaults since Phase 7.5d),
  and `collections.hideEmpty` leaves out a card known to be empty. That is
  known without loading any game list: FAVORITES and the history cards are
  empty when the library state has no such record of a playable system;
  ALL GAMES, NEVER PLAYED and the genre cards count as full while a playable
  system exists (the last two would need every system loaded). `buildCarousel` applies
  them at start, on every carousel step and when one of them changes.

### Custom collections

The user's own collections (Phase 7.2b), in `settings/collections.json`:

```json
{ "version": 1,
  "collections": [{ "id": "k3x9a2", "name": "BEAT 'EM UPS",
                    "games": [["snes", "/games/roms/snes/Final Fight.sfc"]] }] }
```

- A game is its library key `[systemId, raw ROM path]`, as in the library
  state; nothing about the game is copied, and a game that is no longer in
  the library is left out of the card (its entry stays).
- `customCollections.js` (shared with the server) owns the schema: ids are
  1–24 lowercase letters and digits, names 1–40 printable characters,
  unique regardless of case; at most 100 collections of 10,000 games.
  Invalid collections and games are dropped when a document is read or
  saved. Its functions (create, rename, delete, add or remove a game, merge
  an import) return a new document.
- The launcher loads the file at start (`loadCustomCollections`), applies
  a change at once and saves the whole document in order
  (`PUT /api/collections`); a failed save says so and loads the file again.
  A damaged file is reported (LIBRARY HEALTH, SETTINGS section; the GAME
  MENU shows COLLECTIONS UNAVAILABLE) and no change is made until it is
  fixed or removed.
- Each collection is the card `custom-<id>`, after the automatic cards,
  labelled with its name (as text: one shared theme logo would make every
  custom card look alike), its games by name. `collections.hideEmpty` hides
  an empty one like any card; `collections.show.*` covers only the
  automatic cards (a custom one goes by deleting it).
- Changes are made in the GAME MENU's COLLECTIONS section (see
  [launcher.md](launcher.md#the-game-menu)). EXPORT LIBRARY DATA writes the
  collections into the export (`collections`, ignored by older versions);
  IMPORT adds an imported collection's games to the one of the same name
  and adds the others.

### Statistics

STATISTICS is a section of the SETTINGS screen (T opens it directly;
gamepad and mouse through SETTINGS), drawn across the rows and detail
columns like LIBRARY HEALTH and built once per opening of the screen.
`libraryStatistics.js` (shared, pure) derives it from the library state's
records and the current library (`statisticsView.js` loads every system
with a core, like ALL GAMES, and draws it):

- TOTALS: play time and plays of every record (also of games no longer in
  the library), how many library entries were played and never played,
  Favorites. Play time counts the in-page player only; popup play counts
  as plays.
- MONTHS: this month and last month from `months`, and since when they are
  counted (the oldest month any record has).
- SYSTEMS: play time and plays per system, with a bar (CSS) relative to the
  most played.
- MOST PLAY TIME and MOST PLAYED: the top 10 games (a game no longer in
  the library shows its file name).

**SURPRISE** (R, X, or the help bar) picks a random current game from the
systems with a core (avoiding the selected one), opens its system card and
only selects it. Known limit: if collection cards are moved or switched in
SETTINGS while it still waits for a system's list, it may open the wrong
card; pressing it again is right.

## Library Health

`LIBRARY HEALTH` is a section of the SETTINGS screen (H or the gamepad's
Select open it directly; see [settings.md](settings.md#the-settings-screen)).
It is a read-only report: `libraryHealth.js` collects and draws it,
`libraryDiagnostics.js` derives it from `/api/systems`, the gamelists (checked with
`/api/exists`), the scan diagnostics, `/api/bios`, the runtime and frame
information and the settings issues:

- Lobby240p itself (1.1, first): version, date, Node.js, the operating
  system and the folder it was started from (`/api/about`), for reports of
  a problem;
- systems: playable, empty, unavailable, unsupported core;
- ROMs: games found, missing gamelist entries, ignored and unsupported
  files;
- the user's games whose file is gone (1.2), how many have a match, and how
  many could not be checked ([above](#games-not-found));
- media: missing or broken artwork and video references;
- cheats (1.2): how many games have cheats ([above](#installed-cheats));
- BIOS: a report for the library and one for all systems (see
  [bios.md](bios.md));
- EmulatorJS: source, version, installed runtimes, offline readiness per
  system;
- settings: ignored lines of the settings file, library-state problems;
- the demo library, when installed (above);
- the chosen library folders (1.1): each with its path and state
  (CONNECTED, NOT CONNECTED, NOT READABLE, NOT USED), the library folder's systems and
  whether it has `bios/`; a system whose own folder is not there is counted
  as NOT CONNECTED under systems and is not read
  ([above](#a-folder-that-is-not-there)); a folder in the library's
  `roms/` named after no system Lobby240p knows is named, with the system
  its name suggests (`roms/gameboy`: rename it `gb`).

It reads metadata and file existence only, except that files which may be a
lost game are compared by content; it changes nothing, and it loads only when
opened.
