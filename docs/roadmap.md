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
| 7 | Library & personality: 7.0 interface shell done (2026-09-28), 7.1 virtual system cards done (2026-09-30), 7.2 library done (2026-10-01), 7.3 personality and UX done (2026-10-02), 7.4 a complete v1 done (2026-10-02), 7.5 fixes from the first test round planned (2026-10-03) | In progress, part of v1.0.0 |
| — | v1.0.0 release gate | First round 2026-10-03; again after 7.5 |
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

### 7.5 Fixes from the first test round — planned (2026-10-03)

The maintainer ran a first round of the release-gate checklist on
2026-10-03 with a large archive (85 GB; Chrome and Safari, keyboard,
mouse, an 8BitDo Arcade Stick over Bluetooth). Plan agreed with the user
on 2026-10-03. One branch `phase-7.5`, one commit per step, merged when
7.5a–c are done and tested (with the user's OK).

**Findings behind it:**

- In-game, a gamepad did nothing when the game was started with it.
  Cause, confirmed with a simulated pad: EmulatorJS 4.2.3 registers its
  "gamepad connected" listener only after its first poll, so a pad already
  visible when the emulator starts is never assigned to a player, and every
  input of it is ignored. Assigning it to player 1 makes it work.
- The pause menu reads only the D-pad buttons; the arcade stick's switch
  was probably on LS (left stick), which the launcher reads and the menu
  does not.
- Safari's PRESS START reacts to a click or key only (a gamepad press is
  no user activation for sound).
- 1G1R: a version with extra tags (`(Arcade)`) is preferred over the plain
  one of the same region; the group key comes from the gamelist name, so a
  scraped name without tags (`ActRaiser 2 : Chinmoku e no Seisen`) splits
  from its group; after a region change the selection jumps to the first
  row.
- The A–Z jump puts the found game at the bottom of the view; a search
  does not change the game count in the title.
- The start screen says "A START", but the gamepad's Start does not enter;
  the "Never Lecture Me Again!" box cannot be reached without a mouse.

**Steps:**

- [x] **7.5a Gamepad.** The player assigns a connected gamepad that
  EmulatorJS left without a player to player 1 when the game starts and
  when a pad connects (in `emulatorAdapter.js`, feature-detected). The
  pause menu also takes the left and right stick. The launcher also takes
  the right stick (the stick's RS position). The start screen: the
  gamepad's Start enters too; "Never Lecture Me Again!" becomes a third
  item that ↑ ↓ / the D-pad reach and Enter / A toggle. PRESS START: the
  gamepad's A or Start dismisses it and the game runs without sound until
  a click or key (Safari's rule), with a short note saying so; a core that
  waits for sound (PSP) still needs the click or key.
  - Done: verified in the browser with a simulated pad (a game started
    with the pad gets it as player 1 and the D-pad, A and Start reach the
    core; the start screen's three items by keyboard). A real arcade stick
    and Safari are for the maintainer's next round.
- [x] **7.5b The list.** L1/R1 (and PgUp/PgDn) always change the system;
  ← → page a list and move between tiles in a grid (the keyboard as the
  gamepad). `,` and `.` change the system too (a Mac keyboard has no
  PgUp/PgDn without Fn). The A–Z jump shows the found game at the top of
  the view. A search shows its count in the title (`12 / 2,744`). 1G1R: the
  group key comes from the file name first (the gamelist name when the
  file name has no title); the plain version of a region beats one with
  extra tags (Arcade, Beta, Proto, Demo, Kiosk, Sample …); after a region
  change the group's row stays selected.
  - Done: verified in the browser with the maintainer's ActRaiser files
    (the group shows ActRaiser (USA), not the Arcade version; `,` and `.`
    change the system). Left as it was: a remembered version still comes
    forward at start (7.2c); versions whose No-Intro titles differ stay
    apart (a known limitation).
- [x] **7.5c The player.** `player.fullscreenOnLaunch` becomes OFF / TV +
  GAME / GAME ONLY (an old `true` reads as TV + GAME). With
  `player.autosaveOnExit` on, the pause menu has no SAVE & EXIT (EXIT saves
  already). Installing the console frames sets the global frame to
  CONSOLE + TV when it is something else (a status says so; system and game
  values stay).
  - Done: an enum may list `aliases` (old spellings), so a leftover
    `fullscreenOnLaunch=true` line reads as TV + GAME without an issue.
    Covered by the tests; fullscreen itself needs a click in a real
    browser and is for the maintainer's next round.

- [ ] **7.5d The maintainer's retest (2026-10-03).** Asked for after a
  short retest on the test server:
  - [x] Retest 2 (2026-10-04): Chrome works in DP; a quick Select+Start
    was still missed there, so the host now reads the pad through the
    player page, which has the focus. Safari: a gamepad press on PRESS
    START left a frozen game (the cores wait for the sound, which only a
    click or key can start), so the layer now explains that instead of
    hiding. Approved and done: on systems without an analog stick both
    sticks press the D-pad too (N64, PlayStation, PSP, Saturn and 3DS keep
    them analog); verified with a simulated pad (LS up and RS right reach
    a NES game as the D-pad).
  - [x] The gamepad opens the pause menu with Select+Start pressed
    together, no hold (games rarely use the pair; it must be let go before
    it opens the menu again). Escape keeps its 1.5 s hold.
  - [x] NEVER PLAYED and FORGOTTEN are off by default, and the collection
    cards come after the systems by default (a settings file that names
    them keeps its values).
  - [x] In Chrome the arcade stick still did nothing in a game (Start
    included), and in Safari no gamepad worked at all, not even on the
    start screen. A small gamepad test page on the test server collected
    what each browser reports: both see the stick as a standard pad with
    the usual buttons (DP = buttons 12–15, LS = axes 0/1, RS = axes 2/3);
    Chrome gives it **index 1** with nothing at 0, Safari index 0 but only
    noticed it after switching apps. Cause in Chrome: EmulatorJS 4.2.3
    looks a pad up in its compact list by the browser index, so index 1
    failed and every input was lost; the adapter now maps the index to the
    place in the list (verified with a simulated pad at index 1). Safari's
    late detection is the browser's (README, Browser notes). In a game
    EmulatorJS takes directions from the D-pad only (the left stick is the
    analog stick), so the stick's DP position is the one that moves.
  - "Settings could not be saved" for the new fullscreen choices came
    from the test server still running the code from before 7.5c; after
    a restart they save.
  - Kept as it is (maintainer, 2026-10-03): a remembered version still
    comes forward at start, before the region setting.
  - Kept as it is (maintainer, 2026-10-04): a quick Select+Start can fail
    in Chrome on macOS, which reported the arcade stick's Select ~0.54 s
    late (a console log of the host's polling); holding both works. A
    0.65 s window was considered and declined (it would catch a game's own
    Select-then-Start). Documented in the README (Browser notes) and
    player-and-frames.md.

**Set aside:** L1/R1 "the wrong way round" (a possible misunderstanding,
to watch in the next round); Safari reloading once for memory (to observe
if it happens again).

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
