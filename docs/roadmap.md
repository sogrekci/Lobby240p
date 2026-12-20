# Roadmap

**Covers:** what comes next: how releases are numbered, the plan for 1.0.x
and for 1.1 to 1.4, unscheduled ideas and what is out of scope.
**Related:** [decisions.md](decisions.md) (what was decided and done
before), [maintenance.md](maintenance.md) (way of working, releases).

This is the working plan, written after the release of v1.0.0 (2026-12-12).
Finished work moves to [decisions.md](decisions.md); its behaviour is
documented in the subsystem documents.

## Working agreement

- Releases are built in order, and the topics of a release one at a time.
- Every topic begins with a design discussion: *what* we build, *how* and
  *why*. Open questions are answered before implementation starts, and the
  answers are recorded here. What is written below is the starting point of
  that discussion, not its result.
- **Anything that changes the look is shown as a mockup first** and may be
  dropped after it (maintainer, 2026-12-13). Those items are marked
  **(mockup)**.
- Items marked **(verify)** depend on third-party behaviour (mostly
  EmulatorJS, browsers and operating systems) that must be confirmed
  before code relies on it.
- When a topic is complete: its boxes are ticked, its decisions move to
  [decisions.md](decisions.md), its behaviour is documented in `docs/`,
  user-facing changes go to the guide, the README and `CHANGELOG.md`.
- Testing: a smoke test in the in-app browser at the end of every topic; a
  small probe page in 2–3 browsers *before* a topic whose design depends
  on browser behaviour; [testing.md](testing.md)'s checks for what changed
  before a release.

**Legend:** `[ ]` not started · `[~]` in progress · `[x]` done

## Release plan

| Version | What it means | Contents |
|---|---|---|
| **1.0.x** | Fixes only | Bugs users report; first-start help and the README |
| **1.1** | New features; existing settings and saves keep working | Everyday use: safe battery saves, a library in any folder, easier updates, the look |
| **1.2** | the same | Genres, game recognition and cheats |
| **1.3** | the same | Playing together in the home network |
| **1.4** | the same | Local scraping and gamelist editing |
| **2.0.0** | A change that breaks existing settings, saves or folders | None planned |

Why multiplayer is no longer 2.0.0, and why each big piece is a release of
its own: [decisions.md](decisions.md#the-roadmap-after-v100-2026-12-13).

Branches are named after the release and the topic (`1.1-battery-saves`).
How a 1.0.x fix is released while 1.1 is being built is in
[maintenance.md](maintenance.md#releases).

---

## 1.0.x — Fixes

Bugs, as they are found. **1.0.1** (2026-12-13):

- [x] **Every game's in-game saves deleted** (found 2026-12-13, while fixing
  the next one): closing the popup, or closing or reloading the page while a
  game ran, emptied the browser's store of them
  ([saves.md](saves.md#the-games-own-saves-on-exit)).
- [x] The same exits in Firefox, and in Safari (maintainer, 2026-12-13).
- [x] **In-game saves lost on exit** (found 2026-12-13). EmulatorJS writes a
  game's own saves to the browser only every 5 minutes, and Lobby240p left
  the game without asking for it: what was saved in the game since then was
  gone (SNES Zelda: a new player registered, EXIT or SAVE & EXIT, no player
  at the next start). They are now written before the player closes.
- [x] **The PSP core's fonts are installed** (found 2026-12-13). EmulatorJS
  loads `cores/ppsspp-assets.zip` (10.9 MB) for the PSP core, and the
  manifests of all four versions left it out, so an installed runtime
  answered 404. A game that asks about its saves at the start then showed a
  grey screen with two white lines and seemed to hang. Now the window shows
  which button closes it (○, the Z key, in Puzzle Quest), but **its text is
  unreadable blocks**: the fault is in the core
  ([emulatorjs.md](emulatorjs.md#runtime-manifests)).

And without touching the application:

- [~] **First-start warnings** (written 2026-12-19, for 1.1). The README
  links to a part of the guide. From Apple's and Microsoft's own pages: since
  macOS 15 only System Settings → Privacy & Security → Open Anyway gets past
  the warning (Apple's developer news, 2024), for about an hour after the
  try. On Windows 11, Smart App Control blocks downloaded `.bat` files and
  has no exception for one file; the guide says to Unblock the ZIP before
  unpacking it, and does not suggest to switch the protection off.
  - [x] On Windows 10 (maintainer, 2026-12-20, 1.0.1's ZIP from GitHub):
    after Unblock `start.bat` starts at once; without it Windows asks, and
    Run starts it.
  - [x] On macOS, the same way: the steps as written (2026-12-20).
  - [ ] **(verify)** on Windows 11, also where Smart App Control is on.
- [x] **Why Lobby240p** (2026-12-19, for 1.1): two or three sentences at the
  top of the README (no Docker, no database, no account; the folder you
  already have), naming no other project.
- [x] **Tests on GitHub (Actions)** for every push: macOS, Windows and Linux,
  Node 18 and the current one. No linter (a dependency). Linux has never
  been tried, so this is its first check. Written 2026-12-19
  ([testing.md](testing.md#on-github)).
  - [x] The first run, 2026-12-19, from a branch, so GitHub's front page
    stayed as it was: faults on Linux, Windows and with Node 18, all in the
    tests and none in the application. Mended; all six runs pass. The tests
    have run on Linux now; the launcher in a browser there has not.

## 1.1 — Everyday use

In this order; the first three are the reason for the release.

### Battery saves on disk

Many cartridge games save by themselves (a role-playing game's save
point). EmulatorJS keeps these in the browser's storage: clearing the
browser's data, another browser or another port loses them, and only
EXPORT SAVE FILE, by hand, copies them into `saves/`.

**Agreed (maintainer, 2026-12-13):**

1. **They are copied into `saves/` by themselves:** on exit, and once a
   minute during the game when they have changed. A popup closed with the
   window's ✕ may miss the last seconds on disk; the browser has them
   (1.0.1) and the next start copies them.
2. **When a game starts:** only the browser or only the disk has a save: that
   one is used. Both, and different: **the newer one wins, the other is kept
   as an older copy**, never thrown away.
3. **Older copies:** one per time the game was played, the newest 5. Not one
   per change: an NES game may use its battery memory as work memory, so it
   changes all the time (Zelda). They also help when an old save state
   brought back an old in-game save with it.
4. **Going back to an older copy:** in a section of its own in the GAME
   MENU, IN-GAME SAVES, after SAVES (chosen from a mockup, 2026-12-13, over a
   list under the save cards, which lies below all of them). The copy in use
   is marked; another is chosen with a second press, and the one in use until
   then stays in the list.
5. **No setting:** always on.
6. **`hiscore.dat` comes with Lobby240p** (below); a user's own in
   `games/bios/` goes first.

**What the cores write** (measured 2026-12-13, EmulatorJS 4.2.3, one or two
games per system), under `/data/saves/<core>/`:

| Systems | Files |
|---|---|
| NES, SNES, GB, GBC, GBA, Mega Drive, Master System, Game Gear, PlayStation | one `<name>.srm`, which `getSaveFilePath()` names |
| NDS | one `<name>.sav`, the same |
| Arcade (FBNeo) | `fbneo/<game>.hi` (scores), `.nv` and `.fs` (the board's memory); `getSaveFilePath()` names a file that never exists |
| PSP | `PSP/SAVEDATA/<game code><slot>/`, one folder for all games |

`<name>` is the ROM's name **inside** the ZIP, so two games can share one
save in the browser; on disk each game has its own folder.

**Steps,** a commit each:

- [x] **1. One save file per game** (all systems but arcade and PSP): copies,
  restoring, older copies ([saves.md](saves.md#battery-saves-on-disk)).
- [x] **2. Arcade:** scores and the boards' memory
  ([saves.md](saves.md#arcade-scores)).
- [x] **3. PSP:** the save slots of the game's code, found with the
  maintainer's save in Puzzle Quest ([saves.md](saves.md#psp-saves)).
- [x] **4. Older copies in the GAME MENU** (mockup chosen 2026-12-13;
  [saves.md](saves.md#battery-saves-on-disk)).
- 1.3 needs this too: a game played on another device must find its save.
- Other arcade cores (`mame2003`, `mame2003_plus`) were not tried.

**`hiscore.dat`'s licence** (checked 2026-12-13): the file names its author
(Leezer) and no licence. MAME has it in its own repository
(`plugins/hiscore/hiscore.dat`) and offers MAME as a whole under the GPL 2.0,
so that copy is the one to include: unchanged, from a named revision, with
the GPL's text and an entry in
[third-party-notices.md](legal/third-party-notices.md). It stays a separate
data file under its own licence beside Lobby240p's MIT code. Not FBNeo's
copy: it adds entries for a few hacks, and FBNeo's licence forbids commercial
use and asking for donations.

### A library in any folder

**The most wanted change (maintainer, 2026-12-13):** games on a USB stick,
on another drive or in another folder are played where they are, without
copying them into `games/`.

**Agreed (maintainer, 2026-12-18):**

1. **Both:** one **library folder** for everything, and for a single system
   a **folder of its own**, whatever its name (the maintainer's archive names
   them `Nintendo - SNES (Set) - [Scraped]`). The library folder may hold
   `roms/` and `bios/` side by side (Batocera, RetroPie) or the system
   folders directly. Stored as settings: `global.library.folder` and
   `<system>.library.folder`.
2. **Chosen with a folder browser** in SETTINGS, which works with the mouse,
   the keyboard or a gamepad alone: the home folder and the drives, folder
   names only (no files, no hidden folders), shown only when opened. Typing
   the path into `settings/lobby240p.conf` always works too.
3. **BIOS files from both:** `games/bios/` first, then the library folder's
   `bios/` (the user's own goes first, as with `hiscore.dat`).
4. **A chosen folder replaces** the same system in `games/roms/`; the two are
   never mixed (one game in two places, saves of which one?).

What stays as it is: game paths keep their form (`/games/roms/<system>/…`),
mapped to the folder by the server, so Favorites, history, settings and saves
stay with their games when the library moves. Chosen folders are read-only,
as `games/` is, and the no-link rule holds inside them. A folder that is not
there (the stick is not plugged in) is said so, with a way to look again; it
is not an empty library: no demo offer, and nothing is forgotten.

**Steps,** a commit each:

- [x] **1. The server maps the folders:** games, pictures and videos, game
  lists, the existence check and the fallback scan
  ([library.md](library.md#library-folders)).
- [x] **1b. BIOS files** from the library folder's `bios/`, after
  `games/bios/` ([bios.md](bios.md#what-a-bios-is-here)).
- [x] **2. SETTINGS:** a section for the folders and the folder browser
  (mockup approved 2026-12-18; [settings.md](settings.md#the-settings-screen),
  [library.md](library.md#choosing-a-folder-in-settings)). The folder of one
  system is given its system from a list, the one its name suggests first.
- [x] **3. A folder that is not there:** shown as such, LOOK AGAIN, and in
  LIBRARY HEALTH (mockup approved 2026-12-18;
  [library.md](library.md#a-folder-that-is-not-there)). Agreed (maintainer,
  2026-12-18):
  - **A card in the carousel** for each folder that is not there: the
    system's own card with its logo dimmed, or one LIBRARY FOLDER card when
    the library folder is missing (which systems it holds cannot be known).
    Its list says NOT CONNECTED with the folder's path and has one row,
    LOOK AGAIN (click, Enter or A). Not a status line: its button is for the
    mouse only. Such a card keeps the library from counting as empty: no
    demo offer.
  - **LOOK AGAIN** clears the server's remembered folder states and reads
    the library again; the same row heads SETTINGS → LIBRARY FOLDERS.
    Nothing looks by itself when the window comes back to the front.
    After the maintainer's try with a stick (2026-12-18): a step to another
    system, SETTINGS → LIBRARY FOLDERS and LIBRARY HEALTH notice a change
    too and read the library again, and LIBRARY HEALTH names a folder in
    the library's `roms/` with no system's name (`roms/gameboy`).
  - **LIBRARY HEALTH** gets a LIBRARY FOLDERS section: each chosen folder,
    its path and state (CONNECTED, NOT CONNECTED, NOT ALLOWED), and for the
    library folder its systems and whether it has `bios/`.
  - **Without its library folder** a system in `games/roms/` shows its
    games there, as before (`games/` is always there); a game with the same
    name in both places shares its saves: a known limit.
  - Favorites, history, settings and saves of the missing games are kept
    as they are (nothing is written about them); a test holds it.
- [x] **4. Security review**, [security.md](security.md), docs, and a real
  try with a USB stick and the maintainer's downloaded library. The review
  is done (2026-12-18): a library folder without `roms/` gives only folders
  named after known systems, and the launcher's start asks only the chosen
  folders' state (`/api/folders?chosen`). The maintainer's try with a USB
  stick (2026-12-18): a full Game Boy set (1,613 games) on the stick
  replaced the 100 in `games/`, and a system folder of any name worked;
  what it found is fixed above (step 3).

- **(verify)** macOS asks for permission to read removable drives (for
  Terminal; verified 2026-12-18: it asks once, "Terminal would like to
  access files on a removable volume"); drive letters change on Windows (the folder is NOT CONNECTED
  until chosen again); `._` files on exFAT sticks (verified: names starting
  with `.` are neither scanned nor served); the speed of a scan on a slow
  stick. Online-only cloud files (Dropbox) are
  downloaded when they are read: such a library is not used for tests
  (maintainer, 2026-12-18).

### Easier updates

Decided 2026-12-18: **updating is one click**, in SETTINGS. This replaces
the plan of a script that moves the data folders, and the earlier "not
planned: an application that replaces its own code": the code of a new
version goes into `runtime/` like an EmulatorJS version, so Lobby240p
still writes only to `settings/`, `saves/` and `runtime/`, and the data
folders never move.

How it works:

- Lobby240p's own version is shown (today it is shown nowhere), read from
  the running version's `CHANGELOG.md` (no second version file).
- CHECK FOR UPDATES asks GitHub for the latest release, on request only,
  like EmulatorJS's CHECK FOR NEW VERSIONS.
- UPDATE NOW downloads the release's ZIP, checks its signature (Ed25519,
  Node's own `crypto`; the maintainer signs each release, the public key
  is in the code) and unpacks it into `runtime/lobby240p/<version>/`. A
  ZIP that is not signed, not whole or not the release's is never run.
- RESTART: the server exits, and the start scripts start the version
  chosen in `runtime/`; the page reloads by itself. An earlier version
  can be chosen again (going back is one click too).
- The step from 1.0.x to 1.1 is the last one by hand: the start scripts
  that choose a version come with 1.1.
- Costs accepted: the maintainer keeps a signing key (lost: one-click
  updates stop after that version, by-hand updates still work); the
  folder's own `system/`, guide and README stay at the version first
  unpacked; Lobby240p runs code it downloaded (signed, so trusted as much
  as the ZIP downloaded by hand); each release also tries the update from
  the one before.

Agreed 2026-12-18:

- **The signing key** stays on the maintainer's computer, outside the
  repository (`~/.config/lobby240p/release-key.pem`), with a copy in their
  password manager.
- **Versions kept:** the running one and the one before; older ones are
  removed once the new version has started. The folder's own `system/`
  always stays and starts when nothing else can.
- **In a git clone** UPDATE NOW is not offered; it says `git pull`.
- **Started without a start script** (`node system/server.js`): the update
  is downloaded, and instead of RESTART it says to stop and start Lobby240p.
- **WHAT'S NEW** in ABOUT shows the running version's own `CHANGELOG.md`;
  text from GitHub is never shown.
- **Going back** to an earlier version: settings it does not know are
  ignored, as today; a known limit.
- **No check by itself**, only on request.
- **Trying it before 1.1:** a local pretended release server, in the tests
  and the browser; the first real one-click update is 1.1 → 1.1.1.

Steps:

- [x] **1. The version and ABOUT.** `/api/about` (version and date from
  the running version's `CHANGELOG.md`, git clone or not), SETTINGS →
  ABOUT with WHAT'S NEW, a version line in LIBRARY HEALTH. Mockup of the
  whole flow approved (`system/mockups/about.html`): CHECK FOR UPDATES,
  UPDATE TO, RESTART WITH and GO BACK TO rows come with steps 4 and 5.
- [x] **2. A starter that chooses the version.** The start scripts run
  `system/start.js`: it starts the version chosen in `runtime/lobby240p/`,
  else the folder's own, and starts the server again when it asks for it
  with its exit code. The server finds the data folders from either place.
- [x] **3. The signature.** `tools/sign-release.js`, the public key in the
  code, the `.sig` file in the release steps
  ([maintenance.md](maintenance.md)).
- [x] **4. CHECK FOR UPDATES and UPDATE NOW.** The latest release, the
  download with its limits, the signature check, unpacking.
- [x] **5. RESTART, choosing a version, removing old ones.**
- [x] **6. Security review** ([security.md](security.md#signed-releases)),
  docs and the guide's Updating section, and a real try (2026-12-18, macOS:
  three signed packages from a pretended GitHub, one of them broken; nothing
  outside `runtime/` changed). Left for the release checks
  ([testing.md](testing.md#one-click-update)): Windows, full screen, a
  gamepad; the first update from the real GitHub is 1.1 → 1.1.1.

### The look (mockup)

One round of mockups on the real launcher; each is taken or dropped on its
own.

- [x] **(mockup) The system panel and the preview.** The system panel with
  its logo takes about a third of the height; the preview picture about a
  twentieth of the screen. Variants with a lower panel and a larger
  preview.
  **Agreed (2026-12-18), layout D of the mockup:**
  - The logo with its arrows and badges heads the list; the whole right side
    is the game's: title, picture, then PLAY and the facts beside the
    description.
  - The picture sets the width of the right side (4:3), so it fills its area
    from edge to edge; the list takes the rest, with more columns in a wide
    window (3 at 1440, 5 at 1920, 6 at 2560 pixels).
  - The picture is at most 600 pixels high, up to 720 in a window higher
    than 1200: the videos have 480 lines and get soft beyond that.
  - A video up to 15 % off the area's shape is stretched to fill it (nobody
    sees it); another one (an upright arcade game, the Game Boy) keeps its
    own shape on a dark ground. Today the CRT effect stretches every video
    to whatever the area is.
  - The description's font grows with the window; a long title is written
    smaller; the star stays beside the title's last word.
  - Not taken: a lower panel over the game (A, B), a blurred picture at the
    sides, a list only a little wider.
- [x] **(mockup) The two sides aligned** (maintainer, 2026-12-18). The picture
  starts at another height than the list's parts, and moves with the length
  of the game's name.
  **Agreed (2026-12-18):**
  - The name's row is as high as the logo's, with the same ground and line,
    and the name stands in its middle. Both rows are a little lower than the
    logo's is today (12 % of the window instead of 14).
  - The picture starts 12 pixels below the line, level with the search box,
    whatever the name. The panel keeps its width, because SETTINGS needs it:
    in a laptop's window a 4:3 video is stretched by 7 to 8 %, in a large
    one not at all.
  - The number of games moves from its own line into the search box, at its
    right end. It stays while one types and counts along.
  - The star of a name that just fits its line stays beside it (it fell
    alone to the next line).
  - Not taken: the picture level with the tiles, a narrower panel, the count
    beside the box.
- **Not taken (maintainer, 2026-12-18): a plain font for the game's
  description.** The pixel font reads well there. A plain font everywhere
  was declined on 2026-12-05.
- [x] **(mockup) The name on the start screen:** LOBBY240P and the version in
  the strip at the bottom, the picture unchanged.
  **Agreed (2026-12-18), B of the mockup:** the name at the strip's left end,
  the version at its right end, ENTER BEGIN stays in the middle; the same
  under the fullscreen question. A narrow window shows the keys only, and
  with the help bar off the start screen has no strip, as before. Not
  taken: both at the left, all in the middle, a larger name in a higher
  strip.
- [x] **(mockup) A system picker:** all systems and collections on one screen,
  beside the carousel, which stays. It needs a key, a gamepad button and a
  place to click.
  **Agreed (2026-12-19), A of the mockup:** the picker covers the whole
  window (the list and the panel): a tile per system with its logo (its name
  without one) and its number of games, the collections below under their own
  title; hidden ones stay hidden. It opens on the current system; arrows
  move, Enter, A or a click opens. It is opened by a click on the system
  logo, the key B, the gamepad's B (with a search, B still clears that
  first) and the help bar, which names the key (maintainer); B or Escape
  closes it. It opens at once; the numbers fill in as the lists are read.
  Not taken: over the right panel only, in the list's place.
- **Themes: dropped** (maintainer, 2026-12-19, before a mockup). Other colours
  (Dark, Light) could change the program's character at its root; its one
  palette is part of what Lobby240p is. No font choice either.
- [x] **New screenshots** for the README and the guide once the mockups are
  decided: theirs showed the layout of 1.0. All 16 were taken again, with
  the system picker, the folder browser and the shader strip new; how, in
  [maintenance.md](maintenance.md#screenshots).
- [x] **A video of about 30 seconds** for the README, after the mockups are
  decided, so it does not show an old look (maintainer, 2026-12-13). Agreed
  (2026-12-19):
  - Scenes: the start screen; a grid with previews; the systems changing
    with L1/R1, then all systems on one screen; a search with the gamepad;
    PLAY; the shader strip; SAVE & EXIT and CONTINUE; collections and
    statistics; offline play.
  - Well-known games come first. RATING did not do it (the scraped ratings
    put baseball and mahjong games on top), so the recording sorts by PLAY
    COUNT with a sample play history of classics, in a scratch copy; the
    statistics it shows are that sample's.
  - No caption names the number of games: it could read as if Lobby240p came
    with them.
  - Short captions in a strip under the picture (1440×900 in all), so
    nothing is covered; no sound.
  - In the README it stands under the grid picture, which stays. GitHub
    takes videos up to 10 MB from a free account, uploaded through its web
    editor: the maintainer uploads it at the release, and the file stays
    out of the repository.
  - The captions use the pixel font; a plain font on a black strip was tried
    and not taken (maintainer, 2026-12-19).
  - Recorded and approved (2026-12-19): 38 seconds, 9.2 MB. Uploaded by the
    maintainer and linked after the release (2026-12-20).

### Small additions

- [x] **First start: choose your games folder.** The empty library's
  question (NO GAMES YET) offers the library folder first, before the
  demo: CHOOSE MY GAMES FOLDER (selected) / TRY THE DEMO / NOT NOW / NEVER
  ASK. It opens SETTINGS → LIBRARY FOLDERS with the folder browser at the
  places (HOME, drives); a chosen folder is read at once. The text names
  both ways (a folder anywhere, or `games/roms/`), and the empty list's
  hint names LIBRARY FOLDERS too. Idea from 2026-12-18, after the library
  folders; mockup approved (`system/mockups/first-start.html`).
  Decided: ESC in the browser goes to the LIBRARY FOLDERS list (it explains
  the folders); without a demo to install the question is asked anyway,
  without TRY THE DEMO; the setting's label becomes Empty library question
  (`ui.demoPrompt` keeps its key); macOS's own volumes (Recovery…) are not
  listed among the places.

- [x] **Live shader switching in the pause menu.** The user sees the real
  effect on their own game (the settings screen shows fixed previews, see
  `tools/shader-previews.js`). Idea from 2026-09-26.
  **Agreed (2026-12-19), after two mockups:** the pause menu stays as it is
  and gets one more button, last, that names the shader in use: SHADER: CRT
  ZFAST. It takes the menu and its dimming away and shows a strip at the
  bottom, ◀ CRT ZFAST ▶ OK: ← → change the shader on the paused game at
  once, Enter / A / OK keeps it, Esc / B puts the old one back; both return
  to the menu. The help bar names these keys.
  The kept shader is the game's own setting (`player.shader`, THIS GAME);
  keeping what the game would have anyway removes its own line. A choice made
  earlier in EmulatorJS's menu, which would win, is cleared then. Without the
  EmulatorJS functions it needs the button is not shown. The popup window's
  menu does not have it (a known limit for now).
  Tried with EmulatorJS 4.2.3: a paused game draws nothing, so one frame
  runs after each change. The same frame repairs the black picture left
  when the window changes its size while the game is paused.
  Not taken: the menu moved to the side (asymmetric), a shader row in the
  menu itself.
- [x] **The rating while holding ↑ ↓.** Under RATING the label over the list
  showed how far down the list is (3%, 10%), which reads as a rating
  (maintainer, 2026-12-20). It shows the rating of the game found instead,
  out of 5, with a star: 4.3 ★. A letter would jump about, as names start
  again at each rating; only the games without one, last and by name, show
  theirs (a — at this size was a white bar; seen on Windows). The speed
  stays (1 % of the list), and so do the percentages of LAST PLAYED, PLAY
  COUNT and PLAY TIME, where most games have no value. Not taken after a mockup
  (`system/mockups/rating-jump.png`): five stars, which stay the same for
  half the list.
- [x] **The paging keys on a Mac** (maintainer, 2026-12-20). `,` and `.`
  changed the system but not the section in SETTINGS, the GAME MENU and
  STATISTICS; now they do. The help bar and SETTINGS name FN ↑↓ on a Mac,
  whose own keyboards have no PgUp/PgDn; `, .` there still reads like a typo.
- **Recently added (a sort by the file's date): dropped** (maintainer,
  2026-12-19). Most libraries are copied in one go, and a copy may keep a
  file's old date or give it a new one, so the order would often look wrong.
  If users ask for it, Lobby240p would have to note the day it first saw
  each game.

## 1.2 — Genres, game recognition and cheats

Its parts rest on knowing which game a file is.

### Genre collections

Planned 2026-12-05. Cards such as Fighting, Beat'em Up or Shoot'em Up across
every system, a "2+ Players" card, and a LIST genre filter with one set of
names. Gamelists cannot be the source: many libraries have none, and
scrapers name genres differently (the maintainer's ScreenScraper lists write
one genre three ways). The source is libretro-database (CC BY-SA 4.0):
`metadat/genre/` (CRC → one of about 25 genres, the same names on every
system) and `metadat/maxusers/` (players). Its limits: no sub-genres (Tennis
is Sports), and no genre files for PlayStation or arcade.

- [ ] (a) a tool turns those files into a compact data file in the repository,
  with the licence noted (a one-time download, with the maintainer's
  approval; about 2.7 MB and 2 MB raw);
- [ ] (b) the server identifies each game: by its No-Intro file name, then the CRC
  stored in its zip, then the CRC of the whole file (cached in `runtime/`;
  NES headers to verify; the CRC function exists in `zipWriter.js`); LIBRARY
  HEALTH shows how many games have a genre;
- [ ] (c) the cards drawn like custom collection cards (text, no new logos), a
  setting to show them, the LIST filter on the same names;
- [ ] (d) a gamelist's own genre, matched by keyword, where the data has none.

About the size of 1.0's library work (Phase 7.2). The maintainer's library
(11 gamelists, about 21,500 games) is a local test bed only: nothing from it
is published.

### Games that were renamed

A renamed or moved file is a new game today: its Favorite, history,
collections and saves stay under the old name.

- [ ] Remember a fingerprint (size and CRC) of the games that have a save, a
  Favorite or a history, from the recognition above.
- [ ] LIBRARY HEALTH lists saves and history whose game is gone and proposes
  the game that matches; the user confirms each one. Without a fingerprint
  from before the rename, only the names can be compared, and it says so.
- Nothing is joined or deleted without being asked.

### Cheats

Wished for 2026-12-13, researched and agreed 2026-12-19 (maintainer): cheats
that come as ready files, switched on by name with a gamepad. Everything
found is written here, so the research is not repeated. It comes after the
recognition above, which also gives a game its No-Intro name, the name the
cheat files use.

**Agreed**

- Lobby240p ships no cheat files, neither in the package nor in this
  repository (why: *Sources* below).
- **INSTALL CHEATS** downloads them from where they are published to the
  user's own computer, only when the user chooses it, as EmulatorJS is
  installed. RetroArch does the same (Online Updater → Update Cheats).
- **CHEATS FOLDER** uses a folder the user already has, read where it is and
  never written, with the folder browser of LIBRARY FOLDERS.
- **CHEATS in the pause menu** lists the game's cheats by name; each is
  switched on or off with the gamepad, the keyboard or the mouse. No row for
  a game without cheats, or on a system whose core takes none.
- Cheats are **off at every start**. A save made while one was on is marked
  CHEATS on its card.
- Typing codes in stays with EmulatorJS's own menu.

**Sources** (looked at on 2026-12-19)

| | Consoles | Arcade |
|---|---|---|
| Where | `libretro/libretro-database`, folder `cht/` | `finalburnneo/FBNeo-cheats`, folder `cheats/` |
| Files | about 28,700 `.cht` in a folder per system, 188 MB | 3,422: an `.ini` per game and a few `.dat`, 33 MB |
| Download | `https://buildbot.libretro.com/assets/frontend/cheats.zip`, 39 MB, built that day; the repository itself is over 900 MB | `https://github.com/finalburnneo/FBNeo-cheats/archive/master.zip` (the link in its README); GitHub gives no size, the repository is about 8 MB |
| Licence | CC BY-SA 4.0 for the whole repository; its README says the codes are "collected from any available source on the web", so their authors are unknown | **none stated**, so nobody but its authors may pass it on |
| Changes | daily | a few times a year |

- `cheats.zip` was only asked for its size; what is in it is not checked
  **(verify)**: the folders, and that its names match `cht/`.
- It is rebuilt all the time, so it cannot be checked against a fixed
  SHA-256 as EmulatorJS is. The files are treated as untrusted text: only
  `.cht` and `.ini`, limits on size and number, no path outside the folder,
  nothing ever run.
- The `.dat` files (`cheat.dat`, `wayder_cheat.dat`: MAME up to 0.126;
  `cheatnes.dat`, `cheatsnes.dat`) are collections for older programs: not
  needed beside the `.ini` files.
- A RetroArch user's archive some months old was compared by git blob SHA:
  92% of its 28,296 console files and 3,412 of its 3,417 arcade files are
  the published ones, byte for byte. Such a folder works as CHEATS FOLDER.

**The files**

- `.cht` (consoles): `cheats = N`, then `cheatN_desc`, `cheatN_code`,
  `cheatN_enable`. Values stand with or without quotes. `+` joins the parts
  of one cheat. A `cheatN_desc` without a code is a heading.
- Not usable, to be left out: codes with placeholders to fill in (`??`,
  `XX`, `YY`; at most 3% on a system, but 17% on PlayStation) and RetroArch's own
  memory cheats (`cheatN_handler = "1"` with `cheatN_address`; all 267 of
  Atari 5200, the `(Rumbles)` files, few elsewhere).
- Code forms seen: SNES `7E0DBE63`, Game Genie `14B4-6F07`; NES
  `0007FA04`, `07FA:09`, `SXIOPO`; Mega Drive `FFFE20:00C8`, `SATA-DJTJ`;
  Game Boy and Color `010915DA`, `21C-53E-4C1`; GBA `000071C3+000A+…`;
  Master System `00D2-4609`, `004-64A-3BE`; PlayStation `800B8B94+FFFF`;
  DS `94000130+FCF70000+…`; PSP `_L 0x200CD51C 0x24A50000`.
- Names: `<No-Intro name>.cht`, often with the device after it: `(Game
  Genie)`, `(Action Replay)`, `(GameShark)`, `(Game Buster)`, `(Code
  Breaker)`, `(Xploder)`, or `(Rumbles)`, `(diff)`. One game can have
  several files. PSP: `Title [US] [ULUS-10279].cht`.
- Folders: `Nintendo - Super Nintendo Entertainment System`, `Sega - Mega
  Drive - Genesis`, `Sega - Master System - Mark III`, `Sega - Game Gear`,
  `Nintendo - Nintendo Entertainment System`, `Nintendo - Game Boy`,
  `… Color`, `… Advance`, `Nintendo - Nintendo DS`, `Sony - PlayStation`,
  `Sony - PlayStation Portable`, `Atari - 2600`, `Atari - 5200`. `FBNeo -
  Arcade Games` (71 files) holds memory cheats: the `.ini` files serve the
  arcade.
- Large ones exist: 645,000 cheats for DS alone (100 MB), and single files
  with thousands (the longest: SNES 10,185, Game Boy Color 8,035, PSP 6,604,
  DS 5,667). Most have under 300. Files are read one game at a time, never
  all at once, and the list needs a search or a limit.
- `.ini` (arcade), named after the ROM (`dinou.ini`): `cheat "Infinite
  Lives PL1"`, `default 0`, then the choices (`0 "Disabled"`, `1 "Enabled",
  0, 0xFF84E9, 0x09`). Some cheats have more than two choices. `cheat " "`
  is a separator. A few files `include` another one, which must be given to
  the core too.

**How many games match** (the maintainer's full sets, a test bed only)

| System | Games | Same file name | Same title only |
|---|---|---|---|
| Mega Drive | 1,730 | 59% | 82% |
| Master System | 556 | 53% | 80% |
| NES | 2,742 | 45% | 70% |
| Game Boy | 1,613 | 41% | 58% |
| Game Gear | 820 | 36% | 87% |
| SNES | 3,469 | 34% | 60% |
| Game Boy Color | 1,429 | 29% | 47% |
| Game Boy Advance | 908 | 0% (a set named `(U) [!]`) | 44% |
| Arcade | 7,521 | 37% (2,779, by ROM name) | – |

"Same file name" ignores the device at the end. Codes differ between regions
and revisions, so a file is used by itself only when the name is the same
(or the recognition gives it); with the title alone the user chooses the
version from a list.

**How EmulatorJS takes them** (4.2.3; 4.2.0 and 4.2.2 have the same names)

- Consoles: `EJS_emulator.cheats` is a list of `{ desc, code, checked }`;
  `updateCheatUI()` calls `gameManager.resetCheat()` and then
  `gameManager.setCheat(index, checked, code)` for each. It works while the
  game runs. `EJS_cheats = [[desc, code], …]` gives the list at the start.
- EmulatorJS stores the list, with what was on, in the browser
  (`localStorage`, `ejs-<id>-<system>-<name>-settings`) and switches it on
  again at the next start. OFF AT EVERY START must clear that for our
  entries and leave the codes the user typed there.
- It says that some cheats need a restart to be switched off.
- Arcade: the file goes to `/fbneo/cheats/<rom>.ini` in the emulator's file
  system before the game starts, at the same moment and place as
  `hiscore.dat` (`writeHiscoreDat` in `emulatorAdapter.js`). The core then
  lists each cheat among `gameManager.getCoreOptions()`, one per line:
  `fbneo-cheat-15-dinou-Infinite_Energy_PL1|0 - Disabled; 0 - Disabled|1 - Enabled`.
  The key is the part before the first `|`; the value is a whole choice:
  `gameManager.setVariable('fbneo-cheat-15-dinou-Infinite_Energy_PL1', '1 - Enabled')`.
  It works while the game runs. The key with `|0 - Disabled` left on does
  nothing, without an error.

**Tried with real games** (4.2.3, headless Chrome)

| System (core) | Result |
|---|---|
| SNES (snes9x) | works: Super Mario World, `7E0DBE62` while playing and `14B4-6F07` before the start, both 99 lives |
| NES (fceumm) | works: Super Mario Bros., `07FA:09` stops the last digit of the time |
| Mega Drive (genesis_plus_gx) | works: Sonic 2, `FFFE20:00C8` gives 200 rings, shown when the next ring is taken |
| Arcade (fbneo) | works: Cadillacs and Dinosaurs (`dinou`), Infinite Energy; the same scene without it lost half the energy |
| Game Boy (gambatte) | no effect: Super Mario Land (World), `99D+49C+E62`, `010915DA` with `019961DA`. Whether the codes, the ROM's revision or the core is the reason is not known |
| Master System (smsplus) | no effect: Sonic the Hedgehog, `00D2-4609`, `004-64A-3BE` with `00D2-AA98`. The core may take no cheats **(verify)**; genesis_plus_gx runs the system too |
| Game Boy Color, GBA, Game Gear, PlayStation, DS, PSP, Atari | not tried |

A screen that shows a number only when it changes hides a working cheat: put
the code in before the game starts, or compare with a run without it.

The scripts of these tries and of the comparison are kept on the
maintainer's machine only (`system/mockups/cheats-probe/`, not in git).

**Steps**

- [ ] (a) **The other systems first** (research, no production code): Game
  Boy and Master System again with other games and codes, then the systems
  not tried, each with a code whose effect can be seen. The result is the
  list of systems that show CHEATS.
- [ ] (b) **Mockup** of the CHEATS list in the pause menu (a long list: some
  files have thousands) and of INSTALL CHEATS / CHEATS FOLDER in SETTINGS.
- [ ] (c) **Reading:** a parser for `.cht` and one for the names in `.ini`
  (headings, placeholders, memory cheats, `include`), with tests on small
  files written for them, not copied from the sources.
- [ ] (d) **CHEATS FOLDER:** the setting, the known folder names of libretro
  and FBNeo (also one level down), the index of names, matching, and an
  endpoint that gives one game's cheats.
- [ ] (e) **In the player:** the adapter's two ways (codes, FBNeo options),
  feature-detected and in the EmulatorJS contract; the pause menu's list;
  off at every start.
- [ ] (f) **Saves:** the CHEATS mark on save states; the arcade scores as
  decided below.
- [ ] (g) **INSTALL CHEATS:** both downloads with progress, cancel and
  remove, into `runtime/`; the sources and their licence named on the
  screen and in the guide; the two addresses added to
  [security.md](security.md) and the guide's privacy page.
- [ ] (h) LIBRARY HEALTH: how many games have cheats. Guide, README,
  CHANGELOG, tries in Chrome, Safari and with a gamepad.

**Still to decide** when the topic starts

- Arcade scores made with a cheat on: kept, or not written to disk
  (recommended: not written).
- Battery saves made with a cheat on cannot be told apart afterwards; a
  line in the guide is recommended, no mark.
- Whether cheats can also be seen in the GAME MENU before the game starts
  (some work only from the start); recommended: the pause menu only at
  first, with RESTART THE GAME where a cheat needs it.

### Extra media

- [ ] The gamelist's `fanart`, `boxback`, `manual` (PDF) and `titleshot` in a
  MEDIA section of the GAME MENU (a PDF opens in a new tab); ES-DE's media
  folders.

### Attract mode (mockup)

Moved here from the unscheduled ideas (maintainer, 2026-12-20).

- [ ] After some time without input the launcher shows preview videos of
  random games, large, one after another, as an arcade does. The videos are
  the ones the gamelists already name.
  - Proposed: Enter or A plays the game shown; any other key, button or the
    mouse only goes back to the launcher, so no game starts by accident.
  - Open: after how long, and whether it is on by default; which games
    (the system shown, all, Favorites); sound; what a library without videos
    shows; never while a game, a screen or a download is open.

## 1.3 — Playing together

Planned with the maintainer on 2026-12-05 as Phase 8 (its 8.1–8.4 are
1.3a–1.3d here); the why is in
[decisions.md](decisions.md#phase-8-plan--multiplayer-2026-12-05).

**The goal:** family members play **the same game together**, co-op or
versus, each with their own controller and, where they want, **on their own
screen**, inside the home network. One computer runs the Lobby240p server
(the library, the saves); the games run in browsers, as today.

**The shape:** a game runs in **one** browser (the host) and the others
join it: first as controllers (1.3b), then as screens that show the host's
picture and sound (1.3c). One game means nothing can drift apart. The other
model, every player running their own copy of the game with the inputs
kept in step (EmulatorJS's own netplay), is an experiment beside it (1.3d).

**Not part of it:** players on the same computer with one pad each (works
since 1.0); an old phone as the server (Android only, through Termux, kept
on a charger; a documentation note at most); play over the internet (only
if it can be made safe, an open question).

Order: 1.3a → 1.3b → 1.3c; 1.3d after 1.3b, when the relay exists. The
secure context question needs no code and can be answered while 1.2 is
being built.

### 1.3a LAN access (opt-in)

Other devices on the home network (a laptop, an iPad) open the Lobby240p on
the server computer and play there, the game running on that device; the
saves land in the server's `saves/`, so a game started on the iPad
CONTINUEs on the computer. The base for 1.3b–1.3d.

- [ ] **The secure context question first (research, before any code).**
  `http://192.168.x.x` is not a secure context (`127.0.0.1` is), and a page
  that is not one loses things Lobby240p relies on: cross-origin isolation,
  so `SharedArrayBuffer` and with it threaded cores (PSP needs them; see
  [security.md](security.md) for the COOP/COEP headers); in some browsers
  the Gamepad API; possibly parts of WebRTC (1.3c). **Verify** in Chrome,
  Safari (macOS and iPadOS), Edge and Firefox what works over plain HTTP.
  Then choose: (a) plain HTTP, with the losses documented; (b) local HTTPS
  with a certificate Lobby240p makes for itself (Node has no built-in
  certificate maker: the `openssl` command where present, or a small DER
  writer with `node:crypto`; every device trusts it once); (c) another way
  the research finds.
- [ ] `server.lan` setting, **off by default**. When on, the server also
  binds to the LAN interface, and the screen shows the address and a QR
  code for it.
- [ ] **Pairing:** a short code shown on the server's screen; a paired
  device gets a token. Roles: player (browse, play, its saves) and admin
  (SETTINGS, LIBRARY HEALTH, installs); the server's own browser is always
  admin.
- [ ] The security boundary grows from loopback to the LAN: the Host and
  Origin checks, CSRF on every write, no LAN access to `/api` routes that
  change the system without the admin role, limits on request rates; a
  security review before release.
- [ ] A clear indicator on every screen while LAN access is on, and a way to
  turn it off from the server.
- [ ] **Touch devices:** EmulatorJS has its own on-screen gamepad for mobile
  devices; iPadOS Safari presents itself as a Mac, so it may not show.
  **Verify** and turn it on for touch screens if needed. Pause and exit
  need a touch way in (no Escape, no Select+Start): an on-screen button.
  A full touch layout for the launcher (scrolling the lists, the help bar)
  is a later, separate item.
- [ ] Performance on the devices that join: the 7.8 measurements, repeated
  on an iPad.
- [ ] **A marquee on a second screen** (small, last; maintainer, 2026-12-20):
  a page for an old phone or tablet that shows the `marquee` picture of the
  game being played, and the game's name where there is none. It only
  looks: no browsing, no input. No list of moves: gamelists have none.

### 1.3b Input from the network

Phones (or other computers) become controllers of a game running
elsewhere: the family plays on one screen, each with their own phone or
pad. The first half of 1.3c.

- [ ] A **WebSocket relay** in `server.js` with Node built-ins (the HTTP
  upgrade and RFC 6455 framing; no dependency). It only forwards messages
  between the devices of one session.
- [ ] **Sessions:** the host (the browser running the game) opens one; the
  screen shows a QR code and a code; a device joins and takes a free
  player slot (2–4; slot 1 is the host's own). Leaving frees the slot.
- [ ] A **controller page** (`/pad`): touch buttons in the running system's
  layout (D-pad, face buttons, Start/Select, shoulders where the system has
  them), big enough for thumbs, with vibration feedback where the phone
  allows it. A computer that joins can use its keyboard or gamepad instead.
- [ ] **On the host:** the player page takes the relayed input and gives it
  to EmulatorJS for that player (`gameManager.simulateInput`, through
  `emulatorAdapter.js`, the one place that touches EmulatorJS internals).
  A device that drops releases every button it held.
- [ ] Who may open the pause menu and leave the game: the host only, or
  every player (open question).
- [ ] Measure the delay from a phone press to the host (the performance
  readout can show it); home Wi-Fi is the target.

### 1.3c Screen streaming

Each player sees the game on their own screen. The game still runs once,
on the host; its picture and sound go to the others, their input comes
back through 1.3b.

- [ ] **Video:** the game canvas (`captureStream`) sent over WebRTC to each
  player that joined; the 1.3b relay carries the connection setup. Inside
  the LAN no outside server is needed (no STUN or TURN).
- [ ] **Sound:** EmulatorJS plays through Web Audio; the adapter routes its
  output into the stream as well.
- [ ] The host can be one player's own computer or a browser on the server
  computer that nobody looks at.
- [ ] A **watch page** for the players who join: the picture scaled to fit
  (pixel art kept sharp where the browser allows), input from the keyboard,
  a gamepad or touch buttons as in 1.3b.
- [ ] Where the shader is drawn: on the host (it travels compressed) or on
  each screen (sharper, but each screen needs WebGL) (open question). Video
  quality and bitrate as settings, if needed.
- [ ] Only the host's game saves; the players who join cannot save or load
  states.
- [ ] **Measure** the delay from a press to the picture on a joined screen
  (the target is 100 ms or less in the home network) with the systems of
  7.8, and the load on the host computer.

### 1.3d Netplay experiment (EmulatorJS's own netplay)

Every player runs their own copy of the game; only the inputs travel.
Sharper picture and little traffic, but the copies can drift apart.
**An experiment: it stays if it does better than 1.3c for some games, or it
is dropped.**

- [x] What EmulatorJS 4.2.3 does (read from its `emulator.min.js`,
  2026-12-05): a socket.io client connects to `config.netplayUrl` (by
  default `netplay.emulatorjs.org`, which Lobby240p never uses); the room
  owner keeps the game in step, sending its state when a player joins;
  another player's input is scheduled about 10 frames ahead (about
  170 ms); a player that falls behind pauses briefly. The menus for rooms
  are EmulatorJS's own.
- [ ] A **local relay** speaking the part of the socket.io protocol
  EmulatorJS uses (Engine.IO 4 / Socket.IO 5, with Node built-ins, on the
  1.3b WebSocket), tried first as a prototype outside the repository.
- [ ] Every player needs the same ROM (a hash check, as in Phase 6) and the
  same EmulatorJS version and core (Phase 4).
- [ ] **Measure** against 1.3c with the same games: the felt delay, how often
  and how soon the copies drift apart, per core.
- [ ] Decide with the maintainer: keep it as a choice per game or system,
  or drop it; record the per-core results in [emulatorjs.md](emulatorjs.md).

**Open questions:** the secure context answer (1.3a); who controls the pause
menu (1.3b); where the shader is drawn (1.3c); whether play over the internet
is ever in scope.

## 1.4 — Local scraping and gamelist editing

Planned 2026-12-05. It reuses the game recognition and the libretro data
of 1.2.

Media made from the user's own games instead of searched on the web, and
every gamelist field editable as in RetroPie and Batocera, **without writing
to `games/`** (the maintainer weighed writing into the library for ES
compatibility and kept it read-only; see
[decisions.md](decisions.md#v1x-plans-2026-12-05)). The plan:

- **An overlay in ES layout.** Edits and captured media live in a
  Lobby240p data area that mirrors `games/` in the Batocera/RetroPie
  layout (`<system>/gamelist.xml`, `<system>/media/images/`,
  `<system>/media/videos/`); the overlay stores only the changed fields
  and new entries. Lobby240p reads the library's gamelist and applies the
  overlay over it. Not `runtime/` (safe to delete, re-downloadable) and
  not `settings/`: a new data area, through `dataStore.js` (its name is an
  open question).
- **Gamelist editor** (an EDIT section in the GAME MENU): every field of
  an entry; the known ones with fitting inputs (rating as stars, stored
  0–1; the release date as a year or a full date, stored
  `YYYYMMDDT000000`; players "1-2"; hidden, kidgame on/off), unknown ones
  as plain text; a game without an entry gets one. A field the overlay
  changes is marked, with "back to the library's value". A gamepad edits
  through the on-screen keyboard, extended with lowercase and
  punctuation.
- **Screenshot capture:** the game runs muted at unlimited fast forward
  (`setFastForwardRatio(0)` in EmulatorJS 4.2.3), shots at several moments,
  the fullest one kept (not black, not one colour). A title shot for every
  game; arcade games reach their attract mode, so in-game shots there.
- **Video capture:** after a fast forward, a real-time recording with
  sound (EmulatorJS's `MediaRecorder` capture); about 15 s per game, so
  for chosen systems or games. ES and Batocera expect MP4; Chrome may only
  record WebM **(verify per browser)**.
- **Capture runs in an open tab** (a CAPTURE screen with a small muted
  game and a progress bar, left running overnight): browsers stop drawing
  in hidden or background tabs, and a headless browser would need a
  dependency.
- **Metadata from libretro-database:** genre, year, players, developer,
  publisher proposed per game; the user confirms before they enter the
  overlay. **Descriptions: undecided** (no open, local source; discuss
  again).
- **Export:** per system or all, a folder ready to copy into an ES-DE,
  Batocera or RetroPie library: the library's `gamelist.xml` with the
  overlay merged in (every unknown field and the order kept) and the new
  media, named the way that system's gamelist already names its media.
  After the user has copied it, a clean-up drops overlay entries the
  library now holds, so they do not hide later changes.

Open questions: the data area's name; how gamelist `favorite`,
`playcount` and `lastplayed` relate to Lobby240p's own Favorites and play
history; descriptions.

---

## Unscheduled future work

- **A computer player (maintainer, 2026-12-11; will be built).** It waits
  for the maintainer's other project; if that is ready before the next
  release starts, its place is decided then. A second
  player driven by the game's memory, like the maintainer's Python project
  for RetroArch: it inserts a coin and joins, then plays from a per-game
  profile (where the game keeps positions, health, the game state, and
  what to press in which situation). In Lobby240p it would run inside the
  player page, beside EmulatorJS: read the RAM every frame, decide, and
  press player 2's buttons through `simulateInput` (several at once, e.g.
  A+B specials; no network between them). Profiles are data (JSON:
  addresses, conditions, button sequences), never code that runs. The
  profiles come from the other project, ready by then.
  - [ ] **A probe first (research, no production code):** whether the
    EmulatorJS 4.2.3 cores expose their RAM to the page (libretro's
    `retro_get_memory_data` among the core's exports, read from the
    module's heap); then, for one arcade game (FBNeo) and one console
    game, whether the addresses the other project found in RetroArch show
    the same values here (RetroArch reads through the core's memory map,
    this would read the system RAM). Write access already exists (cheats).
  - [ ] Then the plan: the profile format, where profiles live (`settings/`
    or beside the games), how a game is matched to its profile, the coin
    and join sequence for arcade games, the performance cost per frame.
  - It needs none of 1.3's network.

- **Safari and a gamepad alone (research).** Safari starts sound in
  the player page only after a click or key there, and the cores wait for
  it, so a game needs one click or key on PRESS START (a known limitation
  of v1.0.0, decided 2026-10-04). If the cores could run before the sound
  starts (RetroArch's `audio_sync = false` is the candidate; EmulatorJS
  4.2.3 does not expose RetroArch settings except a core's own
  `retroarchOpts`, so this would touch its internals), a gamepad could
  start a game silently and the first click or key would add the sound.
  Needs a test per core in Safari. Before
  that, a quick check **(verify)**: whether Safari → Settings → Websites →
  Auto-Play, set to allow all for `127.0.0.1`, lets a gamepad start a game.
  If so, a note in the guide's browser notes is enough.

- **Running without installing Node.js (research).** A real hurdle for
  players who are not technical. A package with Node.js inside, per
  system, looks simpler than a single executable (which needs a build step
  and signing for a clean first start). Both mean larger packages and a new
  release for Node.js's own security fixes.

- **Two pads of the same model** have not been tried together (none at
  hand); a known limitation until then.

- **Scene cards (a strong candidate; maintainer, 2026-12-20).** A save state
  gets a name and is pinned: a favourite boss or level becomes a card that
  starts right there. A pinned state is not overwritten or pushed out by
  later saves, and playing from it leaves it as it was. Needs a mockup.
  Known limit: a state may not load in another EmulatorJS version or core.
  Not part of it: challenges that notice a win or take the time; they need
  the game's memory, which the probe of the computer player (above) looks
  into.

- **Background music** (or never).

- **EmulatorJS CDN.** In AUTO mode a runtime that is not installed loads
  from `cdn.emulatorjs.org` (versioned paths), and the runtime installer
  downloads from there. If the CDN disappears, only installed runtimes keep
  working. A spot check on 2026-09-23 found the CDN's 4.2.3 files
  (loader, emulator, fceumm, snes9x, a core report) identical to the pinned
  manifest. Options if it ever matters: install from the GitHub release
  archive (7-Zip, not readable with Node built-ins), or a mirror.
- **Offline install of versions Lobby240p has no manifest for.** The server
  could derive a manifest the way `tools/build-emulatorjs-manifest.js`
  does and hash what it downloads; such installs are trusted on first
  download (HTTPS), not reviewed, so label them UNVERIFIED. Pairs with
  CHECK FOR NEW VERSIONS.
- **CDN integrity check (low value; only on reports):** Library Health
  could compare a few CDN files of the chosen version with the pinned
  manifest on request; CDN mode cannot verify the cores EmulatorJS fetches
  itself.

- **Integer scale.** Prototyped 2026-09-23 around the console frames
  (since removed, 7.9) and not implemented: no visible difference on a
  Retina display, and it helps least on 1080p where it would matter.
  Revisit only on reports of shimmer or uneven scanlines on 1080p TVs; a new
  study would start from today's plain player (the page or fullscreen).
  The old study, measurements, algorithm and test list are in
  [lessons-and-studies.md](lessons-and-studies.md).

---

## Explicitly out of scope

- Built-in online scraping of metadata/media (a separate optional CLI tool
  may be considered later).
- Accounts, cloud sync, telemetry, social feeds, stores, ROM/BIOS downloads.
- RetroArch-scale configuration breadth.
- Electron/Tauri or any framework/bundler migration.
- Writing to library content (`games/`, or a library folder elsewhere)
  under any circumstances.
- Interface languages other than English.
- Bezels or frames around the game or the previews: the console frames were
  built and removed (Phase 7.9), and "no frames anywhere" was decided
  2026-12-05.
- Sliders for scanlines, curvature and the like: choosing a shader on the
  paused game covers most of it (maintainer, 2026-12-20).
- Translating a Japanese game's screen: it needs large models to download or
  an outside service that gets the picture, against local-first and zero
  dependencies (maintainer, 2026-12-20). A phone's translation app pointed at
  the paused game does it today.
