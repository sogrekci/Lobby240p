# Roadmap

**Covers:** what comes next: the release plan, Phase 7, Phase 8, the
v1.0.0 release gate, unscheduled ideas and what is out of scope.
**Related:** [decisions.md](decisions.md) (what was decided and done
before), [maintenance.md](maintenance.md) (way of working, releases).

This is the working plan. Finished phases move to
[decisions.md](decisions.md); their behaviour is documented in the subsystem
documents.

## Working agreement

- Phases are implemented strictly in order. A phase starts only after the
  previous one is finished, tested and committed.
- Every phase (and Phase 7 sub-phase) begins with a design discussion:
  *what* we build, *how* and *why*. Open questions are answered before
  implementation starts, and the answers are recorded here.
- Items marked **(verify)** depend on third-party behaviour (mostly
  EmulatorJS) that must be confirmed against upstream documentation or
  source before code relies on it.
- When a phase is complete: its checkboxes are ticked, its decisions move to
  [decisions.md](decisions.md), its behaviour is documented in `docs/`,
  user-facing changes go to the README and `CHANGELOG.md`, and the status
  table below is updated.
- Testing has three layers (decided 2026-09-21):
  1. **Phase-end smoke test** in the in-app Chromium browser, every phase.
  2. **Early probes** for browser behaviour a phase's design depends on,
     run at the *start* of that phase with a small probe page in 2–3
     browsers.
  3. **Comprehensive browser test** ([testing.md](testing.md)) once, as the
     v1.0.0 release gate.

**Status legend:** `[ ]` not started · `[~]` in progress · `[x]` done

## Release plan

Decided 2026-09-21, changed 2026-09-23. `v1.0.0` is the
first release (2026-12-12). `v0.9.0` (2026-09-23) is a pre-release milestone
tag on `main`: Phases 3–6 and the console frames.

| Version | Scope |
|---|---|
| **v1.0.0** | Everything except Phase 8: Phases 3–7 and the release gate |
| **v1.x** | Ideas that come up after the Phase 7 scope freeze |
| **v2.0.0** | Phase 8: LAN access, input from the network, screen streaming and a netplay experiment (changes the security boundary and usage model) |

**Scope freeze (2026-09-23):** v1.0.0 is the Phase 7 list as it stands
here; new ideas go to v1.x. The Phase 7 items are still reviewed one by one
(must-have vs. later) when each sub-phase starts. Order: Phase 7 (7.0 →
7.1 → 7.2 → 7.3 → 7.4) → the release gate tests, once → `v1.0.0` → Phase 8 →
`v2.0.0`.

Optional `v0.9.x` tags may mark milestones. `CHANGELOG.md` collects what comes
after a release under `[Unreleased]`. Until v1.0.0, file and API formats
could change without migration guarantees.

| Phase | Theme | Status |
|---|---|---|
| 0–2G | The first launcher: discovery, identity, library state, input, diagnostics, polish | Done |
| 3 | Foundation: risk fixes, writable folders, settings | Done |
| 4 | EmulatorJS runtime: pinning, online/offline, installer | Done |
| 5 | In-page player: frames, shaders, saves | Done |
| 6 | Full BIOS verification | Done |
| — | Console frames and player polish | Done, tagged `v0.9.0` |
| — | Documentation overhaul (`docs/`) | Done 2026-09-26 |
| 7 | Library & personality: 7.0 interface shell done (2026-09-28), 7.1 virtual system cards done (2026-09-30), 7.2 library done (2026-10-01), 7.3 personality and UX done (2026-10-02), 7.4 a complete v1 done (2026-10-02), 7.5 fixes from the first test round done (2026-10-04) | Done, part of v1.0.0 |
| — | v1.0.0 release gate | Done 2026-12-12 |
| 8 | Multiplayer: LAN access, input from the network, screen streaming, a netplay experiment (planned 2026-12-05) | v2.0.0 |

---

## Phase 7 — Library & personality

**Goal:** make large libraries easy to browse and strengthen the "personal
arcade" feel.

### 7.0 Interface shell — done (2026-09-28, branch `phase-7.0`)

The settings screen, the GAME MENU, the save picker, the simpler game
panel, the key table with tap-or-hold CONTINUE, the clickable help bar, the
on-screen keyboard and the pause menu. The design and what was built are in
[decisions.md](decisions.md#phase-70--interface-shell-2026-09-26--2026-09-28);
how they work is in [launcher.md](launcher.md), [settings.md](settings.md),
[saves.md](saves.md) and [player.md](player.md).
Left for 7.1: the discovery buttons go with the cards, and L1/R1 ·
PgUp/PgDn become "page through the list".

### 7.1 Virtual system cards — done (2026-09-30, branch `phase-7.1`)

Six collection cards (All Games, Favorites, Last Played, Most Played, Never
Played, Forgotten) in the system carousel replaced the sidebar's discovery
views; each game follows its own system; L1/R1 · PgUp/PgDn page through the
list; SETTINGS → COLLECTIONS. The plan, its decisions (A–H) and what was
built are in
[decisions.md](decisions.md#phase-71--virtual-system-cards-2026-09-29--2026-09-30);
how they work is in [library.md](library.md#collection-cards) and
[launcher.md](launcher.md). Left for later: genre collections (v1.x, see
[unscheduled future work](#unscheduled-future-work)), the
Custom Collections card (with 7.2), logos for Most Played and Forgotten
(7.3 or after).

### 7.2 Library — done (2026-10-01, branch `phase-7.2`)

Sorting (one global `list.sort`), filters per card, A–Z jump and SEARCH ALL
GAMES in the GAME MENU's LIST (O); custom collections as carousel cards;
1G1R grouping (off by default). The plan, its decisions (A–D) and what was
built are in
[decisions.md](decisions.md#phase-72--library-2026-09-30--2026-10-01);
how they work is in [launcher.md](launcher.md#the-list-sort-filters-az-search)
and [library.md](library.md#custom-collections).

**Later (v1.x, was 7.2d):**

- [ ] Extra media: the gamelist's `fanart`, `boxback`, `manual` (PDF) and
  `titleshot` in a MEDIA section of the GAME MENU (a PDF opens in a new
  tab); ES-DE's media folders.
- [ ] Recently added: a sort by file mtime (document its limits: copying
  a file changes it).

### 7.3 Personality & UX — done (2026-10-02, branch `phase-7.3`)

Interface sounds made in code, STATISTICS (T) with monthly totals in the
library state (schema 4), the search grid, the grid view (`list.view`) and
virtual lists that keep a 40,000-game card fast. The plan, its decisions
and what was built are in
[decisions.md](decisions.md#phase-73--personality-and-ux-2026-10-01--2026-10-02);
how they work is in [launcher.md](launcher.md) and
[library.md](library.md#statistics).

**Later (v1.x):** background music (or never), attract mode. The shortcut
help overlay was dropped (the help bar does that job); a general grid view
became 7.3d.

### 7.4 A complete v1 — done (2026-10-02, branch `phase-7.4`)

BIOS ZIPs assembled in memory from loose files, a folder or other names;
the demo library (installed into `runtime/demo/`, offered when the library
is empty, PLAY showing the preview video in the frame); the EmulatorJS core
per system and game, with installs that follow the chosen cores and
versions. The plan, its decisions and what was built are in
[decisions.md](decisions.md#phase-74--a-complete-v1-2026-10-02); how they
work is in [bios.md](bios.md#assembly-from-loose-files),
[library.md](library.md#the-demo-library) and
[emulatorjs.md](emulatorjs.md#choosing-a-core).

### 7.5 Fixes from the first test round — done (2026-10-04, branch `phase-7.5`)

The first release-gate round with a large archive and an arcade stick:
gamepad fixes around EmulatorJS 4.2.3 (a pad seen before the game
started, a pad at browser index 1), the sticks as the D-pad on digital
systems, Select+Start without a hold, L1/R1 changing the system
everywhere, 1G1R and A–Z fixes, three fullscreen-on-launch choices, new
collection card defaults, and Safari's click-or-key rule recorded as a
known limitation. The plan, the findings and what was built are in
[decisions.md](decisions.md#phase-75--fixes-from-the-first-test-round-2026-10-03--2026-10-04).

### 7.6 Fixes from the second test round — done (2026-11-14, branch `phase-7.6`)

Three faults from the second round (2026-10-21): PSX playlists load their
discs (and a game of several discs starts), a long grid no longer goes
blank, and the DS core rule shows at every level. Merged before the
maintainer's tests, which run with the next steps. The plan, the findings
and what was built are in
[decisions.md](decisions.md#phase-76--fixes-from-the-second-test-round-2026-11-14).

### 7.7 Small usability fixes — done (2026-11-29, branch `phase-7.7`)

A shorter Escape hold, a pause menu that walks every item and returns to
GAME ONLY, a preview that waits 0.4 s, CONTINUE for saves of another
version or core, status colours, install progress bars and brighter shader
previews. The plan and what was built are in
[decisions.md](decisions.md#phase-77--small-usability-fixes-2026-11-29).

### 7.8 Latency and performance — done (2026-12-04, branch `phase-7.8`)

A performance readout and a threads setting, then the maintainer's
measuring round (Arcade 60 everywhere; SNES and DS lose a little to
crt-geom; PlayStation a steady 60 only without the frame; PSP 40–60 whatever
the setting; threads and WebGL 2 no help). The decisions it led to were
built in 7.9 and 7.10. Details:
[decisions.md](decisions.md#phase-78--latency-and-performance-2026-11-29--2026-12-04).

### 7.9 A player without frames — done (2026-12-04, branch `phase-7.9`)

The game fills the window; the frames and everything built for them are
gone; the popup has a pause menu of its own. Details:
[decisions.md](decisions.md#phase-79--a-player-without-frames-2026-12-04).

### 7.10 Follow-ups to 7.9 — done (2026-12-04, branch `phase-7.10`)

The light crt-zfast as the default shader (crt-geom for the 8-bit
consoles), no white frame around the list, logos for Most Played and
Forgotten. Details:
[decisions.md](decisions.md#phase-710--follow-ups-to-79-2026-12-04).

**Next, in this order (maintainer, 2026-12-05):**

1. **Type and gradients — done (2026-12-05, branch `type-and-gradients`).**
   Chosen by the maintainer from a local mockup: grid tile texts in the
   pixel font at a sharp 8 px, PLAY in the pixel font, the accent gradient
   mostly the darker red. Everything else (the list, the other screens, the
   glows) stays as it was. Details:
   [decisions.md](decisions.md#type-and-gradients-2026-12-05).

   - **Then the help bar: 16 px, in pages that follow the selected game —
     done (2026-12-05, branch `help-bar-pages`).** Chosen
     by the maintainer from local mockups (2026-12-05) over 14 px, two rows,
     a marquee, and "the items that fit + MORE". Today the strip is 26 px
     high with 8 px text, and the main screen's list (1338 px with a game's
     saves) is cut off in windows narrower than that.
     - **Text 16 px** (the next sharp size of the pixel font), one row,
       centred as today; the strip becomes about 40 px high everywhere.
     - **Pages.** A strip that does not fit shows its items in pages: the
       first for 8 s, the next for 4 s, with a short fade (none with reduced
       motion); "1/2" at the right. Pages do not turn while the pointer is on
       the strip. A new screen starts on page 1; a new game keeps the page.
     - **The main screen (list and grid) follows the selected game.** Page 1
       is a fixed core, SYSTEM · SEARCH · GAME MENU, a thin divider, then
       what fits the game: with saves PLAY · CONTINUE · HOLD SAVES; without
       saves PLAY · FAVORITE · SETTINGS; a favourite without saves PLAY ·
       SETTINGS; a game that cannot start (no core, BIOS or EmulatorJS)
       SETTINGS · LIBRARY HEALTH; no game SETTINGS. Page 2 holds the rest,
       then SURPRISE, LIST, STATISTICS and the direction hints. A favourite's
       item reads UNFAVORITE. The strip changes 0.3 s after the selection
       rests, so holding an arrow does not make it flicker.
     - **Other screens** keep their items, at 16 px; where a window is too
       narrow the last items go to a next page, but BACK / CLOSE stays on
       page 1.
     - **Keys:** SYSTEM shows PGUP/PGDN only (`,` `.` still work and stay in
       the docs). LIBRARY HEALTH (H) is new in the strip; LIST, STATISTICS
       and LIBRARY HEALTH have no gamepad key and show for the keyboard only.
     - Details: [decisions.md](decisions.md#the-help-bar-in-pages-2026-12-05).
2. **Faster moves in large grids (and lists): hold to jump — done
   (2026-12-05, branch `grid-fast-moves`).** From the
   second test round (2026-10-30: "with many games the grid is not fast
   enough; holding ↓ could scroll much faster; jumping letter by letter
   could be considered"). Today a held ↓ moves one row every 0.115 s after
   0.36 s (gamepad), about 8.7 rows a second: ALL GAMES (21,489 games,
   7,163 rows of 3) takes some 14 minutes to its end. A grid has no paging
   (L1/R1 change the system; the triggers are CONTINUE and SEARCH), and the
   gamepad's letter jump takes R2, JUMP and a letter. Plan (maintainer,
   2026-12-05):
   - **Hold ↑ / ↓:** the first 1.2 s move a row (a game in a list) as today;
     after that each step jumps to the next group, 4 jumps a second, until
     the key is released. ↑ goes to the start of the current group, then
     of the previous one. A list and a grid, the keyboard and the gamepad
     (D-pad and sticks) alike; the mouse keeps its wheel and scrollbar.
   - **Groups follow the sort:** NAME and LIST ORDER the first letter
     (digits and others as `#`); YEAR the year; RATING, LAST PLAYED, PLAY
     COUNT, PLAY TIME, and LIST ORDER on the history cards (Last Played,
     Most Played, Forgotten), 1 % of the list. A jump moves at least one
     screen of games, so a list in no particular order (a gamelist sorted
     badly) does not slow it down. About 7 s to the end of ALL GAMES.
   - **The label is the main thing on the grid while jumping:** the list
     is dimmed (a 75 % dark veil) and the letter stands in its middle in
     the pixel font, white, at 256 px; a year or a percentage at 112 px
     (maintainer: a faint letter could not be read; 192 px if 256 is too
     big). It goes 0.6 s after the last jump.
   - **Only in long lists:** a list of 250 games or fewer (the list on
     screen, after a search) keeps moving row by row while held, with no
     label (maintainer: on PSP's 4 games it showed the last letter at once,
     and on 50-106 games the plain move had nearly reached the end before
     the jump began).
   - **No help bar hint** (the maintainer: holding ↓ to reach games further
     down shows it). **Home / End** (keyboard) select the first / last
     game.
   - The preview waits for the selection to rest as today, so jumping does
     not start videos and sounds.
   - Details: [decisions.md](decisions.md#hold-to-jump-2026-12-05).
3. **A gamepad session:** one local test page (not in the repository) that
   logs the clone Pro Controller's buttons and axes and which pad becomes
   which player; then the clone Pro Controller fix and the same-computer
   multiplayer round below. Plan (maintainer, 2026-12-05):
   - **3a. The test page** (`system/mockups/gamepad.html`, local), run in
     Chrome and Safari: every pad the browser sees (index, name with vendor
     and product, mapping, button and axis counts), the buttons and axes
     live, a log of connections and presses to copy, and a real game in the
     player page with EmulatorJS's players and the pad Lobby240p listens
     to.
   - **Pads:** the clone Pro Controller (Bluetooth and, for comparison,
     USB), the 8BitDo Arcade Stick (in PC mode, and in Switch mode, where
     it presents itself as a Pro Controller: if it works there the
     browsers read the Pro Controller and the fault is the clone's), a
     DualShock 4, and a pair of original Joy-Cons (left and right, two
     different models). There are no two pads of the same model, so that
     check of the round below becomes a known limitation unless the
     Joy-Cons show the same name.
   - **Player 1 alone drives the launcher** (and the splash, the popups and
     the pause menu), as today: the first pad with the standard mapping.
     The other pads play only in the game.
   - **3b. Fixes** follow the findings, as a small sub-phase of their own:
     a mapping for the clone if the browsers see its buttons, otherwise a
     note in the README (how to pair it) and a known limitation.
   - **Findings (2026-12-05, Chrome and Safari):** the clone Pro Controller,
     the DualShock 4 and the arcade stick in PC mode work in both browsers
     over Bluetooth and USB, with the standard mapping: no fix needed for
     the clone. Chrome does not show the arcade stick in Switch mode
     (Safari does); macOS takes the Home button (it opens its games app).
     **Player 2 never moved:** EmulatorJS (4.2.0-4.2.3) gives player 2 its
     pad but maps no buttons for players 2-4, so their input reaches
     nothing. Same-computer multiplayer has never worked.
   - **Fix (maintainer, 2026-12-05):** when a game starts, players 2-4 with
     no pad mapping get a copy of player 1's pad mapping, read from
     EmulatorJS's own defaults; the keyboard stays player 1's alone, and a
     mapping set in EmulatorJS's menu is kept. One pad plus the keyboard
     (both player 1) is discussed after the round.
   - **Second round (maintainer, 2026-12-05):** two players work on every
     system tried (NES, arcade, a 16-bit console, PSX). Two fixes:
     EmulatorJS's controls menu showed player 2 empty although it played
     (it draws the mapping before Lobby240p's copy: redraw it after the
     copy); and in PSX (Tekken 3) the sticks did nothing, only the D-pad:
     the PSX core starts with the digital pad, so the sticks press the
     D-pad there too, as on the other systems without an analog stick. Both
     verified by the maintainer in the real launcher, with player 1 alone
     driving it.
   - **Joy-Cons (2026-12-06):** each is a small sideways pad (− or + is
     Start, no Select). Safari shows them without the standard mapping:
     they play in games (EmulatorJS reads the buttons by number) but do not
     drive the launcher. Chrome shows them as standard but reads them only
     every 3 seconds. A Joy-Con connected before a DualShock 4 became player
     1, while the launcher and the pause menu listened to the DualShock 4.
     **Fix (maintainer):** pads that appear together get the first players
     with the standard mapping first (at the game's start, and in Safari at
     the first press in the game, when all pads appear at once); the
     Joy-Con notes go to the README's browser notes. Verified by the
     maintainer in Safari: EmulatorJS made the Joy-Con player 1, and 50 ms
     later the DualShock 4 was player 1 and its Select chose the game mode.
4. **The EmulatorJS work of the release gate:** CHECK FOR NEW VERSIONS, the
   compatibility check, a more visible offline install (see the
   [release gate](#v100-release-gate)). Plan (maintainer, 2026-12-06):
   - **Found on GitHub (2026-12-06):** no stable release after 4.2.3 (July
     2025); 4.3.0-pre (May 2026) is a pre-release with changes likely to
     break Lobby240p (ES6 modules, new start detection and save state
     reading, cores not interchangeable). Tags carry a "v" (`v4.2.3`). The
     reference stays 4.2.3 for v1.0.0.
   - **4a. The compatibility check,** first:
     `node tools/check-emulatorjs.js <version>` looks for every name
     Lobby240p relies on (the `EJS_*` options and callbacks in `loader.js`;
     the adapter's EmulatorJS members, the gamepad labels and the update
     check URL in `emulator.min.js`), listed once in
     `system/data/emulatorjs-contract.json`, in an installed runtime or,
     if not installed, from the CDN (read in memory, nothing written). A
     test keeps the list in step with the code. First runs: 4.2.3 and
     4.3.0-pre.
   - **4b. CHECK FOR NEW VERSIONS:** a SETTINGS → EMULATORJS row; on
     request only, the server reads GitHub's release list and keeps it in
     `runtime/`; stable releases newer than the reference join the version
     list as UNTESTED, playable from the CDN (offline install MANUAL: no
     manifest). Pre-releases are left out. Done 2026-12-06:
     `system/emulatorjsReleases.js`, `POST /api/runtime/releases`, the row
     NOT CHECKED / NONE NEWER / *n* NEW; the first real check found none
     newer than 4.2.3 (4.3.0-pre left out).
   - **4c. A more visible offline install:** from a mockup of today's
     screens (`system/mockups/offline.html`: (a) a source badge on every
     game, (b) a summary row in SETTINGS, (c) a one-time question after a
     game from the CDN). Maintainer (2026-12-06): **only (b)**; no badge,
     since badges stay for errors and warnings. Plan:
     - the first row of SETTINGS → EMULATORJS (global level):
       **OFFLINE AND VERIFIED** · *n* OF *m* SYSTEMS with a bar, counted as
       LIBRARY HEALTH counts OFFLINE READY (one shared function);
     - its help says what the difference is (verified file by file with
       SHA-256 and no internet needed, or loaded from the CDN unverified)
       and what ENTER downloads;
     - ENTER runs the first global install row that is not done yet
       (INSTALL MY SYSTEMS, then INSTALL <version> FOR MY GAMES; a MANUAL
       row explains itself); with everything ready, or only systems that
       no install can fix (no core in their version), it says so;
     - hidden while an install runs (the INSTALLING row shows the
       progress) and with no systems to count.
     Done 2026-12-06.
   - Network requests while building them (maintainer's approval): GitHub's
     release list and 4.3.0-pre's files from the CDN.
5. The release gate tests. Two full rounds are done (2026-10-03 on a Mac in
   Chrome and Safari with an 85 GB archive; 2026-10-21 on a Mac and on
   Windows in Chrome, Edge and Safari) and every feature since was tried
   live, so the maintainer decided (2026-12-06) on a short round instead
   of a third full one:
   - the core matrix in [testing.md](testing.md#core-matrix-emulatorjs-423)
     filled from the maintainer's play (every system of the library);
   - 7.6a: Metal Gear Solid's two discs and the disc change (Chrome,
     Safari);
   - on Windows, from a copy of the project without `games/`: 7.6b (the
     grid), the directory junction and the renamed folder
     ([testing.md](testing.md#filesystem-windows)), and what came after
     the 2026-10-21 round (7.7's type and help bar, 7.8's THREADS and
     performance readout, hold to jump, the gamepad fixes, OFFLINE AND
     VERIFIED, CHECK FOR NEW VERSIONS) in Chrome (the maintainer, 2026-12-11: the
     live tests on Windows were all in Chrome; Edge was not tested);
   - memory over repeated launches (testing.md, launcher item 11);
   - Firefox: not tested; the README says so.
   Results (2026-12-06), all passed: on Windows 7.6b, everything after
   2026-10-21, the directory junction and the renamed folder (the copy ran
   as `Lobby240p-main`); 10 launches and exits in a row (Mega Drive)
   without a problem. Found and fixed during the round: PlayStation games
   of several discs stayed black (Metal Gear Solid, Parasite Eve II:
   EmulatorJS reinserted disc 1 while the console started; Metal Gear
   Solid starts after the fix) and the system name flashed before its
   logo. Done.
6. The README rewrite (with a note on the macOS Share button), the known
   limitations, `v1.0.0`. Plan (maintainer, 2026-12-11):
   - **Three layers.** `README.md` is for users: what Lobby240p is,
     screenshots, a quick start (install, put games in, start, play), the
     basic features in a few sentences each, links. A new `guide/` folder
     is the user guide: every feature the README has today gets a page
     written for users (library layout, gamelists and media, BIOS,
     controls, settings, saves, collections, EmulatorJS and the offline
     install, browser notes, troubleshooting, known limitations). `docs/`
     stays the technical documentation, linked from the README once.
   - **Screenshots wherever they help** (maintainer: not a dull README),
     taken by Claude in the browser pane from the maintainer's own
     library: its media come from ScreenScraper like the demo's, under the
     same CC BY-NC-SA notice, credited in the README and
     `docs/legal/`. Frames of commercial games playing are used too
     (maintainer: Lobby240p competes with no rights holder). Playing for a
     screenshot writes play history, so `settings/library-state.json` is
     backed up first and put back afterwards.
   - **The pause menu and fullscreen** (maintainer's report and plan,
     2026-12-11; branch `pause-menu-fullscreen`). In Safari a fullscreen
     popup game could not open its pause menu: the first Escape leaves
     fullscreen, a browser rule the page cannot change; and nothing in a
     popup said how to reach the menu. (a) Leaving fullscreen while a game
     plays (Escape or any other way not started from Lobby240p's menu)
     opens the pause menu, in the page and in the popup; the popup's menu
     gets FULLSCREEN too. The popup's fullscreen becomes Lobby240p's own,
     on the whole page, so the menu and hints show in it (EmulatorJS's
     fullscreen covered only the game); a browser that refuses it at the
     start (no click or key yet) gets it at the first click or key.
     EmulatorJS's own fullscreen button is hidden, since it hid the pause
     menu. (b) The popup shows "HOLD ESC OR PRESS SELECT+START FOR THE
     PAUSE MENU" when the game starts and when the mouse moves, with a ✕
     that opens the menu (a mouse alone could not). (c) The page's hint
     said "TO EXIT" for the same menu: now "FOR THE PAUSE MENU". Done
     2026-12-11 (tests; in a real browser the popup's hint, ✕ and menu,
     and a fullscreen exit simulated in the page, since neither the test
     browser nor headless Chrome grants fullscreen). The maintainer tried
     it in Safari and Chrome (2026-12-11): it works.
   - **An icon, a manifest and a social preview** (maintainer, 2026-12-11;
     branch `icons`). Lobby240p had no icon at all (a blank tab icon, a
     404 for `/favicon.ico`). Three pixel drafts (a CRT television with a
     synthwave sunset, an "L" monogram, a sunset over a grid); the
     maintainer chose the television. Drawn as a 32×32 pixel map in
     `tools/icons.js` (zero dependencies: it writes the SVG, PNG and ICO
     files itself), with a simpler 16×16 drawing for the smallest favicon.
     Files in `system/img/icons/` (no SVG favicon: a browser would draw
     the 32-pixel picture at 16 and blur it): `favicon.ico` (16, 32,
     48), the 180 px Apple touch icon, 192 and 512 px icons and a maskable
     512 for the web app manifest (`system/manifest.webmanifest`), so the
     browser can install Lobby240p as an app with its own window and icon
     (the server must be running). `/favicon.ico` is served too. A start
     script cannot carry an icon (a `.bat` has none of its own, a
     `.command`'s is lost in git and ZIP, and an `.app` or `.exe` wrapper
     means signing warnings or a build step). The GitHub social preview
     (1280×640) is uploaded by the maintainer in the repository settings
     at the release. Done 2026-12-11: the social preview's source is
     `tools/social-preview.html`, the picture `docs/brand/social-preview.png`.
   - **Known limitations** in `guide/` and in the 1.0.0 entry of
     `CHANGELOG.md`, replacing the outdated 0.9.0 list. Done 2026-12-11
     (branch `changelog-1.0`): the *Unreleased* entry rewritten as the
     1.0.0 notes, grouped by topic, with a short limitations list that
     points to guide/limitations.md; it stays *Unreleased* until the tag.
   - **Then** `CHANGELOG.md` dated 1.0.0 and the `v1.0.0` tag. Nothing is
     pushed before the release (maintainer).
   - **An independent code review** (Codex, Antigravity) comes last,
     before the release, in parts by risk: security (server, paths, data
     store, API input), data integrity (saves, settings, library state),
     the EmulatorJS adapter, the launcher scripts. Claude checks every
     finding, fixes the real ones on branches with tests. The briefs to
     paste are in [code-review.md](code-review.md) (2026-12-11).
     Part 1 (security): closed 2026-12-11 after four rounds of fixes on
     branch `review-1-security` (see decisions.md). Part 2 (data
     integrity): closed 2026-12-11 after three rounds of fixes on branch
     `review-2-data` (one active launcher tab and server revisions, `=` in
     game paths, truthful import and reset messages; the rest known
     limits, see decisions.md). Part 3 (the EmulatorJS adapter):
     closed 2026-12-12 after one round of fixes on branch `review-3-player`
     (the pause menu and LOAD STATE, popup saves, sticks, playlists, the
     loader; see decisions.md). Part 4 (the launcher scripts):
     closed 2026-12-12 after two rounds of fixes on branch
     `review-4-launcher` (held keys, the help bar for the mouse, FAVORITES
     ONLY, the offline count; see decisions.md). All four parts are closed.
   - **How users get it** (maintainer, 2026-12-11), after the code review
     and before the tag (command, README link and "Updating" done 2026-12-12
     on branch `release-1.0`, also original figures in the splash picture,
     see decisions.md; a trial ZIP started on macOS and Windows 2026-12-12):
     - A user ZIP, `Lobby240p-<version>.zip`, attached to the GitHub
       release: the contents of "A user package" in
       [maintenance.md](maintenance.md#a-user-package), made from the tag
       with one `git archive` command (no build step; nothing personal can
       slip in). GitHub's own "Source code" archives stay, and `git clone`
       for those who want the whole repository.
     - The command and the upload (`gh release create`, with the
       maintainer's OK on release day) are written in maintenance.md.
     - The README's "Download Lobby240p" step links to the release page.
     - The ZIP is tried before the release: unpacked with Finder on macOS
       (`start.command` starts with a double-click, after the first-run
       Gatekeeper question the guide describes) and with Explorer on
       Windows (`start.bat` keeps its CRLF lines and starts).
     - **Updating** gets a section in the user guide (none yet): unpack
       the new version and move `games/`, `settings/`, `saves/` and
       `runtime/` from the old folder into it.

Dropped: frames around the launcher's video preview (maintainer,
2026-12-05: no frames anywhere from now on). Genre collections went to
[unscheduled future work](#unscheduled-future-work) (v1.x).

**Same-computer multiplayer (before v1.0.0, maintainer 2026-12-05).** Two to
four players on one computer, one screen, each with a gamepad (or one on the
keyboard). EmulatorJS supports four players and the adapter hands pads to
players in order ([emulatorjs.md](emulatorjs.md)), but Lobby240p has never
been tried with more than one pad. Not a new feature: a test round, and
fixes for what fails. To try, in Chrome and Safari, in the page and in the
popup:

- [x] Which pad becomes which player: pads connected before the launcher
  opens, before the game starts, during the game; a pad that disconnects
  and comes back (does it keep its player?). Done 2026-12-05 in Chrome and
  Safari with Mario Bros. (NES), after the player 2 fix: two pads connected
  before the game play together, a pad connected during the game joins,
  and a pad that disconnects and comes back gets its player again.
- [x] A two-player game per system type (arcade, a 16-bit console, PSX) with
  two pads: done 2026-12-05 (Tekken 3 with the sticks after the PSX fix).
- [x] One pad plus the keyboard: both are player 1. Kept (maintainer,
  2026-12-06): EmulatorJS's controls menu moves the pad to player 2 for
  the game (Player 1: Not Connected, Player 2: the pad); the README tells
  how. Verified in Safari with Mario Bros.
- [x] Player 2 cannot drive the launcher (maintainer, 2026-12-05: player 1
  alone does): the help bar, the pause menu (Select+Start on player 1's
  pad), the game menu; and what happens when player 1's pad disconnects.
  Done 2026-12-05: only player 1's Select+Start opens the pause menu; when
  player 1's pad disconnects, the next pad drives the launcher (the first
  pad connected), so the menu stays reachable.
- [x] EmulatorJS's own controls menu shows and changes the player for each
  pad. It shows players 2-4's pad buttons (2026-12-05, after the redraw)
  and moves a pad to another player (2026-12-06).
- [ ] Two identical pads (two of the same model) are told apart. No two
  pads of the same model to try with: a known limitation unless tried
  later. The Joy-Cons (left and right): tried 2026-12-06, see item 3.

Findings go to [player.md](player.md) and the known limitations; fixes are
a small sub-phase of their own.

Each Phase 7 sub-phase updates the documents it touches ([launcher.md](launcher.md),
[settings.md](settings.md), [player.md](player.md),
[saves.md](saves.md) …) in the same change.

---

## Phase 8 — Multiplayer (after v1.0.0)

Planned with the maintainer on 2026-12-05 (the why is in
[decisions.md](decisions.md#phase-8-plan--multiplayer-2026-12-05)).

**The goal:** family members play **the same game together**, co-op or
versus, each with their own controller and, where they want, **on their own
screen**, inside the home network. One computer runs the Lobby240p server
(the library, the saves); the games run in browsers, as today.

**The shape:** a game runs in **one** browser (the host) and the others
join it: first as controllers (8.2), then as screens that show the host's
picture and sound (8.3). One game means nothing can drift apart. The other
model, every player running their own copy of the game with the inputs
kept in step (EmulatorJS's own netplay), is an experiment beside it (8.4).

**Not part of it:** players on the same computer with one pad each need
none of this (a test round before v1.0.0, see Phase 7's "Next"); an old
phone as the server (Android only, through Termux, kept on a charger; a
documentation note at most); play over the internet (only if it can be
made safe, an open question).

Order: 8.1 → 8.2 → 8.3; 8.4 after 8.2, when the relay exists.

### 8.1 LAN access (opt-in)

Other devices on the home network (a laptop, an iPad) open the Lobby240p on
the server computer and play there, the game running on that device; the
saves land in the server's `saves/`, so a game started on the iPad
CONTINUEs on the computer. The base for 8.2–8.4.

- [ ] **The secure context question first (research, before any code).**
  `http://192.168.x.x` is not a secure context (`127.0.0.1` is), and a page
  that is not one loses things Lobby240p relies on: cross-origin isolation,
  so `SharedArrayBuffer` and with it threaded cores (PSP needs them; see
  [security.md](security.md) for the COOP/COEP headers); in some browsers
  the Gamepad API; possibly parts of WebRTC (8.3). **Verify** in Chrome,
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

### 8.2 Input from the network

Phones (or other computers) become controllers of a game running
elsewhere: the family plays on one screen, each with their own phone or
pad. The first half of 8.3.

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

### 8.3 Screen streaming

Each player sees the game on their own screen. The game still runs once,
on the host; its picture and sound go to the others, their input comes
back through 8.2.

- [ ] **Video:** the game canvas (`captureStream`) sent over WebRTC to each
  player that joined; the 8.2 relay carries the connection setup. Inside
  the LAN no outside server is needed (no STUN or TURN).
- [ ] **Sound:** EmulatorJS plays through Web Audio; the adapter routes its
  output into the stream as well.
- [ ] The host can be one player's own computer or a browser on the server
  computer that nobody looks at.
- [ ] A **watch page** for the players who join: the picture scaled to fit
  (pixel art kept sharp where the browser allows), input from the keyboard,
  a gamepad or touch buttons as in 8.2.
- [ ] Where the shader is drawn: on the host (it travels compressed) or on
  each screen (sharper, but each screen needs WebGL) (open question). Video
  quality and bitrate as settings, if needed.
- [ ] Only the host's game saves; the players who join cannot save or load
  states.
- [ ] **Measure** the delay from a press to the picture on a joined screen
  (the target is 100 ms or less in the home network) with the systems of
  7.8, and the load on the host computer.

### 8.4 Netplay experiment (EmulatorJS's own netplay)

Every player runs their own copy of the game; only the inputs travel.
Sharper picture and little traffic, but the copies can drift apart.
**An experiment: it stays if it does better than 8.3 for some games, or it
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
  8.2 WebSocket), tried first as a prototype outside the repository.
- [ ] Every player needs the same ROM (a hash check, as in Phase 6) and the
  same EmulatorJS version and core (Phase 4).
- [ ] **Measure** against 8.3 with the same games: the felt delay, how often
  and how soon the copies drift apart, per core.
- [ ] Decide with the maintainer: keep it as a choice per game or system,
  or drop it; record the per-core results in [emulatorjs.md](emulatorjs.md).

**Open questions:** the secure context answer (8.1); who controls the pause
menu (8.2); where the shader is drawn (8.3); whether play over the internet
is ever in scope.


---

## v1.0.0 release gate

Run once after Phase 7, on the release candidate. The discussion queue of
2026-09-23 is closed: console frames (done), aspect ratio and integer scale
(studied, not implemented), EmulatorJS dependencies (the items below),
design decisions (Phase 7.0), documentation overhaul (`docs/`, 2026-09-26).

**EmulatorJS work for v1.0.0** (decided 2026-09-23, outside Phase 7):

- [x] **Save states record their EmulatorJS version and core.** (Done in
  7.0b, 2026-09-28; see [saves.md](saves.md#compatibility-of-states).) A state is
  a core memory snapshot: another core version, or another core, often
  cannot load it, and today `index.json` does not say what made it (a
  version switch makes CONTINUE start the game afresh without a word). Add
  `ejsVersion` and `core` to each state entry; mark states made by another
  version/core in the save lists ("saved with 4.2.3 / snes9x") and let
  CONTINUE pick the newest compatible one. Older entries without the
  fields count as the reference version. File format change, so before the
  v1.0.0 format freeze. SRAM (`.sav`) files are portable and need nothing.
- [x] **CHECK FOR NEW VERSIONS** row in SETTINGS: on request only (no
  background network access), read the GitHub releases of
  EmulatorJS/EmulatorJS; a newer version joins the version list labelled
  UNTESTED, usable through the CDN at once (offline install stays MANUAL
  unless Lobby240p ships its manifest). Done 2026-12-06 (see
  [emulatorjs.md](emulatorjs.md#check-for-new-versions)).
- [x] **EmulatorJS compatibility check** (`tools/`): given a version, look
  in its `emulator.min.js` / `src/emulator.js` for every name Lobby240p
  relies on and list what is missing. Done 2026-12-06:
  `tools/check-emulatorjs.js` (see [maintenance.md](maintenance.md); the
  checklist for adopting a version is in [emulatorjs.md](emulatorjs.md)).
- [x] Make the offline install (INSTALL MY SYSTEMS) more visible: only it
  is SHA-256 verified, CDN mode is not. Done 2026-12-06: the OFFLINE AND
  VERIFIED row (see [emulatorjs.md](emulatorjs.md#installing-a-runtime)).

**Tests and release:**

- [x] Comprehensive browser test with [testing.md](testing.md): launcher
  checklist, gamepad, and the browser matrix (current Chrome, Edge,
  Firefox, Safari). Two rounds done; the short last round is item 5 of
  the plan above, done 2026-12-06; Firefox is not tested (maintainer,
  2026-12-06). The maintainer runs it (decided 2026-10-02): every
  feature in every browser with the keyboard and with a gamepad, also with
  a large ROM archive.
- [x] Core matrix for EmulatorJS 4.2.3 through both the CDN and the local
  runtime, including a threaded core (PSP) and BIOS-dependent systems.
  Filled 2026-12-06 from the maintainer's play (see
  [testing.md](testing.md#core-matrix-emulatorjs-423)); Sega CD, N64 and
  Lynx are not in their library.
- [x] Memory over repeated launches; Select+Start with a real pad; Safari
  PRESS START in the real launcher. Done: 10 launches in a row
  (2026-12-06, Mega Drive), Select+Start with real pads (2026-12-05),
  Safari's PRESS START (Phase 5, a known limitation in the README).
- [x] Windows: directory junctions under `games/`, renamed project folder.
  Passed 2026-12-06.
- [x] Demo media: **kept as they are** (decision 2026-09-22, after
  reviewing open-licensed homebrew alternatives that did not look right).
  Known limitation to record: in Safari the MP3-audio demo videos
  (`1.mp4`, `4.mp4`, `5.mp4`) play silently.
- [x] Frame review: done 2026-09-23 (see [decisions.md](decisions.md)).
- [x] README user guide: final rewrite with screenshots, matching the
  Phase 7 interface. Done 2026-12-11: a short README for users and the
  user guide in `guide/` (15 pages, 17 screenshots from the maintainer's
  library), checked by `tests/docs-links.test.js`.
- [x] Fix what is cheap; record the rest as known limitations in the README
  and `CHANGELOG.md`. Done 2026-12-12, with the code review.
- [x] Date the `1.0.0` entry in `CHANGELOG.md` and tag `v1.0.0`
  (2026-12-12).

---

## Unscheduled future work

- **A computer player (after v1.0.0, maintainer 2026-12-11).** A second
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
  - Order against Phase 8 is open; it needs none of Phase 8's network.

- **Safari and a gamepad alone (research, v1.x).** Safari starts sound in
  the player page only after a click or key there, and the cores wait for
  it, so a game needs one click or key on PRESS START (a known limitation
  of v1.0.0, decided 2026-10-04). If the cores could run before the sound
  starts (RetroArch's `audio_sync = false` is the candidate; EmulatorJS
  4.2.3 does not expose RetroArch settings except a core's own
  `retroarchOpts`, so this would touch its internals), a gamepad could
  start a game silently and the first click or key would add the sound.
  Needs a test per core in Safari.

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
- **CDN integrity check (low value, not recommended):** Library Health
  could compare a few CDN files of the chosen version with the pinned
  manifest on request; CDN mode cannot verify the cores EmulatorJS fetches
  itself.

- **Integer scale.** Prototyped 2026-09-23 around the console frames
  (since removed, 7.9) and not implemented: no visible difference on a
  Retina display, and it helps least on 1080p where it would matter.
  Revisit on reports of shimmer or uneven scanlines on 1080p TVs; a new
  study would start from today's plain player (the page or fullscreen).
  The old study, measurements, algorithm and test list are in
  [lessons-and-studies.md](lessons-and-studies.md).

- **Live shader switching in the pause menu (v1.x).** A SHADER row in
  Lobby240p's pause menu that changes the shader while the game runs, so
  the user sees the real effect on their own game (the settings screen
  shows fixed previews, see `tools/shader-previews.js`). EmulatorJS's own
  menu already does this, and the adapter reads the shader in use (7.8's
  performance readout); setting it is a new adapter capability
  **(verify)**. Idea from 2026-09-26.

- **Genre collections (v1.x, planned 2026-12-05).** Cards such as Fighting,
  Beat'em Up or Shoot'em Up across every system, a "2+ Players" card, and a
  LIST genre filter with one set of names. Gamelists cannot be the source:
  many libraries have none, and scrapers name genres differently (the
  maintainer's ScreenScraper lists write one genre three ways). The source
  is libretro-database (CC BY-SA 4.0): `metadat/genre/` (CRC → one of about
  25 genres, the same names on every system) and `metadat/maxusers/`
  (players). Its limits: no sub-genres (Tennis is Sports), and no genre
  files for PlayStation or arcade. Steps:
  (a) a tool turns those files into a compact data file in the repository,
  with the licence noted (a one-time download, with the maintainer's
  approval; about 2.7 MB and 2 MB raw);
  (b) the server identifies each game: by its No-Intro file name, then the
  CRC stored in its zip, then the CRC of the whole file (cached in
  `runtime/`; NES headers to verify; Node 18 has no `zlib.crc32`, so a
  small CRC function); LIBRARY HEALTH shows how many games have a genre;
  (c) the cards drawn like custom collection cards (text, no new logos),
  a setting to show them, the LIST filter on the same names;
  (d) a gamelist's own genre, matched by keyword, where the data has none.
  About the size of 7.2. The maintainer's library (11 gamelists, about
  21,500 games) is a local test bed only: nothing from it is published.

- **Local scraping and gamelist editing (v1.x, planned 2026-12-05; after
  genre collections, whose game identification and libretro data it
  reuses).** Media made from the user's own games instead of searched on
  the web, and every gamelist field editable as in RetroPie and Batocera,
  **without writing to `games/`** (the maintainer weighed writing into the
  library for ES compatibility and kept it read-only; see
  [decisions.md](decisions.md#v1x-plans-2026-12-05)). Plan:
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

- **Themes (v1.x, maintainer 2026-12-05).** An `interface.theme` setting
  that changes only colours: Lobby240p (today's palette, the default), Dark
  and Light, perhaps "follow the system" (`prefers-color-scheme`). First
  every colour becomes a CSS variable (about 150 fixed colours in `es.css`
  and 50 in `player.html` today); each theme is then one set of values.
  Light needs care: the system logos are white (drawn for dark
  backgrounds) and need a CSS filter there, and the status colours (the
  yellow warning) need their own values per theme. The splash picture and
  the game's black stay in every theme. A separate font choice (pixel or
  clean) may follow if the need returns (the v1 type work kept the pixel
  font almost everywhere).

---

## Explicitly out of scope

- Built-in online scraping of metadata/media (a separate optional CLI tool
  may be considered later).
- Accounts, cloud sync, telemetry, social feeds, stores, ROM/BIOS downloads.
- RetroArch-scale configuration breadth.
- Electron/Tauri or any framework/bundler migration.
- Writing to library content (`games/`) under any circumstances.
