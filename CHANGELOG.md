# Changelog

## [Unreleased]

### Added

- An icon: a CRT television showing a sunset, in the browser tab and when
  Lobby240p is installed as an app. A web app manifest lets Chrome and
  Edge install it, and Safari add it to the Dock, in a window of its own
  (Lobby240p must be running). `tools/icons.js` draws every size.

- A performance readout (SETTINGS → PLAYER): the game's and the screen's
  frame rate, the core, threads, the core's build and the shader in a
  corner of the game.
- `emulatorjs.threads` (AUTO · ON · OFF, per system and game): the
  threaded build of a core, which can use more than one processor core.
- A demo library: fictional games on ten systems with pictures and preview
  videos, offered when the library is empty (TRY THE DEMO / NOT NOW /
  NEVER ASK) and installed or removed in SETTINGS → LIBRARY DATA. PLAY
  opens the player and shows the game's preview video with
  the CRT effect and a DEMO label instead of a game. Each
  install picks other games; a system with games of your own hides its
  demo, and removing it forgets the demo games' plays and Favorites and
  asks whether your own settings go back to the defaults too.
- The EmulatorJS core per system or game (`emulatorjs.core`, e.g. DeSmuME
  instead of melonDS for the DS), and the offline install covers the cores
  and versions chosen for systems and games (INSTALL THIS GAME, a row for
  each other version in use).
- BIOS files may be loose in `games/bios/`, in a folder in it or under
  other names: Lobby240p recognises them by name or MD5 and builds the ZIP
  EmulatorJS needs in memory when a game starts (nothing is written).
- Collection cards in the system carousel, after the systems: All Games,
  Favorites, Last Played (50 games), Most Played, and Never Played and
  Forgotten (off by default). They are browsed like a console; each row
  names the game's system, and PLAY, BIOS, settings and saves follow that
  system. SETTINGS → COLLECTIONS switches cards on and off, moves them
  before the systems and shows or hides empty ones.
- Sorting (one global `list.sort`: the list's own order, name, year,
  rating, last played, play count, play time) and filters per card for the
  session (genre, players, developer, publisher, years, Favorites) in the
  GAME MENU's new LIST section (O); A–Z jump with Shift+letter or the
  on-screen keyboard's JUMP; SEARCH ALL GAMES when a search finds nothing
  on a system.
- A grid view of game pictures (`list.view`: AUTO by the share of games
  with artwork, LIST, GRID; per system too); in a grid L1/R1 · PgUp/PgDn
  change the system.
- A search that leaves as many games as fit shows them as a grid of
  pictures in the sidebar (`ui.searchGrid`); Esc outside the search box
  and the gamepad's B clear a search.
- STATISTICS (T, a SETTINGS section): totals, this and last month, play
  time per system, the most played games. The library state (version 4)
  keeps plays and play time per month for it (the last 24 months).
- Interface sounds made with Web Audio (no sound files): moving, cards,
  screens, Favorites, a coin on PLAY, a bonk when PLAY is unavailable;
  `ui.sounds` and `ui.soundVolume`.
- 1G1R grouping (`library.group`, off by default): region and revision
  versions of a game become one row with its version count; the shown
  version is the last played, else `library.region`'s; the GAME MENU's
  VERSIONS picks another for the session.
- Custom collections (`settings/collections.json`): the GAME MENU's
  COLLECTIONS section puts a game in a collection or takes it out, creates,
  renames and deletes collections (names typed on either keyboard); each
  is a carousel card; EXPORT / IMPORT LIBRARY DATA include them.
- SETTINGS is a screen over the right side: level tabs, sections, and a
  detail panel that explains each setting, says where its value comes from
  and shows a picture of the shaders. LIBRARY HEALTH is one of its
  sections.
- A GAME MENU for the selected game (G, Select): its saves as cards, its
  own settings, and its play time and details. Seven more settings can be
  set per game.
- A save picker (▼ next to CONTINUE, L, or holding Space / L2) and
  tap-to-continue with Space / L2.
- Save states record the EmulatorJS version and core that made them;
  CONTINUE skips states that may not load, and the save lists mark them.
- A pause menu on the TV screen: RESUME, SAVE & EXIT, EXIT and the two
  fullscreen modes.
- A clickable help bar and an on-screen keyboard for search (R2), so the
  mouse alone, the keyboard alone and a gamepad alone reach everything.
- Holding Up/Down in a list of more than 250 games jumps letter by letter
  after 1.2 s (by year when sorted by year), with the letter large over a
  dimmed list; Home/End select the first and last game.
- OFFLINE AND VERIFIED, the first row of SETTINGS → EMULATORJS: how many
  systems play offline from verified files (with a bar); Enter installs
  the rest.
- CHECK FOR NEW VERSIONS (SETTINGS → EMULATORJS): asks GitHub, only when
  chosen, for stable EmulatorJS releases newer than 4.2.3; one it finds
  can be chosen as VERSION, marked untested, and plays from the CDN.
- `node tools/check-emulatorjs.js <version>` (maintainers): does a version
  still have every EmulatorJS name Lobby240p relies on.

### Changed

- The README is now a short introduction for users, with screenshots, a
  quick start and the basic controls. A new user guide in `guide/` explains
  every feature, one page per topic, with troubleshooting and the known
  limitations ([guide/limitations.md](guide/limitations.md)); the technical
  documentation stays in `docs/`.

- The game fills the window, as large as its shape allows, on black, and
  the pause menu sits over it: RESUME, SAVE & EXIT, EXIT and FULLSCREEN,
  one column. Fullscreen on launch is OFF or ON (an old `tv`, `game` or
  `true` reads as ON).
- Holding Escape opens the pause menu after 0.8 s (was 1.5 s).
- The default game shader is the light CRT ZFAST, so every system starts
  at full speed; the 8-bit consoles and older get the fuller CRT GEOM, the
  PSP none. A system's settings line now reaches every folder name of that
  system (nes a famicom folder). An existing settings file gets the new
  lines with RESET ALL SETTINGS.
- The Most Played and Forgotten cards have logos, in the design of the
  other collection cards.
- The popup player has a pause menu of its own (held Escape or
  Select+Start: RESUME, SAVE & EXIT, EXIT), so a gamepad alone can leave
  it.
- A game's preview video (and its sound) starts once the selection has
  stayed 0.4 s, so moving fast through a list plays nothing.
- CONTINUE also appears when the only saves were made with another
  EmulatorJS version or core: a badge names it and a message warns that it
  may not load.
- SETTINGS and LIBRARY HEALTH colour their notes and lines by status:
  fine, worth a look, broken, a hint; EmulatorJS installs show a progress
  bar.
- The shader previews in SETTINGS show a bright, colourful test scene
  instead of a dark crop of the start picture.
- The demo is no longer part of `games/`: the eight sample gamelists left
  `games/roms/` (a sample gamelist hid your own games of that system), the
  demo media moved to `system/demo/`, and `games/` is wholly yours.
- The gamepad opens the pause menu with Select+Start pressed together (no
  hold).
- With autosave on exit, the pause menu has no separate SAVE & EXIT.
- L1/R1 and PageUp/PageDown change the system everywhere, in a list and in
  a grid; Left/Right page a list. `,` and `.` change the system too (for a
  Mac keyboard without PageUp/PageDown).
- Long lists draw only the rows in view: a card of 40,000 games draws,
  searches, sorts and scrolls as quickly as a small one, and the start
  with such a library takes about 1.5 s (the ROM existence check is about
  three times faster too).
- The game panel shows PLAY and CONTINUE ▼ side by side and a ☆ after the
  title; the sidebar's SETTINGS, LIBRARY HEALTH and SAVES buttons and the
  SAVES list are gone. Gamepad: Select opens the GAME MENU, R2 searches.
- PageUp/PageDown and L1/R1 move one page of the game list (they stepped
  through the library views).
- The help bar is larger (16 px) and shows its actions in pages that turn
  by themselves; the main screen's first page follows the selected game
  (CONTINUE and SAVES for a game with saves, FAVORITE or UNFAVORITE …).
- Grid tiles name their games in the sharp pixel font, PLAY is in the
  pixel font, and the accent gradient is darker.
- Documentation: the technical documentation moved to `docs/`, with a map
  in `docs/README.md`; the root keeps the user README, `LICENSE` and this
  file.

### Removed

- The frames around the game: the console + TV pictures (and their
  download, SETTINGS → FRAMES and the Library Health section), the CRT TV,
  the arcade cabinet and its monitor, and the GAME PANEL layout. They made
  the game small and cost speed. Their settings (`player.frame`,
  `player.layout`, `player.arcadeScreen`, `player.consoleTv`) are ignored;
  an old `runtime/frames/` folder can be deleted.

### Fixed

- The launcher no longer logs two "404 Not Found" errors at every start:
  it asked the theme for the Most Played and Forgotten cards' names,
  which it does not have. The cards name themselves.
- The pause menu can be reached in fullscreen: the browser keeps Escape
  to leave fullscreen (in Safari a held Escape never reached the menu), so
  leaving fullscreen while a game plays now opens the pause menu. The
  popup window says how to reach its menu when a game starts and when the
  mouse moves, has a ✕ for the mouse and FULLSCREEN in its menu, and its
  fullscreen now covers the menu too; a browser that refuses fullscreen
  when the game starts gets it at the first click or key. EmulatorJS's own
  fullscreen button, which hid the pause menu, is gone. The in-game hint
  and help bar say PAUSE MENU instead of EXIT.
- Moving between systems no longer flashes the system's name before its
  logo.
- PlayStation games of several discs (Metal Gear Solid, Parasite Eve II)
  start: they stayed on a black screen, because EmulatorJS put the first
  disc in again while the console started.
- A second, third or fourth gamepad now plays: EmulatorJS gave it a player
  but no buttons. Players 2-4 get player 1's pad buttons (the keyboard
  stays player 1's), and EmulatorJS's controls menu shows them. Pads that
  appear together get players with the standard mapping first, so player
  1 is the pad that drives the launcher.
- On the PlayStation both sticks steer like the D-pad: its core starts with
  the digital pad, where the sticks did nothing.
- A white frame no longer appears around the game list when it has the
  focus (with a gamepad, or back from a game); the selected row shows it.
- A long grid (e.g. SNES with artwork) could go blank while moving down it,
  above all on Windows; it now keeps its rows after a resize.
- Games in a playlist (`.m3u`, e.g. PlayStation discs) did not start:
  EmulatorJS received the playlist without its discs. The player now loads
  the discs with it, and a game of several discs starts and changes discs
  in EmulatorJS's own menu.
- macOS: `start.command` starts Lobby240p with a double-click (a
  double-clicked `start.sh` only opened in an editor); the start scripts
  explain a missing Node.js.
- A gamepad did nothing in a game that was started with it (EmulatorJS 4.2.3
  never gave a pad it already saw a player); it now gets player 1.
- A gamepad that the browser numbers 1 rather than 0 (Chrome did so with an
  arcade stick) lost all its input in a game; EmulatorJS now gets the pad
  it means.
- The pause menu follows the left and right stick as well as the D-pad, and
  so does the launcher's right stick (an arcade stick on LS or RS).
- The start screen: the gamepad's Start enters, and "Never Lecture Me
  Again!" can be reached with the keyboard or a gamepad.
- Safari's PRESS START explains that a click or key is needed when the
  gamepad's A or Start is pressed (a gamepad cannot start the sound, and the
  game waits for it); Select+Start still opens the pause menu.
- On systems without an analog stick both sticks steer like the D-pad in a
  game, so an arcade stick works in its DP, LS and RS positions.
- A quick Select+Start in a game could be missed in Chrome; the pause menu
  now reads the pad through the game's page.
- 1G1R: the plain version of a region comes before one with extra tags
  (`(Arcade)`, `(Beta)` …), a scraped name without tags joins its group
  through the file name, and a region change keeps the group's row
  selected.
- The A–Z jump shows the found game at the top of the list, and a search
  shows its count in the title.

### Removed

- `ui.language`: Lobby240p is English only; a leftover line is ignored.
- The sidebar's RECENT, FAVORITES, MOST PLAYED, NEVER PLAYED, FORGOTTEN
  and SURPRISE buttons: the collection cards replace the views, and
  SURPRISE stays on R, X and the help bar.
- `player.confirmExit` and DON'T ASK AGAIN (the pause menu replaced the exit
  question); a leftover line in the settings file is ignored.

Next: Phase 7 (library and personality) and the release gate, then
**1.0.0**, which will cover everything except LAN access and netplay (see
`docs/roadmap.md`).

## [0.9.0] - 2026-09-23

A pre-release milestone tag, not a published release: roadmap Phases 3–6 and
the console frames. File and API formats may still change before 1.0.0.

### Added

- Local-first system and game browsing with EmulationStation-style gamelists
  and conservative filesystem fallback discovery.
- Artwork/video previews, CRT treatment, BIOS status, and EmulatorJS
  launching with stable per-game identity.
- Remembered selection, Recently Played, Favorites, play counts, Most Played,
  Never Played, Forgotten Games, and Surprise discovery.
- Read-only Library Health diagnostics for ROM, media, BIOS, system and core
  mapping issues.
- Mouse, keyboard and standard Gamepad API launcher navigation.
- A zero-dependency Node test suite with deterministic, non-playable fixtures.
- Writable data areas `settings/`, `saves/` and `runtime/`; Lobby240p never
  writes anywhere else, and never to `games/`.
- A Batocera-style settings file, `settings/lobby240p.conf`, with global,
  per-system and per-game scopes, and a keyboard/gamepad SETTINGS menu. Preview
  CRT effect, autoplay and sound, and the fullscreen prompt are configurable.
- Favorites, play history and the last selection are stored in
  `settings/library-state.json` instead of browser storage, with export and
  merge-import in SETTINGS. Data from older browser storage is imported once.
- Library Health reports ignored settings lines and library-data problems.
- EmulatorJS runtimes: pinned reference version 4.2.3 loaded from the
  versioned CDN; AUTO / ONLINE / OFFLINE source setting; per-system version
  choice; one-click, SHA-256-verified installs of 4.2.0–4.2.3 into
  `runtime/emulatorjs/<version>/` (my systems, all cores, or one system);
  manual installs of other 4.x versions; runtime labels, disk usage and
  offline readiness in Library Health.
- In-page player: games run inside the launcher, in place of the game panel
  or as a full-window scene, framed by a CRT TV or an arcade cabinet;
  fullscreen button and fullscreen on launch; exit by ✕, holding Escape or
  holding Select+Start, with an EXIT / CANCEL dialog; CRT shader and volume
  settings; a PRESS START screen where Safari keeps sound suspended. The popup
  window remains available as `player.mode=popup`.
- Per-game settings (THIS GAME in SETTINGS) and total play time per game.
- Full BIOS verification: `system/data/bios.json` (from the EmulatorJS system
  pages, with MD5 checksums), ZIP member and checksum checks without
  dependencies, a two-level BIOS report in Library Health (your library /
  all systems), hints for common mistakes, and a detailed BIOS badge.
- Mouse-free control: gamepad and keyboard on the start screen, shortcuts
  for library views, SETTINGS, LIBRARY HEALTH, Favorite and Surprise
  (L1/R1, Start, Select; PageUp/PageDown, M, H, F, R), and a controls help
  bar at the bottom of the screen.
- DON'T ASK AGAIN for the game exit question (`player.confirmExit`).
- Default game shader `crt-geom`, with lines in the settings file giving the
  handhelds `crt-zfast` (none for PSP), and RESET ALL SETTINGS / THIS SYSTEM / THIS GAME rows in SETTINGS
  (the old file is kept as `settings/lobby240p.conf.bak`).
- Console frames (`player.frame=console`, the new default): the system's
  console and pads in front of an enlarged TV, drawn in layers from Ckau's
  ckau-book pictures (CC BY-NC-SA 4.0), which SETTINGS downloads on request
  into `runtime/frames/` (19 consoles and 8 handhelds, the handhelds drawn as
  the device itself; the DS shows both screens, aligned to the picture
  through melonDS's screen gap option); other systems use the CRT TV. One
  shared television for every system by default (`player.consoleTv`). Arcade
  systems use a new arcade cabinet and every other system without a picture a
  new CRT TV (project-created pictures); the cabinet's monitor
  turns for games made for an upright screen (`player.arcadeScreen`, AUTO
  from the core's picture). FULL
  SCENE is now the default layout, and a GAME button shows the game alone in
  fullscreen.
- Save states on disk under `saves/` (compressed, with screenshots): in-game
  Save State / Load State list, SAVE & EXIT, optional autosave on exit
  (`player.autosaveOnExit`), ▶ CONTINUE and a SAVES list in the launcher,
  `saves.keepStates` rotation, and save file export/import.

### Changed

- Library discovery now distinguishes launch descriptors from obvious junk,
  patches, checksums and disc sidecars while keeping explicit gamelists
  authoritative.
- Errors, recovery actions, popup failures, BIOS states and EmulatorJS loader
  fallback are visible in the launcher/player instead of being console-only.
- The public documentation now records the mixed-license asset boundary,
  system-logo lineage, demo-media provenance, and end-user packaging boundary.
- All code comments, log lines and API errors are English.
- The launcher script is split into ordered files for maintainability.
- The floating `stable` EmulatorJS CDN and the `system/emulators/data/`
  offline folder are no longer used; runtimes live in `runtime/`.
- EmulatorJS menus follow the interface language instead of the OS locale.

### Fixed

- Stale system, BIOS and media callbacks can no longer reclaim the UI after
  newer navigation.
- Missing/corrupt preview media falls back deterministically, and failed CRT
  attachment rolls back to usable plain video.
- Range, request-body, method and startup errors are handled locally and
  consistently.

### Security

- The server binds to `127.0.0.1` and serves only explicit application/library
  roots.
- Lexical and physical path containment reject traversal and symlink escape.
- Static methods, request sizes, byte ranges and API input shapes are bounded
  and validated.
- `/api/exists` answers only for symlink-free paths under `games/`.
- Offline launches are served with a same-origin Content-Security-Policy, and
  EmulatorJS's CDN update check is answered locally, so a local runtime makes
  no third-party request.
- Every disk write is contained, symlink-free, size-bounded and atomic.

### Known limitations

- Only EmulatorJS 4.2.3 is tested with Lobby240p; other versions can be
  selected but are untested.
- BIOS checks verify expected-file existence, not hashes or archive contents.
- Firefox/Safari, every emulator core, controller popup activation and Windows
  junction behavior have not been exhaustively tested.
- Optional logos/metadata and demo media are third-party material under the
  separately documented non-commercial/share-alike notices; Lobby240p's MIT
  license does not relicense them.
