# Your library

[User guide](README.md) › Your library

Lobby240p reads your games straight from folders. It never changes, moves
or deletes anything in `games/`; what it writes goes to three folders of its
own (see [Privacy and your files](privacy.md)).

## The folders

```text
Lobby240p/                    # any name, anywhere
├── games/
│   ├── bios/                 # BIOS files (see BIOS files)
│   └── roms/
│       ├── snes/             # one folder per system
│       │   ├── gamelist.xml  # optional
│       │   ├── Game.sfc
│       │   └── media/
│       │       ├── images/
│       │       └── videos/
│       └── psx/
│           ├── gamelist.xml
│           └── discs/
│               ├── Game.cue
│               └── Game.bin
├── settings/                 # written by Lobby240p
├── saves/                    # written by Lobby240p
├── runtime/                  # written by Lobby240p
└── system/                   # the application; do not put games here
```

Every folder directly inside `games/roms/` is a system. Inside it, games
may sit in subfolders, up to four levels deep. A library made for
EmulationStation, Batocera, RetroPie or ES-DE can be copied in as it is.

## Games in another folder

![Choosing a USB stick in LIBRARY FOLDERS](img/library-folders.webp)

Games on a USB stick, on another drive or in another folder are played
where they are, without copying them into `games/`. Choose the folder in
**SETTINGS → LIBRARY FOLDERS**; the folder browser there works with the
mouse, the keyboard or a gamepad alone. It starts at your home folder, the
start disk and your drives, and shows folder names only. Open a folder first, then
choose it with the row at the top, which names it (**USE USB STICK/**);
the line above says which folder is open.

- **LIBRARY FOLDER:** a folder for everything. It may hold `roms/` and
  `bios/` side by side, as Batocera and RetroPie do, or the system folders
  themselves (`snes/`, `megadrive/`…). The right column says what Lobby240p
  finds in a folder before you choose it.
- **ADD A FOLDER FOR ONE SYSTEM:** a folder of one system, whatever its
  name (`Nintendo - SNES (Set) - [Scraped]`). After the folder, choose its
  system; the one its name suggests comes first.

A chosen folder replaces the same system in `games/roms/`; the two are not
mixed. BIOS files are looked for in `games/bios/` first, then in the
library folder's `bios/`. Favorites, play history, settings and saves stay
with the games when the folder moves. Lobby240p only reads these folders,
as it does `games/`.

A folder's row offers **CHOOSE ANOTHER FOLDER** and **REMOVE**; removing it
deletes nothing from the folder. A folder that is not there, such as a
stick that is not plugged in, keeps its card in the carousel, dimmed and
marked **NOT CONNECTED**; your library is not empty because of it. Plug
the stick in and choose **LOOK AGAIN** on the card (Enter, A or a click),
or at the top of SETTINGS → LIBRARY FOLDERS. Lobby240p also notices it by
itself when you go to another system or open LIBRARY FOLDERS. Favorites, play
history, settings and saves of its games are kept meanwhile. On a Mac the
first time, macOS asks whether Terminal may read files on a removable
volume: allow it. If you did not, the folder is marked **NOT READABLE**:
allow Terminal in System Settings → Privacy & Security → Files and Folders,
then LOOK AGAIN. In `settings/lobby240p.conf` the same settings are
`global.library.folder=/Volumes/USB STICK` and, for one system,
`snes.library.folder=/path/to/the/folder`.

## Renamed and moved games

Lobby240p knows a game by its file's name and folder. When you rename or move
the file, its saves, play history, Favorite, collections and settings stay with
the old name. **SETTINGS → GAMES NOT FOUND** joins them again; it is there only
when a game you played, saved or marked is missing.

1. Choose the game. **FOUND** means a file with the same content; **SAME
   NAME** and **SIMILAR NAME** mean that only the name fits, so check that it
   is this game. With several files, such as **3 FILES**, you choose one.
2. Choose the file and **JOIN**. What you have of the game moves to it. If you
   played the file already, plays and times are added up and all saves are kept.
   If both have an in-game save, the game starts with the old one; the other is
   in the GAME MENU under IN-GAME SAVES.

Joining cannot be undone; the game files themselves are never changed. Games
with **NO MATCH** stay in the list and nothing of them is deleted: when the file
is back in its place, the game has everything again. Games on a drive that is not
plugged in are not listed.

A file is found by its content only if Lobby240p has seen it under its old name
since version 1.2; before that, by its name. An arcade game needs the name of
its zip, so it is found only in another folder, not under another name.

## System folder names

The folder's name tells Lobby240p which system it is. Use one of these
names; the names on one row are the same system.

| System | Folder names |
|---|---|
| NES / Famicom | `nes`, `famicom`, `fds` (Famicom Disk System) |
| SNES / Super Famicom | `snes`, `sfc` |
| Game Boy, Game Boy Color | `gb`, `gbc` |
| Game Boy Advance | `gba` |
| Nintendo 64 | `n64` |
| Nintendo DS | `nds` |
| Virtual Boy | `virtualboy`, `vb` |
| Mega Drive / Genesis | `megadrive`, `genesis`, `segamd` |
| 32X | `sega32x`, `32x` |
| Master System | `mastersystem`, `segams` |
| Game Gear | `gamegear`, `segagg` |
| Sega CD / Mega-CD | `segacd` |
| Saturn | `segasaturn`, `saturn` |
| Atari 2600, 5200, 7800 | `atari2600`, `atari5200` (or `a5200`), `atari7800` |
| Atari Jaguar | `jaguar`, `atarijaguar` |
| Atari Lynx | `lynx`, `atarilynx` |
| ColecoVision | `coleco`, `colecovision` |
| PC Engine / TurboGrafx-16 | `pcengine`, `pce` |
| PC-FX | `pcfx` |
| Neo Geo Pocket | `neogeopocket`, `ngp` |
| WonderSwan | `wonderswan`, `wonderswancolor`, `ws` |
| Commodore computers | `c64`, `c128`, `pet`, `plus4`, `vic20` |
| Amiga | `amiga` |
| PlayStation | `psx`, `ps1` |
| 3DO, PSP, 3DS | `3do`, `psp`, `3ds` |
| Arcade (FinalBurn Neo) | `arcade`, `fbneo` |
| Arcade (MAME 2003) | `mame`, `mame2003` |
| DOS | `dos` |

A folder with another name is still shown, but its games cannot be played
(PLAY is disabled, and [Library Health](library-health.md) says why). Keep
your folder names; do not rename them after emulator cores.

## Gamelists

A `gamelist.xml` in a system's folder gives each game its name,
description, pictures, video, year, rating, developer, publisher, genre and
number of players. Without one, Lobby240p still knows the genre and number of
players of many console games, by their file; arcade and PlayStation games
need the gamelist's. Scrapers such as [Skraper](https://www.skraper.net/)
write it for you, together with the media. Lobby240p reads these fields:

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

Paths are relative to the system's folder. A game is shown only when its
file exists. Lobby240p never rewrites your gamelist.

If a gamelist is damaged (not valid XML), the system shows an error with a
**SCAN FOLDER** button, which lists the folder's files for this session
instead. Repair the gamelist when convenient (rescraping it usually does).

## Without a gamelist

Without a gamelist, Lobby240p lists the game files it recognises for the
system, named after the file. It leaves out what is not a game: documents,
patches, checksums, and the parts of a disc that are not its entry point.
For disc systems, a `.cue`, `.ccd`, `.chd` or `.m3u` file is the game and
its `.bin`, `.img` or `.sub` tracks are not; a multi-disc game listed in an
`.m3u` playlist appears once. [Library Health](library-health.md) counts
the files it left out.

Everything else works as with a gamelist: searching, sorting, Favorites,
collections, saves, statistics and [one row per game](browsing.md#one-row-per-game-1g1r)
from No-Intro style names such as `Hero (USA).sfc`. Pictures and videos
are still shown if they are named after the game file:
`media/images/Hero (USA).png` and `media/videos/Hero (USA).mp4` in the
system folder.

## Pictures and videos

For the selected game Lobby240p shows its preview video when it has one,
otherwise its picture (`image`, then `thumbnail`, then `marquee`). The
video plays with a CRT effect, silently unless you turn preview sound on
(SETTINGS → PREVIEWS). A system whose games mostly have pictures is shown
as a [grid of pictures](browsing.md#lists-and-grids).

### Preview videos that are silent in Safari

Preview videos are played by the browser, so the browser must support
their format. MP4 with H.264 video and AAC sound plays everywhere. Some
scraped videos store their sound as MP3 inside MP4: Chrome and Edge play
that sound, Safari plays these videos silently. To fix such a video,
convert only its sound with [FFmpeg](https://ffmpeg.org/) (the picture is
copied, so this is quick and loses nothing):

```bash
ffmpeg -i Game.mp4 -c:v copy -c:a aac -b:a 128k Game-aac.mp4
```

Check the new file, then replace the original yourself.

## Large libraries

Lobby240p is built for large archives: lists of thousands of games scroll
smoothly, and the [ALL GAMES card](browsing.md#collections) holds every game
of every system. In a long list, holding Up or Down jumps letter by letter
(see [Browsing](browsing.md#moving-through-a-long-list)).
