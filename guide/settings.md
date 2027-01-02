# Settings

[User guide](README.md) › Settings

![SETTINGS, the SHADERS section](img/settings.webp)

**SETTINGS** (M, gamepad Start, or SETTINGS in the help bar) opens over
the right side of the screen. Changes are saved at once; Escape, M, B or
Start closes it.

- **Sections** are on the left (PageUp/PageDown or **,** and **.**, L1/R1, or a click).
- **Rows:** Up/Down select one; Left/Right or Enter change its value (with
  the mouse: ◀ or ▶).
- **The panel on the right** explains the selected setting, says where its
  value comes from, and shows a picture of each shader.

## Levels: all systems, one system, one game

The tabs at the top (Tab, gamepad Select) choose what you are editing:

- **GLOBAL:** all systems;
- **THIS SYSTEM:** only the selected game's system;
- **THIS GAME:** only the selected game, for the settings a game can have.

A system or game value you have not set shows, dimmed, the value it takes
over and from where (for example `OFF · GLOBAL`). Choosing that first value
again removes your own. The most specific value wins: game, then system,
then global. A game's settings are also in its [GAME MENU](browsing.md#the-game-menu).

## Every setting

| Section | Setting | Default | Levels |
|---|---|---|---|
| PREVIEWS | CRT preview effect: the CRT look on preview videos | on | global, system |
| | Autoplay preview video | on | global, system |
| | Preview video sound | off | global |
| PLAYER | Player window: IN PAGE or POPUP WINDOW (see [Playing](playing.md#a-popup-window)) | IN PAGE | global |
| | Fullscreen on launch | off | global, system, game |
| | Game volume, 0–100 | 50 | global, game |
| | Performance readout: frame rates, core, threads and shader in a corner | off | global |
| SHADERS | Game shader (see [Playing](playing.md#how-a-game-looks-and-sounds)) | CRT ZFAST; CRT GEOM for 8-bit consoles and older; none for the PSP | global, system, game |
| SAVES | Autosave on exit | off | global, system, game |
| | Save states kept, 1–50 | 10 | global, game |
| CHEATS | Cheats folder, and INSTALL CHEATS (see [Playing](playing.md#cheats)) | none | global |
| EMULATORJS | EmulatorJS source: AUTO, ONLINE or OFFLINE (see [EmulatorJS](emulatorjs.md)) | AUTO | global |
| | EmulatorJS version | 4.2.3 | global, system, game |
| | EmulatorJS core | DEFAULT | system, game |
| | Threads: AUTO, ON or OFF | AUTO | global, system, game |
| INTERFACE | Fullscreen prompt on the start screen | on | global |
| | Controls help bar (off: only while the mouse moves) | on | global |
| | Search grid: few search results as pictures | on | global |
| | Attract mode: OFF, AFTER 2, 5 or 10 MIN (see [Browsing](browsing.md#attract-mode)) | AFTER 5 MIN | global |
| | Interface sounds | on | global |
| | Interface sound volume, 0–100 | 40 | global |
| LIST | Sort (see [Browsing](browsing.md#sorting-and-filters)) | LIST ORDER | global |
| | View: AUTO, LIST or GRID | AUTO | global, system |
| | Group versions (1G1R) | off | global |
| | Preferred region: USA, EUROPE or JAPAN | USA | global |
| COLLECTIONS | All Games, Favorites, Last Played, Most Played cards | on | global |
| | Never Played, Forgotten cards | off | global |
| | Genre cards (see [Browsing](browsing.md#genre-cards)) | off | global |
| | Card position: before or after the systems | after | global |
| | Hide empty cards | on | global |
| HOME NETWORK | LAN access: play on [other devices](devices.md) at home | off | global |
| LIBRARY FOLDERS | Library folder; a folder for one system (see [Your library](library.md#games-in-another-folder)) | none | global, system |
| LIBRARY DATA | Empty library question | on | global |

The EMULATORJS section also has the install rows for [offline
play](emulatorjs.md#playing-offline) and CHECK FOR NEW VERSIONS; LIBRARY
DATA has the export, import and demo rows (below). **STATISTICS** and
**LIBRARY HEALTH** are reports: see [Browsing](browsing.md#statistics) and
[Library Health](library-health.md). **GAMES NOT FOUND** is there only when a
game you played, saved or marked has no file any more: see [Renamed and moved
games](library.md#renamed-and-moved-games). **ABOUT**, the last section, shows
the version of Lobby240p you have; its WHAT'S NEW lists what changed in it.
CHECK FOR UPDATES there asks GitHub for a newer version, and UPDATE TO
downloads it; RESTART WITH then starts it, and GO BACK TO starts the
version before again.

On a [paired device](devices.md#what-is-shared-and-what-is-not) SETTINGS has
fewer sections, and what you change there is kept on that device only.

## Resetting

The last section, RESET, resets what you are editing; each asks for a
second Enter:

- **RESET ALL SETTINGS** (GLOBAL) rewrites the settings file with the
  defaults and keeps the old one as `settings/lobby240p.conf.bak`;
- **RESET THIS SYSTEM** restores the system's defaults;
- **RESET THIS GAME** removes the game's settings.

Favorites, play history, collections, saves and downloads are not touched.

## Your library data

Favorites, play history (last played, play count, play time), the last
selected system and game, and your own collections are kept in
`settings/`. SETTINGS → LIBRARY DATA:

- **EXPORT LIBRARY DATA** saves them as one JSON file, for a backup or
  another computer;
- **IMPORT LIBRARY DATA** merges such a file in: nothing is removed, play
  counts and times keep the larger value, Favorites and collections are
  combined. If something could not be written, the message says so
  instead of IMPORTED.

If the file cannot be written for a moment, changes are kept in the browser
and written later. A damaged file is reported in Library Health and never
overwritten.

## The settings file

Settings are saved in `settings/lobby240p.conf`, a text file in the style
of Batocera. You can also edit it by hand while Lobby240p is not running:

```ini
# All systems
global.preview.crt=false
# One system, by its folder name
snes.preview.crt=true
# One game: the system, then the file's path inside the system folder
snes["Super Game (USA).sfc"].player.shader=crt-geom.glslp
```

The file is created at the first change and lists every setting as a
commented default. A comment must be on its own line (a `#` after a value
belongs to the value). Lines Lobby240p does not understand are kept,
ignored, and listed in Library Health.

Deleting the `settings/` folder resets Lobby240p completely, including
Favorites, play history, collections and the paired devices. Do not give the
folder to others: with [LAN access](devices.md) it holds a private key.
