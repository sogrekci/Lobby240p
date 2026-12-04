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
7.1 → 7.2 → 7.3 → 7.4) → the release gate tests, once → `v1.0.0` → Phase 8 →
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
| 7 | Library & personality: 7.0 interface shell done (2026-09-28), 7.1 virtual system cards done (2026-09-30), 7.2 library done (2026-10-01), 7.3 personality and UX done (2026-10-02), 7.4 a complete v1 done (2026-10-02), 7.5 fixes from the first test round done (2026-10-04) | Done, part of v1.0.0 |
| — | v1.0.0 release gate | First round 2026-10-03; next round after 7.5 |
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

### 7.8 Latency and performance — 7.8a–c done, 7.8d under discussion (branch `phase-7.8`)

Measure first, then decide (plan approved 2026-11-29).

- [x] **7.8a A performance readout.** `player.showPerformance`: the game's
  and the screen's frame rate, core, threads, the core's build (WebGL 2 or
  legacy), shader and canvas in a corner of the game. Threads and build
  are read when the game starts.
- [x] **7.8b Threads.** `emulatorjs.threads` AUTO · ON · OFF per system and
  game; ON is ignored for `pcsx_rearmed`, whose threaded build in 4.2.3
  stops after four frames.
- [x] **7.8c The measuring round** (maintainer, 2026-12-04, Chrome on a
  Mac): Arcade (Final Fight) 60 everywhere; SNES (Super Mario World)
  59.3–60.7 by default, about 60 without the shader or the frame; DS (New
  Super Mario Bros., melonDS) 60 with crt-zfast, unsteady with crt-geom;
  PlayStation (Tekken 3) 59.4–59.8, a steady 60 without the frame or in
  the popup; PSP (Maverick Hunter X) 40–60 whatever the setting. Threads
  and WebGL 2 made no difference; no sound faults anywhere.
- [x] **7.8d Decisions** (maintainer, 2026-12-04): the player loses its
  frames, shaders follow the console generation, PSP keeps no shader and
  gets no further work (its core is the limit). Built in 7.9.

### 7.9 A player without frames — in progress (branch `phase-7.9`)

The frames made the game small (half the screen's height at most, too
small from 1–2 m), cost frame rate (PlayStation: 59.4 → a steady 60
without them) and were the most involved part of Lobby240p. Decided with
the maintainer on 2026-12-04:

- **7.9a The player.** The game always fills the window, as large as its
  aspect allows, on black; the pause menu sits over the game. One
  fullscreen choice (on or off): `player.fullscreenOnLaunch` becomes
  OFF · ON (`tv`, `game` and `true` read as ON). `player.frame`,
  `player.consoleTv`, `player.arcadeScreen` and `player.layout` retire (a
  leftover line is ignored without an issue). The DS shows melonDS's two
  screens as they come; a vertical arcade game stands narrow in the
  middle.
- **7.9b The frames go.** The console frame pack (install, verification,
  `/api/frames`, `runtime/frames/`), the CRT TV and cabinet pictures, the
  DS core note (7.6c) and `tools/frame-measure.js` are removed (option b:
  no unused feature waits in SETTINGS). Nothing is deleted from the
  user's disk: an installed `runtime/frames/` can be deleted by hand.
  Frames in the launcher's video preview are a later design discussion.
- **7.9c A pause menu in the popup.** The popup player had none, so a
  gamepad alone could not leave it: Select+Start and a held Escape open
  RESUME · SAVE & EXIT · EXIT there too (EXIT closes the window).
- **7.9d Shaders by generation.** System lines: crt-zfast for the 16-bit
  consoles, arcade and the 32/64-bit ones (SNES, Mega Drive, Sega CD, 32X,
  Neo Geo, arcade, PlayStation, N64, Saturn), as for the handhelds; the
  8-bit ones and older keep the global crt-geom; PSP keeps none. An
  existing settings file gets them with RESET ALL SETTINGS (the maintainer
  is reminded at the next live test).


### 7.10 Follow-ups to 7.9 — in progress (branch `phase-7.10`, on `phase-7.9`)

From the maintainer's live test of 7.9 (2026-12-04; PlayStation works:
Tekken 3 played):

- **7.10a Shaders, the safe way round.** The global default becomes
  crt-zfast, so a system added later (or one Lobby240p does not know)
  starts light; the 8-bit consoles and older get crt-geom as system lines
  (NES, Famicom Disk System, Master System, Atari 2600/5200/7800,
  ColecoVision, PC Engine), PSP keeps none, and the handheld lines go (the
  global value covers them). "None" as the default was declined: the CRT
  look is Lobby240p's character.
- **7.10b No white frame around the list.** The list's own focus outline
  goes; the selected row's outline still shows where the focus is.
- **7.10c Logos for Most Played and Forgotten** in the design of the other
  collection logos, shown to the maintainer before they are kept.

Declined (maintainer, 2026-12-04): starting the preview video at once (it
would load a video at every step of a fast scroll) and a shorter wait; the
preview keeps 7.7b's behaviour.

**Next, in this order (maintainer, 2026-11-14):** the clone Pro Controller
(a pad test log first); the frame strategy (bezels, the arcade cabinet, handhelds) and
faster moves in large grids; documenting the macOS Share button.

Each Phase 7 sub-phase updates the documents it touches ([launcher.md](launcher.md),
[settings.md](settings.md), [player.md](player.md),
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
