# Privacy and your files

[User guide](README.md) › Privacy and your files

## What Lobby240p writes

Lobby240p never writes to `games/`: your games, BIOS files, gamelists and
media are only read. It writes only to three folders beside it:

| Folder | What is in it |
|---|---|
| `settings/` | settings (`lobby240p.conf`), library data (Favorites, play history, the last selection), your collections, checksums of the games you played, saved or marked; with [LAN access](devices.md) also the paired devices and the private key of your certificate |
| `saves/` | save states and the games' own saves (see [Saves](saves.md)) |
| `runtime/` | installed EmulatorJS versions, newer versions of Lobby240p, the [demo library](demo.md), installed cheats, checksums of game files (to recognise them) |

Every write is atomic: an interrupted write keeps the previous file. Back
up `settings/` and `saves/` if they matter to you; they move with the
Lobby240p folder. **Do not give `settings/` to others** once you have used LAN
access: with its key somebody in your network could pretend to be your
computer. Choices made in EmulatorJS's in-game menu are kept in the
browser; so are the games' own saves, with a copy in `saves/` for most
systems (see [Saves](saves.md#battery-saves)).

## What goes over the network

- Lobby240p answers only your own computer (`127.0.0.1`), unless you switch on
  [LAN access](devices.md). Then it also answers devices in your home network:
  paired ones over an encrypted connection, others only with the pairing page.
  It is never opened to the internet.
- A paired device keeps its own settings and its pairing in its browser.
- It has no account, no analytics, no telemetry, no advertising and no
  cloud sync.
- In the AUTO and ONLINE modes, EmulatorJS and its cores load from the
  EmulatorJS servers (`cdn.emulatorjs.org`), an ordinary download from a
  third party. Installing EmulatorJS downloads from there too.
- CHECK FOR NEW VERSIONS (of EmulatorJS) and CHECK FOR UPDATES (of
  Lobby240p) ask GitHub, only when you choose them. UPDATE TO downloads the
  new version from GitHub.
- INSTALL CHEATS, and UPDATE after it, download cheat files only when you
  choose them: for consoles from libretro (`buildbot.libretro.com`), for
  arcade games from GitHub (`github.com/finalburnneo/FBNeo-cheats`).
- Recognising games (their genres, renamed files) happens on your computer;
  no file name or checksum is sent anywhere.
- In the **OFFLINE** mode nothing goes to the network unless you choose one of
  the downloads or checks above: the player page is not even allowed to reach
  anything but your computer.

The full security model is in [docs/security.md](https://github.com/sogrekci/Lobby240p/blob/main/docs/security.md).
