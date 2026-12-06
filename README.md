# Lobby240p

Lobby240p is a local-first retro game library and launcher with a deliberately
chunky pixel/CRT personality. It reads a personal game archive directly from
the filesystem, presents EmulationStation-style metadata and media, and plays
games with [EmulatorJS](https://emulatorjs.org/) right inside the launcher,
as large as the window allows.

It is a small, single-user application: plain HTML, CSS and JavaScript; one
zero-dependency Node.js server; no database; no build step; no account; and no
Lobby240p telemetry. The folder can be renamed or moved without changing its
configuration.

> **Project status:** in development toward v1.0.0; `v0.9.0` marks a
> pre-release milestone (see `CHANGELOG.md`).
> Lobby240p is intended for a
> trusted local machine and a personal, legally obtained ROM/BIOS library. It
> is not a ROM store, scraper, cloud service or universal emulator frontend.

This README is the user guide. How Lobby240p is built, and why, is in the
[technical documentation](docs/README.md).

## What it does

### Library and launch

- Discovers systems from folders under `games/roms/`.
- Reads EmulationStation/Batocera/RetroPie/ES-DE-style `gamelist.xml` files.
- Falls back to conservative filesystem scanning when no usable gamelist is
  available, filtering obvious documents, patches, checksums and disc
  sidecars instead of presenting every file as a game.
- Supports common cartridge, archive, optical-disc and M3U layouts through a
  small per-system ROM policy.
- Verifies gamelist ROM references before displaying them.
- Uses video previews when available, then artwork in the order `image` →
  `thumbnail` → `marquee` → placeholder.
- Applies the bundled WebGL CRT treatment to preview video, with automatic
  plain-video fallback if WebGL is unavailable.
- Detects mapped BIOS files, distinguishes required and optional firmware, and
  never passes a missing BIOS URL to EmulatorJS.
- Plays games inside the launcher page, filling the window (see
  [Playing](#playing)); a separate popup window remains an option.
- Gives every launch a deterministic numeric `EJS_gameID` based on the resolved
  core and raw ROM path, keeping EmulatorJS saves/states/cache separated with
  extremely high probability.

### Personal library state

Lobby240p stores a small versioned record in `settings/library-state.json`
inside the Lobby240p folder, so it survives clearing browser data and moves
with the folder. It contains only stable library identities and local usage
state—never ROM data or absolute filesystem paths.

- Remembers the last selected system and game.
- Records a play only after the player opens (in the page, or a successfully
  created popup).
- Tracks last-played time, aggregate play count and total play time (in-page
  player only; sessions under 3 seconds are ignored).
- Supports persistent Favorites.
- Shows **collection cards** after the systems in the carousel, browsed
  like any console, with each game's system named on its row: All Games,
  Favorites, Last Played (the 50 newest) and Most Played, plus Never Played
  and Forgotten (played, but not for 90 days), which are off until you turn
  them on. SETTINGS → COLLECTIONS switches cards on and off, moves them
  before the systems, and shows or hides empty ones
  (hidden by default until you have a Favorite or a play).
- Sorts every list (SETTINGS → LIST, or **O**): the list's own order, name,
  year, rating, last played, play count or play time; filters a card by
  genre, players, developer, publisher, years or Favorites (**O** → LIST);
  jumps to a letter (**Shift+letter**, or JUMP on the on-screen keyboard);
  in a list of more than 250 games, holding **Up/Down** (or the D-pad) for
  a moment jumps letter by letter (by year when sorted by year), with the
  letter shown over the list;
  and offers SEARCH ALL GAMES when a search finds nothing on a system.
- Optionally groups versions of a game (**1G1R**, SETTINGS → LIST → Group
  versions, off by default): `Hero (USA)`, `Hero (Europe) (Rev 1)` … become
  one row showing the version you played last, else your preferred region;
  the GAME MENU's VERSIONS picks another.
- Shows a system's games as a **grid of pictures** when most of them have
  artwork (SETTINGS → LIST → View: AUTO, LIST or GRID, also per system); in
  a grid the arrows move between games. L1/R1 · PgUp/PgDn change the
  system in a grid and in a list alike. A search with only a few results becomes a grid too (Esc or B
  clears it); SETTINGS → INTERFACE → Search grid turns that off.
- Shows your **statistics** (T, or SETTINGS → STATISTICS): total play time
  and plays, this month and last month, play time per system, and your
  most played games.
- Plays short retro **interface sounds** (moving, choosing, Favorites, a
  coin when a game starts), made in code; SETTINGS → INTERFACE turns them
  off or sets their volume. Never while a game runs.
- Keeps **custom collections** (`settings/collections.json`): in a game's
  GAME MENU → COLLECTIONS put it in a collection or take it out, create one
  (NEW COLLECTION, named with the keyboard or the on-screen keyboard),
  rename it (N, or R2) or delete it (Del / X twice; its games stay). Each
  collection is a card in the system carousel, after the automatic ones.
  EXPORT LIBRARY DATA includes them.
- Offers **Surprise**, which selects a random current, launchable game without
  launching it or recording a play.

Removed or renamed games are left out of the collection cards. Their
small historical records may remain in the file for future reconciliation.

**SETTINGS → EXPORT LIBRARY DATA** saves this record as a JSON file, and
**IMPORT LIBRARY DATA** merges such a file back in: nothing is removed, play
counts and play times keep the larger value and Favorites are combined. Data kept in browser
storage by older Lobby240p versions is merged into the file automatically on
first start. If the file cannot be written, changes are kept in the browser
temporarily and merged back later; a damaged file is reported and never
overwritten.

### Settings

**SETTINGS** (M, or Start on a gamepad) opens over the right side of the
launcher. The tabs at the top choose what you are editing (Tab, or Select on
a gamepad):

- **GLOBAL** — all systems;
- **THIS SYSTEM** — only the current system; a value you have not set here
  shows, dimmed, the value it inherits and where from (for example
  `OFF · GLOBAL`); choosing that first value again removes your setting;
- **THIS GAME** — only the selected game, for the settings that support it.

The settings are grouped in sections on the left: PREVIEWS, PLAYER,
SHADERS, SAVES, EMULATORJS, INTERFACE, LIST, COLLECTIONS, LIBRARY DATA, STATISTICS,
LIBRARY HEALTH and RESET (PageUp/PageDown, or L1/R1). Up/Down select a row, Left/Right or
Enter change it; with the mouse, click ◀ or ▶. The panel on the right
explains the selected setting, says where its value comes from, and shows
a picture of the shaders. Changes are saved immediately; Escape (or
M, B, Start) closes SETTINGS. The install rows for EmulatorJS runtimes and
the library-data export/import rows are in their sections.

Settings are saved in `settings/lobby240p.conf`, a Batocera-style text file
you can also edit by hand while Lobby240p is not running:

```ini
# All systems
global.preview.crt=false
# One system, by folder ID
snes.preview.crt=true
```

Comments must be on their own line (a `#` after a value is part of the
value). A third scope, `<system>["<path inside the system folder>"].<setting>`,
sets a value for one game, e.g.
`snes["Super Game (USA).sfc"].player.shader=crt-geom.glslp`. More
specific lines win (game > system > global > built-in default). The file
is created on the first change and lists every setting as a commented
default. Lines Lobby240p does not understand are kept untouched, ignored, and
listed in Library Health.

The game shader is `crt-geom` by default (home consoles, arcade games and
computers were played on CRTs). The file also starts with a few system
lines, active from the start: the
handhelds have LCD screens, so they get a light shader without CRT curvature
(`crt-zfast` for Game Boy, Game Boy Color, Game Boy Advance, Game Gear, DS,
Neo Geo Pocket and Lynx) and the PSP none. Being lines, not built-in values,
they win over a global shader. They use the usual folder IDs (`gb`, `gbc`,
`gba`, `gamegear`, `nds`, `ngp`, `lynx`, `psp`); copy a line for a folder
with another name (e.g. `segagg`).

The last row of SETTINGS resets what you are editing: **RESET ALL SETTINGS**
(global) rewrites the file with the defaults and keeps the old one as
`settings/lobby240p.conf.bak`; **RESET THIS SYSTEM** restores the system's
default lines; **RESET THIS GAME** removes the game's lines. Each asks for a
second Enter. Favorites, play history, saves and downloads are not touched.

### Library Health

**Library Health** is a read-only, on-demand diagnostics report, a section
of SETTINGS (press **H**, or Select on a gamepad, to go straight to it). It
reports:

- detected, playable, empty and unavailable systems;
- playable games and files ignored by fallback ROM scanning;
- gamelist entries whose ROM files are missing;
- missing artwork/video references and games without preview media;
- BIOS in two levels: **your library** (only systems with playable games,
  problems first) and **all systems** (one line; Enter/A or a click shows
  every BIOS file with its contents), plus hints for common mistakes;
- systems with no compatible EmulatorJS core mapping;
- the [demo library](#demo-library), when installed; and
- ignored lines in `settings/lobby240p.conf` and problems with the library
  data file.

Diagnostics never renames, moves, repairs or deletes library files; BIOS
files are only read and hashed.

### Where Lobby240p writes

Lobby240p never writes to `games/`. It writes only to three folders beside it:
`settings/` (settings and library data), `saves/` (save states and exported
save files) and `runtime/` (downloaded EmulatorJS runtimes and the
[demo library](#demo-library)). Each write is
atomic, so an interrupted save keeps the previous file. Deleting `settings/`
resets Lobby240p to its defaults.

## Requirements

- **Node.js 18 or newer**. No npm install is needed.
- A current desktop browser. Current Chromium/Chrome is the primary tested
  path; see [Browser notes](#browser-notes).
- Internet access when launching games through the EmulatorJS CDN, **or** an
  EmulatorJS runtime installed from SETTINGS for offline play.
- Your own legally obtained ROM and BIOS files.

## Start Lobby240p

### macOS

Double-click **`start.command`**. A Terminal window opens and runs
Lobby240p; close it (or press Ctrl+C in it) to stop Lobby240p. (A
double-clicked `start.sh` only opens in a text editor: macOS runs
`.command` files, not `.sh` files.) The first time, macOS may refuse to
open a file it downloaded: right-click `start.command`, choose **Open**,
and confirm, or allow it in System Settings → Privacy & Security.

### Linux

From the project folder:

```sh
chmod +x start.sh   # needed only if the executable bit was not preserved
./start.sh
```

### Windows

Double-click `start.bat`, or run it from Command Prompt.

The scripts check for Node.js 18 or newer (and say so when it is missing),
start the server first and then ask the operating system to open:

```text
http://127.0.0.1:8080/
```

You can also start it manually:

```sh
cd system
node server.js
```

Lobby240p binds only to `127.0.0.1`; it is not exposed to the LAN. If port
`8080` is busy, the server prints a clear startup error and exits nonzero. For
a temporary alternate port:

```sh
PORT=18080 node system/server.js
```

## Library layout

```text
Lobby240p/                    # this folder may have any name
├── games/
│   ├── bios/                 # BIOS files; flat, exact names described below
│   └── roms/
│       ├── nes/              # filesystem/system ID
│       │   ├── gamelist.xml  # optional
│       │   ├── Game.zip
│       │   └── media/
│       │       ├── images/
│       │       └── videos/
│       └── psx/
│           ├── gamelist.xml  # optional
│           └── discs/
│               ├── Game.cue
│               └── Game.bin
├── settings/                 # written by Lobby240p: settings + library data
├── saves/                    # written by Lobby240p: save states and exported save files
├── runtime/                  # written by Lobby240p: EmulatorJS runtimes, the demo
└── system/                   # Lobby240p application; do not put ROMs here
```

Every direct child directory of `games/roms/` is a system. Its folder ID is the
stable library identity. It is **not necessarily the EmulatorJS core ID**:
Lobby240p maps, for example, `atari5200` → `a5200`, `famicom` → `nes` and
`megadrive` → `segaMD`. Do not rename library folders to match core names.

### Recognized system folder IDs

These IDs have an explicit current core and fallback-scan policy. Aliases on
the same row share the listed EmulatorJS core.

| Folder IDs | EmulatorJS core |
|---|---|
| `nes`, `famicom`, `fds` | `nes` |
| `snes`, `sfc` | `snes` |
| `gb`, `gbc` | `gb` |
| `gba` | `gba` |
| `n64` | `n64` |
| `nds` | `nds` |
| `virtualboy`, `vb` | `vb` |
| `megadrive`, `genesis`, `segamd` | `segaMD` |
| `sega32x`, `32x` | `sega32x` |
| `mastersystem`, `segams` | `segaMS` |
| `gamegear`, `segagg` | `segaGG` |
| `segacd` | `segaCD` |
| `segasaturn`, `saturn` | `segaSaturn` |
| `atari2600` | `atari2600` |
| `atari5200`, `a5200` | `a5200` |
| `atari7800` | `atari7800` |
| `jaguar`, `atarijaguar` | `jaguar` |
| `lynx`, `atarilynx` | `lynx` |
| `coleco`, `colecovision` | `coleco` |
| `pcengine`, `pce` | `pce` |
| `pcfx` | `pcfx` |
| `neogeopocket`, `ngp` | `ngp` |
| `wonderswan`, `wonderswancolor`, `ws` | `ws` |
| `c64`, `c128`, `pet`, `plus4`, `vic20` | matching computer core |
| `amiga` | `amiga` |
| `ps1`, `psx` | `psx` |
| `3do`, `psp`, `3ds` | matching core |
| `arcade`, `fbneo` | `arcade` |
| `mame`, `mame2003` | `mame2003` |
| `dos` | `dos` |

`segacd32x` is recognized conservatively for browsing/diagnostics but has no
documented compatible core in the current map, so PLAY remains disabled.
Completely unknown folder IDs accept only `.zip`/`.7z` during fallback scans
and remain non-launchable until a deliberate core mapping is added.

The source of truth is
[`system/js/systemDefinitions.js`](system/js/systemDefinitions.js); the exact
extension groups are in [`system/romPolicy.js`](system/romPolicy.js).

## Gamelists and media

Place `gamelist.xml` in the system folder. Lobby240p reads these fields:

```xml
<gameList>
  <game>
    <path>./Game.zip</path>
    <name>Game</name>
    <desc>...</desc>
    <image>./media/images/Game.png</image>
    <thumbnail>./media/thumbnails/Game.png</thumbnail>
    <marquee>./media/marquees/Game.png</marquee>
    <video>./media/videos/Game.mp4</video>
    <rating>0.8</rating>
    <releasedate>19900101T000000</releasedate>
    <developer>...</developer>
    <publisher>...</publisher>
    <genre>...</genre>
    <players>1-2</players>
  </game>
</gameList>
```

Relative paths are resolved from the system directory. Explicit gamelist
entries are authoritative regardless of extension, but an entry is displayed
only when its ROM exists. Invalid XML is reported visibly and can be bypassed
for that session with **SCAN FOLDER**; Lobby240p never rewrites the gamelist.

Without a usable gamelist, the server scans non-hidden files up to four nested
directory levels, skips `media/`, and applies the system's ROM policy. For disc
libraries, `.cue`, `.ccd`, `.chd`, `.m3u` and selected single-file formats are
launch entries; raw tracks such as `.bin`, `.img` and `.sub` are sidecars. An
M3U hides uniquely matched disc entries that it references so a multi-disc game
does not appear several times.

### Preview video formats

Preview videos are played by the browser itself, so the browser must support
their format. MP4 with H.264 video and AAC audio works everywhere. Some
scraped videos store their audio as MP3 inside MP4; Chrome, Edge and Firefox
play that sound, but **Safari plays these videos silently**. To fix such a
video for Safari, convert only its audio to AAC with
[FFmpeg](https://ffmpeg.org/) (the picture is copied unchanged, so this is
quick and lossless for the video):

```bash
ffmpeg -i Game.mp4 -c:v copy -c:a aac -b:a 128k Game-aac.mp4
```

Check the result, then replace the original file. Lobby240p never changes
files under `games/`, so this is done by you, outside Lobby240p.

## BIOS files

Put BIOS files directly in `games/bios/`. Filename matching is exact. Where a
system has several BIOS variants (regions or hardware models), Lobby240p
expects one ZIP containing them; EmulatorJS extracts it and the core picks the
file it needs.

| System identity | Expected file | Status | Files inside the ZIP (EmulatorJS names) |
|---|---|---|---|
| `psx` / `ps1` | `psx.zip` | required | `scph5500.bin`, `scph5501.bin`, `scph5502.bin`, `PSXONPSP660.bin`, `scph101.bin`, `scph7001.bin`, `scph1001.bin` |
| `3do` | `3do.zip` | required | `panafz1.bin`, `panafz10.bin`, `panafz10-norsa.bin`, `panafz10e-anvil.bin`, `panafz10e-anvil-norsa.bin`, `panafz1j.bin`, `panafz1j-norsa.bin`, `goldstar.bin`, `sanyotry.bin`, `3do_arcade_saot.bin` |
| `segacd` | `segacd.zip` | required | `bios_CD_E.bin`, `bios_CD_U.bin`, `bios_CD_J.bin` |
| `amiga` | `amiga.zip` | required | one or more Kickstart ROMs, named `amiga-os-*.rom` (Amiga Forever) or `kick*.A500` etc. as on the EmulatorJS Amiga page |
| `nds` | `nds.zip` | required | `bios7.bin`, `bios9.bin`, `firmware.bin` (plus optional `dsi_*` files) |
| `fds` | `nes.zip` | required | `disksys.rom` (and optionally `gamegenie.nes`) |
| `lynx` / `atarilynx` | `lynxboot.img` | required | — |
| `coleco` / `colecovision` | `colecovision.rom` | required | — |
| `mastersystem` / `segams` | `mastersystem.zip` | optional | `bios_E.sms`, `bios_U.sms`, `bios_J.sms` |
| `atari7800` | `7800 BIOS (U).rom` | optional | — |
| `megadrive` / `genesis` / `segamd` | `bios_MD.bin` | optional | — |
| `gamegear` / `segagg` | `bios.gg` | optional | — |
| `segasaturn` / `saturn` | `saturn_bios.bin` | optional | — |
| `c64` | `c64.zip` | optional | `JiffyDOS_C64.bin`, `JiffyDOS_1541-II.bin`, `JiffyDOS_1571_repl310654.bin`, `JiffyDOS_1581.bin` |
| `c128` | `c128.zip` | optional | `JiffyDOS_C128.bin` plus the four C64 JiffyDOS files |
| `gb` / `gbc` / `gba` | `gb.zip` | optional | `gb_bios.bin`, `gbc_bios.bin`, `gba_bios.bin`, `sgb_bios.bin` |
| `nes` / `famicom` | `nes.zip` | optional | `disksys.rom`, `gamegenie.nes` |
| `snes` / `sfc` | `snes.zip` | optional | `BS-X.bin`, `STBIOS.bin` |

The list lives in `system/data/bios.json`, taken from the EmulatorJS system
pages on 2026-09-22 (file names, notes and MD5 checksums; each entry links its
source), with further accepted checksums from the libretro BIOS database
where EmulatorJS lists only one. Lobby240p reads ZIP contents and checks every file against the
documented checksums (a file may have several accepted checksums):

- **Missing / incomplete:** the file, or a member a system needs, is absent
  (e.g. `nds.zip` without `bios9.bin`).
- **Partial:** only some files of a "one of" group are present — for
  PlayStation "2 of 3 region BIOS files (EU missing — European games may not
  start)".
- **Unknown version:** a file is present but matches no documented checksum;
  it may still work.
- **Unreadable:** not a ZIP, damaged, or packed in a way Lobby240p cannot
  read (7z, RAR, ZIP64, encryption).

Library Health also points at common mistakes: BIOS files loose in
`games/bios/` instead of inside their ZIP, files in a subfolder or in
`games/roms/<system>/`, double extensions (`psx.zip.zip`), other archive
types, wrong capitals (the emulator's file names are case-sensitive), and a
correct BIOS inside the ZIP under another name (found by checksum). The
system logo shows a badge (REQUIRED/OPTIONAL BIOS MISSING, BIOS INCOMPLETE,
BIOS PARTIAL, UNKNOWN BIOS VERSION, BIOS UNREADABLE) with details as a
tooltip. A BIOS problem never blocks PLAY, because some cores can start many
games without it; only a readable BIOS file is passed to EmulatorJS.

## Playing

PLAY opens the game inside Lobby240p. These settings (rows in SETTINGS, or
lines in `settings/lobby240p.conf`) control how:

| Setting | Values | Scope |
| --- | --- | --- |
| `player.mode` | `inline` (in the page, default) · `popup` (separate window, e.g. for a second monitor) | global |
| `player.shader` | `crt-zfast` (default, a light CRT shader; the 8-bit consoles and older get the fuller `crt-geom.glslp`, the PSP `none`, see [Settings](#settings)), `none`, or another of EmulatorJS's CRT shaders | global, system, game |
| `player.fullscreenOnLaunch` | `off` (default) · `on` | global, system |
| `player.volume` | 0–100 in steps of 10 (default 50) | global |
| `player.showPerformance` | `false` (default) · `true`: the game's and the screen's frame rate, the core, threads and shader in a corner of the game | global |
| `player.autosaveOnExit` | `false` (default) · `true` (leaving saves the autosave slot) | global, system |
| `saves.keepStates` | 1–50 manual save states kept per game (default 10) | global |

To pause or leave a game: hold **Escape** for 0.8 seconds, press
**Select+Start** together on a standard gamepad, or move the mouse
and click **✕** in the corner. The pause menu appears over the game, with
the game paused: **RESUME**, **SAVE & EXIT** (stores a save state first),
**EXIT**, and **FULLSCREEN**. Up/Down or the D-pad choose, Enter/A confirms,
Escape/B resumes; a line under the menu explains each item. With
`player.autosaveOnExit` EXIT updates the game's autosave slot instead of
losing progress, so the menu has no separate SAVE & EXIT then. Exiting stops the emulator and returns to the launcher.
A popup window has the same keys and a smaller menu (RESUME, SAVE & EXIT,
EXIT); its EXIT closes the window.
The **⛶** button in the corner switches fullscreen too.
**Fullscreen on launch** starts a game fullscreen; it works when PLAY is
pressed with a mouse or keyboard (browsers refuse fullscreen for a gamepad
press, so the game then fills the window instead).

The game always fills the window, as large as its shape allows, on black:
a 4:3 game has black bars at its sides, a game made for an upright arcade
monitor stands narrow in the middle, and the Nintendo DS shows its two
screens one above the other. (Until Phase 7.9 the game sat in a picture
of its console and a TV, a CRT TV or an arcade cabinet; those frames made
it small and cost speed, so they went. A `runtime/frames/` folder left
from an earlier install can be deleted.)

In Safari the game may wait on a **PRESS START** screen: the browser only
starts sound after a click or key press inside the game, so click it or press
Enter once. A gamepad cannot do this (browsers do not count a gamepad press
for sound, and the game waits for its sound): pressing A or Start there
shows a reminder, and Select+Start still opens the pause menu.

## Controls

### Mouse and keyboard

- Click a system arrow or press **PageUp/PageDown** to change systems (and
  collection cards); **,** and **.** do the same (a Mac keyboard has no
  PageUp/PageDown without Fn).
- Click a game or press **Up/Down** to change the selected game;
  **Left/Right** move one page of the list (in a grid of pictures: the
  previous/next game); **Shift+letter** jumps to the next game starting
  with that letter and shows it at the top of the list. Hold **Up/Down**
  in a list of more than 250 games: after 1.2 s the selection jumps letter
  by letter. **Home/End** select the
  first/last game.
- While you search, the list's title shows how many games match
  (`12 / 2744 GAMES`).
- **O** opens LIST in the GAME MENU: the sort and this card's filters.
- **T** opens STATISTICS (or closes it).
  Enter on an empty search result searches ALL GAMES.
- Press **Enter** from launcher navigation to activate PLAY.
- Press **/** to focus search. Arrow Left/Right keep normal caret behavior while
  the search field owns focus.
- Press **Escape** to clear search, return focus to the game list, or leave
  SETTINGS. While a search shows its grid of pictures, the arrow keys move
  within it.
- **Space** continues the selected game from its newest save; **hold
  Space** (or press **L**) to choose a save.
- **M** opens or closes SETTINGS, **H** its LIBRARY HEALTH section, **G** the selected
  game's GAME MENU (saves, settings
  for this game, play time and details), **F** toggles Favorite, **R** is Surprise. Letter shortcuts are ignored while typing in
  search and together with Ctrl/Cmd/Alt, and avoid the keys games commonly
  use (A S D Z X C).
- In **SETTINGS**, Up/Down select a row, Left/Right or Enter change it,
  PageUp/PageDown change the section and Tab the level.
- On the start screen, **Enter** or **Space** enters; in the fullscreen
  question Up/Down choose and Enter confirms.
- PLAY, CONTINUE and Favorite remain ordinary focusable buttons.

A help bar at the bottom lists the controls of the current screen, with
keyboard or gamepad names depending on what you used last. Click an item to
do the same with the mouse (for example SETTINGS or GAME MENU). When the
controls do not fit in one row, the bar turns its pages (1/2 at the right;
it holds while the pointer is on it). On the main screen the first page
follows the selected game: CONTINUE and SAVES for a game with saves,
FAVORITE or UNFAVORITE, LIBRARY HEALTH for a game that cannot start. Turn it
off with SETTINGS → Controls help bar (`ui.helpBar=false`).

### Standard gamepads

Lobby240p uses the browser Gamepad API and the lowest-index connected pad with
`standard` mapping:

- D-pad, left or right stick **Up/Down**: game selection (an arcade
  stick's DP/LS/RS switch works in every position)
- D-pad, left or right stick **Left/Right**: one page of the game list (in a
  grid of pictures: the previous/next game; in SETTINGS: change the selected
  value)
- In SETTINGS: **L1/R1** change the section, **Select** the level, **B** or
  **Start** close
- **A / Cross** (button 0): primary action / PLAY
- **L2** (button 6): CONTINUE; **hold L2** for a moment: choose a save
- **B / Circle** (button 1): back from SETTINGS and the other screens
- **X / Square** (button 2): Surprise
- **Y / Triangle** (button 3): toggle Favorite
- **L1 / R1** (buttons 4, 5): previous/next system, in a list and in a grid
- **R2** (button 7): search with an on-screen keyboard (A types, X deletes,
  Y adds a space, JUMP jumps to a letter instead, B or R2 closes it)
- **Select** (button 8): the selected game's GAME MENU; **Start** (button 9):
  SETTINGS (LIBRARY HEALTH is one of its sections)
- On the start screen: Up/Down choose (the two buttons and "Never Lecture
  Me Again!"), **A** confirms or ticks the box; **A** or **Start** enters.
  Browsers do not let a gamepad switch to fullscreen; press Enter, click,
  or use the browser's fullscreen (F11, or Ctrl+Cmd+F on macOS).
- In a game, the pad works whether the game was started with it or not; on
  systems without an analog stick (NES, SNES, Mega Drive …) and on the
  PlayStation both sticks steer like the D-pad, so an arcade stick works in its DP, LS and RS
  positions. Pressing **Select + Start** together opens the pause menu (if
  a quick press does not open it, hold both a moment; see Browser notes), which the D-pad or either
  stick walks.
- **Two to four players:** each pad plays as its own player. Pads that
  appear together (when the game starts; in Safari, at the first button
  press in the game) get players in order, those with the standard mapping
  first, so the pad that drives the launcher is player 1; a pad that joins
  later becomes the next free player and gets it back if it disconnects
  and returns. Players 2–4 use player 1's pad
  buttons; the keyboard is player 1's. The launcher and the pause menu
  follow player 1's pad alone (the next pad if it disconnects).
- **One pad and the keyboard:** both are player 1 at first. To play two,
  open the controls in the game's EmulatorJS menu: under Player 1 set
  Connected Gamepad to Not Connected, and under Player 2 choose the pad.
  The keyboard is then player 1 and the pad player 2 (in a game's title
  screen the keyboard's Select is **V** and its Start **Enter**). The
  choice lasts until the game closes.

A 0.55 analog dead zone and controlled key-repeat prevent stick drift and
frame-rate-speed navigation. Controller state resets around overlays, hidden
tabs and the player lifecycle to avoid phantom actions. The in-page player
starts from a gamepad without restrictions. In popup mode, browsers may not
treat a polled gamepad press as trusted popup activation; when that happens
Lobby240p asks for one keyboard/mouse press on PLAY instead of pretending the
launch succeeded.

In a game, EmulatorJS owns the button mapping: its controls menu changes it
for each player.

## EmulatorJS

Lobby240p runs games with [EmulatorJS](https://emulatorjs.org/) but does not
bundle it. It is tested against EmulatorJS **4.2.3**, the *reference version*
(see [`docs/testing.md`](docs/testing.md)), and always loads a specific version — never
the floating `stable` channel.

### Online, offline and auto

**SETTINGS → EMULATORJS SOURCE** decides where EmulatorJS comes from:

| Source | Behavior |
|---|---|
| **AUTO** (default) | Uses the installed runtime when it has the system's core, otherwise the versioned CDN (`https://cdn.emulatorjs.org/<version>/data/`); if the first source fails, the other one is tried. |
| **ONLINE** | Always the versioned CDN. |
| **OFFLINE** | Only the installed runtime; no network request at all. PLAY shows **CORE NOT INSTALLED** when the system's core is missing (click the badge to open SETTINGS). |

In offline mode the player page is served with a Content-Security-Policy that
only allows this machine, so nothing can leave it even if EmulatorJS tries.
EmulatorJS normally checks the CDN for updates when it runs on
`localhost`/`127.0.0.1`; Lobby240p answers that check locally in every mode.
EmulatorJS menus use Lobby240p's interface language (English).

### Installing a runtime

**SETTINGS → EMULATORJS** starts with **OFFLINE AND VERIFIED**: how many of
your systems start from this computer, from files Lobby240p verified (for
example 10 OF 14 SYSTEMS, with a bar). The others load EmulatorJS from the
internet, unverified, and need a connection. Enter on the row downloads and
verifies what is missing, the same as the install rows below.

The install rows download the selected EmulatorJS version into
`runtime/emulatorjs/<version>/`:

- **INSTALL MY SYSTEMS** — the shared files plus the core each of your systems
  and games uses (the cores you chose included, all their variants),
  typically a few to a few dozen MB;
- **INSTALL ALL CORES** — every core of that version (about 230–245 MB);
- **INSTALL <version> FOR MY GAMES** — when systems or games use another
  version, the same for that version;
- **INSTALL THIS SYSTEM** / **INSTALL THIS GAME** (when editing one system
  or game) — just the core it runs, with its version.

Each row shows how much is still to download. Every file is checked against
the size and SHA-256 recorded in Lobby240p's manifest for that version, and
files only move into place once all of them verified; a cancelled or failed
install leaves the previous state untouched. Installing again downloads only
what is missing or damaged. Lobby240p can download and verify versions
**4.2.0, 4.2.1, 4.2.2 and 4.2.3**.

Installing is also the **verified** way to play: an installed runtime is
checked file by file, while in AUTO or ONLINE mode EmulatorJS loads its
cores from the CDN, which Lobby240p cannot check.

### Newer EmulatorJS versions

**SETTINGS → EMULATORJS → CHECK FOR NEW VERSIONS** asks GitHub for stable
EmulatorJS releases newer than 4.2.3. This is the only time Lobby240p goes
online for it; it never checks on its own. The row shows **NOT CHECKED**,
**NONE NEWER** or how many it found, and the answer is kept in
`runtime/emulatorjs-releases.json`. Pre-releases (such as 4.3.0-pre) are
left out.

A version it finds joins the choices of **EMULATORJS VERSION**, marked
**UNTESTED**: Lobby240p has not been tried with it, so games may not start
or save properly. It plays from the versioned CDN at once; its offline
install is manual (**INSTALL <version> MANUAL**), because Lobby240p has no
manifest to verify it against. To go back, choose 4.2.3 again.

### EmulatorJS's own menu

The EmulatorJS menu in the game (shader, volume, controls, core options)
saves its choices **per game in the browser**. They win over what
Lobby240p sends: if you change a game's shader there, later changes of
`player.shader` in Lobby240p do not reach that game until you reset it in
the EmulatorJS menu. The same goes for the DS screen gap. Clearing the
browser's site data resets these choices; they do not move with the
Lobby240p folder. (Lobby240p keeps this storage on because it also holds
your key mapping.)

### Other EmulatorJS versions

**SETTINGS → EMULATORJS VERSION** can be set globally, per system or per
game (for example, keep one system on an older release if its core
regressed). Versions
other than 4.2.3 are not tested with Lobby240p. The DOS core
(`dosbox_pure`) only exists in 4.2.2 and newer; choosing an older version for
DOS shows a badge such as **NO CORE IN EMULATORJS 4.2.0**.

### Choosing a core

Some systems have more than one core in EmulatorJS (Nintendo DS: melonDS,
DeSmuME, DeSmuME 2015; NES: FCEUmm, Nestopia; PlayStation, Master System,
Mega Drive, arcade, N64 …). **SETTINGS → EMULATORJS CORE**, for a system
or a game, chooses one; DEFAULT is the version's own choice, and the
setting's panel lists what the version offers. A core the chosen version
does not have shows a badge such as **NO DESMUME IN EMULATORJS 4.2.1**. A
core chosen in EmulatorJS's own menu for a game still wins.

To use a version Lobby240p cannot download (for example `4.3.0-pre` or a
custom build), download that release from the
[EmulatorJS releases](https://github.com/EmulatorJS/EmulatorJS/releases),
extract the contents of its `data/` folder into
`runtime/emulatorjs/<version>/` (so that `loader.js` is directly inside), and
select the version in SETTINGS. Keep one release together; do not mix files
from different versions. EmulatorJS 3.x is not supported.

Installed versions carry a label in SETTINGS and LIBRARY HEALTH:

| Label | Meaning |
|---|---|
| `REFERENCE` | 4.2.3, the version Lobby240p is tested with; files verified |
| `VERIFIED` | another version whose files match Lobby240p's manifest |
| `INCOMPLETE` | a shared file or part of a core is missing or damaged — install again |
| `UNVERIFIED` | installed by hand, no manifest to check against |

To remove a version, delete its folder in `runtime/emulatorjs/` while
Lobby240p is not running. LIBRARY HEALTH shows the disk space each version
uses and which systems are ready for offline play.

### Saves

Save states are kept on disk in `saves/` (see `saves/README.md` for the
layout), so they survive clearing browser data and move with the folder:

- In game, the EmulatorJS menu's **Save State** writes a state with a
  screenshot ("STATE SAVED"). **Load State** opens a list of the game's
  states (newest first, with screenshot and time): Up/Down or the D-pad
  choose, Enter/A loads, Delete/X twice deletes, Escape/B closes.
- In the launcher, **▶ CONTINUE** starts the selected game from its newest
  state (manual or autosave) that its EmulatorJS version and core can load.
  **▼** next to it (key **L**, gamepad **R2**) shows all its states as
  cards, to start from any of them or delete one (press twice). The GAME
  MENU (key **G**) shows them too. Each state names the EmulatorJS version
  and core that made it; a state made by another one is marked ⚠ and may not
  load.
- Up to `saves.keepStates` manual states are kept per game (oldest removed);
  the autosave is one extra slot, overwritten on each exit.
- **Export Save File** copies the game's battery save (SRAM) into the game's
  `sav/` folder (last five kept); **Import Save File** loads the newest one.
  EmulatorJS still keeps its working battery saves and its own settings in
  browser storage.

States are compressed (a PSP state is about 40 MB before compression).
Loading states in game, screenshots and importing save files use EmulatorJS
functions that are not part of its documented options; Lobby240p checks for
them first and says so when an EmulatorJS version lacks them. Older Lobby240p
usage that stored everything under EmulatorJS's historical default ID `1` is
not automatically migrated to the current per-game IDs.

EmulatorJS is licensed under GPL-3.0, and some cores have their own terms,
some non-commercial (for example MAME 2003 and FBNeo). Lobby240p does not
redistribute them: they come from the EmulatorJS CDN or are downloaded by
you, and an installed runtime keeps its license files.

## Browser notes

- **Current Chromium/Chrome** is the primary tested path. Current Edge uses the
  same browser engine and is expected to be compatible, but should be
  smoke-tested with the intended EmulatorJS cores.
- **Safari** is tested on macOS (best-effort: popup rules, WebGL/video
  behavior and individual EmulatorJS cores may differ from Chrome).
- **Firefox has not been tested** with this version. It implements the main
  web APIs used here, so it may well work, but nothing is promised.
- **Safari and a gamepad alone:** Safari starts a game's sound only after a
  click or a key press inside the game, and the game waits for its sound,
  so each game needs one click or key on its PRESS START screen. The rest,
  playing included, works with a gamepad alone. Chrome and Edge never show
  that screen.
- **Select + Start in Chrome on macOS:** with an 8BitDo Arcade Stick, Chrome
  reported Select about half a second after it was pressed (Safari did
  not), so a quick Select + Start reached Lobby240p as two separate
  presses and the pause menu did not open; holding both for a moment
  works. The likely cause is macOS, which gives a controller's Select
  (Share) and Home buttons system shortcuts (Home opened the App Store's
  Arcade) and may hold Select back while it tells a short press from a
  long one. Turning those shortcuts off in System Settings → Game
  Controllers may help.
- **Joy-Cons:** each Joy-Con is a small sideways pad: − or + is Start and
  there is no Select, so a Joy-Con alone cannot open the pause menu.
  Safari shows Joy-Cons without the standard mapping: they play in games
  but do not drive the launcher. Chrome on macOS reads them only every 3
  seconds; use Safari.
- **8BitDo Arcade Stick in Switch mode:** Chrome does not show it (Safari
  does); use its PC (X) mode in Chrome.
- Browsers show a gamepad to a page only after one of its buttons is
  pressed while the page is in front. Safari may take a while to notice a
  Bluetooth gamepad (an arcade stick showed up only after switching to
  another app and back); once it does, it works as in Chrome.
- **PSP** games can run below full speed (40–60 frames a second in a
  busy scene, measured on a Mac in Chrome): the PPSSPP core is heavy in a
  browser, and neither threads, WebGL 2, the shader nor the popup changed
  that.
- Popup permission is required only for `player.mode=popup`.
- Fullscreen requests can be declined; the launcher continues normally.
- Lobby240p sends matching COOP/COEP headers on the launcher and player pages so
  cross-origin isolation and threaded cores can work. Opening HTML directly as
  `file://` is unsupported—use the Node server.

## Security and privacy

- The HTTP server listens only on `127.0.0.1`.
- Static access is limited to explicit `/system/*` and `/games/*` roots; project
  metadata, dotfiles and paths outside those roots are not served.
- Lexical and physical path checks reject traversal and symlinks in served or
  scanned library paths.
- Request sizes, path counts, methods and byte ranges are validated.
- Lobby240p contains no account system, analytics SDK, telemetry endpoint,
  advertising integration or cloud synchronization.
- Settings, selection, history and Favorites stay in the local `settings/`
  folder. Lobby240p writes only to `settings/`, `saves/` and `runtime/`,
  never to `games/`. `settings/` and `saves/` are never served over HTTP;
  `runtime/` is served read-only so the player can load installed runtimes.

Launching through the EmulatorJS CDN necessarily makes ordinary network
requests to that third party. Install a runtime in SETTINGS and select the
OFFLINE source for a fully local launch path. The full security model is in
[`docs/security.md`](docs/security.md).

## Demo library

So a first-time user is not greeted by a magnificent wall of nothing,
Lobby240p can install a **demo library**: fictional games on ten systems
(Arcade, Atari 5200, Game Boy, Game Boy Advance, Master System, Mega Drive,
Nintendo DS, NES, PlayStation and SNES), 20 per system, with pictures and
preview videos.

- When the library has no games, Lobby240p asks once you enter:
  **TRY THE DEMO**, **NOT NOW** or **NEVER ASK** (the *Demo prompt* setting
  in SETTINGS → LIBRARY DATA turns the question back on).
- **SETTINGS → LIBRARY DATA → DEMO LIBRARY** installs it, or removes it.
  Removing it deletes `runtime/demo/` and forgets the demo games' plays,
  Favorites, collection entries and settings; your own games are not
  touched. If you have changed settings, Lobby240p asks whether to keep
  them or reset them to the defaults too (the old file is kept as
  `settings/lobby240p.conf.bak`).
- Each install picks 20 entries per system from `system/demo/pool.txt` and a
  random picture and video for each. A system with games of your own hides
  its demo, and LIBRARY HEALTH suggests removing the demo once you have
  games. Favorites, history, collections and STATISTICS work in the demo.
- **PLAY** opens the player as for any game, but it shows the game's
  preview video with the CRT effect and a DEMO label
  (without a video, an INSERT CARTRIDGE test screen). The pause menu and
  EXIT work as usual; there is nothing to save.
- Nothing is downloaded and nothing is written to `games/`: the demo is
  written to `runtime/demo/` and served as `/games/demo/`.

What the demo contains:

- The names, descriptions, developers and publishers in `pool.txt` are
  fictional, written solely to demonstrate the interface. They are not a
  real catalog and must not be treated as factual game metadata.
- Every demo game is a copy of `system/demo/placeholder.zip`, a tiny,
  intentionally non-playable placeholder (it contains a RAR header despite
  its `.zip` name); it is not a ROM or a playable demo game.
- The PNG/MP4 preview samples in `system/demo/media/` were collected through
  [ScreenScraper](https://www.screenscraper.fr/) to demonstrate image, video
  and CRT-preview behavior. Lobby240p does not claim ownership of that scraped
  media. ScreenScraper currently publishes a CC BY-NC-SA 4.0 notice and general
  credits to multiple community and upstream media providers. Each sample's
  path, size, SHA-256, identified game/platform, ScreenScraper page and
  provenance qualification is recorded in
  [`docs/legal/demo-media-sources.md`](docs/legal/demo-media-sources.md). The v1 recommendation is
  **include with qualification** for the intended non-commercial release:
  individual per-file contributors remain generalized rather than exposed by
  ScreenScraper, so its site-wide notice is not presented as proof that it owns
  every underlying work.

## Troubleshooting

- **Port already in use:** close the process using 8080 or start with a temporary
  `PORT` value.
- **Library is empty:** check that systems are direct child directories of
  `games/roms/` and contain either existing gamelist ROM paths or recognized
  fallback-scan files.
- **Gamelist is busted:** use the visible **SCAN FOLDER** action, then repair the
  XML outside Lobby240p when convenient.
- **PLAY is disabled:** wait for the BIOS check, confirm the system has a mapped
  core, and inspect the BIOS badge/Library Health report.
- **Popup blocked** (`player.mode=popup`): allow popups for `127.0.0.1` and try
  PLAY again, or switch SETTINGS → Player window to IN PAGE.
- **Black screen in Safari:** click the game or press Enter once (see
  [Playing](#playing)).
- **Preview video is silent:** with preview sound on, the browser may start
  the video muted until you interact; "CLICK FOR SOUND" appears, and the next
  click or key press turns the sound on. If a video stays silent only in
  Safari, its audio is probably MP3 inside MP4; see
  [Preview video formats](#preview-video-formats).
- **EmulatorJS could not load:** check internet access, or install the runtime
  in SETTINGS and switch the source to AUTO or OFFLINE.
- **CORE NOT INSTALLED:** the source is OFFLINE and this system's core is not
  installed for the chosen version; use SETTINGS → INSTALL MY SYSTEMS (or
  INSTALL THIS SYSTEM), or switch the source to AUTO.
- **NO CORE IN EMULATORJS (version):** that EmulatorJS version has no
  core for this system; choose another version in SETTINGS.
- **Preview has no CRT effect:** check SETTINGS → CRT preview effect (also per
  system). Otherwise WebGL may be unavailable; plain video is the intended
  fallback.
- **"Settings lines were ignored":** open LIBRARY HEALTH → SETTINGS for the
  line numbers, then fix or delete those lines in `settings/lobby240p.conf`.
- **A BIOS as loose files:** put them in `games/bios/` (or a folder in it,
  e.g. `games/bios/psx/`) under any name; Lobby240p recognises them by name
  or checksum and builds the ZIP EmulatorJS needs when a game starts
  (LIBRARY HEALTH lists what it used).
- **"Library state file is damaged":** fix or remove
  `settings/library-state.json` (a backup from EXPORT LIBRARY DATA can be
  imported again); until then changes are kept in the browser.
- **"Collections file is damaged":** fix or remove
  `settings/collections.json` (EXPORT LIBRARY DATA includes the collections);
  until then collections cannot be changed.

## Documentation and development

The [technical documentation](docs/README.md) covers the architecture, the
server and its API, the security model, every subsystem, testing, the
maintainer tools, the decision log and the roadmap. There are no
package-manager or build commands; the tests run with Node's built-in test
runner:

```sh
node --test tests/*.test.js
```

## License and third-party material

Original Lobby240p code and public project documentation are available under
the root [MIT License](LICENSE). This is a mixed-license distribution:
third-party system logos/metadata (Canvas-ES / Art Book Next, CC BY-NC-SA),
ScreenScraper-obtained demo media, EmulatorJS, CRTFilterWebGL and Press Start 2P remain subject
to their own
upstream notices or distribution terms. The MIT license does not relicense
those materials, and their non-commercial/share-alike terms do not
automatically convert Lobby240p's original source code to that license. Review
[`docs/legal/third-party-notices.md`](docs/legal/third-party-notices.md),
[`docs/legal/asset-provenance.md`](docs/legal/asset-provenance.md) and
[`docs/legal/demo-media-sources.md`](docs/legal/demo-media-sources.md) before redistributing a build.

Lobby240p is an independent project and is not affiliated with EmulatorJS or
any console, game, platform or trademark owner represented by user library
metadata or theme assets.
