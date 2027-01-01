# Library Health

[User guide](README.md) › Library Health

![LIBRARY HEALTH](img/library-health.webp)

**LIBRARY HEALTH** (H, or the section in SETTINGS) is a report on your
library: what Lobby240p found, and what is missing or wrong. It only reads;
it never renames, moves, repairs or deletes a file. Problems come first.

It reports:

- **Lobby240p:** its version, your Node.js and operating system. Add this
  line when you report a problem.
- **Systems:** which have playable games, which are empty, which cannot be
  played (a folder name Lobby240p does not know, or no emulator core for
  it).
- **Games:** how many can be played; files left out because they are not
  games (documents, patches, disc tracks); gamelist entries whose file is
  missing.
- **Games not found:** how many games you played, saved or marked as a
  Favorite have no file any more, and how many of them may be another file
  now. See [Renamed and moved games](library.md#renamed-and-moved-games).
- **Media:** pictures and videos the gamelist names but that are missing,
  and games without any.
- **Genres:** how many games have a genre, and how many console games
  Lobby240p recognised by their file. A system is named when most of its
  games have no genre: a gamelist with genres helps there. Files that a cloud
  folder has not downloaded are not opened, only their names are used.
- **Cheats:** how many of your games have [cheats](playing.md#cheats), and how
  many more once you choose a version in the pause menu. Some of the files may
  hold no cheat that works here.
- **BIOS:** for the systems you have games for, problems first; then one
  line for all systems (Enter, A or a click shows every BIOS file and its
  contents), with hints for common mistakes. See [BIOS files](bios.md).
- **EmulatorJS:** the installed versions, the disk space they use, and
  which systems can play offline. See [EmulatorJS](emulatorjs.md).
- **The demo library**, when installed, with a suggestion to remove it once
  you have games of your own.
- **Settings:** lines of `settings/lobby240p.conf` that were ignored, with
  their line numbers, and problems with the library data files.
- **Library folders:** the folders chosen in SETTINGS → LIBRARY FOLDERS,
  each with its path and whether it is connected, and a folder in its
  `roms/` whose name is no system's (`gameboy` rather than `gb`), with the
  name to give it (see
  [Games in another folder](library.md#games-in-another-folder)).

A game that cannot start shows **LIBRARY HEALTH** in the help bar, which
opens the report.
