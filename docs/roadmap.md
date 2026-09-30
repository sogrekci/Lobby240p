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
| 7 | Library & personality: 7.0 interface shell done (2026-09-28), 7.1 planned (2026-09-29) | In progress, part of v1.0.0 |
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

### 7.1 Virtual system cards (auto collections) — next

Like Batocera / ES-DE, special "system" cards appear in the system carousel
next to the real systems, so collections are browsed with the same arrows,
list, PLAY, CONTINUE, GAME MENU and search as any console. The sidebar
discovery buttons go.

Plan agreed with the user on 2026-09-29 (decisions A–H below). One branch
`phase-7.1`, one commit per step, merged when all three steps are done and
tested (with the user's OK).

**Cards** (the metadata's `<systemName>` gives the label):

| Card id | Logo / metadata | Content and order |
|---|---|---|
| `auto-allgames` | bundled | every playable game, by name |
| `auto-favorites` | bundled | Favorite games, by name |
| `auto-lastplayed` | bundled | played games, newest first, at most 50 |
| `auto-mostplayed` | none: the label as text (logo fallback) | by play count, then last played |
| `auto-neverplayed` | bundled | playable games never launched, by name |
| `auto-forgotten` | none: the label as text | played, not for 90 days, oldest first |

**Steps:**

- [x] **7.1a Each game's own system** (no visible change). Today "the
  selected game's system" is taken from the carousel card everywhere: PLAY
  (core, BIOS, runtime, player settings), the BIOS and runtime badges, the
  settings context, saves, the GAME MENU, Favorite, frames, the preview.
  In a collection the games come from different systems, so each loaded
  game carries its own `systemId` (set when a system's games load) and one
  helper, `activeGameSystemId()`, gives it; every caller uses it. Tests
  first pin today's behaviour on real systems, then cover a game whose
  system differs from the card.
- [x] **7.1b The cards.** Cards join the carousel (`state.systems` gains
  virtual entries, or a parallel list the carousel steps through; decide in
  the code). Collection lists load lazily through the existing derivations
  in `libraryDiscovery.js` and `discoveryViews.js`, with `systemGeneration`
  as the async authority. Each row shows its source system (label, or a
  small logo). The system panel shows the card's logo; the BIOS and runtime
  badges follow the selected game and name its system (e.g. "PSX ·
  REQUIRED BIOS MISSING"). SETTINGS' THIS SYSTEM on a card edits the
  selected game's system. The remembered selection gains an optional
  `gameSystemId` next to the card id (library-state schema stays version 3;
  older versions ignore the extra field). Reserved ids: a real
  `games/roms/` folder named `auto-…` or `custom-…` is not shown and is
  reported in Library Health.
  *Decided in the code (2026-09-30):* virtual entries of `state.systems`
  (`collection: true`) with `librarySystems()` for the real systems; rows
  and badges name the system by its folder id (`PSX`); a card's list is
  derived again on every visit (not cached); without a remembered card
  the start opens the first real system, not ALL GAMES.
- [x] **7.1c Clean-up and settings.** The sidebar discovery buttons
  (RECENT, FAVORITES, MOST PLAYED, NEVER PLAYED, FORGOTTEN, SURPRISE) go:
  the sidebar keeps title, search and list. SURPRISE stays on X / R and in
  the help bar. L1/R1 · PgUp/PgDn become "page through the list" (decision
  F). New settings section COLLECTIONS (global only, decision D). Docs:
  library.md (discovery views → cards), launcher.md (carousel, input table,
  help bar), settings.md, README, CHANGELOG; the Phase 7.0 note about L1/R1
  in decisions.md stays as history.

**Decisions (user, 2026-09-29):**

- **A. Genre collections: later (v1.x).** `<genre>` is free text in
  gamelists ("Beat 'em up", "Run and Gun", "Action-Adventure" …); mapping it
  to the ~40 bundled `auto-*` genre logos needs a table and upkeep.
- **B. The Custom Collections card comes with 7.2's custom collections**
  (a card without a way to create collections has no purpose).
- **C. Cards at the start of the carousel** (as ES-DE), movable to the end
  with `collections.position`.
- **D. Settings (global):** `collections.show.<name>` per card (six
  booleans, default on), `collections.position` (`start` / `end`, default
  `start`), `collections.hideEmpty` (default on). Emptiness is known at
  start from the library state (Favorites, Last Played, Most Played,
  Forgotten) and from `/api/systems` (All Games); Never Played would need
  every system loaded, so it shows whenever there are playable games.
- **E. Last Played holds at most 50 games** (RECENT held 12).
- **F. Paging:** L1/R1 · PgUp/PgDn move one visible page of rows and stop
  at the first / last row.
- **G. SURPRISE** keeps X / R and the help bar item (confirmed).
- **H. Most Played and Forgotten** show their label as text for now (the
  existing logo fallback); logos in the style of the others later (7.3 or
  after), possibly drawn for the project like the splash and the TV.

### 7.2 Library

- [ ] Sorting: name, year, rating, last played, play count, play time.
- [ ] Filters: genre, players, developer/publisher, year range, favorites.
- [ ] Global search across all systems.
- [ ] A–Z jump (keyboard and gamepad).
- [ ] 1G1R grouping: group region/revision variants (`(USA)`, `(Europe)`,
  `(Rev 1)`) into one row with a variant picker; preferred region setting.
- [ ] Custom collections stored in `settings/`.
- [ ] Extra media per ES-DE conventions: manuals (PDF), screenshots, fanart,
  box back.
- [ ] Recently added (based on file mtime; document its limits).

### 7.3 Personality & UX

- [ ] Attract mode: after idle time, cycle random preview videos with the CRT
  effect; any input exits.
- [ ] UI sounds (navigation, launch "coin" sound) and optional background
  music, with volume/mute settings.
- [ ] Statistics screen: total play time, most played systems, this month.
- [ ] Grid (box wall) view as an alternative to the list.
- [ ] i18n: English and Turkish UI strings.
- [ ] Keyboard/gamepad shortcut help overlay.

**Open questions:** which items are must-have vs. optional; whether virtual cards replace the sidebar discovery buttons; which genre collections to offer; list
virtualization if grid/large libraries need it.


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
  Firefox, Safari).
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
