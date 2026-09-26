# Lobby240p

Lobby240p is a local-first retro game library and launcher with a deliberately
chunky pixel/CRT personality. It reads a personal game archive directly from
the filesystem, presents EmulationStation-style metadata and media, and opens
games in a separate [EmulatorJS](https://emulatorjs.org/) player window.

It is a small, single-user application: plain HTML, CSS and JavaScript; one
zero-dependency Node.js server; no database; no build step; no account; and no
Lobby240p telemetry. The folder can be renamed or moved without changing its
configuration.

> **Project status:** in development toward v1.0.0; `v0.9.0` marks a
> pre-release milestone (see `CHANGELOG.md`).
> Lobby240p is intended for a
> trusted local machine and a personal, legally obtained ROM/BIOS library. It
> is not a ROM store, scraper, cloud service or universal emulator frontend.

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
- Plays games inside the launcher page, in place of the game panel or as a
  full-window scene, framed by the system's console in front of a TV (optional
  picture download), a CRT TV or an arcade cabinet (see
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
- Provides cross-system discovery views for:
  - Recently Played (the 12 newest current games)
  - Favorites
  - Most Played
  - Never Played
  - Forgotten Games (played, but not for 90 days)
- Offers **Surprise**, which selects a random current, launchable game without
  launching it or recording a play.

Removed or renamed games are not offered as broken discovery actions. Their
small historical records may remain in the file for future reconciliation.

**SETTINGS → EXPORT LIBRARY DATA** saves this record as a JSON file, and
**IMPORT LIBRARY DATA** merges such a file back in: nothing is removed, play
counts and play times keep the larger value and Favorites are combined. Data kept in browser
storage by older Lobby240p versions is merged into the file automatically on
first start. If the file cannot be written, changes are kept in the browser
temporarily and merged back later; a damaged file is reported and never
overwritten.

### Settings

**SETTINGS** opens in the sidebar. Up/Down select a row, Left/Right or Enter
change it, Escape (or BACK) leaves. The first row chooses what you are
editing:

- **GLOBAL** — all systems;
- **SYSTEM** — only the current system; each value can also be **INHERIT**,
  which falls back to the global value;
- **GAME** — only the selected game, for the settings that support it.

Available settings: CRT preview effect, preview autoplay, preview sound,
EmulatorJS source and version (see [EmulatorJS](#emulatorjs)), the player
settings (see [Playing](#playing)), the fullscreen prompt on the start
screen, and interface language. Changes apply
immediately. The install rows for EmulatorJS runtimes and the library-data
export/import rows are in SETTINGS too.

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

**Library Health** is a read-only, on-demand diagnostics view. It reports:

- detected, playable, empty and unavailable systems;
- playable games and files ignored by fallback ROM scanning;
- gamelist entries whose ROM files are missing;
- missing artwork/video references and games without preview media;
- BIOS in two levels: **your library** (only systems with playable games,
  problems first) and **all systems** (one line; Enter/A or a click shows
  every BIOS file with its contents), plus hints for common mistakes;
- systems with no compatible EmulatorJS core mapping; and
- ignored lines in `settings/lobby240p.conf` and problems with the library
  data file.

Diagnostics never renames, moves, repairs or deletes library files; BIOS
files are only read and hashed.

### Where Lobby240p writes

Lobby240p never writes to `games/`. It writes only to three folders beside it:
`settings/` (settings and library data), `saves/` (save states and exported
save files) and `runtime/` (downloaded EmulatorJS runtimes). Each write is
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

### macOS or Linux

From the project folder:

```sh
chmod +x start.sh   # needed only if the executable bit was not preserved
./start.sh
```

### Windows

Double-click `start.bat`, or run it from Command Prompt.

Both scripts start the server first and then ask the operating system to open:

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
├── saves/                    # written by Lobby240p (save backups, later)
├── runtime/                  # written by Lobby240p: downloaded EmulatorJS runtimes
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
| `player.layout` | `scene` (the whole window becomes a dark room or arcade hall, default) · `panel` (replaces the game panel) | global, system |
| `player.frame` | `console` (console + TV, default) · `crt-tv` · `arcade` · `none` | global, system, game |
| `player.arcadeScreen` | `auto` (default) · `horizontal` · `vertical`: the arcade cabinet's monitor | global, system, game |
| `player.consoleTv` | `nes` (the NES television for every system, default) · `mastersystem` · `own` (each system's own) | global, system |
| `player.shader` | `crt-geom.glslp` (default; the handhelds get `crt-zfast`, the PSP `none`, see [Settings](#settings)), `none`, or another of EmulatorJS's CRT shaders | global, system, game |
| `player.fullscreenOnLaunch` | `false` (default) · `true` | global, system |
| `player.volume` | 0–100 in steps of 10 (default 50) | global |
| `player.confirmExit` | `true` (ask EXIT / CANCEL, default) · `false` (leave at once) | global |
| `player.autosaveOnExit` | `false` (default) · `true` (leaving saves the autosave slot) | global, system |
| `saves.keepStates` | 1–50 manual save states kept per game (default 10) | global |

To leave a game: move the mouse and click **✕** in the corner, hold
**Escape** for 1.5 seconds, or hold **Select+Start** on a standard gamepad
for 1.5 seconds. A dialog asks **SAVE & EXIT**, **EXIT** or **CANCEL**
(arrow keys or the D-pad choose, Enter/A confirms, Escape/B cancels); the
game is paused meanwhile. SAVE & EXIT stores a save state first; with
`player.autosaveOnExit` EXIT updates the game's autosave slot instead of
losing progress. Ticking **DON'T ASK AGAIN** before leaving turns the
question off (`player.confirmExit`, back on in SETTINGS). Exiting stops the
emulator and returns to the launcher. The **⛶** button switches the player,
frame included, to fullscreen; **GAME** shows the game alone in fullscreen.
Fullscreen on launch works when PLAY is pressed with a mouse or keyboard;
browsers refuse it for a gamepad press.

In Safari the game may wait on a **PRESS START** screen: the browser only
starts sound after a click or key press inside the game, so click it or press
Enter once.

### Console frames

`console` draws a photo of the system's console, pads and a TV around the
game, with the TV enlarged behind the console (the picture is drawn in layers
by `system/js/consoleFrames.js`; geometry in `system/data/frames.json`). The
By default every system shows the same television, the one from the NES
picture (`player.consoleTv`), so the screen is the same size everywhere and no
brand names are on show; the console and its pads always come from the
system's own picture. `own` gives each system the television it was
photographed with.

The pictures are not part of Lobby240p: **INSTALL CONSOLE FRAMES** in SETTINGS
downloads them (about 55 MB, checked against pinned SHA-256 checksums) into
`runtime/frames/`. They are Ckau's ckau-book theme art under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) —
non-commercial use only (see [`docs/legal/third-party-notices.md`](docs/legal/third-party-notices.md)). Systems with a
picture: NES, Famicom, Famicom Disk System, SNES, Super Famicom, Nintendo 64,
Mega Drive, Genesis, 32X, Master System, Mega-CD, Saturn, PlayStation, 3DO,
PC Engine, PC-FX, Atari 2600, 5200 and 7800, plus the handhelds Game Boy,
Game Boy Color, Game Boy Advance, Game Gear, Neo Geo Pocket, PSP, Lynx and
Nintendo DS.
A handheld is its own frame: the device is drawn at the size it was
photographed, with the game on its screen, so `player.consoleTv` does not
apply to it. On the DS both screens are used: Lobby240p asks the melonDS core
to draw them with a gap as tall as the hinge in the picture
(`melonds_screen_gap`, only as a default — a value saved in EmulatorJS's own
menu wins) and draws the hinge over that gap; click the lower screen to touch
it. Arcade systems (arcade, fbneo, mame) use the arcade cabinet; other systems
without a picture, and every console until the pictures are installed, use
the CRT TV. Library Health lists which systems have a console frame.

When the pictures are installed, pressing INSTALL CONSOLE FRAMES again checks
every picture's SHA-256 and downloads a damaged one again, Library Health
reports the check, and **REMOVE CONSOLE FRAMES** (a second Enter confirms)
deletes them.

Maintainers measure new frame pictures with `node tools/frame-measure.js`
(grid crops, glass and device detection, brightness profiles, a drawing of a
`frames.json` entry on its picture, a contact sheet of every frame as the
player draws it, file hashes; see the top of the file).

### Arcade cabinet

The arcade cabinet has a horizontal and a vertical monitor. With
`player.arcadeScreen=auto` (the default) the game starts on the horizontal
one and moves to the vertical one when the core's picture is taller than
wide (games made for an upright monitor); set a game to `horizontal` or
`vertical` in SETTINGS → THIS GAME if AUTO picks the wrong one. The cabinet
pictures (`system/img/frames/arcade-*.jpg`) and the CRT TV
(`system/img/frames/crt-tv.jpg`) were made for Lobby240p with an AI image
generator. Their edges fade into the background.

## Controls

### Mouse and keyboard

- Click a system arrow or press **Left/Right** to change systems.
- Click a game or press **Up/Down** to change the selected game.
- Press **Enter** from launcher navigation to activate PLAY (or choose the
  selected cross-system discovery entry).
- Press **/** to focus search. Arrow Left/Right keep normal caret behavior while
  the search field owns focus.
- Press **Escape** to clear search, return focus to the game list, or leave a
  discovery/health/settings view.
- **PageUp/PageDown** step through the library views: all games → RECENT →
  FAVORITES → MOST PLAYED → NEVER PLAYED → FORGOTTEN.
- **M** opens or closes SETTINGS, **H** LIBRARY HEALTH, **L** the selected
  game's SAVES, **F** toggles Favorite, **R** is Surprise. Letter shortcuts are ignored while typing in
  search and together with Ctrl/Cmd/Alt, and avoid the keys games commonly
  use (A S D Z X C).
- In **SETTINGS**, Up/Down select a row and Left/Right or Enter change it.
- On the start screen, **Enter** or **Space** enters; in the fullscreen
  question Up/Down choose and Enter confirms.
- All library actions and PLAY remain ordinary focusable buttons.

A thin help bar at the bottom lists the controls of the current screen, with
keyboard or gamepad names depending on what you used last. Turn it off with
SETTINGS → Controls help bar (`ui.helpBar=false`).

### Standard gamepads

Lobby240p uses the browser Gamepad API and the lowest-index connected pad with
`standard` mapping:

- D-pad or left stick **Up/Down**: game/discovery selection
- D-pad or left stick **Left/Right**: previous/next system (in SETTINGS:
  change the selected value)
- **A / Cross** (button 0): primary action / PLAY
- **B / Circle** (button 1): back from discovery/health/settings mode
- **X / Square** (button 2): Surprise
- **Y / Triangle** (button 3): toggle Favorite
- **L1 / R1** (buttons 4, 5): previous/next library view
- **R2** (button 7): the selected game's SAVES (in SAVES, **X** deletes)
- **Select** (button 8): LIBRARY HEALTH; **Start** (button 9): SETTINGS
- On the start screen: Up/Down choose, **A** confirms or enters. Browsers do
  not let a gamepad switch to fullscreen; press Enter, click, or use the
  browser's fullscreen (F11, or Ctrl+Cmd+F on macOS).

A 0.55 analog dead zone and controlled key-repeat prevent stick drift and
frame-rate-speed navigation. Controller state resets around overlays, hidden
tabs and the player lifecycle to avoid phantom actions. The in-page player
starts from a gamepad without restrictions. In popup mode, browsers may not
treat a polled gamepad press as trusted popup activation; when that happens
Lobby240p asks for one keyboard/mouse press on PLAY instead of pretending the
launch succeeded.

Controller support here is only for the Lobby240p launcher and the exit
combination. EmulatorJS owns controller mapping after a game opens.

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

In **SETTINGS**, the install rows download the selected EmulatorJS version
into `runtime/emulatorjs/<version>/`:

- **INSTALL MY SYSTEMS** — the shared files plus the core each of your systems
  uses (all its variants), typically a few to a few dozen MB;
- **INSTALL ALL CORES** — every core of that version (about 230–245 MB);
- **INSTALL THIS SYSTEM** (when editing one system) — just that system's core.

Each row shows how much is still to download. Every file is checked against
the size and SHA-256 recorded in Lobby240p's manifest for that version, and
files only move into place once all of them verified; a cancelled or failed
install leaves the previous state untouched. Installing again downloads only
what is missing or damaged. Lobby240p can download and verify versions
**4.2.0, 4.2.1, 4.2.2 and 4.2.3**.

### Other EmulatorJS versions

**SETTINGS → EMULATORJS VERSION** can be set globally or per system (for
example, keep one system on an older release if its core regressed). Versions
other than 4.2.3 are not tested with Lobby240p. The DOS core
(`dosbox_pure`) only exists in 4.2.2 and newer; choosing an older version for
DOS shows a badge such as **NO CORE IN EMULATORJS 4.2.0**.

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
  state (manual or autosave). **SAVES** (key **L**, gamepad **R2**) lists the
  states in the sidebar to start from any of them or delete them.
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

## Browser notes

- **Current Chromium/Chrome** is the primary tested path. Current Edge uses the
  same browser engine and is expected to be compatible, but should be
  smoke-tested with the intended EmulatorJS cores.
- **Firefox and Safari** implement the main web APIs used here, but popup rules,
  WebGL/video behavior, SharedArrayBuffer support and individual EmulatorJS
  cores may differ. Treat them as best-effort until the desired cores are smoke
  tested there.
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
OFFLINE source for a fully local launch path.

## Bundled assets, demo library and tests

### System logos and metadata

The optional system logos and metadata under
`system/themes/default/systems_data/` were sourced from the
[Canvas-ES theme](https://github.com/Siddy212/canvas-es), specifically its
`_inc/systems/logos/` and `_inc/systems/metadata/` collections. They are
third-party theme data, not Lobby240p code and not relicensed by Lobby240p's
MIT license.

Byte-level v1 verification found that all 327 distributed logos exactly match
[Art Book Next](https://github.com/anthonycaccese/art-book-next-es) at revision
`9a50ef366e750aabfab29e6915a2867607212971`; 219 also exactly match current
Canvas-ES, while 108 are absent or different there. Art Book Next credits most
logos to work by Dan Patrick, adapted by Anthony Caccese for EmulationStation
SVG support, and states CC BY-NC-SA 2.0. Lobby240p preserves those credits and
uses that more conservative treatment for the logo set.

Canvas-ES itself currently presents two different license signals: its root
`LICENSE` contains CC0 1.0, while its README and metadata documentation state
CC BY-NC-SA 2.0. Lobby240p records both without guessing which statement
overrides another. See [`docs/legal/asset-provenance.md`](docs/legal/asset-provenance.md)
for exact revisions, byte-match counts and exceptions, and
[`docs/legal/third-party-notices.md`](docs/legal/third-party-notices.md) before redistribution.

### Splash artwork

`system/img/splash.PNG` was custom-created specifically for Lobby240p through
an AI image-generation workflow. It is a Lobby240p project asset, not an asset
copied from Canvas-ES, ScreenScraper or another theme pack. Its inclusion does
not imply affiliation with or ownership of third-party names, characters or
marks that viewers may recognize. The image visibly references retro gaming,
including Mario-, Sonic- and Toad-like characters, Super Mario Bros. gameplay
and several game-title names; those references are documented, not claimed as
Lobby240p trademarks or separately cleared character assets.

### Demo library

The bundled demo library exists so the launcher does not greet a first-time
user with a magnificent wall of nothing:

- The sample `gamelist.xml` files under `games/roms/` contain fictional titles,
  descriptions, developers and publishers written solely to demonstrate the
  interface. They are not a real catalog and must not be treated as factual
  game metadata.
- Every demo entry points to `games/demo/demogame.zip`. That file is a tiny,
  intentionally non-playable placeholder (and contains a RAR header despite
  its `.zip` name); it is not a ROM or a playable demo game.
- The PNG/MP4 preview samples under `games/demo/` were collected through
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

Before importing a real collection, remove these eight bundled sample files:

```text
games/roms/arcade/gamelist.xml
games/roms/atari5200/gamelist.xml
games/roms/gba/gamelist.xml
games/roms/mastersystem/gamelist.xml
games/roms/megadrive/gamelist.xml
games/roms/nes/gamelist.xml
games/roms/psx/gamelist.xml
games/roms/snes/gamelist.xml
```

Then remove `games/demo/`, or replace those samples with your own scraper
output. Do this before copying a personal library so the placeholder path is
never confused with user content. Do **not** delete `games/roms/` itself.

### Tests and release packages

`tests/` contains the zero-dependency regression suite and tiny deterministic
fixtures. The fixtures are deliberately non-playable and independent of the
personal `games/` library.

The tests should remain tracked in the open-source repository: they document
the project's security and lifecycle contracts and let contributors verify
changes. A separately curated, end-user convenience ZIP may omit `tests/` to
reduce clutter; normal GitHub source archives will include them, which is
expected. `tests/` should therefore **not** be added to `.gitignore`.

### Packaging boundary

- **Source repository:** application source, startup scripts, tests/fixtures,
  `tools/` (maintainer tools), `TESTING.md`, `TODO.md`, demo content, README, `CHANGELOG.md`, root license,
  third-party notices, provenance manifests and license copies.
- **End-user convenience package:** `start.sh`, `start.bat`, `system/`,
  `games/`, `settings/`, `saves/` and `runtime/` (each with only its
  README), `README.md`, `CHANGELOG.md`, `LICENSE`,
  `THIRD_PARTY_NOTICES.md`, `SYSTEM_ASSET_PROVENANCE.md`,
  `DEMO_MEDIA_SOURCES.md` and `licenses/`. Tests may be omitted from this
  convenience package; ordinary GitHub source archives correctly retain them.
- **Internal only:** `PROJECT-DEVELOPMENT.md`, the audit/review reports, OS
  debris, personal ROM/BIOS/media/save files, anything Lobby240p wrote to
  `settings/`, `saves/` or `runtime/` (including downloaded EmulatorJS
  runtimes) and local development artifacts.

An offline EmulatorJS distribution is not part of the default package. If a
release later bundles one, it needs a separate versioned inventory and the
license/source obligations of EmulatorJS and its included cores.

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
- **"Library state file is damaged":** fix or remove
  `settings/library-state.json` (a backup from EXPORT LIBRARY DATA can be
  imported again); until then changes are kept in the browser.

## Development

There are no package-manager or build commands. Run the zero-dependency tests
with Node's built-in test runner:

```sh
node --test tests/*.test.js
```

The deterministic archives under `tests/fixtures/` do not use the personal
`games/` library. For implementation history and load-bearing invariants,
maintainers should also read the internal `PROJECT-DEVELOPMENT.md` file when it
is available; it is deliberately excluded from public release packages.

## License and third-party material

Original Lobby240p code and public project documentation are available under
the root [MIT License](LICENSE). This is a mixed-license distribution:
third-party system logos/metadata, ScreenScraper-obtained demo media,
EmulatorJS, CRTFilterWebGL and Press Start 2P remain subject to their own
upstream notices or distribution terms. The MIT license does not relicense
those materials, and their non-commercial/share-alike terms do not
automatically convert Lobby240p's original source code to that license. Review
[`docs/legal/third-party-notices.md`](docs/legal/third-party-notices.md),
[`docs/legal/asset-provenance.md`](docs/legal/asset-provenance.md) and
[`docs/legal/demo-media-sources.md`](docs/legal/demo-media-sources.md) before redistributing a build.

Lobby240p is an independent project and is not affiliated with EmulatorJS or
any console, game, platform or trademark owner represented by user library
metadata or theme assets.
