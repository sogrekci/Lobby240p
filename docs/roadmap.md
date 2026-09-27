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
| 7 | Library & personality (7.0 interface shell first) | Next, part of v1.0.0 |
| — | v1.0.0 release gate | After Phase 7 |
| 8 | Multiplayer: LAN access, then netplay | v2.0.0 |

---

## Phase 7 — Library & personality

**Goal:** make large libraries easy to browse and strengthen the "personal
arcade" feel.

### 7.0 Interface shell (decided 2026-09-26, first in Phase 7)

Designed with an interactive mockup (`system/mockups/ui.html`, kept locally,
not tracked) that the user reviewed and approved. Everything below is
decided; build it as described.

Implementation plan (agreed 2026-09-26), one branch `phase-7.0`, merged
when all four steps are done and tested:

- [x] **7.0a** Screen host and the settings screen (done 2026-09-28):
  `screenHost.js` (screens own the input), `settingsScreen.js`,
  `libraryHealth.js`; schema categories are the sections; shader preview
  pictures rendered with `tools/shader-previews.js` (checked against
  EmulatorJS: identical output). Until 7.0c a mouse can open SETTINGS
  only through a runtime badge.
- [x] **7.0b** Save metadata (`ejsVersion`, `core`; pulled in from the
  release gate), the game menu, the save picker, the simpler game panel;
  7 settings opened to the game level (`emulatorjs.version` resolved per
  game).
- [x] **7.0c** Input: the key table, holds (Space / L2), the clickable help
  bar, the on-screen keyboard. L1/R1 keep cycling the views until 7.1.
- [ ] **7.0d** The pause menu; `player.confirmExit` and DON'T ASK AGAIN
  are removed (a leftover line is ignored silently).

- [x] **Settings screen** (replaces SETTINGS in the sidebar). Opens over the
  whole right column (system panel + game panel); the sidebar stays visible,
  dimmed.
  - Header: `SETTINGS` and level tabs GLOBAL · THIS SYSTEM (system logo) ·
    THIS GAME (game name); Tab / Select switches level.
  - Three columns: categories · rows · detail panel.
  - Categories: PREVIEWS, PLAYER, FRAMES, SHADERS, SAVES, EMULATORJS,
    INTERFACE, LIBRARY DATA, LIBRARY HEALTH, RESET (a level shows only the
    categories with rows for it). Actions sit in their category (frame and
    runtime installs, CHECK FOR NEW VERSIONS, export/import, RESET …) instead
    of one long list.
  - Rows: `◀ value ▶`; inherited values dimmed with their source
    ("ON · DEFAULT", "CRT GEOM · GLOBAL"). With the mouse ◀ and ▶ are separate
    targets (a click elsewhere only selects the row).
  - Detail panel: the setting's help, where the value comes from ("Set here
    (GLOBAL)" / "Inherited from …" / "Built-in default"), and a preview where
    it helps: the frame picture for `player.frame`, a sample picture with the
    shader's look for `player.shader` (rendered once from the splash with
    the shaders' own GLSL code; decided 2026-09-26).
  - LIBRARY HEALTH is a category (the report gets the full width); H opens
    the settings screen on it.
  - Rows stay generated from `settingsSchema.js` (add a UI category per
    setting); saving, confirmations and errors keep today's behaviour.
- [x] **Game menu** (new): the same screen in game mode, for the selected
  game. (7.0b: opened with G; the gamepad's Select follows with the key
  table in 7.0c.) Header: box art, game name, ★, `SUPER FAMICOM · 1993 · FIGHTING`
  (pixel type, no system logo). Sections:
  - SAVES: save cards with screenshot, kind, date and "4.2.3 / snes9x"
    (needs the save metadata item); start from a save; ✕ DELETE on each card
    (first press → PRESS AGAIN, second deletes; Del / X twice).
  - GAME SETTINGS: every setting that makes sense per game — today's
    `player.frame`, `player.shader`, `player.arcadeScreen`, plus
    `player.layout`, `player.consoleTv`, `player.fullscreenOnLaunch`,
    `player.autosaveOnExit`, `emulatorjs.version`, `player.volume` and
    `saves.keepStates` opened to the game level (10 settings); RESET THIS GAME.
    Not per game: `preview.*`, `player.mode`, `player.confirmExit`,
    `emulatorjs.source`, `ui.*`.
  - GAME INFO: play time and sessions, last played, ROM file, core and
    EmulatorJS version, frame in use.
- [x] **Launcher simplification.** (7.0b)
  - Game panel: only ▶ PLAY and, when the game has saves, ▶ CONTINUE (a split
    button with ▼ that opens the save picker). The two buttons together are
    exactly as wide as the picture column; PLAY alone takes that width. Lower
    buttons than today.
  - ☆/★ next to the game title replaces the FAV button (click toggles; F / Y).
  - SAVES button removed (the save picker and the game menu replace it).
  - Game description stays in the pixel type.
- [~] **Save picker** (new): tap CONTINUE = newest save; hold CONTINUE
  (Space / L2, 0.6 s, a progress line fills) or ▼ or L = picker over the game
  panel only (system panel stays): save cards, start, delete (as above).
  (7.0b: ▼, L and R2; the holds come with 7.0c.)
- [x] **Clickable help bar:** its action items (PLAY, CONTINUE, HOLD … SAVES,
  FAVORITE, SURPRISE, GAME MENU, SEARCH, SETTINGS, BACK …) are buttons for the
  mouse; direction hints are not. Keyboard or gamepad labels as today.
- [ ] **Pause menu** (the exit dialog grown): opened as today (hold Esc, hold
  Select+Start, ✕), pauses the game, centred in the TV glass. PAUSED + game
  name; RESUME · SAVE & EXIT · EXIT first (most used); then a FULLSCREEN
  group with TV + GAME and GAME ONLY (the ⛶ and GAME corner buttons, now
  reachable without a mouse); a line under the menu explains the selected
  item. ↑↓ walk the items, ←→ switch within the fullscreen pair.
- [x] **On-screen keyboard for search** (moved up from 7.3): R2 opens search
  with it, so search works with a gamepad alone.
- [ ] **Type:** pixel type everywhere except long explanatory text, which
  uses the body font: the settings detail panel (help, value source, key
  hints), the frame preview notes, the Library Health report and GAME INFO
  bodies, the empty-saves message, save card dates, the save picker's count
  and key hints, and the pause menu's explanation line.
- [x] **Keys** (decided 2026-09-26; done in 7.0c except the pause menu, 7.0d,
  and L1/R1 as "page through the list", 7.1):

  | Where | Action | Gamepad | Keyboard |
  |---|---|---|---|
  | Launcher | game / system | D-pad | arrows |
  | | PLAY | A | Enter |
  | | CONTINUE (newest save) | L2 | Space |
  | | save picker | hold L2 | hold Space, L |
  | | favorite · surprise | Y · X | F · R |
  | | game menu · settings | Select · Start | G · M |
  | | Library Health | via settings | H |
  | | search | R2 (on-screen keyboard) | / |
  | | page through the list | L1 / R1 | PgUp / PgDn |
  | Settings | row · value · run | D-pad, A | arrows, Enter |
  | | category · level | L1/R1 · Select | PgUp/PgDn · Tab |
  | | close | B, Start | Esc, M |
  | Game menu, picker | move · start · delete twice | D-pad · A · X | arrows · Enter · Del |
  | | section · favorite | L1/R1 · Y | PgUp/PgDn · F |
  | | close | B, Select | Esc, G |
  | In game | pause menu | hold Select+Start | hold Esc (mouse: ✕) |

  Holds only for the save picker and the pause menu; destructive actions keep
  "press twice". L2/R2 count when pressed past half. L3/R3 stay free.
  Implementation note: releasing Space clicks the focused button in browsers
  (the mockup hit this), so Space must not leave focus on a button.
- [~] Remove the sidebar buttons whose functions moved: LIBRARY HEALTH and
  SETTINGS here (done in 7.0a); the discovery buttons with 7.1.

### 7.1 Virtual system cards (auto collections)

Like Batocera / RetroPie / ES-DE, special "system" cards appear in the system
carousel next to the real systems, so collections are browsed with the same
arrows, list and PLAY flow as any console.

- [ ] **Cards and logos** (logos/metadata already bundled under
  `system/themes/default/systems_data/`):

  | Card | Logo / metadata | Content |
  |---|---|---|
  | All Games | `auto-allgames` | every playable game across systems |
  | Favorites | `auto-favorites` | favorite games |
  | Last Played | `auto-lastplayed` | recently played, newest first |
  | Never Played | `auto-neverplayed` | playable games never launched |
  | Most Played | — (project-drawn logo or text fallback) | by play count/time |
  | Forgotten | — (project-drawn logo or text fallback) | played, idle 90+ days |
  | Genre collections (optional) | `auto-platform`, `auto-shooter`, `auto-fight`, … | games grouped by `<genre>` |
  | Custom collections | `custom-collections` | user collections (see below) |

- [ ] **Reserved IDs:** virtual cards use IDs that cannot collide with real
  folders (e.g. an `auto-` / `custom-` namespace); a real `games/roms/` folder
  with a reserved name is reported in Library Health and not shadowed silently.
- [ ] **Per-game system context:** a collection mixes systems, so the core,
  BIOS check, game ID and per-system settings are resolved from each game's
  own system, not from the card. The list shows the source system (small
  label or logo) next to each game.
- [ ] **Reuse, don't duplicate:** cards reuse the existing Phase 2E derivation
  (`libraryDiscovery.js`) and lazy loading rules; generation ownership stays
  the single async authority. The current sidebar discovery buttons are
  either replaced by the cards or kept as shortcuts (decide in design).
  Decided (2026-09-22): the FAVORITES sidebar button is removed once the
  Favorites card exists; drop it from the L1/R1 · PageUp/PageDown view cycle
  (`VIEW_CYCLE` in `input.js`) and the help bar at the same time. Decided
  (2026-09-26): all discovery buttons (RECENT, FAVORITES, MOST PLAYED, NEVER
  PLAYED, FORGOTTEN) go with the cards, leaving the sidebar with title,
  search and list; SURPRISE stays on X / R and in the help bar; L1/R1 ·
  PgUp/PgDn become "page through the list".
- [ ] **Settings:** `collections.show.<name>` (which cards appear),
  `collections.position` (start or end of the carousel), and whether empty
  collections are hidden.
- [ ] **Startup cost:** All Games / Never Played need every system loaded;
  load lazily only when such a card is opened, as Never Played does today.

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
