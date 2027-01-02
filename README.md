# Lobby240p

**Your retro game collection, in a browser, on your own computer.**

Lobby240p turns a folder of your games into a launcher with a chunky pixel
and CRT personality: preview videos, box art, collections and statistics,
and the games themselves playing right inside it, as large as the window
allows. It works with the mouse, the keyboard or a gamepad alone.

![Lobby240p's main screen: a system as a grid of box art](guide/img/grid.webp)

https://github.com/user-attachments/assets/bd23a2c4-7b43-476f-9fff-846cefda0a67

**Why Lobby240p?** Because a folder of games should be enough. No Docker, no
database, no account: start one file, and the folder you already have
becomes a launcher. Your games are never changed, and your saves stay on
your own computer.

It needs only Node.js, sends no telemetry, and works without internet once
the emulator is installed for offline play.

> Lobby240p is for your own, legally obtained games. It does not include,
> download or point to any game or BIOS file.

## What it does

- **Works with any folder of games, scraped or not.** Drop game files
  into one folder per system and they are listed; a library scraped for
  EmulationStation, Batocera or ES-DE brings its box art and videos too.
  The games can stay where they are, on a USB stick or another drive.
  → [Your library](guide/library.md)
- **Shows it well.** Preview videos with a CRT effect, grids of box art,
  search, sorting and filters, one row per game across regions (1G1R), and an
  attract mode when you leave it alone.
  → [Browsing your games](guide/browsing.md)
- **Plays it.** Games run inside the launcher with
  [EmulatorJS](https://emulatorjs.org/), with CRT shaders, fullscreen, and
  two to four players on gamepads, or with
  [phones as controllers](guide/devices.md#phones-as-controllers). → [Playing](guide/playing.md)
- **Plays on your phone and tablet too.** Let other devices at home in with a QR
  code; they play in their browser, with touch buttons, and share your saves.
  Off until you switch it on. → [Play on other devices](guide/devices.md)
- **Has cheats, if you want them.** Use your own cheat files or install them,
  and switch them on in the pause menu. → [Cheats](guide/playing.md#cheats)
- **Keeps your progress on disk.** Save states with screenshots, CONTINUE
  from the newest one, an autosave on exit. → [Saves](guide/saves.md)
- **Remembers what you play.** Favorites, Last Played, Most Played, Never
  Played, Forgotten, a card for each genre, your own collections, and
  statistics of your play time. → [Collections](guide/browsing.md#collections)
- **Works offline.** Install the emulator once, verified file by file, and
  play without an internet connection. → [EmulatorJS and offline
  play](guide/emulatorjs.md)
- **Tells you what is wrong.** Library Health checks your BIOS files,
  missing games and media, and settings. → [Library
  Health](guide/library-health.md) A game whose file you renamed or moved gets
  its saves and history back. → [Renamed and moved
  games](guide/library.md#renamed-and-moved-games)

<table>
  <tr>
    <td><img src="guide/img/main-screen.webp" alt="A system as a list"></td>
    <td><img src="guide/img/system-picker.webp" alt="All systems on one screen"></td>
  </tr>
  <tr>
    <td><img src="guide/img/playing.webp" alt="A game playing"></td>
    <td><img src="guide/img/shader-strip.webp" alt="Choosing a shader on the paused game"></td>
  </tr>
  <tr>
    <td><img src="guide/img/game-menu.webp" alt="The GAME MENU with a game's saves"></td>
    <td><img src="guide/img/settings.webp" alt="SETTINGS"></td>
  </tr>
  <tr>
    <td><img src="guide/img/cheats.webp" alt="A game's cheats in the pause menu"></td>
    <td><img src="guide/img/attract.webp" alt="The attract mode showing a game"></td>
  </tr>
</table>

## Quick start

1. Install [Node.js](https://nodejs.org/) 18 or newer.
2. Download `Lobby240p-<version>.zip` from the [latest
   release](https://github.com/sogrekci/Lobby240p/releases/latest) and
   unpack it anywhere.
3. Put your games in `games/roms/`, one folder per system:
   `games/roms/snes/`, `games/roms/megadrive/`, `games/roms/psx/` … (the
   [folder names](guide/library.md#system-folder-names)). Some systems
   also need a [BIOS](guide/bios.md) in `games/bios/`. Games elsewhere
   (a USB stick, another drive) are chosen in SETTINGS → LIBRARY FOLDERS
   ([games in another folder](guide/library.md#games-in-another-folder)).
4. Start it: double-click **`start.command`** on macOS or **`start.bat`**
   on Windows; on Linux run `./start.sh`. Your browser opens Lobby240p.
   The first time, macOS and Windows may stop a file that comes from the
   internet: [how to allow it](guide/getting-started.md#the-first-time-on-macos-and-windows).

No games yet? Lobby240p offers a [demo library](guide/demo.md) of fictional
games to try the interface. More in [Getting started](guide/getting-started.md),
also how to [update](guide/getting-started.md#updating) to a new version
(one click, from 1.1 on).

## The basics

| | Keyboard | Gamepad |
|---|---|---|
| Choose a game | ↑ ↓ | D-pad |
| Change system | PageUp PageDown (or , .) | L1 R1 |
| All systems | B | B |
| Play | Enter | A |
| Continue from the last save | Space | L2 |
| Search | / | R2 |
| Game menu: saves, settings, info | G | Select |
| Settings | M | Start |
| Pause or leave a game | hold Escape | Select + Start |

The help bar at the bottom always shows the controls of the current screen,
and each of its items can be clicked. Everything else is in
[Controls](guide/controls.md).

## Requirements

- Node.js 18 or newer, on macOS, Windows or Linux.
- A current desktop browser: Chrome or Safari; Edge should work as
  Chrome does (see [Browser notes](guide/browsers.md)).
- An internet connection when a system is played the first time, unless
  you [install EmulatorJS](guide/emulatorjs.md#playing-offline) for offline
  play.

## User guide

The [user guide](guide/README.md) explains every feature:
[getting started](guide/getting-started.md) ·
[your library](guide/library.md) ·
[BIOS files](guide/bios.md) ·
[browsing](guide/browsing.md) ·
[controls](guide/controls.md) ·
[playing](guide/playing.md) ·
[saves](guide/saves.md) ·
[settings](guide/settings.md) ·
[Library Health](guide/library-health.md) ·
[EmulatorJS and offline play](guide/emulatorjs.md) ·
[the demo](guide/demo.md) ·
[browser notes](guide/browsers.md) ·
[troubleshooting](guide/troubleshooting.md) ·
[known limitations](guide/limitations.md) ·
[privacy and your files](guide/privacy.md).

## For developers

Lobby240p is plain HTML, CSS and JavaScript with one Node.js server: no
dependencies, no build step, no database. The [technical
documentation](https://github.com/sogrekci/Lobby240p/blob/main/docs/README.md) covers the architecture, the server and its
API, the security model, every subsystem, testing and the decision log. The
tests run with Node's own test runner:

```sh
node --test tests/*.test.js
```

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License and credits

Lobby240p's own code and documentation are under the [MIT License](LICENSE).
It includes or uses third-party material under its own terms, which the MIT
license does not change: system logos and metadata from Canvas-ES / Art Book
Next (CC BY-NC-SA), demo media obtained through ScreenScraper,
CRTFilterWebGL, the Press Start 2P font, MAME's `hiscore.dat` (GPL-2.0), and
game names, genres and players from libretro-database (CC BY-SA 4.0).
EmulatorJS (GPL-3.0) and its
cores are not included; some cores have non-commercial terms. See
[third-party notices](docs/legal/third-party-notices.md) before
redistributing Lobby240p.

The screenshots show games from a personal library. Their box art and
preview videos come from [ScreenScraper](https://www.screenscraper.fr/)
(CC BY-NC-SA 4.0); the games, their pictures and their names belong to
their rights holders.

Lobby240p is an independent project, not affiliated with EmulatorJS or with
any console, game or trademark owner.
