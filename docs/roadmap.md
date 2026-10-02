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

Decided 2026-09-21, changed 2026-09-23. No version has been released yet.
`v0.9.0` (2026-09-23) is a pre-release milestone tag on `main`: Phases 3–6
and the console frames.

| Version | Scope |
|---|---|
| **v1.0.0** | Everything except LAN access and netplay: Phases 3–7 and the release gate |
| **v1.x** | Ideas that come up after the Phase 7 scope freeze |
| **v2.0.0** | Phase 8: LAN access and netplay (changes the security boundary and usage model) |

**Scope freeze (2026-09-23):** v1.0.0 is the Phase 7 list as it stands
here; new ideas go to v1.x. The Phase 7 items are still reviewed one by one
(must-have vs. later) when each sub-phase starts. Order: Phase 7 (7.0 →
7.1 → 7.2 → 7.3) → the release gate tests, once → `v1.0.0` → Phase 8 →
`v2.0.0`.

Optional `v0.9.x` tags may mark milestones. Until v1.0.0, `CHANGELOG.md`
collects everything under `[Unreleased]`, and file and API formats may
still change without migration guarantees.

| Phase | Theme | Status |
|---|---|---|
| 0–2G | The first launcher: discovery, identity, library state, input, diagnostics, polish | Done |
| 3 | Foundation: risk fixes, writable folders, settings | Done |
| 4 | EmulatorJS runtime: pinning, online/offline, installer | Done |
| 5 | In-page player: frames, shaders, saves | Done |
| 6 | Full BIOS verification | Done |
| — | Console frames and player polish | Done, tagged `v0.9.0` |
| — | Documentation overhaul (`docs/`) | Done 2026-09-26 |
| 7 | Library & personality: 7.0 interface shell done (2026-09-28), 7.1 virtual system cards done (2026-09-30), 7.2 library done (2026-10-01), 7.3 personality and UX done (2026-10-02), 7.4 a complete v1 planned (2026-10-02) | In progress, part of v1.0.0 |
| — | v1.0.0 release gate | After Phase 7 |
| 8 | Multiplayer: LAN access, then netplay | v2.0.0 |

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
[saves.md](saves.md) and [player-and-frames.md](player-and-frames.md).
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
[launcher.md](launcher.md). Left for later: genre collections (v1.x), the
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

### 7.4 A complete v1 — planned (2026-10-02)

The user wants v1.0.0 complete in the basics and satisfying to use; more
ideas may follow the comprehensive test. Plan agreed with the user on
2026-10-02 (decisions below). One branch `phase-7.4`, one commit per step,
merged when 7.4a–d are done and tested (with the user's OK).

**Steps:**

- [x] **7.4a BIOS from loose files.** EmulatorJS takes one BIOS URL per
  game, so a system that needs several files needs a ZIP (`psx.zip`,
  `nds.zip` …). The server builds that ZIP **in memory** from what
  `games/bios/` holds and serves it (e.g. `/api/bios/pack/psx.zip`);
  nothing is written to `games/`. Sources: the expected ZIP's members,
  loose files, a `games/bios/<system>/` folder, and files with a known MD5
  under another name (`SCPH5501.BIN`), which enter under the expected
  name. A complete ZIP is used as it is; an incomplete one is completed
  from loose files. A one-file BIOS with the right MD5 and another name is
  served under the expected name. A small stored-ZIP writer (no
  dependency), cached until a source file's size or time changes. The
  badge and LIBRARY HEALTH say what was assembled. Verified 2026-10-02:
  EmulatorJS 4.2.3 opened an assembled `snes.zip` (a SNES game started
  with its members in EmulatorJS's file system); NDS and PSX were not run
  (no melonDS in the local runtime; no PSX game at hand) and go to the
  maintainer's test.
- [x] **7.4b The demo library.** The 8 demo gamelists leave
  `games/roms/` (a tracked demo gamelist hides a user's own ROMs of that
  system today) and `games/` becomes wholly the user's.
  - A **pool** in the demo pack, `pool.txt`, in a readable block format:
    every unique entry of the user's gamelists (unique = name + description:
    115 entries, 79 names; a name with several descriptions keeps them
    all), with genre, developer, publisher, year, rating and players.
    Images and videos are not part of an entry.
  - **Install** generates gamelists for **10 systems × 20 games** (the 8
    of today plus **NDS and Game Boy**) into the
    writable `runtime/demo/`: entries are repeated across systems (115 for
    200 places) but a name appears once per system; the picture and video
    of each game are random, chosen once at install. Each demo game has a
    path of its own (`/games/demo/roms/<system>/<name>.zip`, served from the
    demo pack), so Favorites, history, collections and STATISTICS work in
    the demo. **Remove** deletes `runtime/demo/` and the demo's records.
  - A **prompt** after the start screen when the library has no games
    (TRY THE DEMO / NOT NOW / NEVER ASK, with a note on where ROMs go);
    SETTINGS → LIBRARY DATA → DEMO LIBRARY: INSTALL / REMOVE.
  - A system with real games hides its demo; LIBRARY HEALTH suggests
    removing the demo once real games exist.
  - `docs/legal/demo-media-sources.md` follows the new paths.
  - Done: the pack is `system/demo/` (pool, media, placeholder); the server
    maps `/games/demo/roms/` to `runtime/demo/roms/` and `/games/demo/media/`
    to `system/demo/media/`; NEVER ASK is the global `ui.demoPrompt`; REMOVE
    asks for a second Enter. Verified in the browser with an empty test
    archive: the question after the splash, TRY THE DEMO (ten systems, grid,
    pictures and videos), REMOVE (records forgotten, the empty view back).
    Until 7.4c, PLAY on a demo game starts EmulatorJS on the placeholder.
  - Added after review (maintainer, 2026-10-02): REMOVE asks first and,
    when the user has settings of their own, whether to reset them too
    (REMOVE · KEEP MY SETTINGS / REMOVE · RESET MY SETTINGS / CANCEL; the
    reset is RESET ALL SETTINGS with its backup). The demo games' own
    settings lines always go with the demo.
- [x] **7.4c PLAY in the demo.** PLAY looks and works as always; the
  player opens with the chosen layout (GAME PANEL or FULL SCENE) and frame
  (console + TV or CRT TV), but EmulatorJS does not load: the TV shows the
  game's preview video with the CRT effect and a small DEMO label (a retro
  "INSERT CARTRIDGE" test screen without a video). The pause menu and EXIT
  work; SAVE & EXIT and CONTINUE do not appear. A demo launch counts as a
  play (Last Played, Most Played, STATISTICS fill in the demo). Popup mode
  shows the same.
  - Done: `demo=1` + `video` in the player URL; the player imports the
    launcher's CRT module for the video; a demo system skips the BIOS check
    and the runtime gate; demo games have no saves; play time counts from
    the video's start; Safari's sound rule is met by the usual PRESS START
    (the video plays muted until then). Verified in the browser: an arcade
    game in the cabinet and a PlayStation game in the CRT TV (no BIOS
    badge), the pause menu without SAVE & EXIT pausing the video, RESUME,
    EXIT with play time recorded, the test screen.
- [x] **7.4d EmulatorJS per system and game.** The version is already
  settable globally, per system and per game (7.0b); `emulatorjs.md` still
  says "global or per system" and is corrected. New:
  - `emulatorjs.core` (system and game): DEFAULT or one of the cores the
    chosen version has for the system (NDS: melonDS, DeSmuME, DeSmuME 2015;
    PSX, NES, N64, arcade … have several). Today only EmulatorJS's own menu
    can change the core, stored in the browser and invisible to Lobby240p.
  - The offline install counts game-level versions and chosen cores
    (INSTALL MY SYSTEMS, a row for a missing version); today a game-level
    version in OFFLINE mode blocks PLAY and SETTINGS offers no install.
  - The DS frame's core options are melonDS's (`melonds_screen_gap`): the
    frame learns each core's options, or says it lines up with melonDS.
  - Done: `emulatorjs.core` (system and game only) with the version's cores
    as choices; the chosen core goes to the player as `EJS_core` (verified:
    Master System on `genesis_plus_gx` from the installed runtime); a
    missing chosen core blocks PLAY with a badge; INSTALL MY SYSTEMS counts
    chosen cores and game-level versions, a row per other version in use,
    INSTALL THIS GAME. The DS frame says it lines up with melonDS (DeSmuME's
    options could not be verified offline): with another core the DS uses
    the CRT TV and SETTINGS / GAME INFO say why.

**Decisions (user, 2026-10-02):**

- **A.** BIOS ZIPs are built in memory, never written to `games/`; a
  `games/bios/<system>/` folder counts too.
- **B.** The demo pool is `pool.txt` in a block format; unique by name and
  description (115 entries); generated gamelists go to `runtime/demo/`,
  not `games/roms/`; images and videos are random per game.
- **C.** Demo systems: today's 8 (arcade, atari5200, gba, mastersystem,
  megadrive, nes, psx, snes) plus NDS and Game Boy (the user preferred PSX
  to N64; PSX is already one of the 8, so Game Boy).
- **D.** Demo PLAY opens the player with its frame and shows the preview
  video with the CRT effect and a DEMO label instead of EmulatorJS.
- **E.** `emulatorjs.core` per system and game is in v1, with the offline
  install fix and the documentation correction.
- **F.** The help bar stays as it is (a "basic items + MORE" bar was
  proposed and declined).

Each Phase 7 sub-phase updates the documents it touches ([launcher.md](launcher.md),
[settings.md](settings.md), [player-and-frames.md](player-and-frames.md),
[saves.md](saves.md) …) in the same change.

---

## Phase 8 — Multiplayer

### 8.1 LAN access (TODO, opt-in)

- [ ] `server.lan` setting, **off by default**. When enabled, bind to the LAN
  interface in addition to loopback.
- [ ] Access token/pairing (e.g. a code shown on the host screen); LAN clients
  are read-only for settings unless paired as admin.
- [ ] Clear on-screen indicator while LAN access is active.
- [ ] Responsive/touch layout for tablets and TVs.
- [ ] Security review before release (the static boundary was designed for
  loopback only).

### 8.2 Netplay (research → prototype)

- [ ] Research EmulatorJS netplay **(verify)**: it appears to require a
  separate signaling server (`EJS_netplayServer`, reportedly socket.io based)
  with WebRTC between players.
- [ ] Choose an approach that respects the zero-dependency rule:
  (a) run the upstream netplay server as a separate optional component,
  (b) implement the minimal protocol with Node built-ins,
  (c) use a public server (conflicts with local-first; last resort).
- [ ] Order: netplay inside the LAN first, internet play only if it can be
  done safely.
- [ ] Guardrails: both players need the same ROM (hash check, Phase 6
  tooling) and the same pinned core version (Phase 4); document per-core
  netplay compatibility.

**Open questions:** approach (a/b/c); whether internet play is in scope.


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
- [ ] **CHECK FOR NEW VERSIONS** row in SETTINGS: on request only (no
  background network access), read the GitHub releases of
  EmulatorJS/EmulatorJS; a newer version joins the version list labelled
  UNTESTED, usable through the CDN at once (offline install stays MANUAL
  unless Lobby240p ships its manifest).
- [ ] **EmulatorJS compatibility check** (`tools/`): given a version, look
  in its `emulator.min.js` / `src/emulator.js` for every name Lobby240p
  relies on and list what is missing (the list and the checklist for
  adopting a version are in [emulatorjs.md](emulatorjs.md)).
- [ ] Make the offline install (INSTALL MY SYSTEMS) more visible: only it
  is SHA-256 verified, CDN mode is not.

**Tests and release:**

- [ ] Comprehensive browser test with [testing.md](testing.md): launcher
  checklist, gamepad, and the browser matrix (current Chrome, Edge,
  Firefox, Safari). The maintainer runs it (decided 2026-10-02): every
  feature in every browser with the keyboard and with a gamepad, also with
  a large ROM archive.
- [ ] Core matrix for EmulatorJS 4.2.3 through both the CDN and the local
  runtime, including a threaded core (PSP) and BIOS-dependent systems.
- [ ] Memory over repeated launches; Select+Start with a real pad; Safari
  PRESS START in the real launcher.
- [ ] Windows: directory junctions under `games/`, renamed project folder.
- [x] Demo media: **kept as they are** (decision 2026-09-22, after
  reviewing open-licensed homebrew alternatives that did not look right).
  Known limitation to record: in Safari the MP3-audio demo videos
  (`1.mp4`, `4.mp4`, `5.mp4`) play silently.
- [x] Frame review: done 2026-09-23 (see [decisions.md](decisions.md)).
- [ ] README user guide: final rewrite with screenshots, matching the
  Phase 7 interface.
- [ ] Fix what is cheap; record the rest as known limitations in the README
  and `CHANGELOG.md`.
- [ ] Date the `1.0.0` entry in `CHANGELOG.md` and tag `v1.0.0`.

---

## Unscheduled future work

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

- **Integer scale.** Prototyped 2026-09-23 ("smart" snapping: the frame may
  grow up to 6%, up to 8% hidden as overscan or an 8% border, otherwise
  today's scaling) and not implemented: no visible difference on a Retina
  display, and it helps least on 1080p where it would matter. Revisit on
  reports of shimmer or uneven scanlines on 1080p TVs, or for classic
  integer scaling in GAME fullscreen. The study, measurements, algorithm and
  test list are in [lessons-and-studies.md](lessons-and-studies.md).

- **Live shader switching in the pause menu.** A SHADER row in the pause
  menu that changes the shader while the game runs, so the user sees the
  real effect on their own game (the settings screen shows fixed previews,
  see `tools/shader-previews.js`). Needs an EmulatorJS internal to change
  a setting at run time: a new adapter capability **(verify)**. Idea from
  2026-09-26; decide in 7.3 or later.

- **Console frame pack source.** The pictures are downloaded from a pinned
  commit of `CkauNui/ckau-book-addons-Colorful-4K-Images` on GitHub
  (`system/data/frames.json`). New commits there do not matter, and SHA-256
  checks reject changed files, but if the repository or the commit
  disappears, new installs fail with HTTP 404 (installed pictures keep
  working). Options discussed 2026-09-23, none chosen yet: a `mirrors` list
  of forks with the same commit, a README note on copying the files into
  `runtime/frames/ckau/` by hand, or a separate CC BY-NC-SA mirror of our
  own. User decision: revisit only if needed.

---

## Explicitly out of scope

- Built-in online scraping of metadata/media (a separate optional CLI tool
  may be considered later).
- Accounts, cloud sync, telemetry, social feeds, stores, ROM/BIOS downloads.
- RetroArch-scale configuration breadth.
- Electron/Tauri or any framework/bundler migration.
- Writing to library content (`games/`) under any circumstances.
