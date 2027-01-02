# Changelog

## Unreleased

### Added

- **Play on other devices:** SETTINGS → HOME NETWORK lets a tablet, a phone or
  another computer at home open Lobby240p in its browser. Each is paired once,
  with a QR code or six numbers. Off by default; LAN ON at the top right says
  when it is on. The connection is encrypted with a certificate Lobby240p makes
  itself, so each device's browser warns once; a page says how to go on.
  A device plays, saves and changes Favorites; its settings (volume, shaders,
  the list…) are its own and leave the computer's alone.
- **Touch buttons:** on a phone or tablet a game has the buttons of its system
  on the screen and a pause button at the top right. They go away when a key or
  a gamepad is used. Held upright, the picture stands above the buttons.
- **Phones as controllers:** CONTROLLERS in the pause menu shows a QR code. A
  phone that scans it is the controller of the next free player, with the
  buttons of the running system: no pairing and no warning. Up to four play; a
  phone can pause the game and change its player. It needs LAN ACCESS, which
  CONTROLLERS offers to switch on.

### Changed

- **Two browsers at once:** Favorites and play history made in Lobby240p in
  two different browsers are both kept, and neither page has to stop. Only a
  change of the collections still makes the older page say OPEN IN ANOTHER
  TAB OR BROWSER.

### Fixed

- **DOS games start:** they stopped with "Error for site owner" unless Threads
  was ON. DOS now always gets the threads its core needs, like the PSP.

## [1.2.0] - 2027-01-01

Cheats by name in the pause menu, a card for each genre, a way back for games
whose file was renamed, and videos that play when you leave Lobby240p alone.

### Added

- **Genre cards:** a card for each main genre (Action, Fighting, Platform…)
  and one for games with two or more players, each with the games of every
  system. Off by default: SETTINGS → COLLECTIONS → Genre cards.
- **One set of genres:** the GENRE filter (LIST) has the same names on every
  system, however your gamelists write them. Lobby240p recognises console
  games by their file, so many have a genre and a number of players without a
  gamelist too. LIBRARY HEALTH says how many.
- **Renamed and moved games:** when a game's file has another name or folder
  now, SETTINGS → GAMES NOT FOUND finds it, also by its content, and JOIN
  gives it back its saves, play history, Favorite, collections and settings.
- **Cheats:** CHEATS in the pause menu switches a game's cheats on and off, for
  consoles and arcade games. They come from files: choose a folder you have,
  or INSTALL CHEATS in SETTINGS → CHEATS. All are off at every start. Save
  states made with one are marked CHEATS, and arcade scores are not kept.
- **Attract mode:** after five minutes without input, videos of random games
  play, one after another; Enter goes to the game shown. SETTINGS → INTERFACE →
  Attract mode sets the time or turns it off.

### Fixed

- **SURPRISE and filters:** it reaches its game also when a filter (LIST) of that system leaves it
  out: the filter is cleared.
- **Missing logos:** systems whose folder has another name than the theme's logo (`segasaturn`,
  `lynx`, `jaguar`, `coleco`, `ps1` and 12 more) show their logo instead of text.

### Known limitations

- **Cheats:** none on Master System, PC Engine, Atari and other systems whose
  emulator core takes none, nor in the popup window.
- **Genres:** arcade, PlayStation and most DS games have one only from your
  gamelist.
- **OneDrive on Windows:** a library with files that are not downloaded has not
  been tested.

## [1.1.0] - 2026-12-20

Your games stay in the folder they are in, what games save by themselves is
kept on disk, and the selected game's preview is much larger. Version 1.0 has
no one-click updates yet: [update by hand](guide/getting-started.md#from-10-or-by-hand)
this once.

### Added

- **Games in another folder:** a USB stick, another drive or any folder can
  be your library, played where it is (SETTINGS → LIBRARY FOLDERS). It may
  hold `roms/` and `bios/` as Batocera and RetroPie do, or the system
  folders; a folder of one system may have any name
  (`Nintendo - SNES (Set) - [Scraped]`). A folder browser chooses it with
  the mouse, the keyboard or a gamepad. Lobby240p only reads these folders.
  A stick that is not plugged in keeps its card, marked NOT CONNECTED, with
  LOOK AGAIN; nothing about its games is forgotten.
- **First start:** with no games yet, Lobby240p asks for your games folder
  first (CHOOSE MY GAMES FOLDER), then offers the demo.
- **The version and what is new:** SETTINGS → ABOUT shows the version of
  Lobby240p you have and, in WHAT'S NEW, what changed in it. LIBRARY HEALTH
  starts with the version too.
- **All systems on one screen:** the key B, the gamepad's B or a click on
  the system's logo shows every system and collection with its number of
  games; choose one to go straight to it.
- **Shaders on your own game:** the pause menu's SHADER shows each shader on
  the paused game as you go through them and keeps the one you choose for
  that game.
- **One-click updates:** SETTINGS → ABOUT → CHECK FOR UPDATES asks GitHub for
  a newer version, only when you choose it, and UPDATE TO downloads it.
  RESTART WITH starts it and the page comes back by itself; GO BACK TO starts
  the version before again. Only a version signed by Lobby240p's maintainer
  is installed; your games, settings and saves stay where they are.
- **In-game saves on disk:** what a game saves by itself (save points, memory
  cards) is copied into `saves/` automatically, on exit and once a minute
  when it has changed, and put back in a browser that does not have it. When
  both differ the newer is used and the other kept; the newest five copies
  stay. **IN-GAME SAVES** in the GAME MENU goes back to an older one.
- **Arcade high scores:** they are kept, with the machines' own settings, and
  copied into `saves/` the same way. MAME's `hiscore.dat`, which says where
  each game has its scores, comes with Lobby240p; your own in `games/bios/`
  goes first.

### Changed

- **A larger preview:** the picture or video of the selected game is
  several times as large as before and fills the right side from edge to
  edge. The system's logo is above the game list, and a wide window
  gives the list the room that is left, with more columns of pictures. The
  game's name is level with the logo and the picture with the search box.
- **The start screen:** its strip shows the name and the version.
- **The number of games:** it stands in the search box and counts along while
  you type.
- **Sorted by rating:** holding Up/Down in a long list shows the rating of the
  games passing by, not how far down the list they are.
- **Keys:** `,` and `.` also change the section in SETTINGS and the GAME MENU,
  and on a Mac the help bar shows FN ↑↓ in place of PGUP/PGDN.

### Fixed

- **Preview videos:** the CRT effect stretched preview videos to the shape of
  their area; upright arcade games and the Game Boy keep their own shape now.
- **A paused game:** its picture turned black when the window changed its
  size.
- **White scrollbars on Windows:** the lists of SETTINGS and of the saved
  states had the browser's own.
- **Long lists on Windows:** they did not show the game selected last when
  Lobby240p started: far down the list they stood some rows off.
- **The question about fullscreen:** it flashed up for a moment at the start,
  also with "Never Lecture Me Again!" ticked.
- **Narrow windows:** up to 1100 pixels wide, the lower part of the page could
  not be reached.
- **PSP games that seemed to hang on a grey screen** were waiting for an
  answer in a PSP window that showed nothing: a file of the PSP core was
  missing from the installation. The window now shows the button to press
  (its text stays unreadable, a fault of the core). **If you have EmulatorJS
  installed, install it again** (SETTINGS → EMULATORJS): the version shows as
  INCOMPLETE until then, only the PSP core is downloaded (about 15 MB), and
  with the source OFFLINE PSP games do not start before that.

## [1.0.1] - 2026-12-13

A fix for lost in-game saves; updating is recommended.

### Fixed

- **Closing the popup player, or closing or reloading the page while a game
  ran, deleted the in-game saves of every game** kept in that browser
  (battery saves, memory cards). EmulatorJS empties its saves folder right
  before its last write to the browser's storage; the folder now stays.
  Save states and exported save files in `saves/` were never affected.
- What a game had saved by itself in the last minutes was lost when leaving
  with EXIT or SAVE & EXIT: EmulatorJS stores it only every 5 minutes. It is
  now stored before the player closes.

## [1.0.0] - 2026-12-12

The first release. 0.9.0 was a milestone tag, never published; this entry
lists what changed since then. What Lobby240p is and how to use it: the
[README](README.md) and the [user guide](guide/README.md).

### Added

**Your library**

- Collection cards in the system carousel, browsed like a console: All
  Games, Favorites, Last Played (50 games), Most Played, and Never Played
  and Forgotten (off by default). Each row names the game's system, and
  PLAY, BIOS, settings and saves follow that system. SETTINGS →
  COLLECTIONS switches cards on and off, moves them before the systems and
  shows or hides empty ones.
- Your own collections (`settings/collections.json`): the GAME MENU's
  COLLECTIONS section puts a game in a collection or takes it out, and
  creates, renames and deletes collections; each is a carousel card.
  EXPORT / IMPORT LIBRARY DATA include them.
- 1G1R grouping (`library.group`, off by default): the region and revision
  versions of a game become one row; the row shows the last played
  version, else the one of your region (`library.region`), and the GAME
  MENU's VERSIONS picks another.
- BIOS files may be loose in `games/bios/`, in a folder in it or under
  other names: Lobby240p recognises them by name or MD5 and builds the ZIP
  EmulatorJS needs in memory when a game starts (nothing is written).
- A demo library: fictional games on ten systems with pictures and preview
  videos, offered when the library is empty (TRY THE DEMO / NOT NOW /
  NEVER ASK) and installed or removed in SETTINGS → LIBRARY DATA. A demo
  game shows its preview video with a DEMO label instead of a game.

**Browsing**

- A grid view of game pictures (`list.view`: AUTO by the share of games
  with pictures, LIST or GRID, per system too).
- Sorting (`list.sort`: the list's own order, name, year, rating, last
  played, play count, play time) and filters for the session (genre,
  players, developer, publisher, years, Favorites) in the GAME MENU's
  LIST section (O).
- An on-screen keyboard for search (R2); a search that leaves few games
  shows them as pictures (`ui.searchGrid`); SEARCH ALL GAMES when a search
  finds nothing on a system; an A–Z jump with Shift+letter or the
  keyboard's JUMP.
- Long lists: holding Up/Down in a list of more than 250 games jumps
  letter by letter (by year when sorted by year); Home/End select the
  first and last game.
- A GAME MENU for the selected game (G, Select): its saves as cards, its
  own settings, its versions, its collections, its details and play time.
- STATISTICS (T): totals, this and last month, play time per system, the
  most played games.
- Interface sounds made in the browser (no sound files): moving, cards,
  screens, Favorites, a coin on PLAY (`ui.sounds`, `ui.soundVolume`).
- A clickable help bar, so the mouse alone, the keyboard alone and a
  gamepad alone reach everything.

**Playing**

- A save picker (▼ next to CONTINUE, L, or holding Space / L2), and
  CONTINUE with a tap of Space / L2.
- Save states record the EmulatorJS version and core that made them;
  CONTINUE warns about a state that may not load in another one.
- A performance readout (SETTINGS → PLAYER): the game's and the screen's
  frame rate, the core, threads and the shader.
- The EmulatorJS core per system or game (`emulatorjs.core`, e.g. DeSmuME
  instead of melonDS for the DS) and its threaded build
  (`emulatorjs.threads`: AUTO, ON, OFF).
- OFFLINE AND VERIFIED, the first row of SETTINGS → EMULATORJS: how many
  of your systems play offline from verified files; Enter installs the
  rest. The offline install covers the cores and versions chosen per
  system and game.
- CHECK FOR NEW VERSIONS (SETTINGS → EMULATORJS) asks GitHub, only when
  chosen, for newer stable EmulatorJS releases; one can be chosen, marked
  untested.

**The application**

- An icon, in the browser tab and when Lobby240p is installed as an app:
  Chrome and Edge can install it, and Safari add it to the Dock, in a
  window of its own (Lobby240p must be running).
- SETTINGS is a screen of its own: level tabs (global, system, game),
  sections, and a panel that explains each setting and says where its
  value comes from, with pictures of the shaders. LIBRARY HEALTH is one of
  its sections.
- A user guide in `guide/`, one page per topic, with screenshots,
  troubleshooting and the known limitations.
- For maintainers: `tools/check-emulatorjs.js` (does an EmulatorJS
  version still have every name Lobby240p relies on), `tools/icons.js`.

### Changed

- **The game fills the window**, as large as its shape allows, on black;
  the console, TV and arcade frames are gone (they made the game small and
  cost speed). Fullscreen on launch is OFF or ON.
- **The pause menu** sits over the paused game: RESUME, SAVE & EXIT, EXIT
  and FULLSCREEN. Hold Escape (0.8 s, was 1.5 s), press Select+Start
  together (no hold), click ✕, or leave fullscreen. With autosave on exit,
  EXIT saves and there is no separate SAVE & EXIT.
- The popup player has the same pause menu, a hint that says how to reach
  it and a ✕ for the mouse, so a gamepad alone or a mouse alone can leave
  it.
- The default game shader is the light CRT ZFAST, so every system starts
  at full speed; the 8-bit consoles and older get CRT GEOM, the PSP none.
  An existing settings file gets the new defaults with RESET ALL SETTINGS.
- Controls: L1/R1, PageUp/PageDown and `,` `.` change the system
  everywhere; Left/Right page a list; the gamepad's Select opens the GAME
  MENU and R2 the search keyboard. PLAY and CONTINUE ▼ stand side by side,
  with ☆ after the title.
- A preview video (and its sound) starts once the selection has stayed
  0.4 s, so moving fast through a list plays nothing.
- Long lists draw only the rows in view: a card of 40,000 games draws,
  searches, sorts and scrolls as quickly as a small one, and starting with
  such a library takes about 1.5 s.
- The help bar is larger and turns its pages by itself; the first page
  follows the selected game.
- SETTINGS and LIBRARY HEALTH colour their lines by status (fine, worth a
  look, broken, a hint); EmulatorJS installs show a progress bar.
- The demo is no longer part of `games/`, which is wholly yours: a sample
  gamelist there hid your own games of that system.
- The splash picture shows original figures, an invented game and invented
  titles instead of other companies' characters and names.
- The README is a short introduction for users; the technical
  documentation is in `docs/`.

### Removed

- The frames around the game (the console + TV pictures and their
  download, the CRT TV, the arcade cabinet, the GAME PANEL layout).
  `player.frame`, `player.layout`, `player.arcadeScreen` and
  `player.consoleTv` lines are ignored; an old `runtime/frames/` folder
  can be deleted.
- The sidebar's view buttons (RECENT, FAVORITES, MOST PLAYED, NEVER
  PLAYED, FORGOTTEN, SURPRISE) and its SETTINGS, LIBRARY HEALTH and SAVES
  buttons: the collection cards, the GAME MENU and the help bar replace
  them. SURPRISE stays on R and X.
- `player.confirmExit` and DON'T ASK AGAIN (the pause menu replaced the
  exit question) and `ui.language` (Lobby240p is English only); leftover
  lines are ignored.

### Fixed

- A second, third or fourth gamepad plays: EmulatorJS gave it a player but
  no buttons. Players 2–4 get player 1's pad buttons; pads that appear
  together get players with the standard mapping first.
- A gamepad did nothing in a game started with it, and a pad the browser
  numbers 1 rather than 0 lost its input in a game.
- On the PlayStation, and on systems without an analog stick, both sticks
  steer like the D-pad, so an arcade stick works in its DP, LS and RS
  positions.
- Games in a playlist (`.m3u`, e.g. PlayStation discs) start, and change
  discs in EmulatorJS's menu; games of several discs (Metal Gear Solid,
  Parasite Eve II) no longer stay on a black screen.
- In fullscreen, and above all in Safari, the pause menu could not be
  reached: the browser takes Escape to leave fullscreen. Leaving it now
  opens the menu.
- A quick Select+Start could be missed in Chrome.
- Safari's PRESS START explains that a click or key is needed when a
  gamepad's A or Start is pressed.
- The start screen: the gamepad's Start enters, and "Never Lecture Me
  Again!" can be reached with the keyboard or a gamepad.
- macOS: `start.command` starts Lobby240p with a double-click (a
  double-clicked `start.sh` only opened in an editor); the start scripts
  explain a missing Node.js.
- Moving between systems no longer flashes the system's name before its
  logo.
- Two launcher tabs, or two browsers, no longer overwrite each other's
  Favorites, play history and collections: only the newest tab saves, and
  the server refuses a save made from an out-of-date copy; the older page
  shows LOBBY240P IS OPEN IN ANOTHER TAB OR BROWSER with USE HERE.
- A game whose file name contains `=` keeps its GAME settings (they were
  written but not read back).
- IMPORT LIBRARY DATA says IMPORTED only when the data reached
  `settings/`.
- The LOAD STATE list in a game has a CLOSE button for the mouse, and the
  pause menu opened over it no longer loads a state with RESUME.
- The pause menu opened while a game loads pauses it as it starts, and a
  failed SAVE & EXIT leaves the game paused; a popup's menu closed while the
  game loads keeps working with the gamepad.
- PLAY no longer replaces a popup that is still saving its game.
- A stick that steers like the D-pad no longer leaves a direction pressed
  when its gamepad disconnects.
- Playlists (`.m3u`) that name their discs as `./Disc 1.chd`, or with
  `|label`, work and hide those discs in the list.
- With a slow connection, EmulatorJS could start twice in one game.
- Holding Delete or Enter no longer confirms "press again": a held Delete
  could delete one save after another.
- With the help bar off, the mouse alone could not open SETTINGS or the GAME
  MENU, or leave them: the bar now shows while the mouse moves. Clicking
  its 1/2 turns the page.
- FAVORITES ONLY is fast in large libraries (it took seconds with many
  games and a long history).
- Holding a direction on the gamepad jumps by letter in long lists, like the
  keyboard.
- OFFLINE AND VERIFIED and OFFLINE READY no longer count games that load
  from the internet (source ONLINE) or an EmulatorJS version Lobby240p
  cannot verify; with the source OFFLINE they and LIBRARY HEALTH no longer
  say that missing games load from the internet.
- Preview videos no longer play beside a game in a popup window.

### Security

From the independent code review before the release:

- Another web site open in the same browser can no longer change or read
  anything through Lobby240p: the server answers only to `127.0.0.1` and
  `localhost` and refuses API requests and writes from other sites. (A
  page could reset settings or push save states out of the rotation.)
- HTML and SVG files in `games/` open sandboxed, without access to
  Lobby240p; other sites can neither load library pictures nor show
  Lobby240p in a frame.
- `games/`, `games/roms/`, `games/bios/` or `runtime/emulatorjs/` that is
  itself a link is no longer followed, like links inside them.
- BIOS ZIPs and EmulatorJS downloads are read within limits (a "zip bomb"
  or an oversized download is stopped), and BIOS member checksums are
  checked on Node.js 18 too.
- A damaged `settings/library-state.json` is never overwritten; a save
  state sent without its `keep` count no longer removes older ones; AUTO
  never falls back to a local EmulatorJS that is incomplete or could not
  be checked; `start.bat` stops if
  its `system` folder is missing.

### Known limitations

The full list, with explanations: [guide/limitations.md](guide/limitations.md).

- One computer only: Lobby240p cannot be opened from another device on
  your network (planned after 1.0). Desktop browsers only, no touch.
- Tested on macOS (Chrome, Safari) and Windows (Chrome). Edge, Firefox and
  Linux have not been tested.
- Safari needs one click or key per game before it runs (PRESS START), so
  a gamepad alone cannot start a game there; it also plays MP3 sound in
  MP4 preview videos silently.
- Fullscreen needs a click or a key: browsers refuse it for a gamepad.
- Only EmulatorJS 4.2.3 is tested. Sega CD, Nintendo 64 and Atari Lynx
  were not played for 1.0. PSP games can run below full speed.
- Links inside `games/` (symbolic links, aliases, Windows junctions) are
  not followed; 7z, RAR and encrypted ZIP BIOS files cannot be read.
- Renaming or moving a game's file makes it a new game (history,
  Favorite, collections and saves stay with the old name).
- One launcher page at a time: a second tab or browser takes over saving.
- Choices made in EmulatorJS's own menu and battery saves are kept in the
  browser, not in the Lobby240p folder; clearing the browser's data
  deletes them.
- No online play.
- The system logos, metadata and demo media are third-party material
  under their own non-commercial, share-alike notices
  ([docs/legal/third-party-notices.md](docs/legal/third-party-notices.md));
  Lobby240p's MIT license does not relicense them.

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
