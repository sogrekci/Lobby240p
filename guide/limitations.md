# Known limitations

[User guide](README.md) › Known limitations

What Lobby240p does not do, or has not been tested to do.

## Where it runs

- **Your computer and your home network.** Other devices at home can play
  when you [let them](devices.md); from the internet Lobby240p cannot be
  reached.
- **Phones and tablets:** only an iPhone with iOS 27 (Safari) has been tried.
  iPads, Android devices, and PSP and DOS games on a device have not. Games have
  touch buttons, but the screens of Lobby240p are laid out for a larger
  display, and there is no keyboard on the screen for home computers.
- **Phones as controllers** press the buttons of a game; they do not move in
  Lobby240p's lists and menus, and work only for games played on the computer.
- **Each device's browser warns once** about the connection
  ([why](devices.md#the-browsers-warning)).
- **Tested on macOS and Windows.** Linux is expected to work (`start.sh`
  is the same as on macOS) but was not tried on a Linux desktop.
- **Edge and Firefox have not been tested.** Chrome (on macOS and
  Windows) and Safari (on macOS) are; Edge uses Chrome's engine and is
  expected to work as Chrome does. See [Browser notes](browsers.md).
- **English only.**
- **One launcher page at a time in a browser.** Opening Lobby240p in a second
  tab covers the first with LOBBY240P IS OPEN IN ANOTHER TAB OR BROWSER. A
  second browser can be open beside it: Favorites and play history of both are
  kept. Only when both change your collections does the notice appear in the
  one that saves later with an older copy, and that one change is not saved.
  USE HERE (Enter, A or a click) makes a page the one in use again.

## Your library

- **Links are not followed.** Games must be in real folders inside
  `games/`, and `games/` itself must be a real folder. A symbolic link, a macOS alias or a Windows junction (to a
  folder on another drive, for example) is ignored, for security: Lobby240p
  reads only its own folder and the folders you chose in LIBRARY FOLDERS.
- **No scraping or editing.** Lobby240p reads gamelists and media made by a
  scraper (Skraper, ES-DE, Batocera …); it does not download metadata,
  pictures or videos, and does not change your gamelists.
- **Renaming or moving a game's file** makes it a new game until you join the
  two in [GAMES NOT FOUND](library.md#renamed-and-moved-games).
- **Genres without a gamelist** are known for most console games only. Arcade,
  PlayStation and most DS games need a gamelist that names them.
- **A library in OneDrive on Windows** has not been tested. Lobby240p should
  leave files alone that OneDrive has not downloaded; if it downloads them
  while you browse, choose *Always keep on this device* for the folder or keep
  the games elsewhere, and please report it.
- **7z, RAR and encrypted ZIP BIOS files** cannot be read; use a plain ZIP
  or loose files.

## Playing

- **Safari needs one click or key per game** (PRESS START) before a game
  runs; a gamepad alone cannot start it there. Chrome and Edge do not.
- **Safari plays MP3 sound in MP4 preview videos silently**, three of the
  demo videos included ([a fix](library.md#preview-videos-that-are-silent-in-safari)).
- **Fullscreen needs a mouse click or a key press:** browsers refuse it for
  a gamepad. A game started with a gamepad fills the window instead.
- **The POPUP WINDOW player** may ask for one key or mouse press on PLAY
  when started with a gamepad (a browser rule for popups). Its pause menu
  has no SHADER and no CHEATS; choose the shader in SETTINGS.
- **PSP games** can run below full speed (40–60 frames a second in busy
  scenes); the PSP emulator is heavy in a browser.
- **A PSP game that shows a grey screen with two white lines** is asking
  something, often about its saves. The PSP emulator draws the text of these
  windows as blocks, but the button to press is shown at the bottom: ○ is
  the **Z** key, ✕ the **X** key.
- **Two pads of the same model** have not been tested together. Pads of
  different models play as separate players.
- **Only EmulatorJS 4.2.3 is tested.** Other versions can be chosen, and
  newer ones found with CHECK FOR NEW VERSIONS, but they may not start or
  save every game.
- **Not every system was tried:** games were played on every system of the
  maintainer's library for 1.0; Sega CD, Nintendo 64 and Atari Lynx were
  not among them.
- **Choices made in the EmulatorJS menu** (shader, controls, core options)
  are kept in the browser, per game, not in the Lobby240p folder. Clearing
  the browser's data deletes them.
- **No cheats** on Master System, PC Engine, Atari and the other systems whose
  emulator core takes none, or for which there are no files.
- **Battery saves get no CHEATS mark,** only save states do
  ([Saves](saves.md#saves-and-cheats)).
- **Arcade high scores** are kept for the games MAME's `hiscore.dat` knows,
  and only with the default arcade core.
- **A save state made by one EmulatorJS version or core** may not load in
  another (marked ⚠).
- **Saves from Lobby240p before 0.9** (kept by EmulatorJS under a shared
  ID) are not moved to the current per-game saves.
- **No online play (netplay).** Two to four players play on one computer or
  device; several devices each play a game of their own.
