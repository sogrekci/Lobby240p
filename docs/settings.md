# Settings

**Covers:** `system/js/settingsConf.js` (file format),
`system/js/settingsSchema.js` (definitions), `system/js/settingsView.js`
(values, saving, reset, library data), `system/js/settingsScreen.js` (the
SETTINGS screen), the settings routes of `system/server.js`.
**Related:** [server-and-api.md](server-and-api.md) (endpoints),
[launcher.md](launcher.md) (screens and input),
[player.md](player.md), [emulatorjs.md](emulatorjs.md).

## The file

`settings/lobby240p.conf` is a plain text file in the style of Batocera's
`batocera.conf`, readable and editable by hand:

```
# comment (also "; comment")
global.preview.crt=true
snes.player.shader=crt-geom.glslp
snes["Chrono Trigger.sfc"].player.shader=none
```

- A line is `<scope>.<key>=<value>`. The scope is `global`, a system
  folder id (`snes`), or a system id followed by a quoted game path
  (`snes["Chrono Trigger.sfc"]`); inside the quotes `"` and `\` are
  escaped with a backslash.
- The game path is the ROM path relative to the system folder; a gamelist
  entry pointing elsewhere under `games/` keeps its raw root-relative path
  (`gamePathFor`).
- Everything after the first `=` outside the quoted game path is the
  value, trimmed (a ROM may be called `Game=Extra.nes`). There are no
  inline comments, so a value may contain `#`.
- The same scope and key twice: the last line wins.
- Why this format rather than JSON: it can be edited by hand, one line per
  decision, with comments, and a hand edit never has to be a valid
  document as a whole: a broken line breaks only itself.

`settingsConf.js` knows only the text. Rewriting (`setEntry`,
`removeEntry`) changes the one line of that scope and key (or appends it)
and keeps every other line as it was: comments, blank lines, order,
invalid lines and the line-ending style. A setting changed in the menu
therefore never loses a user's comment.

### A new file

The file does not exist until the first change. It is then created from
`createDefaultConfText()`, which documents every setting as a comment (its
label, help, values and levels) followed by a commented default line, and
ends with the **SYSTEM DEFAULTS** section: real lines (see below). Without
a file, the server resolves settings as if that default file existed, so
the system defaults apply from the first start.

### Invalid lines

`analyzeConf` splits the file into entries and issues: an unparsable line,
an unknown key, a key set at a level it does not allow, or an invalid value
is an issue. Issues are **kept in the file, ignored and reported** (the
SETTINGS title shows `⚠ n`, LIBRARY HEALTH lists them with line numbers).
A file that exists but cannot be read safely (not a regular file, a
symlink, unreadable) is reported and never overwritten: changes fail with
409 until the user fixes it.

## Levels and resolution

Every setting has a schema default and may allow `global`, `system` and/or
`game` lines. For a game, the value is resolved as:

```
game line  →  system line  →  global line  →  schema default
```

A more specific level always wins; within one level, the last line wins
(`resolveSettings`). A system line also reaches the other folder ids of
its system (`megadrive` a `segaMD` or `genesis` folder, the aliases in
`systemDefinitions.js`; Phase 7.9d), below a line for the folder's own
id. The API and the menu report the **source** of each value (`game`,
`system`, `global`, `default`).

### System defaults

`SYSTEM_DEFAULTS` are lines, not built-in defaults: a new file contains

```
psp.player.shader=none
nes.player.shader=crt-geom.glslp
fds.player.shader=crt-geom.glslp
mastersystem.player.shader=crt-geom.glslp
atari2600.player.shader=crt-geom.glslp
atari5200.player.shader=crt-geom.glslp
atari7800.player.shader=crt-geom.glslp
coleco.player.shader=crt-geom.glslp
pcengine.player.shader=crt-geom.glslp
```

The global default shader is `crt-zfast`, a light CRT shader that keeps
every system measured at full speed, so a system added later (or one
Lobby240p does not know) starts light. The 8-bit consoles and older get
`crt-geom.glslp`: its curvature and mask suit their low-resolution
pictures, and their cores are light enough to carry it (it cost the SNES
and the DS a steady 60 frames a second in the maintainer's measuring
round, 2026-12-04). The PSP had an LCD screen: no shader. (Phase 7.10a;
until Phase 7.9 the global default was `crt-geom` with `crt-zfast` lines
for the handhelds, and in 7.9d for the 16-bit and 3D systems too; a global
`none` was declined, the CRT look being Lobby240p's character.)

Being lines at the system level means they win over a global value
(setting a global shader does not reach these systems), and the user can
see, change or delete them. They reach every folder id of their system
(`nes` a `famicom` folder). An existing settings file gets new default
lines only with RESET ALL SETTINGS.

## The settings

| Key | Values (default) | Levels | Effect |
|---|---|---|---|
| `preview.crt` | on/off (on) | global, system | CRT effect on preview videos |
| `preview.autoplay` | on/off (on) | global, system | play the preview video on selection |
| `preview.audio` | on/off (off) | global | preview video sound |
| `player.mode` | `inline`, `popup` (inline) | global | in-page player or a popup window |
| `player.shader` | `none` and the EmulatorJS CRT shaders (`crt-zfast`; system lines give the 8-bit consoles `crt-geom.glslp`) | global, system, game | the in-game shader |
| `player.fullscreenOnLaunch` | `off`, `on` (off) | global, system, game | start games in fullscreen; an old `true`, `tv` (TV + GAME) or `game` (GAME ONLY) line reads as `on` (an enum's `aliases`, Phases 7.5c and 7.9a) |
| `player.volume` | 0–100, step 10 (50) | global, game | starting game volume |
| `player.showPerformance` | on/off (off) | global | the performance readout in a corner of the game (Phase 7.8a; see [player.md](player.md#the-player-page)) |
| `player.autosaveOnExit` | on/off (off) | global, system, game | save to the autosave slot on exit |
| `saves.keepStates` | 1–50 (10) | global, game | manual save states kept per game |
| `emulatorjs.source` | `auto`, `online`, `offline` (auto) | global | where EmulatorJS loads from |
| `emulatorjs.version` | an EmulatorJS 4.x version (the reference) | global, system, game | the EmulatorJS version |
| `emulatorjs.threads` | `auto`, `on`, `off` (auto) | global, system, game | the core's threaded build (Phase 7.8b; see [emulatorjs.md](emulatorjs.md#threads)) |
| `emulatorjs.core` | `default` or a core name (default) | system, game | the core of a system or game (see [emulatorjs.md](emulatorjs.md#choosing-a-core)); without a global value, documented in the default file as `<system>.emulatorjs.core=default` |
| `ui.fullscreenPrompt` | on/off (on) | global | offer fullscreen on the start screen |
| `ui.helpBar` | on/off (on) | global | the controls help bar; off: only while the mouse moves |
| `ui.demoPrompt` | on/off (on) | global | ask for the games folder, and offer the demo library, when the library has no games (SETTINGS → LIBRARY DATA; see [library.md](library.md#the-demo-library)) |
| `ui.searchGrid` | on/off (on) | global | a search that fits shows a grid of pictures (see [launcher.md](launcher.md#the-list-sort-filters-az-search)) |
| `ui.attractMode` | `off`, `2`, `5`, `10` (5) | global | minutes without input before videos of random games show (1.2; see [launcher.md](launcher.md#the-attract-mode)) |
| `ui.sounds` | on/off (on) | global | the interface sounds (see [launcher.md](launcher.md#interface-sounds)) |
| `ui.soundVolume` | 0–100, step 10 (40) | global | how loud they are |
| `list.sort` | `default`, `name`, `year`, `rating`, `lastplayed`, `playcount`, `playtime` (default) | global | how every game list is sorted; `default` keeps each list's own order (see [launcher.md](launcher.md#the-list-sort-filters-az-search)) |
| `list.view` | `auto`, `list`, `grid` (auto) | global, system | the list as names or as a grid of pictures; AUTO by the share of games with artwork (see [launcher.md](launcher.md#the-list-sort-filters-az-search)) |
| `library.group` | on/off (off) | global | 1G1R: one row per game, its versions behind it (see [launcher.md](launcher.md#the-list-sort-filters-az-search)) |
| `library.region` | `usa`, `europe`, `japan` (usa) | global | the version a grouped row shows when none was played |
| `library.folder` | a full path, empty for none (empty) | global, system | games outside `games/`: the library folder (global) or a system's own folder; the type `folder` takes `/…`, `C:\…` or `\\server\share` (see [library.md](library.md#library-folders)). Chosen in SETTINGS → LIBRARY FOLDERS |
| `server.lan` | on/off (off) | global | LAN access (1.3): also listen on the home network, for paired devices. SETTINGS → HOME NETWORK (see [security.md](security.md#the-listener-on-the-home-network)) |
| `cheats.folder` | a full path, empty for none (empty) | global | the user's own cheat files, read only (1.2; see [library.md](library.md#the-cheats-folder)). Chosen in SETTINGS → CHEATS |
| `cheats.version` | a cheat file's name without `.cht` (empty) | game | the file chosen for the game under WHICH VERSION? in the pause menu ([player.md](player.md#cheats)); the only setting of a game alone, not shown in THIS GAME |
| `collections.show.<name>` | on/off (on; `neverplayed` and `forgotten` off since Phase 7.5d) | global | the collection card `allgames`, `favorites`, `lastplayed`, `mostplayed`, `neverplayed` or `forgotten` |
| `collections.show.genres` | on/off (off) | global | the 13 genre cards together (1.2; see [library.md](library.md#collection-cards)) |
| `collections.position` | `start`, `end` (end since Phase 7.5d) | global | the cards before or after the systems in the carousel |
| `collections.hideEmpty` | on/off (on) | global | leave out a card known to be empty (see [library.md](library.md#collection-cards)) |

A retired setting is ignored without an issue when a line still names it
(`RETIRED_KEYS`): `player.confirmExit` (removed with the pause menu),
`ui.language` (Lobby240p is English only: there will be no other
interface language), and `player.layout`, `player.frame`,
`player.arcadeScreen` and `player.consoleTv` (the frames, removed in
Phase 7.9a).

Shaders: `none`, `crt-easymode.glslp`, `crt-geom.glslp`,
`crt-aperture.glslp`, `crt-mattias.glslp`, `crt-beam`, `crt-caligari`,
`crt-lottes`, `crt-yeetron`, `crt-zfast` (the set EmulatorJS 4.2.3 ships).

What each player setting does in detail: [player.md](player.md);
the runtime settings: [emulatorjs.md](emulatorjs.md); saves:
[saves.md](saves.md).

## How settings reach the code

- The launcher keeps a client copy (`state.settings`, loaded at start and
  every time SETTINGS opens, so hand edits are picked up).
  `effectiveSetting(key, systemId, romPath)` resolves a value with the
  shared `resolveSettings`.
- Player settings are resolved **for the game** at launch and passed to the
  player page as URL parameters (`shader`, `volume`, `keep`, `host`,
  `fullscreen`, `coreopt`…). The player never reads the settings file; see
  [player.md](player.md).
- Preview settings take effect when SETTINGS closes (the preview stops
  while the screen covers it); `emulatorjs.*` changes update PLAY
  availability; `collections.*` changes rebuild the carousel at once and
  `list.sort` lists the card again;
  `ui.fullscreenPrompt` is also cached in `localStorage` for the next
  start.

## The SETTINGS screen

SETTINGS (M, Start, or a runtime badge) opens a screen over the right
column (see [launcher.md](launcher.md#screens)); the sidebar stays visible,
dimmed. It is reloaded from the server on every opening, so hand edits are
picked up.

```
┌──────────────────────────────────────────────────────────────────┐
│ SETTINGS · ⚠ n        [GLOBAL] [logo THIS SYSTEM] [THIS GAME · …] TAB│
├──────────────┬──────────────────────────┬────────────────────────┤
│ PREVIEWS   3 │ CRT PREVIEW EFFECT ◀ ON ▶│ CRT PREVIEW EFFECT     │
│ PLAYER     5 │ AUTOPLAY …         ◀ ON ▶│ help text              │
│ SHADERS    1 │ …                        │ Built-in default.      │
│ …            │                          │ [preview picture]      │
│ LIBRARY HEALTH (the report spans the two right columns)          │
│ RESET      1 │                          │ key hints              │
└──────────────┴──────────────────────────┴────────────────────────┘
```

- **Levels** (header tabs): GLOBAL, THIS SYSTEM (the current system, with
  its logo) and THIS GAME (the selected game). A tab appears only when
  there is a system or game to edit. Tab / Shift+Tab or the gamepad's
  Select step through them.
- **Sections** (left): one per schema `category` (PREVIEWS, PLAYER,
  SHADERS, SAVES, CHEATS, EMULATORJS, INTERFACE, LIST, COLLECTIONS, LIBRARY DATA) plus LIBRARY
  FOLDERS and HOME NETWORK (below), STATISTICS (see [library.md](library.md#statistics)),
  LIBRARY HEALTH and RESET. A level shows only the sections that have rows
  there (THIS GAME: PLAYER, SHADERS, SAVES, EMULATORJS, RESET); a section the new level
  lacks falls back to the first. PgUp / PgDn or L1 / R1 step through them,
  wrapping around.
- **Rows** (middle): `LABEL ◀ value ▶`. At the system and game levels an
  inherited value is dimmed and names its source (`OFF · GLOBAL`,
  `CRT GEOM · DEFAULT`); the first choice is inherit, which removes the
  line. ← → or ◀ ▶ (mouse) change the value, Enter steps it forward.
  Action rows (installs, export / import, the demo library, reset) run with Enter or a click
  on their value.
- **Detail** (right): the help text, where the value comes from ("Set here
  (SYSTEM).", "Inherited from GLOBAL.", "Built-in default."), notes such as
  the state of an EmulatorJS version, and a **preview**: the shader preview
  picture for `player.shader` (`system/img/shaders/`, made with
  `tools/shader-previews.js`; see [maintenance.md](maintenance.md)).
  Explanatory text uses the body font; labels stay in the pixel font.
  Notes carry a status colour (Phase 7.7c, `--status-*` in `es.css`):
  green when fine (the reference version), yellow worth a look (another
  version, a threaded build that does not run, ignored settings lines),
  red when something does not work (PLAY blocked by a missing core, an
  unreadable settings file), blue a hint marked →.
- An EmulatorJS install under way shows its percentage
  and a bar along the INSTALLING row's foot.
- **LIBRARY HEALTH** is a section (global level): the report is built when
  the section first opens (once per opening of the screen) and drawn across
  the rows and detail columns. ↑ ↓ scroll it, Enter / A opens the "all
  systems" BIOS list. H opens SETTINGS on it, or closes it when it is
  already shown. Its lines use the same status colours, and problems and
  hints are also marked (✕ broken, ! worth a look, → what to do), so the
  colour is not the only sign. See [library.md](library.md#library-health).
- **LIBRARY FOLDERS** (1.1, `libraryFoldersView.js`) makes its rows itself
  (a section's `rows`), at the global and system levels: the library
  folder, each system's own folder and ADD A FOLDER FOR ONE SYSTEM; at THIS
  SYSTEM one row for the system's folder, chosen, changed and removed the
  same way; going to another level starts at its list. The folders are read
  when the section is opened, not with the rest of SETTINGS. A folder is
  chosen with a folder browser in the same columns: the places first (HOME,
  START DISK and the drives), then
  USE <the open folder>/, ‹ UP and the folders inside, with a line above
  the rows saying what is being chosen and where (NOW IN: the path; USE
  chooses the folder open now, a folder below is opened first); the detail says what Lobby240p
  would find there (`/api/folders`, [library.md](library.md#choosing-a-folder-in-settings)).
  A folder of one system is then given its system, the one suggested by the
  folder's name first. A chosen folder's row offers CHOOSE ANOTHER FOLDER
  and REMOVE. Saving writes `library.folder` at the global or the system's
  level and reads the library again. Esc / B goes back a step (a folder up,
  the places, the list) before it closes the screen (a section's `back`).
  Values are green for a folder in use, yellow for one that is NOT
  CONNECTED, NOT READABLE or NOT USED. Once a folder is chosen the list starts with LOOK
  AGAIN, which looks for the folders again and reads the library again
  ([library.md](library.md#a-folder-that-is-not-there)).
- **CHEATS** (1.2, after SAVES, global level) has the row CHEATS FOLDER, chosen
  with the same folder browser (`libraryFoldersView.js`; each of the two
  sections keeps its own state). The detail says for how many games the folder
  has cheats. ENTER on a chosen folder offers CHOOSE ANOTHER FOLDER and REMOVE,
  and LOOK AGAIN first while it is not there. The library is not read again.
  Below it is INSTALL CHEATS (`cheatsView.js`): one row for the console and
  the arcade cheats, with a progress bar while it downloads (ENTER cancels);
  once installed it is INSTALLED CHEATS, and ENTER offers UPDATE and REMOVE.
- **HOME NETWORK** (1.3, `lanView.js`, after LIBRARY DATA, global level, only
  on the server's own computer) has LAN ACCESS (`server.lan`); while it is on,
  PAIR A DEVICE and a row for each paired device. SHOW CODE puts a QR code,
  the code and its time left in the detail column; the QR code holds the
  `http://` address with the code in its fragment (`#pair=`). There
  `warning.html` says how to pass the warning of this browser and goes on to
  the same address over HTTPS
  ([security.md](security.md#https-with-a-certificate-of-our-own)). Esc / B, CANCEL and leaving
  the section take the code away. The section asks `/api/lan` and
  `/api/devices` every second while it is shown and is drawn again only when
  something changed, so it says by itself which device was paired. REMOVE needs
  a second ENTER within 4 seconds. The line above the rows has the address, or
  why there is none. Devices are named by their browser ("iPad, Safari"); two
  alike differ only in the day they were paired.
- **GAMES NOT FOUND** (1.2, `lostGamesView.js`, after LIBRARY HEALTH, global
  level) is there only while a game of the user's is lost (a section's
  `visible`); `/api/lost-games` is asked once per opening of SETTINGS. The
  games with a match come first, a line divides them from the rest; the
  number beside the section counts the games (`count`). FOUND (green) is the
  same content, SAME NAME and SIMILAR NAME (yellow) say that the user must
  check, N FILES that there are several. Enter / A on a game shows its files,
  Enter / A on a file joins them, Esc / B goes back to the list: two presses
  for a step that cannot be undone. The line above the rows says what was
  joined, or why not. The help bar names what Enter does here (`helpBar`).
  See [library.md](library.md#games-not-found).
- **ABOUT** (1.1, `aboutView.js`, the last section, global level) names
  the running version and its date in the line above the rows (`/api/about`,
  read once per page). WHAT'S NEW lists the entries of the version's own
  `CHANGELOG.md`, a row each, its text in the detail column; Esc / B goes
  back to the section. A git clone shows `1.1.0 + GIT` and the entries
  under *Unreleased*. CHECK FOR UPDATES (NOT CHECKED, UP TO DATE, `1.2.0 IS
  OUT`, NOT REACHED; GIT PULL in a git clone) asks GitHub when chosen; a
  newer release adds the row UPDATE TO `1.2.0` with its size, then
  DOWNLOADING with a bar (Enter cancels), CHECKING THE SIGNATURE, UNPACKING
  and RESTART WITH `1.2.0` (`1.2.0 IS READY` · START AGAIN when Lobby240p was
  started without its start script). GO BACK TO `1.1.0` starts the version
  before again; `1.2.0 DID NOT START` says that the one before runs in its
  place
  ([architecture.md](architecture.md#updating-with-one-click)).
- The sections list keeps the current section in view when the window is
  too low for all of them.
- Changes are applied locally first (so quick presses build on each other)
  and saved in order (`PUT /api/settings`); the server's answer replaces
  the local copy. A failed save shows a message and reloads the file;
  with the server away too, the values saved last count again.
- Esc, B, M or Start close the screen; the launcher's other shortcuts do
  nothing while it is open.

### Reset

The last row resets the edited level; it needs a second Enter within 4 s
(anything else cancels):

| Row | Effect (`POST /api/settings/reset`) |
|---|---|
| RESET ALL SETTINGS | rewrites the file with the default text (including the system defaults); the previous file is kept as `settings/lobby240p.conf.bak` (the answer's `backup`; `null`, and no mention of a backup in the message, when there was no file) |
| RESET THIS SYSTEM | removes the system's lines and restores its default lines, if any; its games keep their own lines |
| RESET THIS GAME | removes the game's lines; it follows its system again |

Favorites, play history, saves and downloads are never touched by a reset.

The GAME MENU's GAME SETTINGS section edits the same game-level settings
for the selected game (see [launcher.md](launcher.md#the-game-menu)).

### On a device

(1.3, `deviceView.js`.) On a paired device SETTINGS changes that device only.
Its changes are kept in its browser (`localStorage`,
`lobby240p_device_settings`) and laid over the computer's entries: a change
replaces the entry of the same level, system or game, and `null` sets it aside.
Otherwise the levels count as always, so a system's shader on the computer
still wins over a global one chosen on the device. A setting put back to the
computer's value follows the computer again. The line above the rows counts the
changes, the detail says "Changed on this device" or "As on the computer", and
AS ON THE COMPUTER takes the place of RESET.

Left to the computer (`COMPUTER_SECTIONS`, `COMPUTER_SETTINGS`): CHEATS,
EMULATORJS, LIBRARY FOLDERS, LIBRARY DATA, HOME NETWORK, LIBRARY HEALTH, GAMES
NOT FOUND, ABOUT and `saves.keepStates`.

## Adding a setting

1. Add one definition to `DEFINITIONS` in `settingsSchema.js`: `key`,
   `type` (`boolean`, `integer` with `min`/`max`/`step`, `enum` with
   `values`/`labels`, `string`, `version`), `default`, `levels`, `category`
   (the section of the settings screen, one of `CATEGORIES`), `label`,
   `help`. Validation, the screen, the default file and the API follow
   from it. A preview picture for it goes in `settingPreview`
   (`settingsScreen.js`).
2. Read it with `effectiveSetting(key, systemId, romPath)`; a player
   setting is passed to `player.html` as a URL parameter in `launchGame`
   and validated again in `player.js`.
3. If it needs a reaction when changed, add it to `afterSettingsChanged`.
4. Add tests (the schema and resolution tests in
   `tests/phase3-settings.test.js`) and document it in the table above.
