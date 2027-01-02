# Troubleshooting

[User guide](README.md) › Troubleshooting

[Library Health](library-health.md) (H) is the first place to look: it
names most problems with your library and says what to do.

## Starting

- **"Lobby240p needs Node.js 18 or newer":** install Node.js from
  [nodejs.org](https://nodejs.org/) and start again.
- **macOS refuses to open `start.command`, or Windows blocks `start.bat`:**
  allow it once ([the first time on macOS and
  Windows](getting-started.md#the-first-time-on-macos-and-windows)).
- **"port … is already in use":** another program (or another Lobby240p)
  uses port 8080. Close it, or start on another port (see [Getting
  started](getting-started.md#start-lobby240p)).
- **The browser did not open:** open `http://127.0.0.1:8080/` yourself.
- **"LOBBY240P IS OPEN IN ANOTHER TAB OR BROWSER":** Lobby240p was
  opened in another tab, window or browser, which is the one in use now.
  Close this page, or press **USE HERE** (Enter, A or a click) to use this
  one instead; it then shows what the other one saved.
- **Lobby240p does not work any more after an update:** SETTINGS → ABOUT →
  GO BACK TO starts the version before. If the page is not usable at all,
  stop Lobby240p, delete the folder `runtime/lobby240p/` and start it again
  ([Updating](getting-started.md#updating)).
- **"THE UPDATE … FAILED":** nothing was changed; try again later. "The
  signature is not valid" or "IS NOT SIGNED" means that what GitHub offers is
  not a finished release by Lobby240p's maintainer: do not install it by
  hand either.
- **"421 Misdirected Request":** Lobby240p answers only at
  `http://127.0.0.1:8080/` or `http://localhost:8080/`, and with LAN access at
  the address HOME NETWORK shows, not under another name for your computer.
- **A phone or another computer cannot open Lobby240p:** see [Play on other
  devices](devices.md#when-it-does-not-work).

## The library

- **The library is empty:** each system must be a folder directly inside
  `games/roms/` (`games/roms/snes/`, not `games/roms/Nintendo/snes/`), with
  a [known name](library.md#system-folder-names), and hold game files or a
  gamelist whose files exist. Reload the page after adding games.
- **"Library request failed (HTTP 403)":** `games/` or `games/roms/` is a
  link (a symbolic link, an alias or a Windows junction) to another
  folder; Lobby240p follows no links. Move the folders themselves into
  place.
- **A system shows a gamelist error:** its `gamelist.xml` is damaged. Use
  **SCAN FOLDER** to see its files for now, and repair or rescrape the
  gamelist.
- **A game lost its saves, Favorite or play history:** its file was probably
  renamed or moved. SETTINGS → GAMES NOT FOUND joins the two
  ([Renamed and moved games](library.md#renamed-and-moved-games)).
- **A game has no genre, or a genre card misses it:** arcade, PlayStation and
  most DS games need a gamelist that names it
  ([Genre cards](browsing.md#genre-cards)).
- **"Settings lines were ignored":** Library Health → SETTINGS names the
  lines; fix or delete them in `settings/lobby240p.conf`.
- **"Library state file is damaged" / "Collections file is damaged":** fix
  or remove `settings/library-state.json` or `settings/collections.json`. A
  backup made with EXPORT LIBRARY DATA can be imported again. Until then
  your changes are kept in the browser (collections cannot be changed).

## Playing

- **PLAY is disabled:** the system has no emulator core (Library Health
  says why), or the BIOS check has not finished yet.
- **The game does not start, or the screen stays black:** check the
  system's BIOS badge and Library Health; some systems need a
  [BIOS](bios.md). In Safari, click the game or press Enter once (PRESS
  START).
- **"EmulatorJS could not load":** check the internet connection, or
  [install EmulatorJS](emulatorjs.md#playing-offline) and choose AUTO or
  OFFLINE.
- **CORE NOT INSTALLED:** the source is OFFLINE and this system's core is
  not installed: use INSTALL MY SYSTEMS (or INSTALL THIS SYSTEM), or choose
  AUTO.
- **EMULATORJS NOT CHECKED:** the source is OFFLINE, but Lobby240p could not
  check the installed EmulatorJS when the page loaded, so it runs none of
  it. Reload the page; if it stays, LIBRARY HEALTH or the server window
  says why, or choose AUTO.
- **NO CORE IN EMULATORJS (version):** that EmulatorJS version has no core
  for this system; choose another version.
- **A save does not load (⚠):** it was made by another EmulatorJS version
  or core. Choose that version or core for the game in its GAME MENU →
  GAME SETTINGS.
- **The pause menu has no CHEATS:** install cheats or choose a folder (SETTINGS
  → CHEATS). If it has none still, there are no cheats for this game or its
  system, or it plays in a popup window ([Cheats](playing.md#cheats)).
- **A cheat does nothing, or the game stops:** switch it off, or choose
  another file with OTHER VERSION…; codes differ between versions of a game.
- **A setting has no effect on one game:** the game's choice in the
  EmulatorJS menu wins over SETTINGS (see
  [Playing](playing.md#the-emulatorjs-menu)); reset it there.
- **The pause menu does not open with Select + Start:** hold both for a
  moment (see [Browser notes](browsers.md#gamepads)).
- **Popup blocked:** allow popups for `127.0.0.1`, or choose SETTINGS →
  PLAYER → Player window → IN PAGE.

## Previews

- **The preview video is silent:** preview sound is off by default
  (SETTINGS → PREVIEWS). With it on, the browser may still start the video
  muted until you click or press a key ("CLICK FOR SOUND"). Silent only in
  Safari: see [Your library](library.md#preview-videos-that-are-silent-in-safari).
- **No CRT effect on the preview:** check SETTINGS → PREVIEWS → CRT preview
  effect. Without WebGL in the browser the video plays without it.

## The gamepad

- **Nothing happens:** press a button while Lobby240p's page is in front;
  browsers show a gamepad only after that. Then check [Browser
  notes](browsers.md#gamepads) for your controller.
