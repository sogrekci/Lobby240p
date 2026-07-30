# Lobby240p

Lobby240p is a portable, self-contained retro game browser and launcher.
It runs entirely in your browser (via a tiny local Node.js server), scans
your own ROM archive, shows box art / preview videos / metadata, and
launches games with in-browser emulation ([EmulatorJS](https://emulatorjs.org)) —
no database, no cloud account, no installation beyond Node.js.

## Folder structure

```
Lobby240p/                          <- rename this folder to anything you like
├── README.md
├── start.sh                        <- double-click to launch on macOS/Linux
├── start.bat                       <- double-click to launch on Windows
│
├── system/                         <- the app itself — you normally don't need to touch this
│   ├── server.js                   <- the local Node.js server
│   ├── index.html                  <- main page
│   ├── player.html                 <- EmulatorJS opens in its own window from here
│   ├── css/
│   ├── js/
│   ├── fonts/
│   ├── img/
│   ├── emulators/
│   │   └── data/                   <- (optional) offline copy of EmulatorJS, see below
│   └── themes/
│       └── default/
│           └── systems_data/       <- (optional) system logos/art/descriptions, see below
│               ├── logo/           <- <systemId>.svg   (console logo)
│               └── metadata/       <- <systemId>.xml   (name/manufacturer/description)
│
└── games/                          <- YOUR content goes here
    ├── bios/                       <- BIOS files, see the BIOS section below
    │   ├── psx.zip
    │   ├── 3do.zip
    │   ├── segacd.zip
    │   ├── lynxboot.img
    │   └── ...
    │
    └── roms/                       <- one folder per system
        ├── nes/
        │   ├── gamelist.xml        <- optional, see below
        │   ├── media/
        │   │   ├── images/
        │   │   │   └── Super Mario Bros.png
        │   │   └── videos/
        │   │       └── Super Mario Bros.mp4
        │   └── roms/
        │       └── Super Mario Bros.zip
        │
        ├── snes/
        │   └── ...
        ├── psx/
        │   └── ...
        └── <any other system>/
            └── ...
```

The name of each folder under `games/roms/` (`nes`, `snes`, `psx`, `nds`,
`megadrive`, ...) determines which system it is. Use the short,
lowercase names used by EmulationStation / Batocera / RetroPie / ES-DE —
the same names EmulatorJS itself uses for its systems
(see [emulatorjs.org/docs/systems](https://emulatorjs.org/docs/systems)).

## Requirements

- **Node.js** (any recent version, LTS recommended) — download from
  [nodejs.org](https://nodejs.org). Nothing else is installed: no npm
  packages, no database, no web server software like nginx or Apache.

## Running the app

**Windows:** double-click `start.bat`.
**macOS / Linux:** double-click `start.sh` (or run `./start.sh` in a terminal).

Both scripts just start the local server and open your browser. If you'd
rather run it manually:

```bash
cd Lobby240p/system   # use whatever you renamed the root folder to
node server.js
```

Then open **http://localhost:8080/** in your browser.

## Adding your games

Create one folder per system under `games/roms/`, for example:

```
games/roms/nes/
games/roms/snes/
games/roms/psx/
```

Inside each system folder, put your ROM files. They can sit directly in
the system folder, or inside any subfolder (a common convention is
`roms/` or `mylovelypixels/` :) ) — the app scans a few levels deep automatically.

### Option A — you have a `gamelist.xml` (EmulationStation / Batocera / RetroPie / ES-DE style)

Just place your existing `gamelist.xml` (and its `media/images/` and
`media/videos/` folders, produced by a scraper like Skyscraper or
EmulationStation's own scraper) inside the system folder, exactly as
they came from your scraper. Lobby240p reads these fields per game:

| `gamelist.xml` tag | Used for |
|---|---|
| `<path>` | the ROM file |
| `<name>` | game title |
| `<desc>` | description |
| `<image>` | cover art |
| `<video>` | preview video (plays once when selected, then falls back to the image) |
| `<thumbnail>` / `<marquee>` | fallback image if `<image>` is missing |
| `<rating>` | star rating |
| `<releasedate>` | release year |
| `<developer>` / `<publisher>` | credits |
| `<genre>` | genre |
| `<players>` | player count |

Games listed in `gamelist.xml` whose ROM file can't actually be found on
disk are silently skipped — so it's fine if your `gamelist.xml` covers a
bigger collection than what you've actually copied into this archive.

### Option B — you don't have a `gamelist.xml`

No problem — just drop your ROM files into the system folder (with or
without a subfolder). Lobby240p will:

- List every ROM file it finds, using the **file name (without
  extension)** as the game's title.
- Look for a matching cover image in `<system>/media/images/` and a
  matching preview video in `<system>/media/videos/` — matched by exact
  file name (without extension), any image/video format. For example, a
  ROM named `Chrono Trigger.zip` will automatically pick up
  `media/images/Chrono Trigger.png` and/or `media/videos/Chrono Trigger.mp4`
  if present. Neither is required — games without matching media just
  show a placeholder icon.

You can freely mix both approaches across different systems (some with
`gamelist.xml`, some without).

## BIOS files

Some systems need BIOS file(s) to run games correctly. Put yours in
`games/bios/`, directly (no subfolders), using the exact names below.
You only need to add BIOS files for the systems you actually use.

Some systems only ever need a **single, specific BIOS file**. Others
support several regional/hardware BIOS variants — for those, Lobby240p
expects **one ZIP file containing all the variants you own** (placed
flat inside the ZIP, no subfolders); EmulatorJS unpacks it automatically
and picks whichever file the current game actually needs.

**Systems that use a single BIOS file:**

| System folder | BIOS file name | Required? |
|---|---|---|
| `lynx` | `lynxboot.img` | Required |
| `coleco` | `colecovision.rom` | Required |
| `atari7800` | `7800 BIOS (U).rom` | Optional |
| `megadrive` / `genesis` | `bios_MD.bin` | Optional |
| `gamegear` | `bios.gg` | Optional |

**Systems that use a ZIP of multiple BIOS variants:**

| System folder(s) | BIOS ZIP name | Required? | Should contain |
|---|---|---|---|
| `psx` / `ps1` | `psx.zip` | Required | Whichever `scph....bin` region BIOS files you own |
| `3do` | `3do.zip` | Required | Whichever Panasonic/Goldstar/Sanyo 3DO BIOS files you own |
| `segacd` | `segacd.zip` | Required | `bios_CD_U.bin`, `bios_CD_E.bin`, `bios_CD_J.bin` |
| `mastersystem` | `mastersystem.zip` | Optional | `bios_U.sms`, `bios_E.sms` |
| `amiga` | `amiga.zip` | Required | Whichever Kickstart ROM(s) you own |
| `nds` | `nds.zip` | Required | `bios7.bin`, `bios9.bin`, `firmware.bin` |
| `c64` | `c64.zip` | Optional | e.g. JiffyDOS ROM, if you use one |
| `c128` | `c128.zip` | Optional | e.g. JiffyDOS ROM, if you use one |
| `gb`, `gbc`, `gba` (all three share the same file) | `gb.zip` | Optional | `gb_bios.bin`, `gbc_bios.bin`, `sgb_bios.bin`, `gba_bios.bin` |
| `nes` | `nes.zip` | Optional | Famicom BIOS variant(s) |
| `snes` | `snes.zip` | Optional | Super Famicom BIOS variant(s) |

Systems not listed above don't need a BIOS at all.

## Playing a game

Pick a system, pick a game, hit **PLAY**. The game opens in its own
small window running EmulatorJS. While that window is open, the main
app pauses its own background work (preview videos, effects) so your
CPU/GPU is available for the game.

## Optional: fully offline EmulatorJS (no internet required)

By default, EmulatorJS is loaded from its public CDN when you hit Play.
If it can't be reached within a few seconds (no internet, CDN down),
Lobby240p **automatically** falls back to a local copy — nothing to
configure. To make that fallback available:

1. Download the `data/` folder from
   [github.com/EmulatorJS/EmulatorJS](https://github.com/EmulatorJS/EmulatorJS).
2. Copy its contents into `system/emulators/data/`.

If neither the CDN nor a local copy is available, you'll see a clear
error instead of a silent freeze.

If neither the CDN nor a local copy is available, you'll see a clear
error instead of a silent freeze.

## Known limitations

- CD-based systems (PS1, Sega CD, Saturn) can take a little longer to
  load the first time, due to larger file sizes.
- `gamelist.xml` paths starting with `~` (home-directory shortcuts) are
  skipped — use relative paths (e.g. `./media/images/...`) instead,
  which is what scrapers normally produce anyway.
- Save states are stored in the browser's own local storage; clearing
  your browser data will also clear your saves.

## Disclaimer

Lobby240p is a browser front-end for organizing and launching your own
game files — it does not include, distribute, or download any ROMs,
BIOS files, or copyrighted game data of any kind. **Do not use this
software to distribute copyrighted content. Only use it with games and
BIOS files you legally own.**
