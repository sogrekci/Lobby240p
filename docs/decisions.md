# Decisions

**Covers:** the decision log: what was decided, when and why, phase by
phase, with the work items as they were ticked off.
**Related:** [roadmap.md](roadmap.md) (what comes next),
[architecture.md](architecture.md) (the principles as they hold today),
[lessons-and-studies.md](lessons-and-studies.md).

How to read it: sections are in the order the work happened. They keep the
names of their time: `TESTING.md` is now [testing.md](testing.md),
`THIRD_PARTY_NOTICES.md` and the provenance files are under
[legal/](legal/), `es.js` was split into the launcher scripts in Phase 3,
the SVG frames of Phase 5 were replaced by pictures, and "the maintainer
notes" (`PROJECT-DEVELOPMENT.md`) were merged into `docs/` on 2026-09-26.
When a section and the code disagree, the code and the subsystem documents
describe today; this file explains how it got there.

## Guiding principles

Carried over from the first launcher and changed where marked. Today's form
is in [architecture.md](architecture.md).

1. **Zero npm dependencies, no build step.** Still in force. Anything that
   would need a dependency (for example a netplay server) must be optional and
   isolated, or implemented with Node built-ins only.
2. **Local-first, single user.** Still in force. The server binds to
   `127.0.0.1` by default. LAN access (Phase 8) is opt-in, off by default and
   authenticated.
3. **Filesystem is the source of truth for the library.** Still in force. ROMs,
   `gamelist.xml`, media and BIOS files are **never** written, renamed, moved
   or deleted by Lobby240p.
4. **Changed (2026-09-21): Lobby240p may write to disk, but only inside
   dedicated writable folders at the project root:**

   | Folder | Contents |
   |---|---|
   | `settings/` | `lobby240p.conf` (user settings), `library-state.json` (favorites, play history, selection) |
   | `saves/` | Exported/backed-up EmulatorJS saves and states |
   | `runtime/` | Downloaded EmulatorJS distributions (`runtime/emulatorjs/<version>/`) |

   Every write goes through one small server-side helper that (a) accepts only
   these roots, (b) applies the existing lexical + no-symlink containment
   rules, (c) writes atomically (temp file + rename) and (d) bounds sizes.
   The contents of these folders are git-ignored; each folder ships only a
   short `README.md`.
5. **Batocera-style configuration.** Settings live in a hand-editable
   `key=value` file with global → system → game overrides (Phase 3).
6. **Thin, documented EmulatorJS integration.** Only documented `EJS_*`
   options and hooks are used. No coupling to EmulatorJS internals, with one
   approved exception (2026-09-22): the isolated, feature-detected adapter
   `emulatorAdapter.js`; a missing capability hides the feature built on it.
7. **Preserve the identity.** Pixel type, CRT feel, carousel layout, splash
   and playful copy stay. New UI must match them and be fully keyboard- and
   gamepad-navigable.
8. **Input parity (user, 2026-09-26).** Every function can be reached with
   the mouse alone, the keyboard alone and a gamepad alone. Buttons that only
   repeat a shortcut may go, when the clickable help bar (Phase 7.0) or
   another visible control still offers the function to the mouse.

## Phases 0–2G: the first launcher

Built before the roadmap, up to a v1 release candidate (2026-08). What was
decided then, and why:

- **Goal from the first day:** a personal retro game browser that is
  self-contained, portable, runs through a local Node server without heavy
  dependencies, and does not depend on its root folder's name (it was
  renamed from `LCDWasATrap` to Lobby240p to prove it).
- **Zero npm dependencies and no build step:** an explicit, repeated
  requirement. The one ES module (`crtVideoEffect.js`) exists only to
  `import` the CRT library; it needs no bundling either.
- **No database; the filesystem is the library.** Game lists are computed
  live; a messy real archive (spaces, `%`, missing media, missing
  gamelists) is the normal case, and much of the bug history in
  [lessons-and-studies.md](lessons-and-studies.md) is about it.
- **1C, discovery and HTTP:** `romPolicy.js` is the single policy of the
  fallback scan only; a valid gamelist stays authoritative and is not
  filtered by extension. Unknown folder ids accept only `.zip` / `.7z`.
  Disc systems list descriptors, not track files; an M3U hides the discs it
  names. Static responses got `no-cache`, `Last-Modified` and weak ETags.
  Deterministic dummy fixture archives for the tests.
- **1D, identity and physical boundary:** a folder id is not an EmulatorJS
  core id; `systemDefinitions.js` is the one alias table. Unsupported
  folders are browsable but never launched with their folder name as core.
  Strict no-symlink policy under every served or scanned root.
- **2A–2C, library state:** one versioned object (then in
  `localStorage`) for the selection (2A), aggregate play history keyed by
  `[systemId, rawRomPath]` (2B; a play counts only for a successful PLAY)
  and Favorites (2C). Every storage failure falls back silently; persistence
  never blocks start-up. SURPRISE only selects, never launches or counts.
- **2D, input:** keyboard, mouse and a standard gamepad converge on the same
  semantic operations; the controller adapter never touches state. The
  sidebar is one listbox with `aria-activedescendant`. A gamepad press may
  not open a popup; the launcher then asks for a key or click.
- **2E, discovery:** Favorites, Most Played, Never Played and Forgotten are
  derived from the library and the aggregates; nothing new is stored. One
  `discoveryMode` owner and `systemGeneration` as the only async authority.
- **2F, Library Health:** a pure, read-only derived report, loaded only when
  opened; it never reads ROM contents or builds an index.
- **2G, polish without redesign:** layout, pixel type, CRT feel, colours,
  splash and playful copy are preserved; preview media waits for the splash
  (`lobby:entered`); focus and accessibility were refined without new Tab
  stops.
- **Release preparation (2026-08):** README, third-party notices and
  provenance records; the demo media kept "with qualification"; tests stay
  in the public repository. No tag was made: the roadmap below started
  instead.

---

## Phase 3 — Foundation

**Goal:** close every known risk from the September 2026 analysis and build
the infrastructure later phases depend on: writable folders and a settings
system with a settings menu.

**Why first:** every later phase adds settings (runtime source, player frame,
shaders, sort order…) and several need to write files. Building these once,
with validation and tests, avoids each feature inventing its own persistence.
The risk fixes are small and should land before new surface area is added.

### 3.1 Risk fixes

- [x] **R1 — Narrow `/api/exists`.** It currently resolves paths against the
  whole archive root with no symlink check (`/README.md`, `/system/server.js`
  and `/.git/config` all return `true`). Accept only `/games/...` paths,
  apply `isPathSymlinkFree` against `GAMES_DIR`, reject hidden segments like
  the static server does. Add regression tests.
- [x] **R2 — Split `system/js/es.js`** (~1,700 lines) along real boundaries,
  for example: data loading/cache, list & search view, media/preview,
  discovery & diagnostics views, launch/player lifecycle, input/navigation.
  Preserve `systemGeneration` / `mediaGeneration` ownership exactly; no
  behavior change. Keep plain `<script>` loading (no bundler).
- [x] **R3 — Unify language.** Translate Turkish code comments and server
  error/log strings to English. UI copy is already English. (Turkish UI
  becomes an i18n option in Phase 7.) The vendored `CRTFilterWebGL.js`
  keeps its upstream Spanish comments: vendor files are not edited.
- [x] **R4 — Pin EmulatorJS** (design here, implementation in Phase 4):
  reference version 4.2.3 recorded in `TESTING.md` with the verified CDN,
  header and release-format facts, plus the per-core and browser test
  matrices.
- [x] **R5 — Re-verify BIOS entries** (2026-09-21, EmulatorJS docs + 4.2.3
  source): each entry now lists the documented `contents`; PSX has seven
  variants (`scph1001.bin` confirmed), 3DO ten; `fds` now requires
  `nes.zip` (`disksys.rom`); Saturn gained optional `saturn_bios.bin`; ZIP
  extraction of `EJS_biosUrl` confirmed in the 4.2.3 source (it is not in the
  options docs). README BIOS table updated; `tests/phase3-bios.test.js`.
- [x] **R6 — Release hygiene.** Decided: v1.0.0 is released after Phase 6
  (changed 2026-09-23: after Phase 7; see release plan), so no tag now. `CHANGELOG.md` uses `[Unreleased]` and
  records Phase 3 changes; README states the in-development status. Work is
  committed per step with meaningful messages.
- [x] **R7 — Test the untested paths:** deferred (decided 2026-09-21) to the
  [v1.0.0 release gate](#v100-release-gate), because Phases 4–5 replace the
  runtime loading and the popup it would test. Design-critical browser
  behavior is probed early instead (Phase 4 and 5 open questions).

### 3.2 Writable folders

- [x] Create `settings/`, `saves/`, `runtime/` with a `README.md` each;
  update `.gitignore` to ignore everything else inside them.
- [x] Server helper with containment, no-symlink check, size limit and
  atomic temp-file + rename — implemented as `system/dataStore.js`
  (`createDataStore(root).writeFile/readFile/writeText/readText`); path
  helpers moved to `system/pathSafety.js` so both modules share them.
- [x] The static server does **not** expose `settings/` or `saves/` over HTTP;
  they are reachable only through dedicated APIs. (`runtime/` is served
  read-only for EmulatorJS files — Phase 4.)
- [x] Tests: traversal, symlinks, oversize writes, interrupted writes leave the
  previous file intact (`tests/phase3-datastore.test.js`).

### 3.3 Settings system

**File:** `settings/lobby240p.conf`, created on the first save (a documented
template listing every setting as a commented default). Until then defaults
apply and nothing is written.

```ini
# Global
global.emulatorjs.source=auto
global.player.mode=inline
global.player.frame=crt-tv
global.player.shader=crt-easymode
global.preview.crt=true
global.preview.autoplay=true

# Per system (folder ID)
psx.player.frame=none
arcade.player.frame=arcade

# Per game (raw ROM path relative to the system folder)
snes["Chrono Trigger.sfc"].player.shader=none
```

- [x] **Format parser/serializer** (`system/js/settingsConf.js`): comments
  and blank lines preserved on rewrite where practical; unknown keys and
  invalid values are ignored at runtime and reported in Library Health.
- [x] **Resolution order:** game → system → global → schema default. The
  resolver returns the effective value *and* its source level.
- [x] **Shared schema module** `system/js/settingsSchema.js` (UMD like
  `systemDefinitions.js`). Each entry defines: key, type, allowed values,
  default, allowed levels (global/system/game), category, label/help text,
  and an optional EmulatorJS mapping. The schema drives server validation,
  menu generation and player parameter mapping — adding a setting means adding
  one schema entry.
- [x] **API:** `GET /api/settings` (raw entries + resolved view),
  `PUT /api/settings` (validated against the schema, atomic write). Bounded
  request size, JSON only, method checks, tests.
- [x] **Failure model:** a missing, unreadable or malformed conf never blocks
  startup; defaults apply (server side done).
- [x] Show settings issues/read errors in Library Health (SETTINGS section)
  and as a startup status warning.
- [x] **Library state migration:** `lobby240p_library_state` moved from
  `localStorage` to `settings/library-state.json` (`GET`/`PUT
  /api/library-state`). The schema stays version 3 — only the storage location
  changed, so no version bump was needed. Browser data from older versions is
  merged into the file once, then removed from the browser; `localStorage` is
  otherwise only a fallback when the server cannot save (merged back on the
  next load). A damaged file is reported and never overwritten. SETTINGS has
  EXPORT / IMPORT LIBRARY DATA rows (import merges, never removes).
- [x] The fullscreen "Never Lecture Me Again!" flag moves into settings too
  (`ui.fullscreenPrompt`; localStorage is only a fallback cache).

**Settings available in Phase 3** (only for features that already exist):

| Key | Values | Levels |
|---|---|---|
| `preview.crt` | `true`/`false` | global, system |
| `preview.autoplay` | `true`/`false` | global, system |
| `preview.audio` | `true`/`false` | global |
| `ui.fullscreenPrompt` | `true`/`false` | global |
| `ui.language` | `en` (more in Phase 7) | global |

Later phases add their own keys (runtime source, player mode/frame/shader…).

### 3.4 Settings menu

Decided 2026-09-21: the menu takes over the sidebar (like the discovery
views and LIBRARY HEALTH) instead of opening a modal.

- [x] `SETTINGS` entry in the sidebar actions (`system/js/settingsView.js`,
  `discoveryMode = 'settings'`). Keyboard, mouse and gamepad navigable:
  Up/Down select, Left/Right or Enter/A change, Escape/B/BACK leave. The game
  panel stays visible so preview changes are seen live.
- [x] Levels **GLOBAL / THIS SYSTEM / THIS GAME** as the first row ("EDITING");
  a level appears only when some setting supports it (no game-level settings
  exist yet, so THIS GAME is hidden for now).
- [x] Every row shows the value at that level or `INHERIT · <value>`;
  choosing INHERIT removes the override from the file.
- [x] Menu is generated from the schema (label, help, choices).
- [x] Changes apply immediately (preview CRT/autoplay/sound re-render the
  shown game) and are saved through `PUT /api/settings`; a failed save shows
  a status and reloads the saved state.

### Acceptance criteria

- All R1–R7 items closed or explicitly documented as limitations. ✅ (R7
  deferred to the release gate.)
- All existing tests pass; new tests cover writes, settings parsing,
  resolution, validation, API and state migration.
- Deleting `settings/` entirely returns the app to defaults without errors.
- `es.js` split produces no behavior change (manual smoke test of every
  discovery mode, search, Surprise, Health, launch, gamepad).

### Decisions (agreed 2026-09-21)

1. **`es.js` split** into plain, ordered `<script>` files (no bundler, no
   behavior change):
   - `appState.js` — constants, shared state, DOM references, status
     surface, generation-ownership checks;
   - `libraryData.js` — loading, cache, existence checks, scan fallback;
   - `systemView.js` — startup, system rendering, sidebar list and search,
     theme logo, BIOS badge, PLAY availability;
   - `gamePanel.js` — selected game, preview media (artwork, video, CRT
     attach), metadata chips, Favorite button;
   - `discoveryViews.js` — discovery modes, Surprise and Library Health;
   - `launcher.js` — launch, player lifecycle, suspend/resume;
   - `input.js` — keyboard and gamepad wiring, application bootstrap.
   (Implemented; `listView.js`/`mediaPreview.js` were renamed to
   `systemView.js`/`gamePanel.js` because they own more than a list and
   media.)
   The split should keep "current system" an abstraction that can later be a
   virtual collection (see Phase 7.1), not only a folder.
2. **Per-game keys** use Batocera syntax: `snes["Chrono Trigger.sfc"].key=value`,
   path relative to the system folder; `"` and `\` inside the name are
   backslash-escaped. No hashes (the file must stay hand-editable).
3. **Library state:** `settings/library-state.json` is the single source of
   truth. `localStorage` is used only for the one-time import of existing
   browser data and as a temporary fallback when the server cannot write.
4. **Browser support:** current Chrome and Edge are fully supported; current
   Firefox and Safari are tested but labelled best-effort.
5. **Pinned EmulatorJS version:** 4.2.3 (the tested version). Phase 3 records
   the decision and the smoke-test matrix template; Phase 4 implements pinning.
6. **Implementation order:** R1 + R3 → R2 → writable folders → settings
   infrastructure → settings menu → library-state migration → R5, R6, R7.
   One commit per step; the full test suite runs after every step.


---

## Phase 4 — EmulatorJS runtime

**Goal:** make the emulator runtime reproducible and fully usable offline
without physically disconnecting, let users install it with one click, and let
them run other EmulatorJS versions side by side.

**Why:** the floating `stable` CDN can change under us; offline use currently
requires a manual download; and without a consistent runtime, the Phase 5
player cannot be tested reliably.

### Decisions (agreed 2026-09-21)

1. **Reference version 4.2.3** (latest stable; see `TESTING.md`). CDN URLs use
   the versioned path `https://cdn.emulatorjs.org/<version>/data/`, never
   `stable`.
2. **`system/emulators/data/` is removed entirely** — no fallback, no Health
   notice. Nothing was released with it and nobody uses it; `system/` stays
   application code only. `.gitignore`, README and THIRD_PARTY_NOTICES follow.
3. **Runtimes live only in `runtime/emulatorjs/<version>/`**; several versions
   may sit side by side. Any folder containing `loader.js` is detected.
4. **Our own manifests** (file list, sizes, SHA-256) are committed as data for
   each downloadable version, produced by a dev-time tool from the versioned
   CDN. The installer takes both the file list and verification from them.
   GitHub releases are `.7z` (not extractable with Node built-ins), so files
   are downloaded individually from the CDN.
5. **Downloadable in the UI:** the 4.2 series (4.2.0, 4.2.1, 4.2.2, 4.2.3).
   Anything else (4.3.0-pre, 4.1.1, 4.0.12, custom builds) is installed by
   hand: extract the release's `data/` contents into
   `runtime/emulatorjs/<version>/`; README and a UI hint explain how.
   Minimum supported EmulatorJS is 4.x; 3.x is not supported. (CDN check
   2026-09-21: 4.3.0-pre, 4.2.0–4.2.3, 4.1.1, 4.0.12 and 3.1.5 exist on the
   versioned CDN; 4.1.0 and 4.0.0 do not.)
6. **Setting `emulatorjs.version`**, global and per system (a system can stay
   on an older version if a core regressed). Default: the reference version.
   In online mode any CDN version works without downloading.
7. **Setting `emulatorjs.source`:** `auto` (local runtime of the chosen
   version if complete, else the versioned CDN), `online` (CDN only),
   `offline` (local only, never a network request).
8. **Labels** shown in SETTINGS and Health: `REFERENCE` (4.2.3, tested with
   Lobby240p), `VERIFIED` (manifest matches, not tested with Lobby240p),
   `UNVERIFIED` (manual install, no manifest), `INCOMPLETE` (manifest file
   missing or wrong). A non-reference choice shows "UNTESTED WITH LOBBY240P".
9. **"Only my systems"** installs each detected system's default core with its
   `-thread` / `-legacy` variants and `reports/` JSON, plus the shared files.
   Core files are named `cores/<core>[-thread][-legacy]-wasm.data` (4.2.3
   source).
10. **Offline with a missing core:** PLAY is disabled with a
    `CORE NOT INSTALLED` badge that leads to the installer — no failed launch.
11. **UI:** a Runtime part in SETTINGS (source, version, INSTALL VERSION with
    progress) and a runtime section in Library Health.
12. **No uninstall feature for now:** delete a version folder by hand; Health
    shows the disk space each version uses.

### Work items

- [x] Serve `runtime/` read-only at `/runtime/…` with the same containment,
  symlink and header rules as static files.
- [x] Remove `system/emulators/data/` support from `player.js`, `.gitignore`,
  README and THIRD_PARTY_NOTICES; the player uses versioned CDN/local URLs
  from `system/js/emulatorjsRuntime.js` (`ejs`, `runtime`, `fallback` query
  parameters).
- [x] Dev-time manifest tool (`tools/build-emulatorjs-manifest.js`) and
  committed manifests `system/data/emulatorjs/4.2.0–4.2.3.json` (built
  2026-09-21): 222–228 files / 227–244 MB per version, each with the
  version's own system → core table. `dosbox_pure` (DOS) exists only in
  4.2.2+, so the version choice must show when a system's core is missing
  from a version.
- [x] Runtime discovery: `system/runtimeInventory.js` + `GET /api/runtime`
  (reference, downloadable versions, installed versions with label, cores,
  issues and disk use, per-version core tables). Present files are verified
  against the manifest by SHA-256 once and remembered in
  `runtime/emulatorjs/<version>.verified.json` (size + mtime); later listings
  re-hash only changed files.
- [x] Installer (`system/runtimeInstaller.js`, `POST/GET/DELETE
  /api/runtime/install`): downloads into `runtime/emulatorjs-downloads/`,
  verifies size + SHA-256 with retries, moves files into place with
  `loader.js` last, skips files already verified, one job at a time,
  cancellable; leftovers are removed at startup. Real run 2026-09-21: the 8
  demo systems (61 MB, 68 files) installed and verified in 9 s and repaired
  the incomplete probe install.
- [x] Player loader: source + version resolution per system
  (`system/js/runtimeState.js` → `ejs`/`runtime`/`fallback`); offline mode
  makes no network request.
- [x] Network guard in the player: answer EmulatorJS's update check
  (`/stable/data/version.json`) locally in every mode; in offline mode also
  serve `player.html` with a `Content-Security-Policy` that allows only the
  page's own origin (plus `blob:`/`data:` as EmulatorJS needs), so no future
  EmulatorJS request can leave the machine. Verified in Chromium: offline
  launch with zero external requests and no CSP violations. EmulatorJS menus
  are pinned to the interface language (`EJS_language`), which also avoids
  requests for missing OS-locale translation files.
- [x] Settings `emulatorjs.source` (global) and `emulatorjs.version` (global +
  system, new `version` type) in the schema and SETTINGS; version choices =
  reference + downloadable + installed, shown with their state.
- [x] `CORE NOT INSTALLED` badge and PLAY gating in offline mode, plus a
  `NO CORE IN EMULATORJS <version>` block in every mode when the chosen
  version lacks the system's core (e.g. DOS before 4.2.2). The badge opens
  SETTINGS.
- [x] SETTINGS install rows (INSTALL MY SYSTEMS / ALL CORES globally,
  INSTALL THIS SYSTEM per system) with remaining size, progress, cancel and a
  manual-install hint for versions without a manifest; the version row shows
  the version, its state goes to the hint line.
- [x] Library Health runtime section with labels, disk usage, per-version
  problems and "OFFLINE READY: n OF m SYSTEMS" with the missing cores.
- [x] README: offline use, other versions, manual installation (plus
  CHANGELOG, TESTING and troubleshooting).
- [x] Licensing: THIRD_PARTY_NOTICES states that runtimes are downloaded on
  the user's machine from the official CDN, stay GPL-3.0 with their cores'
  terms, and that the repository only contains verification manifests.

**Acceptance:** with `offline` selected, a game launches with the network
cable connected and zero requests to the CDN (checked in devtools); a second
installed version can be selected per system; the installer survives
interruption; Health reflects runtime state accurately.
✅ Offline launch with zero external requests verified in Chromium; per-system
versions, interruption/cancel cleanup and Health covered by tests and a real
install; other browsers at the release gate.

**Early probe (start of phase) — done 2026-09-21:** a local runtime served
from `runtime/emulatorjs/4.2.3/` and the versioned CDN both load under COEP.
Chromium 152: isolated, NES local ✅, NES CDN ✅. Safari 26.6: isolated, NES
local ✅, NES CDN ✅, PSP (threaded `ppsspp`) local ✅ (intro video played). Firefox is left to the
release gate. Findings that change the work items:

- EmulatorJS 4.2.3 always fetches `https://cdn.emulatorjs.org/stable/data/version.json`
  (update check) when the page host is `localhost`/`127.0.0.1`
  (`emulator.js`, constructor), even with a local runtime. Lobby240p must
  suppress it (see work item) so offline mode makes no network request.
- With WebGL2 available, 4.2.3 still loaded `fceumm-legacy-wasm.data`: all
  existing variants of a core must be installed for offline use.
- Not every variant exists (`ppsspp` has only `-thread`): the manifest tool
  must probe each variant.
- The Wake Lock request is refused when the page is not visible or permission
  is denied; harmless unhandled rejection.


---

## Phase 5 — In-page player

**Goal:** launch games inside the launcher page instead of a popup, framed in
a CRT TV or an arcade cabinet, with optional fullscreen and configurable
shaders; move save safety onto disk.

**Why:** popups break couch/gamepad use (browsers may block a
gamepad-triggered `window.open`), feel dated, and prevent a TV-like
experience. Saves living only in browser storage are one "clear site data"
away from being lost.

Split (agreed 2026-09-22): **5a** player, layout, frames, exit, settings,
play time; **5b** saves and Continue, briefly re-reviewed once 5a exists.

### Decisions (agreed 2026-09-22)

1. **Host:** `player.html` runs in a same-origin **iframe** inside the
   launcher (one EmulatorJS instance per page; removing the iframe tears it
   down). `player.mode`: `inline` (default) or `popup` (kept for multi-monitor
   use).
2. **Layout** `player.layout`: `panel` (default) — the game replaces the game
   info panel; sidebar and system logo stay. `scene` — the whole window
   becomes a scene (dark room with a CRT TV, or an arcade hall) with the game
   screen at a moderate size inside it, not stretched. Retro resolutions look
   right at about 2× (NES 256×240 → 512×480, PSP 480×272 → 960×544), which
   fits the panel at 1440×900 and larger. The game area keeps its aspect
   ratio (4:3, or the system's own, e.g. GBA/PSP). Integer scaling only if
   the probe shows the native resolution can be known reliably.
3. **Frames** `player.frame`: `none` | `crt-tv` | `arcade`
   (global/system/game). Claude draws project-created SVG prototypes; they
   are reviewed later.
4. **Exit paths** (all three): a "← LOBBY" button added to the EmulatorJS
   toolbar through the documented `EJS_Buttons` (EmulatorJS's own Exit
   button hidden — 4.2.3 has no `EJS_onExit`); a `✕` in the frame corner that
   appears on mouse movement; holding Escape or Select+Start for 1.5 s.
   The launcher listens to keys inside the same-origin iframe.
   *Implementation note:* EmulatorJS 4.2.3 drops custom `EJS_Buttons`
   entries (only its own buttons can be changed), so there is no toolbar
   "← LOBBY" button yet; EmulatorJS's Exit button is hidden. Add the toolbar
   button when a supported EmulatorJS version accepts custom buttons.
5. **Exit confirmation:** always shown — SAVE & EXIT · EXIT · CANCEL. With
   `player.autosaveOnExit=true` (default **false**, global/system) it saves
   without asking (a short "SAVING…" is shown).
6. **Controlled exception to "documented EmulatorJS only":** one isolated
   adapter may call `EJS_emulator.gameManager.getState()` / `.loadState()`
   for SAVE & EXIT, autosave on exit and in-game loading. It checks that the
   functions exist at run time and is tested per supported version; when
   they are missing, those features are hidden and only documented paths
   remain. Closing the browser tab cannot autosave reliably (documented).
7. **Settings:** `player.mode`, `player.layout`, `player.frame`,
   `player.shader` (`none` or one of the nine 4.2.3 CRT shaders via
   `EJS_defaultOptions.shader`; global/system/game), `player.fullscreenOnLaunch`
   (`EJS_fullscreenOnLoaded`; global/system), `player.volume` (0–100,
   `EJS_volume`; global), `player.autosaveOnExit`. THIS GAME becomes
   available in SETTINGS. No settings UI inside the player.
8. **Save states (5b):** each save is kept separately under
   `saves/<system>/<game>/states/` as `<timestamp>.state` + screenshot `.png`
   (EmulatorJS provides the screenshot), plus `index.json` listing kind
   (`manual` / `autosave`), time (written by the server) and files. The last
   **10** manual saves are kept (setting), the oldest removed; autosave is
   **one separate slot** overwritten on each exit. `▶ CONTINUE` loads the
   newest of all via the documented `EJS_loadStateURL`; `LOAD STATE…` lists
   saves with screenshots and dates in the sidebar. In-game "Save State"
   goes to disk through the documented `EJS_onSaveState`; in-game "Load
   State" uses the adapter (hidden without it). `EJS_onSaveSave` SAV exports
   go to the same folder; automatic SRAM backup is out of scope.

### 5a work items

- [x] Iframe host in `panel` and `scene` layouts; launcher suspend/resume and
  input handover (launcher input paused while playing).
- [x] `player.mode` popup kept as an option.
- [x] SVG frames (CRT TV, arcade cabinet) and the two scenes.
- [x] Fullscreen of the current layout; `player.fullscreenOnLaunch`.
- [x] Exit paths and the confirmation dialog (EXIT · CANCEL in 5a; SAVE &
  EXIT arrives with the save store in 5b); EmulatorJS adapter with feature
  detection.
- [x] `player.mode`, `player.layout`, `player.frame`, `player.shader`,
  `player.fullscreenOnLaunch`, `player.volume` in schema, SETTINGS and the
  player (`player.autosaveOnExit` moves to 5b with the save store).
- [x] "PRESS START" layer inside the player page, shown only when a Web Audio
  test context in that page starts suspended (Safari); a click or key inside
  the iframe dismisses it and lets EmulatorJS start.
- [x] Play-time tracking: session duration stored as aggregate `playTime`
  in library state.

5a notes (done 2026-09-22): the frames have a fixed 4:3 screen and
EmulatorJS letterboxes other aspect ratios inside it; integer scaling and
per-system screen shapes (GBA, PSP) are left for the frame review. Play
time is not shown in the UI yet (candidate for Phase 7). Remaining manual
checks for the release gate: Safari PRESS START in the real launcher,
Select+Start with a real pad, memory over repeated launches.

**5a follow-up (user test, 2026-09-22)** — done:

- [x] Escape hold: the exit dialog ignores key repeat (it closed itself).
  In fullscreen the first Escape leaves fullscreen (browser rule).
- [x] Safari ⛶ after GO FULLSCREEN: no nested fullscreen request; the player
  fills the window instead (also when a gamepad launch cannot go fullscreen).
- [x] Safari silent preview: muted fallback shows CLICK FOR SOUND and
  unmutes at the next click or key press.
- [x] Informational status messages hide after 5 s (no gamelist, installs,
  export/import); messages with an action stay.
- [x] DON'T ASK AGAIN in the exit dialog → `player.confirmExit=false`.
- [x] Start screen: gamepad Up/Down/A; Enter or Space enters; the fullscreen
  prompt is skipped when the window is already fullscreen; a gamepad A on GO
  FULLSCREEN explains that fullscreen needs a key, click or browser menu.
  Safari's native fullscreen (measured 2026-09-22) keeps the toolbar and the
  notch strip: detected as full screen width and within 48 px of its height;
  entering fullscreen while the question is shown dismisses it.
- Safari preview sound (probe 2026-09-22): AAC audio behaves as designed
  (muted until the first interaction). Videos whose audio is MP3 inside MP4
  (demo 1, 4, 5; common in scraped media) play silently in Safari — a
  library media issue: README documents the FFmpeg audio conversion (user
  decision 2026-09-22: no Library Health check). The bundled demo videos are
  converted when they are replaced before the release (release gate).
- [x] Mouse-free launcher: L1/R1 · PageUp/PageDown step through ALL →
  RECENT → FAVORITES → MOST PLAYED → NEVER PLAYED → FORGOTTEN; Start · M
  SETTINGS; Select · H LIBRARY HEALTH; X · R Surprise; Y · F Favorite.
  Letter keys avoid A S D Z X C and are ignored with Ctrl/Cmd/Alt and while
  typing in search.
- [x] Controls help bar at the bottom (`ui.helpBar`, default on), per screen,
  keyboard or gamepad labels after the last input used.

### 5b decisions (agreed 2026-09-22)

EmulatorJS 4.2.3 findings: in-game Save State hands `EJS_onSaveState` the
state but its screenshot is always undefined (`takeScreenshot` resolves
`{blob, format}`, the caller reads `screenshot`); `EJS_onLoadState`,
`EJS_onSaveSave` and `EJS_onLoadSave` replace the menu's browser-storage /
download / file-picker behavior; `EJS_loadStateURL` loads a state at start
— but only 10 ms after the game starts, before the first frame, which PSP
ignores (probe 2026-09-22: a load at frame 12 works; `load_state` returns 0
on success). CONTINUE therefore downloads the state while the game boots and
loads it through the adapter once the core has run 30 frames.

1. **Folder:** `saves/<system>/<ROM file name>--<8 hex>/`; the hex is the
   start of SHA-256(system + raw ROM path), so equal names never collide.
   `index.json` records system, ROM path and name. A renamed or moved ROM
   starts a new folder; old saves stay.
2. **Screenshots:** the adapter exception grows to EmulatorJS's own
   screenshot function (feature-detected); without it saves have no picture.
3. **In game:** Save State → disk with a short "STATE SAVED"; Load State →
   an overlay list inside the player (screenshot, date, MANUAL/AUTO),
   keyboard/gamepad navigable, loaded through the adapter (hidden without it).
4. **Launcher:** `▶ CONTINUE` (newest save, loaded once the game runs) and
   `LOAD STATE…` (sidebar list); both also work in popup mode.
5. **Exit:** SAVE & EXIT in the dialog; `player.autosaveOnExit` (default
   false, global/system) saves to the one autosave slot on exit, also when
   `player.confirmExit=false`.
6. **Keeping:** up to `saves.keepStates` (default 10) manual states, oldest
   removed; one autosave slot overwritten; states gzip-compressed; delete
   from the list (Delete / X) after a confirmation.
7. **SAV:** Export Save File → `saves/…/sav/` (last 5 kept); Import Save File
   loads the newest from there. EmulatorJS's automatic SRAM in browser
   storage stays out of scope.

### 5b work items

- [x] Save store API (`saves/<system>/<game>/…`, `index.json`, rotation);
  store states compressed (gzip, Node built-in): a PSP state is ~40 MB raw.
- [x] SAVE & EXIT in the exit dialog and `player.autosaveOnExit` (default
  false, one autosave slot) through the adapter.
- [x] In-game save states to disk (`EJS_onSaveState`), SAV exports.
- [x] `▶ CONTINUE` and the SAVES list (launcher sidebar) with screenshots.
- [x] In-game Load State through the adapter.

5b notes (implemented 2026-09-22): the adapter also covers pause/play (the
game stands still under the exit dialog and the Load State overlay) and
save-file import (`getSaveFilePath`, `FS`, `loadSaveFiles`), all
feature-detected in `emulatorAdapter.js`. The launcher button is named SAVES
(key L, gamepad R2).

**Phase 5 done — 2026-09-22.** User-verified in Chrome and Safari: in-game
Save/Load State, SAVE & EXIT, CONTINUE and the SAVES list. Safari's PRESS
START now appears when the game starts (a click during loading did not
unlock EmulatorJS's audio and needed a second click); accepted by the user.
Still for the release gate: memory over repeated launches, frame review
(integer scaling, per-system screen shapes).

**Acceptance:** gamepad-only launch → play → exit → launcher works without a
popup; frames scale correctly at common resolutions; memory is released after
exit (verified over repeated launches); saves survive clearing browser data.


**Early probe — done 2026-09-22** (EmulatorJS 4.2.3 in a same-origin
iframe; Chromium 152 and Safari 26.6, Firefox left to the release gate):
isolation and SharedArrayBuffer inside the iframe ✅; NES and threaded PSP run
✅ (Chrome and Safari); the parent sees keydown events inside the iframe and
can time a held Escape ✅; the framed container goes fullscreen ✅; the
parent's Gamepad API sees an 8BitDo Arcade Stick (standard mapping) while the
game has focus, so Select+Start (buttons 8+9) can be detected ✅; adapter
`getState`/`loadState` work (NES 13 KB, PSP ~40 MB) ✅; `getVideoDimensions`
reports the native size (NES 256×224) ✅; removing the iframe stops the game.
Findings: objects passed from the parent must be recreated in the iframe
(EmulatorJS uses `instanceof File`) — the real player passes URLs only;
Safari keeps audio suspended until a click/key inside the iframe (PSP waits
on a black screen), EmulatorJS only handles this on mobile Safari → the
"PRESS START" layer; gamepad input is not a user activation, so gamepad-only
Safari users need one click/key per launch (Chrome starts immediately).


---

## Phase 6 — Full BIOS verification

**Goal:** Library Health tells the user exactly which BIOS files are missing
or wrong, including files inside ZIP archives.

**Why:** today Lobby240p only checks that `psx.zip` exists. Users need to know
*which* region file is missing, and whether a file is corrupt.

- [x] **BIOS manifest** (data file, not code): for each system — expected
  file names, required/optional, region/hardware notes, known MD5 where
  EmulatorJS docs provide it, source URL and verification date. Replaces
  `BIOS_MAP`.
- [x] **ZIP inspection without dependencies:** read the ZIP central directory
  with `fs` to list member names and sizes (no extraction needed).
- [x] **Deep check (always, cached):** MD5 of files and ZIP members (inflate with the
  built-in `zlib`). Diagnostic only, on demand, never blocks launching.
- [x] **Report:** per system, per file: present / missing / wrong hash /
  unreadable; hints for common mistakes (case mismatch, wrong folder, wrong
  extension, file inside a nested folder in the ZIP).
- [x] **Two-level BIOS report** (agreed 2026-09-21) so users are not warned
  about systems they do not play:
  - **Your library** (shown by default): only systems that have playable
    games — empty system folders do not count (today they do). Ordered
    missing-required, missing-optional, then present; missing required BIOS
    is the headline warning.
  - **All systems** (collapsed to one summary line, e.g. "ALL SYSTEMS: 5 OF
    18 BIOS FILES PRESENT ▸"): every BIOS file Lobby240p knows, de-duplicated
    by file (`gb.zip` serves gb/gbc/gba, `nes.zip` serves nes/famicom/fds),
    with the systems each file serves and its status. Useful when preparing a
    library or adding a system. The expander must be keyboard- and
    gamepad-operable.
  - Both levels use the same per-file detail (ZIP members, hashes) once the
    items above exist, e.g. "psx.zip: 5 of 7 variants, scph1001.bin missing".
- [x] BIOS URL rule is unchanged: only an existing BIOS is passed to
  EmulatorJS.

**Acceptance:** fixtures cover present/missing/partial ZIPs, wrong hashes,
case mismatches and corrupt archives; the library level ignores empty and
unsupported systems; the all-systems level lists each BIOS file once; no
library file is ever modified.

### Decisions (agreed 2026-09-22)

1. **Manifest:** `system/data/bios.json` (browser + server) replaces
   `BIOS_MAP`: per BIOS file the systems it serves, members with
   requirement level, region/hardware note, accepted MD5s with source.
2. **MD5 sources:** the emulatorjs.org system pages first, then the libretro
   documentation of the core EmulatorJS uses; each hash records its source
   URL and date; files without a documented hash are checked for presence
   only.
3. **Several accepted MD5s per file.** A hash matching none is reported as
   UNKNOWN VERSION (a warning), never as broken.
4. **"One of" groups:** e.g. PSX region files — reported like "2 of 3 region
   files (EU missing — European games may not start)".
5. **ZIP and MD5 checks** with Node built-ins only (central directory, stored
   and deflate members), nothing extracted or written, `games/` untouched.
   Hashes are always computed (small files), cached by size + mtime. 7z/RAR
   and other methods: CONTENTS NOT CHECKED.
6. **Hints:** loose member files in `games/bios/` ("put it inside
   psx.zip"), wrong folder (`games/bios/<sub>/`, `games/roms/<system>/`),
   case mismatch, double extension, members under another name found by
   MD5.
7. **Two-level report** as agreed 2026-09-21 (library systems with
   playable games only; all-systems summary line, expandable with
   Enter/A).
8. **Launcher badge** shows BIOS INCOMPLETE / UNKNOWN BIOS VERSION; PLAY is
   never blocked; only an existing BIOS file is passed to EmulatorJS.

Implementation notes (2026-09-22): all 62 MD5 values came from the
emulatorjs.org system pages (libretro docs were not needed); the DSi files
have none and are checked for presence only. Only a readable BIOS file is
passed to EmulatorJS (a damaged one is not), under its real name when only
its capitals differ. The all-systems list shows each file's status per
system (nes.zip can be fine for NES and incomplete for the Disk System).
User check with a full BIOS set (2026-09-22) led to four fixes: no rename
hint for a second copy of a file already present under its name; the
PlayStation core (pcsx_rearmed) looks for lower-case `psxonpsp660.bin`
(the EmulatorJS page spells it in capitals — both accepted); further
accepted MD5s from the libretro BIOS database (`alsoFrom`; e.g. the common
`bios_MD.bin`); "N of M" only for region groups (`reportMissing`), one
Amiga Kickstart / 3DO BIOS is enough; an unknown version of a file the
system does not need is a note, not a warning.

**Phase 6 done — 2026-09-22.** User-verified with a full BIOS set: no false
hints; remaining warnings are genuine undocumented dumps (Sega CD US,
BS-X) and a missing optional Saturn BIOS.


---

## Console frames and player polish (2026-09-22 – 2026-09-23)

Done during the release-gate work, before Phase 7, and tagged `v0.9.0`.

Console frames (user decisions 2026-09-22): layered
  console + TV pictures from ckau-book (CC BY-NC-SA 4.0), downloaded from
  SETTINGS into `runtime/frames/`, never bundled; without them consoles use
  the project's CRT TV and arcade systems its arcade cabinet (both
  AI-generated pictures, bundled). Defaults CONSOLE + TV and FULL SCENE; corner buttons ⛶ (scene
  fullscreen), GAME (game-only fullscreen), ✕.
  - [x] GAME fullscreen button.
  - [x] Group A, 19 TV consoles: nes, famicom, fds, snes, sfc, n64,
    megadrive, genesis, sega32x, mastersystem, segacd, saturn, psx, 3do,
    pcengine, pcfx, atari2600, atari5200, atari7800.
  - [x] One shared TV for every system (`player.consoleTv`, default the NES
    television, taken from the Famicom picture where nothing covers it),
    after the user found some TVs too small.
  - [x] Group B handhelds: gb, gbc, gba, gamegear, ngp, psp, lynx. A handheld
    frame is the device itself (tv box = content box, photographed size, no
    shared TV); the cartridge or box beside it is cropped away so the screen
    stays as large as the device allows.
  - [x] NDS: both screens instead of the planned top-screen crop (user
    decision 2026-09-22, keeps touch games playable). melonDS draws the two
    screens in one picture; `melonds_screen_gap=98` (EJS_defaultOptions)
    makes its gap as tall as the hinge in the photo, and the hinge is drawn
    over it. Verified with a real game: the output fills both screens of
    the picture.
  - Not planned: jaguar, colecovision, wonderswan, wonderswancolor (user
    decision).
  - [x] Arcade cabinet (user's AI-generated pictures, 2026-09-23, bundled,
    replacing the SVG cabinet): horizontal and vertical monitor, AUTO from
    the core's output aspect (`gameManager.getVideoDimensions`, adapter
    capability `video`), `player.arcadeScreen` per game. CONSOLE + TV falls
    back to it for arcade systems. Verified 2026-09-23 with FBNeo: dino
    (384x224, aspect 1.33) stays horizontal, 1942 (256x224 frames, aspect
    0.75) turns vertical. mame2003 not verified: the user's ROMs are newer
    sets it cannot start ("Failed to start game", not a frame problem).
  - [x] Placeholder for consoles without a picture: the user's AI-generated
    TV (tv-2, TV only after a TV + console try looked too busy and too
    NES-like), replacing the SVG CRT TV as `crt-tv`. TV and cabinet edges
    fade into the scene.
  - [x] Measuring tool in the repo: `tools/frame-measure.js` (the
    measurements were first made with throw-away scripts).
  - [x] Handheld shaders as system lines of the default settings file
    (`crt-zfast`; PSP none) and three-level RESET rows in SETTINGS with a
    `.bak` backup; `crt-geom` as the built-in default game shader for
    everything else (user decisions 2026-09-23).
  - [x] Glass on the console frames: the picture's own glass drawn over the
    game at 30% (`--frame-glass-opacity`), so it no longer looks pasted
    on. Cartridges in front of the screen removed (2600, 32X: `remove`
    boxes); the own TV is cut 3 px wider and holes are joined in one SVG
    mask (overlapping holes cancelled each other with even-odd). The dark
    marks under the shared TV turned out to be its own feet.
  - [x] `frame-measure.js review`: every frame in one contact sheet, drawn
    with the player's layers (replaces the throw-away review page).
  - [x] Pack management: REMOVE CONSOLE FRAMES (second Enter), SHA-256
    check in Library Health (`GET /api/frames/verify`), and INSTALL
    downloads damaged pictures again.
  - [x] Aspect ratio / integer scale discussed and prototyped; not
    implemented (see [lessons-and-studies.md](lessons-and-studies.md)).

## Release plan and discussion queue (2026-09-23 – 2026-09-26)

- **Release plan changed (2026-09-23):** v1.0.0 takes in Phase 7 (all but
  LAN and netplay); Phase 7's scope is frozen; Phase 8 becomes v2.0.0;
  `v0.9.0` tags Phases 3–6 and the console frames. Why: Phase 7 is what
  makes the launcher complete for daily use, while LAN and netplay change
  the security boundary and deserve their own major version.
- **EmulatorJS dependencies (2026-09-23):** Lobby240p keeps depending on
  EmulatorJS at run time (CDN or installed runtime), never bundles it, and
  always loads a versioned path. v1.0.0 adds save metadata (version and
  core), CHECK FOR NEW VERSIONS on request, and a compatibility-check tool.
  The CDN and frame-pack sources are not mirrored unless needed (see
  [roadmap.md](roadmap.md), unscheduled work).
- **Integer scale (2026-09-23):** prototyped and shelved (see
  [lessons-and-studies.md](lessons-and-studies.md)).
- **Interface shell (2026-09-26):** designed with an interactive mockup and
  approved: a full settings screen, a game menu, a pause menu, a simpler
  game panel, a save picker, a clickable help bar and a new key table. It
  is [Phase 7.0](#phase-70--interface-shell-2026-09-26--2026-09-28). Principle 8 (input parity) was
  added at the same time.
- **Documentation overhaul (2026-09-26):** the root keeps only the
  user-facing README, `LICENSE` and `CHANGELOG.md`; all technical
  documentation lives in `docs/` with a map ([README.md](README.md)); the
  maintainer notes, `TODO.md` and the audit reports were merged into it and
  removed. The README's final user-guide rewrite happens at the release
  gate; each Phase 7 sub-phase updates its documents.

---

## Phase 7.0 — Interface shell (2026-09-26 – 2026-09-28)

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
- [x] **7.0d** The pause menu; `player.confirmExit` and DON'T ASK AGAIN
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
- [x] **Pause menu** (the exit dialog grown): opened as today (hold Esc, hold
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

**Built (2026-09-28)** on branch `phase-7.0`, ten commits, 318 tests.
Implementation notes beyond the plan above:

- **Shader previews** (2026-09-26): instead of sample pictures drawn in
  CSS, the shaders' own GLSL code (embedded in EmulatorJS) renders a crop of
  the splash once (`tools/shader-previews.js`, kept as a maintainer tool;
  the user chose the crop). Checked against EmulatorJS itself: the same raw
  frame gave identical pictures for crt-geom and crt-beam.
- **Screens** (`screenHost.js`) own the input while open; a command a
  screen does not define does nothing. Closing a screen restarts only the
  preview (`restartGamePreview`), not the game's save list, after a test
  showed CONTINUE briefly disappearing.
- **Save metadata** was pulled in from the release gate: states record
  `ejsVersion` and `core` (`getCore()`, a new adapter capability); CONTINUE
  picks the newest compatible state.
- **Game level**: seven more settings; `emulatorjs.version` and
  `player.consoleTv` are resolved per game. `saves.keepStates` gained a
  step, so the menus can change it.
- **Gamepad**: Select = GAME MENU (and level in SETTINGS), R2 = the
  on-screen keyboard, L2 = tap CONTINUE / hold the save picker; LIBRARY
  HEALTH through SETTINGS. L1/R1 keep cycling the views until 7.1.
- **Pause menu**: `player.confirmExit` and DON'T ASK AGAIN removed; a
  leftover line is ignored without an issue (`RETIRED_KEYS`).
- Found on the way: the runtime install rows offered a manual-install row
  per game; `saves.keepStates` could not be changed from the menu.

## Phase 7.1 — Virtual system cards (2026-09-29 – 2026-09-30)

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

**Built (2026-09-30)** on branch `phase-7.1`, three commits, 320 tests.
Implementation notes beyond the plan above:

- **7.1a**: loaded games are stamped with their system
  (`stampGameSystem`, never overwritten); `activeGameSystemId()` is the one
  source for everything about the selected game. The BIOS state got its own
  generation (`state.biosGeneration`), because a collection card's games
  change system without a card change.
- **7.1b**: the cards are entries of `state.systems` marked
  `collection: true` (chosen over a parallel list, so the carousel,
  generations and the selection restore stay as they were);
  `librarySystems()` serves the places that mean real systems. Rows and
  badges name the system by its folder id (`PSX`). A card's list is
  derived on every visit, not cached; unfavoriting on FAVORITES keeps the
  row until the card is left. Without a remembered card the start opens
  the first real system (ALL GAMES would load the whole library). The
  selection keeps `gameSystemId`. Most Played and Forgotten have no theme
  metadata: their labels come from `setFallbackSystemLabel`.
- **7.1c**: `discoveryViews.js` was removed; its library records and
  SURPRISE moved to `collectionCards.js`. The carousel is rebuilt on every
  step (a card that filled or emptied appears or is skipped) and when a
  collections setting changes. Paging uses the rows the list shows
  (10 before layout). Found in the browser: moving through a collection
  flashed BIOS CHECK… and briefly disabled PLAY on every system change, so
  a system's BIOS answer is now remembered for the card visit
  (`state.biosResults`).

## Phase 7.2 — Library (2026-09-30 – 2026-10-01)

Plan agreed with the user on 2026-09-30 (decisions below). One branch
`phase-7.2`, one commit per step, merged when 7.2a–c are done and tested
(with the user's OK).

**Steps:**

- [x] **7.2a The list: sorting, filters, A–Z, search.**
  - A LIST section in the GAME MENU (Select, the help bar), opened directly
    with the new key **O**. The menu opens without a selected game too
    (then with LIST only), so a filter that empties the list can always be
    undone.
  - **Sorting:** name, year, rating, last played, play count, play time,
    and LIST ORDER (`default`): each list's own order (the gamelist's on a
    system card, the card's on a collection card: Last Played by recency,
    Most Played by count …). One global setting `list.sort` (decision B),
    in a new LIST section of SETTINGS too.
  - **Filters:** genre, players, developer / publisher, year range,
    favorites only; each chosen with ◀ ▶ among the values the current list
    has. Temporary: they stay on a card for the session; the sidebar title
    shows `FILTERED · 12 / 166`; CLEAR FILTERS removes them.
  - **A–Z jump:** Shift+letter on the keyboard jumps to the first game
    starting with it (plain letters stay shortcuts); the R2 on-screen
    keyboard gains a JUMP key (a letter jumps instead of filtering).
  - **Global search:** searching on the ALL GAMES card already is; when a
    search finds nothing on a system card, a SEARCH ALL GAMES action moves
    to ALL GAMES with the same query.
- [x] **7.2b Custom collections.** Stored in `settings/collections.json`
  (games as `[systemId, romPath]`, like the library state), served by
  `/api/collections` and validated by a module shared with the server. The
  GAME MENU gains COLLECTIONS: add / remove the selected game per
  collection, NEW COLLECTION (the name typed with the R2 keyboard), rename,
  delete (press twice). Each collection is its own carousel card
  (`custom-<id>`, its name as text: the one shared theme logo would make
  every custom card look alike; decided while building, 2026-09-30).
  LIBRARY DATA export / import include the collections.
- [x] **7.2c 1G1R grouping.** Within a system, games whose names match once
  region and revision tags (`(USA)`, `(Europe)`, `(Rev 1)`, `[!]`) are
  removed become one row: the last played version, else the preferred
  region, else the highest revision. (Built as `library.region`, USA /
  EUROPE / JAPAN, then World and the other regions: a free-text order
  cannot be chosen with ◀ ▶; decided while building, 2026-09-30.) The row shows `3 VERSIONS`; the GAME MENU's VERSIONS section
  picks another. Global setting `library.group`, **off by default**
  (decision C). Favorites, history and saves stay per ROM path.

**Decisions (user, 2026-09-30):**

- **A. Scope:** 7.2a–c for v1.0.0; 7.2d (below) moves to v1.x.
- **B. The sort is one global setting** (`list.sort`), not remembered per
  card; its DEFAULT value keeps every list's own order.
- **C. 1G1R grouping is off by default.**
- **D.** Sorting and filters live in the GAME MENU's LIST section (O);
  A–Z by Shift+letter and the keyboard's JUMP key (no holds: they stay
  for the save picker and the pause menu); each custom collection is its
  own card.

**Built (2026-10-01)** on branch `phase-7.2`, three commits, 338 tests.
Implementation notes beyond the plan above:

- **7.2a**: `listView.js` arranges the card's games before the search
  (`listedGames`). The sort's DEFAULT is named LIST ORDER. The GAME MENU
  opens without a game (LIST only) and follows the selection when a filter
  moves it (`syncGameMenuGame`). Settings rows got a `choice` type (the
  filters) and an optional level of their own (the global sort inside the
  GAME MENU). Found in the browser: a running server started before a
  schema change refuses the new key, so the value seems stuck; the server
  must be restarted after an update (a version check between launcher and
  server is a possible later safeguard). A search on a filtered card says
  so when it finds nothing.
- **7.2b**: `customCollections.js` (shared) owns the schema and every
  change; `/api/collections` never overwrites a damaged file. Custom cards
  show their name as text rather than the shared theme logo, which would
  make them all alike. The on-screen keyboard gained a name mode (CANCEL;
  Enter finishes on a physical keyboard). Collections are renamed with N or
  R2 and deleted with Del / X twice; deleting the card on show opens the
  first system.
- **7.2c**: `romNames.js` (shared) reads the tags from the name and the
  file name. `library.regionOrder` became `library.region` (USA / EUROPE /
  JAPAN, then World and the rest): an order cannot be chosen with ◀ ▶. A
  remembered version another stands for comes forward at start
  (`preferVersion`). The maintainer's library has no multi-version games,
  so grouping was checked by the tests only.

## Phase 7.3 — Personality and UX (2026-10-01 – 2026-10-02)

Plan agreed with the user on 2026-10-01 (decisions below). One branch
`phase-7.3`, one commit per step, merged when 7.3a–c are done and tested
(with the user's OK).

**Steps:**

- [x] **7.3a UI sounds.** Short chiptune-style sounds made in code with the
  Web Audio API (`uiSounds.js`; no sound files, no downloads, no licences):
  moving through the list and the cards, confirm, back / close, Favorite on
  and off, PLAY's "coin", a refused action ("bonk"), a screen opening.
  Settings (global, INTERFACE): `ui.sounds` (on) and `ui.soundVolume`
  (0–100, 40). Silent while a game runs; a held direction does not
  machine-gun the tick. `ui.language` is retired (a leftover line is
  ignored silently, like `player.confirmExit`).
- [x] **7.3b Statistics.** The library state gains monthly totals per game
  (`"2026-10": [plays, seconds]`, at most 24 months): schema version 4,
  version 3 files migrate. Months before the update are unknown; the screen
  says "since". A STATISTICS section of SETTINGS (full width like LIBRARY
  HEALTH; the key **T** opens it): totals (play time, plays, games played of
  the library, Favorites), this month and last month, systems by play time,
  the top 10 games by time and by plays, never played.
- [x] **7.3c Search grid.** When a search narrows the sidebar list to as
  many games as fit as tiles (3 columns, or 2 on a narrower sidebar; about
  9 at 1440×900), the list turns into a grid of artwork tiles (thumbnail,
  else image, else marquee; the name when there is none) with the name and
  tags under each. ← → move within the grid (no system change there; Esc
  clears the search first), ↑ ↓ by a row. Only for a search, not filters.
  Global setting `ui.searchGrid` (on).

- [x] **Fix:** in the search grid the arrows moved the search box's caret
  (the box keeps the focus while typing). While a grid is shown, ← → and
  ↑ ↓ move between its tiles even with the focus in the search box.
- [x] **7.3d Grid view everywhere** (the user's idea, 2026-10-02). Setting
  `list.view`: AUTO (default), LIST, GRID; global and per system (THIS
  SYSTEM can force LIST or GRID; collection cards follow the global
  value). AUTO shows a grid when at least 70 % of the card's games name
  artwork (thumbnail, image or marquee in the gamelist), else a list; a
  fixed threshold, not a setting. With LIST, a search that fits still
  turns into the search grid. In a grid ← → move between tiles, so
  **L1/R1 · PgUp/PgDn change the system** there (no paging in a grid; held
  ↑ ↓ and A–Z cover long lists); ◀ ▶ still work with the mouse. The help
  bar follows the mode.
- [x] **7.3e Virtual lists** (decided 2026-10-02 after the measurement
  below). The list and the grid draw only the rows in view plus a small
  buffer once a card has more than a few hundred games, so drawing,
  searching, sorting and filtering take a few ms whatever the library's
  size; the highlight touches only the old and the new row. Small lists
  keep drawing every row. Keyboard, gamepad, mouse, A–Z, paging and the
  screen-reader attributes keep working on the rows in view. Built
  2026-10-02 with a faster `/api/exists` (each folder checked once per
  request): a 39,600-game card draws in 8 ms (grid) / 2 ms (list), a step
  takes 0.5 ms, the start takes 1.5 s (was 14 s).
- [x] **Large archive measurement:** a maintainer tool generates a large
  fake library (thousands of games with gamelists, artwork and empty ROM
  files) for a second server (`PORT`, `LOBBY240P_TEST_ARCHIVE_ROOT`);
  render and scroll times of the list and the grid are measured, and the
  grid draws only the visible tiles if the numbers call for it. Measured
  2026-10-02 (Apple Silicon): 5,500 games list 38 ms, grid 127–189 ms;
  13,750 (ALL GAMES) list 144 ms, grid 492 ms; 39,600 (a MAME set) list
  393 ms, grid 1.3 s and about 14 s to the first list at start. Hence
  7.3e.

**Decisions (user, 2026-10-01):**

- **A. Must-have for v1.0.0:** UI sounds and the statistics screen; the
  search grid is added (the user's idea).
- **B. English only, forever:** no other UI language, no i18n; the item is
  dropped and `ui.language` retired.
- **C. Not in v1.0.0:** background music (v1.x or never), attract mode
  (v1.x), a general grid view (v1.x, after a mockup). The shortcut help
  overlay is dropped: the clickable help bar does that job.
- **D.** Sounds on by default at 40 %; schema 4 for the monthly totals; T
  for STATISTICS; no mockup for the search grid.

**Built (2026-10-02)** on branch `phase-7.3`, eleven commits, 357 tests.
Implementation notes beyond the plan above:

- **7.3a**: one voice, like an old sound chip (a new sound cuts the one
  playing); moves closer than 90 ms are skipped and a run of them is
  quieter. Browsers allow sound only after a click or key press, so a
  gamepad-only start is silent until then. The user listened and kept
  the sounds as they are.
- **7.3b**: the oldest month any record has tells since when months are
  counted (no extra field). The library counts its entries as the lists
  show them (a demo library shares ROMs between entries). Found by a test:
  the 24-month limit was applied before invalid months were dropped.
- **7.3c**: the search box keeps the focus while typing, and the arrows
  first moved its caret (reported by the user); while a grid is shown they
  move between tiles there too. Esc outside the search box and the
  gamepad's B clear a search.
- **7.3d** (the user's idea): `list.view` AUTO / LIST / GRID, global and
  per system; AUTO by a fixed 70 % share of games naming artwork. In a grid
  L1/R1 · PgUp/PgDn change the system. Found in the browser: a long grid's
  rows shrank (tiles hide their overflow) and a list drawn in a hidden tab
  stayed a list; rows now keep their height and a ResizeObserver redraws
  when the columns that fit change.
- **Measurement** (`tools/large-library.js`): with 39,600 games the grid
  took 1.3 s to draw and 14 s to the first list at start; the ROM
  existence check alone took 2.6 s (about six system calls per file).
- **7.3e**: virtual lists above 300 games (six rows of buffer, rows kept
  while scrolling) and `/api/exists` checking each folder once per request
  (a test proves a symlinked folder next to a safe one stays false).
  Result: 8 ms / 2 ms to draw, 0.5 ms a step, 1.5 s to start.
- Browser test slips worth remembering: the test tool's `slash` key and
  `type` action do not send what a person types (a stray M opened
  SETTINGS and an arrow changed a setting, restored at once); a tab
  opened in the background has no layout; a running server must be
  restarted after a schema change.

## Phase 7.4 — A complete v1 (2026-10-02)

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

## Phase 7.5 — Fixes from the first test round (2026-10-03 – 2026-10-04)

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

- [x] **7.5d The maintainer's retest (2026-10-03 – 2026-10-04).** Asked for after a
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
    player.md.

**Set aside:** L1/R1 "the wrong way round" (a possible misunderstanding,
to watch in the next round); Safari reloading once for memory (to observe
if it happens again).

## Phase 7.6 — Fixes from the second test round (2026-11-14)

The maintainer ran the second round of the release-gate checklist
(2026-10-21; Mac and Windows, Chrome, Edge and Safari) and added general
observations. Read-only assessment first; the maintainer approved the
order of discussion on 2026-11-14: faults first (7.6), then small
usability fixes, measuring latency and performance, the frame strategy and
faster moves in large grids, and documenting the macOS Share button
(listed in [the last steps](#the-last-steps)). One branch `phase-7.6`, one commit
per step; merged on 2026-11-14 before the maintainer's tests, which they
will run together with the next steps.

**Findings and steps:**

- [x] **7.6a PSX playlists.** No PSX game started with either core. The
  maintainer's PSX folder has no gamelist: each game is a `.chd` and an
  `.m3u` naming it, and the scan shows the playlist. A `.chd` opened
  directly ran; the `.m3u` did not, for two EmulatorJS 4.2.3 faults found
  in its source and in the browser: it downloads only `EJS_gameUrl`, and
  its `EJS_externalFiles` writes a file it downloads from a URL as 0 bytes
  (an `ArrayBuffer` handed to `FS.writeFile`). The player reads the
  playlist, downloads the discs itself (its folder or below only) and
  hands them over as `Blob`s, which arrive whole. A game of several discs
  then failed with "Failed to start game": the disk menu is built before
  the settings menu and writes to `allSettings`, which only the settings
  menu creates; the adapter's `prepareDisksMenu` makes it on `EJS_ready`.
  Disc changes stay in EmulatorJS's own menu (maintainer): no CHANGE DISC
  in the pause menu.
  - Done: Tekken 3 from its `.m3u` reaches the Namco logo; Metal Gear
    Solid's two discs (about 780 MB) load whole and the game starts with
    the Disks menu. Its picture was not seen in the background browser pane
    (about 11 frames a second, black as long as disc 1 opened directly):
    for the maintainer's round, with Safari's memory.
  - Correction (2026-12-06): the black picture was a fault, not the slow
    pane. The maintainer's round found Metal Gear Solid and Parasite Eve II
    on a black screen; see "The last test round".
- [x] **7.6b The grid going blank** (reported on Windows, Chrome and Edge,
  NES and SNES; scaling 100 %, the list view fine; leaving and re-entering
  the grid view fixed it). Reproduced on a Mac with the Arcade card: a
  virtual list's spacers had no CSS in a grid and took one cell each, so
  re-measuring the rows while scrolled down (a resize; on Windows the
  list's scrollbar appearing) stretched the sample tile beside the bottom
  spacer: a row step of 663,762 px. The spacers span the grid's columns;
  the same steps keep 161 px.
- [x] **7.6c The DS core note.** Not a fault: the note showed only at the
  level whose core differs, and the maintainer had chosen DeSmuME for one
  game. The rule now shows in FRAMES at every level and with the
  EMULATORJS CORE row (maintainer: both places). Nestopia has no note: the
  NES frame does not depend on the core.

**Explained, no change:** the Select delay and the screen recordings on
macOS come from the system's Share-button shortcut (to document later);
`preview.audio` (Preview video sound) already exists; KEEP/RESET on demo
removal appear only with settings of one's own; the eight fails left from
round 1 were fixed in 7.5.

## Phase 7.7 — Small usability fixes (2026-11-29)

From the second test round's notes. Plan approved on 2026-11-29 (Escape
0.8 s; the preview waits 0.4 s, video and sound both); one branch
`phase-7.7`, one commit per step; the maintainer tested it live and it was
merged on 2026-11-29.

- [x] **7.7a The player.** Holding Escape opens the pause menu after
  0.8 s (was 1.5 s). ↑ ↓ walk every item in order, the fullscreen pair's
  two included. A game paused in GAME ONLY goes back to it on RESUME: real
  fullscreen after a click or key, filling the window after a gamepad
  press or Escape (no user activation for fullscreen); choosing TV + GAME
  or GAME ONLY in the menu replaces it.
- [x] **7.7b The launcher.** The preview video (and its sound) starts once
  the selection has stayed 0.4 s, with the artwork meanwhile. CONTINUE
  offers the newest save of another EmulatorJS version or core when none
  loads with what runs now, with a yellow badge (the version, or the core
  when only that differs) and the existing warning. The demo removal says
  when there are no settings of one's own to keep or reset.
- [x] **7.7c The look.** Status colours (`--status-ok/-warn/-error/-hint`)
  in SETTINGS notes and LIBRARY HEALTH lines, health lines also marked
  ✕ ! →; a progress bar on the INSTALLING rows. The shader previews come
  from a test scene the tool draws itself: the plan said a demo game's
  picture, but the demo media is third-party artwork (ScreenScraper, kept
  "with qualification"), so the maintainer chose a drawn scene
  (2026-11-29).

**Still to test (maintainer, later):** 7.6a Metal Gear Solid's picture and
disc change in Chrome and Safari; 7.6b the grid on Windows (Chrome, Edge).

## Phase 7.8 — Latency and performance (2026-11-29 – 2026-12-04)

Measure first, then decide. 7.8a added the performance readout
(`player.showPerformance`), 7.8b the `emulatorjs.threads` setting; the
maintainer's measuring round (7.8c, 2026-12-04, Chrome on a Mac): Arcade
60 everywhere, SNES and DS lose a little to crt-geom, PlayStation a steady
60 only without the frame, PSP 40–60 whatever the setting. Findings: threads and WebGL 2 made no
difference; the frames (PlayStation: 59.4 → a steady 60 without them) and
crt-geom (SNES, DS) cost frame rate; PSP's PPSSPP core is slow whatever the
setting. Two faults found on the way: the readout showed a thread choice
made in EmulatorJS's menu at once, though it applies only at the next
start (now read when the game starts), and 4.2.3's `pcsx_rearmed-thread`
stops after four frames (Threads ON is ignored for it). Decisions (7.8d,
maintainer, 2026-12-04): the player loses its frames and shaders follow
the console generation (built in 7.9 and 7.10); PSP keeps no shader and
gets no further work.

## Phase 7.9 — A player without frames (2026-12-04)

Decided with the maintainer on 2026-12-04: the frames made the game half
the screen's height at most, too small from 1–2 m, and cost frame rate.
One branch `phase-7.9`, merged with 7.10 after the maintainer's live test.

- [x] **7.9a–b The player and the frames.** The game fills the window on
  black, above the help bar, scaled by EmulatorJS; the pause menu is one
  column over the game (RESUME, SAVE & EXIT, EXIT, FULLSCREEN) and stays
  inside fullscreen, so pausing keeps it. `player.fullscreenOnLaunch` is
  OFF · ON (`tv`, `game`, `true` read as ON); `player.frame`,
  `player.layout`, `player.arcadeScreen` and `player.consoleTv` retired.
  Removed with the frames: the console + TV pack (frameInstaller.js,
  `/api/frames`, frames.json, consoleFrames.js, frameState.js, SETTINGS →
  FRAMES, the Library Health section), the CRT TV and cabinet pictures,
  the arcade monitor, the DS screen gap and core note, the GAME PANEL
  layout and `tools/frame-measure.js` (option b: nothing unused left in
  SETTINGS). `runtime/frames/` is not deleted from the user's disk.
  `docs/player-and-frames.md` became `docs/player.md`. How the frames
  worked is in the history above (Phases 6 and 7.0–7.6) and in
  [lessons-and-studies.md](lessons-and-studies.md#frames).
- [x] **7.9c A pause menu in the popup.** A popup had none, so a gamepad
  alone could not leave it (the maintainer's test, 2026-11-29):
  `popupMenu.js` opens RESUME · SAVE & EXIT · EXIT on a held Escape or
  Select+Start; EXIT closes the window, saving the autosave slot first
  with `autosave=1`.
- [x] **7.9d Shaders by generation**, then reversed in 7.10a. Found on the
  way: a system line applied only to the identical folder id, so the
  `gamegear` default never reached a `segaGG` folder; a system line now
  reaches every folder id of its system, below one for the folder's own
  id.

## Phase 7.10 — Follow-ups to 7.9 (2026-12-04)

From the maintainer's live test of 7.9; branch `phase-7.10` on
`phase-7.9`, merged together on 2026-12-04 after the maintainer's live
test (SETTINGS reset, shaders, list, logos all passed).

- [x] **7.10a The light shader by default.** The maintainer's point: a
  system added later took the heavier global crt-geom. The global default
  is crt-zfast; the 8-bit consoles and older get crt-geom lines, PSP none.
  A global `none` was declined (the CRT look is Lobby240p's character).
- [x] **7.10b No white frame around the focused list**; the active row
  shows the focus.
- [x] **7.10c Logos for Most Played and Forgotten**, composed from the
  other card logos' letters with icons drawn for Lobby240p (CC BY-NC-SA 2.0
  like their sources).

**Declined (maintainer, 2026-12-04):** starting the preview video at once
(a video load at every step of a fast scroll; the maintainer's ScreenScraper
pictures, a screenshot framed by the cover, logo and cartridge, made the
video look like a zoom after the picture) and a shorter wait; the preview
keeps 7.7b's behaviour. A source line saying which system default a value
comes from was dropped (the maintainer renamed the `segaMD` folder to
`megadrive`).

**Tests (maintainer):** PlayStation works (Tekken 3, 2026-12-04). Still to
test: Metal Gear Solid's two discs and disc change (7.6a), the grid on
Windows (7.6b).

## Phase 8 plan — Multiplayer (2026-12-05)

From a comparison with RomM (a self-hosted library server) the maintainer
asked what Lobby240p could do in a home network. Decided with the
maintainer on 2026-12-05; the plan is in
[roadmap.md](roadmap.md#13--playing-together) (1.3 since 2026-12-13).

- **The goal is playing together:** family members in the same game, co-op
  or versus, each with their own controller and, where they want, their
  own screen. Browsing one archive from several devices (LAN access alone)
  is the base for it, not the goal.
- **Same computer first, before v1.0.0:** two to four pads on the computer
  running the game needs no network at all; EmulatorJS already supports it.
  A test round with fixes, not a feature.
- **One game, many devices (chosen):** the game runs in one browser; phones
  or computers join as controllers (8.2), then as screens receiving the
  picture and sound over WebRTC (8.3). One running game cannot drift apart,
  works with every core, and the joining devices may be weak. It costs some
  delay (target ≤ 100 ms at home) and a compressed picture.
- **Every player running the game (an experiment):** EmulatorJS 4.2.3's own
  netplay sends only inputs, scheduled about 10 frames ahead, through a
  socket.io server; its copies can drift apart (RomM marks it unstable).
  Tried with a local relay in 8.4 and kept only if it does better for some
  games.
- **An old phone as the server: not a code task.** The server is light
  enough, but only Android can run it (Termux), it must stay on a charger
  with battery saving off, and the maintainer has no Android phone; a
  computer in a corner does the job.
- **The secure context comes first in 8.1:** a LAN address over plain HTTP
  loses cross-origin isolation (threaded cores) and possibly the Gamepad API
  and parts of WebRTC; what each browser allows decides between plain HTTP
  and local HTTPS.

**Also declined in the same discussion (maintainer):** applying ROM patches
(IPS/BPS) at launch (too technical for what most users need) and per-person
profiles.

## v1.x plans (2026-12-05)

Planned with the maintainer after the Phase 8 discussion; the plans are in
[roadmap.md](roadmap.md) (1.1, 1.2 and 1.4 since 2026-12-13).

- **Genre collections move to v1.x**, with libretro-database as the source
  instead of gamelists (many libraries have none; scrapers name genres
  differently).
- **Themes (colours only) move to v1.x.** The type and gradient clean-up
  goes first before v1.0.0, chosen from a mockup.
- **`games/` stays read-only, also for scraping.** For ES compatibility the
  maintainer first wanted captured media and gamelist edits written into
  the library, so ES-DE, Batocera and RetroPie would see them at once.
  Weighed against it: a frontend open on the same library rewrites its
  gamelist on exit (the last writer wins), sync folders make conflicting
  copies, and a damaged gamelist costs the user's curated data. Decided:
  keep the principle; edits and media go to a Lobby240p overlay in ES
  layout, and an export produces a folder the user copies into any ES-style
  library.
- **Local scraping** captures screenshots and videos from the user's own
  games (no web search, no licence questions); metadata comes from
  libretro-database; descriptions are left open.

## Type and gradients (2026-12-05)

The first item before v1.0.0. A design review found Press Start 2P used at
sizes it is not drawn for (sharp only at 8, 16 and 24 px), pixel and plain
type in the same panel, and strong gradients and glows. The maintainer
compared variants in a local mockup (`system/mockups/`) on the real
launcher.

- **Declined:** the pixel font everywhere at sharp sizes (small text drops
  to 8 px, long names are still cut), the pixel font only for headings with
  a clean typeface for the rest, and flat colours without gradients. The
  interface keeps its look.
- **Grid tiles:** the game name, the system tag and the no-picture
  placeholder in the pixel font at 8 px, where it is sharp; this is the one
  place the sharp variant read better. The list view is unchanged.
- **PLAY in the pixel font,** 16 px, like CONTINUE beside it. A button does
  not inherit the page font, so PLAY had been in the system font by
  accident.
- **The accent gradient keeps its two colours but mostly the darker one:**
  `--card-red` (#c0266f) alone over the first 70 %, then into the accent
  (#e879f9); on average 85 % red instead of the even 50/50 blend. It is the
  `--accent-gradient` variable in `es.css` (PLAY, the fullscreen prompt,
  the active search key, the selected player-dialog button) and the same
  stops in `player.html`'s in-game menu. A variant weighted towards the
  lighter colour was tried first and declined: the maintainer wanted the
  colour not to get lighter.
- **Glows stay as they are;** a smaller, fainter set was tried and not
  chosen.

## The help bar in pages (2026-12-05)

Planned in [the last steps](#the-last-steps) (the item after type and gradients);
chosen by the maintainer from local mockups on the real launcher.

- **Why:** the strip was 26 px high with 8 px text, hard to read from a
  sofa, and the main screen's keyboard list was 1338 px wide with a game's
  saves, so windows narrower than that cut its last items.
- **16 px,** the next size the pixel font is sharp at. 14 px was measured
  (2148 px for the main screen) and not taken: it is not on the font's
  8-pixel grid, so it is soft on every screen.
- **Declined:** two rows where needed (it reads like a paragraph), a taller
  strip with 8 px text (little gained), dropping items for one row (SURPRISE
  has no other mouse path, and the strip is where keys are learnt), "the
  items that fit + MORE", and a marquee (waiting for a key to come round,
  movement beside the video preview, moving buttons are hard to click, and
  pixel text blurs while it moves).
- **Pages instead:** page 1 for 8 s, page 2 for 4 s, held under the
  pointer; a fade, none with reduced motion.
- **Page 1 follows the selected game** (the maintainer: the priority of the
  items depends on the game; D-PAD and SURPRISE stay on page 2 in any
  case). A fixed core first (SYSTEM · SEARCH · GAME MENU), then per state:
  saves, a plain game, a favourite, a game that cannot start, no game. With
  saves, HOLD SAVES takes the place of SETTINGS, which moves to page 2
  (SETTINGS is also behind the runtime badge).
- **Centred, as before** (the mockup was aligned left; the maintainer kept
  the centre).
- **Steady while browsing:** the strip waits 0.3 s after the selection
  rests, and a new game keeps the page shown; a new screen starts on page 1.
- **Narrow windows:** a page's last items move to the next page; BACK and
  CLOSE stay on page 1. SYSTEM shows PGUP/PGDN only: `, .` read like a typo
  in the strip; they still work and stay in the docs.

## Hold to jump (2026-12-05)

The second item before v1.0.0, from the second test round's note that
large grids are slow to move through. Measured: a held ↓ on the gamepad
moves about 8.7 rows a second, some 14 minutes to the end of ALL GAMES
(21,489 games in 7,163 rows of 3).

- **Holding ↑ ↓ jumps by group after 1.2 s, 4 times a second** (maintainer:
  the plan as proposed). Chosen over a plain speed-up, which overshoots and
  loses the place: the letter tells where the list is, and it is the
  "letter by letter" the maintainer suggested.
- **The group follows the sort:** a letter for NAME and LIST ORDER, the
  year for YEAR, 1 % of the list for the rest and for the cards ordered by
  play (Last Played, Most Played, Forgotten). Every jump moves at least a
  screen of games, so a gamelist in no order (the maintainer's NES list)
  still goes fast. Measured on ALL GAMES at 1440×900: a jump every 0.26 s,
  one letter each.
- **The list dims, the label stays clear:** a 75 % dark veil over the list
  and the letter in white at 256 px (a year or a percentage at 112 px),
  sizes the pixel font is drawn sharp at. A faint 64 px letter was tried
  first and could not be read; the maintainer asked for the grid to fade
  instead and for the letter to be the main element (192 px is the
  fallback if 256 is too big).
- **Not taken:** paging keys in a grid (no free gamepad button: L1/R1
  change the system, L2 is CONTINUE, R2 SEARCH) and the right stick for fast
  scrolling (arcade sticks send their directions as the right stick).
- **Only in lists of more than 250 games** (maintainer, after trying it):
  on PSP's 4 games the jump showed the last letter at once, and on 50-106
  games the rows had nearly reached the end before the jump began. The
  count is the list on screen, so a search that leaves 250 or fewer moves
  by rows. A fixed count was chosen over one in rows or screens (which
  would differ between the grid and the list view): easier to tell and to
  foresee. With the gamepad a grid of 250 takes about 10 s end to end.
- **Also:** Home / End select the first and last game (keyboard). The help
  bar has no hint for holding (a "HOLD A-Z" hint was dropped: holding ↓ to
  reach games further down shows it).


## The gamepad session (2026-12-05)

A local test page (`system/mockups/gamepad.html`, not in the repository)
showed what the browsers see of each pad and which pad EmulatorJS gives
each player, in Chrome 158 and Safari 27.2 on macOS.

- **The clone Pro Controller works** in both browsers, over Bluetooth and
  USB, with the standard mapping; so do the DualShock 4 and the 8BitDo
  Arcade Stick in PC mode. The earlier "only Home works" did not come back.
  Nothing to fix for it.
- **Known limitations:** Chrome does not show the arcade stick in Switch
  mode (Safari does: use PC mode in Chrome); macOS takes the Home button
  over Bluetooth and opens its games app (Lobby240p does not use Home).
- **Player 1 alone drives the launcher** (maintainer), as before: the first
  pad with the standard mapping. The other pads play only in the game.
- **Player 2 never moved:** EmulatorJS 4.2.0-4.2.3 maps buttons for player
  1 alone. Players 2-4 now get a copy of player 1's pad buttons when the
  game starts (maintainer: the fix as proposed). The copy is read from
  EmulatorJS's own defaults rather than written into Lobby240p, so it
  follows the version; the keys are left out (the keyboard would otherwise
  move every player); a mapping set in EmulatorJS's menu is kept.
- **Second round:** two players on every system type tried; the controls
  menu is redrawn after the copy; the PlayStation's sticks press the D-pad
  (its core starts with the digital pad). Player 1's pad disconnecting
  hands the launcher to the next pad: kept, so the pause menu stays
  reachable.
- **Joy-Cons (2026-12-06):** Safari shows them without the standard
  mapping, Chrome reads them every 3 seconds. A Joy-Con connected first had
  become player 1 while the launcher listened to the DualShock 4. Pads that
  appear together now get players with the standard mapping first. Doing
  it only when the game starts was not enough: Safari shows the pads to
  the game's page at the first button press there, all at once, and
  EmulatorJS gives them players itself; the order is fixed just after.
  A pad already playing keeps its player, so nobody's character changes
  hands mid-game.
- **One pad and the keyboard** (maintainer, 2026-12-06): both are player 1;
  EmulatorJS's controls menu moves the pad to player 2 for the game (tried
  in Safari with Mario Bros.). Documented in the README rather than built
  into Lobby240p.
  Letting the launcher follow a Joy-Con was rejected: it has no Select, so
  no pad could have opened the pause menu.

## The EmulatorJS compatibility check (2026-12-06)

Item 4a of the release gate's EmulatorJS work (maintainer: the plan as
proposed).

- **One list, kept honest by a test:** the names Lobby240p relies on live
  in `system/data/emulatorjs-contract.json`, grouped by the runtime file
  they appear in. The test reads the code (the `EJS_*` globals the player
  sets, the members the adapter reaches) and fails both ways, so a new
  dependency, such as the `controls` and `defaultControllers` of the player
  2 fix, cannot be forgotten.
- **Names only:** a minified file keeps member names but not behaviour, so
  the tool answers "is everything still there", and the rest of the
  adoption checklist covers behaviour.
- **Installed first, CDN second, nothing written.**
- **First results:** 4.2.3 and 4.3.0-pre have every name (4.3.0-pre's
  notes still announce changes the names do not show: start detection,
  save state reading, ES6 modules); 4.2.2 lacks `takeScreenshot` and 4.2.0
  lacks `gamepadSelection`, `allSettings` and `EJS_disableAutoLang`, which
  the adapter's feature detection already absorbs.

## CHECK FOR NEW VERSIONS (2026-12-06)

Item 4b of the release gate's EmulatorJS work (maintainer: the plan as
proposed).

- **On request only:** one SETTINGS row asks GitHub through the server;
  nothing checks at start or in the background, in keeping with
  local-first. The answer is kept in `runtime/` (Lobby240p's own data) so
  a found version stays choosable after a restart without asking again.
- **Stable releases only, newer than the reference:** pre-releases such as
  4.3.0-pre announce changes likely to break Lobby240p; drafts are not
  releases. A user who wants a pre-release can still install it by hand.
- **Untested, CDN at once, manual offline install:** a found version has
  no manifest, so Lobby240p cannot verify a download of it; it plays from
  the versioned CDN (still never `stable`), its hint says UNTESTED, and
  adopting it for real stays the maintainer's checklist
  ([emulatorjs.md](emulatorjs.md#adopting-a-new-emulatorjs-version)).
- **The GitHub API without a token:** 60 requests an hour per address is
  plenty for a button; a failure (no network, rate limit) is shown and the
  last answer kept. The User-Agent is the generic `Lobby240p`.

## A more visible offline install (2026-12-06)

Item 4c of the release gate's EmulatorJS work. Only an installed runtime
is verified file by file (SHA-256); CDN play is not, and until now nothing
in AUTO said which one a game used. A mockup
(`system/mockups/offline.html`, local) showed three ways: (a) a source
badge on every game, (b) a summary row in SETTINGS, (c) a one-time
question after a game from the CDN.

- **Only (b)** (maintainer): **OFFLINE AND VERIFIED** · *n* OF *m*
  SYSTEMS, the first row of SETTINGS → EMULATORJS, with a bar; ENTER
  installs what is missing.
- **No badge:** badges stay for errors and warnings (BIOS MISSING, CORE
  NOT INSTALLED); one on every game would wear that signal down. A
  setting to hide it was considered and dropped for the same reason.
- **No question:** it would interrupt; the row is where the user looks for
  installs anyway.
- **One count:** the row and LIBRARY HEALTH share `offlineReadiness()`, so
  they never disagree.

## The last test round (2026-12-06)

- **A short round, not a third full one** (maintainer): the release-gate
  checklist was run twice (2026-10-03, 2026-10-21) and each later feature
  was tried live as it was built. What is left: 7.6a and 7.6b after their
  fixes, Windows for what came after 2026-10-21 (with the junction and
  renamed-folder checks), memory over repeated launches.
- **The core matrix from play:** the maintainer has played every system of
  their library; the table marks the source AUTO used, and Sega CD, N64
  and Lynx stay empty (not in the library).
- **Firefox is not tested** for v1.0.0 and the README says so, instead of
  a "best-effort" label that implied a test.

**Found in the round (2026-12-06):**

- **PlayStation games of several discs stayed black** (Metal Gear Solid,
  Parasite Eve II; one-disc games started). Reproduced in the browser pane
  with its frame loop unthrottled: from the `.m3u` a black 640×480 screen
  after 4,400 frames, disc 1 opened alone the opening. Cause: 4.2.3 builds
  the Disks menu right after `callMain` and chooses the disc already in,
  and `setCurrentDisk` opens and closes the tray while the BIOS starts.
  Fix: the adapter's `keepCurrentDisk` (on `EJS_ready`) makes choosing the
  disc already in do nothing; both games then start, and changing to disc
  2 still works. 7.6a had read the black picture as the slow pane.
- **The system name flashed before the logo** when moving between systems:
  the name was shown first and hidden when the logo loaded.
- 7.6b (the grid on Windows) and everything after 2026-10-21 passed on
  Windows; the renamed folder too (the copy ran as `Lobby240p-main`).
- **The round is done (2026-12-06):** the Windows junction check passed
  (third try, after leftovers of the first were removed), Metal Gear
  Solid starts after the disc fix, and 10 launches and exits in a row
  (Mega Drive) showed no problem.

## Original figures in the splash picture (2026-12-12)

- **No third-party characters or names in the splash** (maintainer), before
  the release: the figures on the TV, the game on its screen, the TV's
  brand, the four game titles, the can, the magazine and the two invaders
  were replaced by original ones. The design must not suffer for it.
- **How:** three versions were compared (drawn by script, and two AI image
  editors given the same two crops). One editor's version was chosen, for
  its light, its dark blue screen and its thin lettering; the one-eyed
  creature on the poster and under the title is the script's. Only those
  places were pasted into the picture: the child, the city and the title are
  pixel for pixel the old ones, and the name and size of the file stay.
- **Kept:** the console and controller, which recall an old console in shape
  but carry no name or logo.
- **The git history is not rewritten:** the old picture is already public
  there.

## The README and the user guide (2026-12-11)

- **The README is for users** (maintainer): how to use Lobby240p and its
  basic features, not how it is built. Every feature still has a page
  written for users, in a new `guide/` folder linked from the README; the
  technical documents stay in `docs/`, linked once. Today's `docs/*.md`
  were written for developers, so the guide is new text, checked against
  the code (several README details had gone stale: the default shader,
  the gamepad buttons for the save list and LIBRARY HEALTH).
- **Screenshots wherever they help, from the maintainer's own library**
  (maintainer: why only the demo? its media come from ScreenScraper like
  the demo's). Frames of a commercial game playing are used too
  (maintainer: Lobby240p competes with no rights holder). Credited in the
  README and in `docs/legal/third-party-notices.md`.
- **How they were taken:** a headless Chrome with its own profile, driven
  through the DevTools protocol at 1440×810, saved as WebP (1.8 MB for
  17). Settings changes for a picture were made in the page's memory
  only; `settings/` was backed up first and compared after (only
  `library-state.json` had changed, and was put back), and the saves made
  for the save pictures were removed.
- **Links are tested:** `tests/docs-links.test.js` checks every relative
  link, heading anchor and picture of the README, `guide/` and `docs/`.
- **The independent code review comes last**, before the release
  (maintainer).
- **Browsers as tested:** the maintainer's live tests on Windows were all
  in Chrome, so the guide says Edge was not tested (expected to work as
  Chrome does) and that Linux was not tried on a desktop (maintainer,
  2026-12-11).
- **Leaving fullscreen opens the pause menu** (maintainer's report and
  approval, 2026-12-11). Safari gives the page no way to keep Escape in
  fullscreen, so instead of a held Escape that could not work there, the
  exit from fullscreen itself pauses. Chrome's Keyboard Lock was not used:
  it would make Chrome and Safari behave differently. The popup's
  fullscreen became Lobby240p's own (the whole page) because EmulatorJS's
  covered only the game and hid the menu; EmulatorJS's fullscreen button
  went for the same reason. The popup got the page's hint and ✕ (a mouse
  alone could not reach its menu).
- **The icon is the CRT television** (maintainer's choice of three
  drafts, 2026-12-11): the clearest "retro games" picture from 32 pixels
  up, with a simpler drawing for 16. Drawn as a pixel map in
  `tools/icons.js` so it can change and be regenerated without an image
  program; no SVG favicon (a browser blurs the 32-pixel drawing at 16).
  No icons for the start scripts: a `.bat` has none, a `.command`'s is
  lost in git and ZIP, and an `.app` or `.exe` wrapper means signing
  warnings or a build step. A web app manifest gives an icon where it
  matters, when Lobby240p is installed as an app.
- **The README's first picture is the grid** (maintainer), and its first
  point says that a library nobody scraped is listed well too: games by
  file name, junk files left out, disc tracks hidden, 1G1R from the file
  names; pictures named after a game file are still found.
- **Code review, part 1 (security), 2026-12-11** (Codex; Claude checked
  every finding against the code). Fixed: links at the roots (`games/`,
  `games/roms/`, `games/bios/`, `runtime/` themselves); simple
  cross-site requests (a `text/plain` POST could reset settings or rotate
  save states away) and DNS rebinding, by a Host check and an
  Origin / `Sec-Fetch-Site` check rather than tokens (the launcher's pages
  are the only clients; tokens belong to the LAN work); library HTML and
  SVG served sandboxed; a playlist read through a link named with `\`;
  PUT over a damaged library state; ZIP and download limits; the CRC on
  Node 18; `keep` missing meaning 1; AUTO falling back to local files that
  are not ready; `start.bat` after a failed `cd`. Not changed, with the
  reason: a file swapped for a link between check and read, and in-memory
  totals of concurrent save uploads (both need another program running as
  the user, or this browser's own pages, which the threat model trusts);
  case-sensitive folders on Windows (the check and the open use the same
  path string, so they reach the same file); publishing an install in one
  step (AUTO no longer falls back to an install that is not complete).
  Re-review (Codex, the same day): fixed the inventory and the gamelist
  check following links, AUTO falling back when the inventory could not
  be read, case-sensitive folders on Windows after all (a path may reach
  a sibling root spelled with other capitals; now its root must keep its
  exact spelling), launcher framing (`frame-ancestors`), library pictures
  loadable by other sites (CORP), refused download bodies left open, and
  ZIP local headers that contradict the central directory. Written as
  known limits in security.md instead (maintainer: edge cases may be
  limits): a player address typed by hand, a BIOS ZIP built to be slow, a
  game file named with `\`. The autosave written over before its index
  (a full disk mid-save) belongs to part 2, data integrity.
  Second re-review (Codex, the same day): fixed OFFLINE launching while the
  inventory could not be read (PLAY is blocked: EMULATORJS NOT CHECKED),
  links from other sites opening `player.html` (refused like other
  cross-site requests), ZIP local headers with other sizes, CRC or
  encryption, downloads following redirects to other addresses (only the
  same HTTPS origin now), and a regression of the first round: a gzip
  answer's `Content-Length` refused a valid small file. Known limit:
  Windows 8.3 short names of dot files in `games/` (Codex found the other
  limits acceptable for 1.0.0).
- **Users download a release ZIP** (maintainer, 2026-12-11): a user
  package attached to the GitHub release, made with `git archive` from the
  tag, rather than only GitHub's "Source code" archives (they hold tests
  and tools, and their name puts off users who are not developers). The
  user guide gets an "Updating" section. Plan in item 6 of
  [the last steps](#the-last-steps).
  Third re-review (Codex, the same day): the player check compared the raw
  URL, so `player%2Ehtml` or `PLAYER.html` (on a case-insensitive disk)
  passed; it now judges the file served (realpath). A failed runtime
  refresh no longer keeps the earlier inventory. ZIP data descriptors are
  read and checked. Found while testing real archives: the previous
  round's local-header check refused valid ZIPs written from a pipe
  (ZIP64 sizes in the local header), a regression now fixed; ZIPs from
  macOS's `ditto`/Compress, `zip`, `zip -fd` and a pipe all read, and the
  maintainer's BIOS report is unchanged. Known limit: browsers without
  Fetch Metadata (Safari before 16.4).
  Part 1 closed after the fourth re-review (Codex: nothing of medium or
  higher under the threat model). Its two low findings were left: an
  unsigned ZIP data descriptor whose CRC happens to equal the descriptor
  signature (one in four billion), and the old-browser limit, whose text
  now also names API GETs opened as pages.
- **Code review severity** (maintainer, 2026-12-11): from part 1's fourth
  round on, severity is rated against the threat model; edge cases
  (another program changing files, old browsers, files built to
  misbehave, unlikely coincidences) are at most low and become known
  limits instead of fixes. The rule is in code-review.md for parts 2–4.
- **Code review part 2, data integrity** (2026-12-11, first round; Codex
  on 528323a). Fixed on branch `review-2-data`:
  - **One active launcher tab** (maintainer's choice of the two ways
    offered): the launcher saves whole documents, so an older tab wrote
    its stale library state or collections over a newer tab's Favorites,
    history and collection edits. A tab announces itself on a
    BroadcastChannel; older tabs send what was waiting, then save nothing
    and show LOBBY240P IS OPEN IN ANOTHER TAB with USE HERE (a reload).
    The other way, revisions checked by the server with changes re-applied
    on a conflict, needs the client to keep every change as an operation:
    far more code for the same result in a local app.
  - A `=` in a game path ended the target when reading a settings line, so
    GAME settings of `Game=Extra.nes` were written but never read.
  - IMPORT LIBRARY DATA said IMPORTED when the library state or the
    collections were not written (a failed write, a damaged collections
    file, a merged state over the 4 MB limit).
  Known limits (low under the threat model, written in library.md and
  saves.md): an autosave whose screenshot or index write fails (a full
  disk), `keepStates` changed during a game, a stale save list in a second
  place, the 8-hex-digit save folder hash, a Favorite removed during a
  failed write returning, a structurally damaged library state file, raw
  path spellings as identity, a play counted for a game that fails to load,
  quick repeated setting presses (not written down: the local server
  answers in milliseconds). Rejected: upper-case `TRUE` from 0.9.0 (0.9.0
  was never published).
  Re-review (Codex, the same day): a BroadcastChannel joins only the tabs
  of one browser and one address, so Chrome next to Safari (or `localhost`
  next to `127.0.0.1`) still overwrote each other, and a new tab could read
  the file just before an older tab's last save. The server now answers a
  revision (a hash of the file) and refuses a PUT whose If-Match names an
  older one (412); the page then stops as for a newer tab, its refused
  change unsaved. No re-applying of changes: the stale page reloads.
  The splash's gamepad loop idles under the notice. Known limits added
  (low): a waiting change sent without keepalive at a handover, an import
  over the collection limits said IMPORTED, a state neither `settings/`
  nor the browser takes reported as kept in the browser.
  Second re-review: RESET ALL SETTINGS named a `.bak` file even when there
  was no settings file to keep (first run); the message now follows the
  answer's `backup`. Two more known limits (low; library.md): a queued
  collections save after a failed one, and the demo removal from a page
  another browser has saved over.
  Part 2 closed after the third re-review (Codex: nothing of medium or
  higher). Its one low finding was left: the demo removal's RESET MY
  SETTINGS names a `.bak` file even if `lobby240p.conf` was deleted by
  hand while the question was open.
- **Code review part 3, the EmulatorJS adapter** (2026-12-12, first round;
  Codex on 944aa46). Fixed on branch `review-3-player`:
  - The pause menu over the LOAD STATE list shared its keys and pad with the
    list (both listen on the same window): RESUME also loaded a state, and
    the game ran under the list. The menu alone acts now.
  - PLAY in the launcher could replace the popup's window during SAVE &
    EXIT. It waits, with a message.
  - LOAD STATE had no way out for the mouse alone: a CLOSE button.
  - A menu opened while the game loads did not pause it when it started, nor
    did SAVE FAILED in the in-page player. Found while checking: closing the
    popup's menu during the download failed inside EmulatorJS's `play()` and
    ended the menu's gamepad loop.
  - Sticks as D-pad: a pad that left kept its direction pressed, and one of
    two sticks holding a direction let go of it for both.
  - An `.m3u` line `./Disc 1.chd` hid the disc in the scan and was refused by
    the player, and only the player knew `file|label`. One parser for both.
    The scan no longer hides discs outside the playlist's folder, which the
    player never loads.
  - `loader.js` is downloaded, then run: a timed-out `<script>` still runs
    when it arrives (seen in Chromium), so a slow CDN could start EmulatorJS
    twice. Not chosen: reloading the page for the fallback, which loses
    fullscreen and the click that allows sound.
  Low, not fixed in code: the order of two saves made at the same moment
  (saves.md), no time limit on CONTINUE's download (the text corrected).
  `value2`, `gamepadIndex`, `disconnected` and the `EJS_Buttons` names added
  to the EmulatorJS contract.
  Part 3 closed after the re-review (Codex on c8ddace: nothing of medium or
  higher). Its six low findings are left in code and written as known limits
  (player.md, saves.md); library.md and saves.md corrected where they
  promised more than the code does (what a broken playlist hides, which save
  `keepStates` removes).
- **Code review part 4, the launcher scripts** (2026-12-12, first round;
  Codex on 094b518). Fixed on branch `review-4-launcher`:
  - A held Delete or Enter answered "press again" by itself: Delete went on
    through the saves. In a screen only arrows and sections repeat now (and
    typing on the on-screen keyboard).
  - With `ui.helpBar=false` a mouse alone could neither open nor leave
    SETTINGS and the GAME MENU. **The bar shows while the mouse moves**
    (maintainer). Found while doing it: the bar holds its page under the
    pointer, so "1/2" became a button that turns it.
  - FAVORITES ONLY read and checked the whole library state once per game
    (15,000 games with 500 records: 4.4 s; now 5 ms).
  - The gamepad's hold never jumped by letter: the `repeat` flag was dropped
    on the way.
  - OFFLINE AND VERIFIED counted systems with the source ONLINE and
    installs without a manifest.
  - Preview videos played beside a popup game.
  Second round (Codex on 8c6c055: one medium, three low, all in the new
  texts, button and tests, so all fixed): with the source OFFLINE two texts
  still said missing games load from the CDN; "installed by hand" became "no
  file list", since a copied version with a manifest is verified; a page of
  the help bar could end under the new "1/2" button. Found while checking:
  an installed version without a manifest was told to install it again.
  Low, not fixed: LAST PLAYED looks its games up in the lists again each
  time (measured: 3 ms for 1,730 games, 58 ms for 15,000), and SURPRISE
  during a change of the collection cards (library.md).
  Part 4 closed after the second re-review (Codex on 1471876: nothing of
  medium or higher). Its five low findings need a 400 px window or a mix of
  EmulatorJS versions; they are left in code and written as known limits
  (launcher.md, emulatorjs.md). With this the code review is complete.

## The way to v1.0.0: the plans as they were written (2026-12-05 – 2026-12-12)

Moved here from [roadmap.md](roadmap.md) on 2026-12-13, after the release.
These are the plans and the release gate's checklist with their results;
the sections above give the reasons.

### The last steps

**Next, in this order (maintainer, 2026-12-05):**

1. **Type and gradients — done (2026-12-05, branch `type-and-gradients`).**
   Chosen by the maintainer from a local mockup: grid tile texts in the
   pixel font at a sharp 8 px, PLAY in the pixel font, the accent gradient
   mostly the darker red. Everything else (the list, the other screens, the
   glows) stays as it was. Details:
   [decisions.md](#type-and-gradients-2026-12-05).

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
     - Details: [decisions.md](#the-help-bar-in-pages-2026-12-05).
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
   - Details: [decisions.md](#hold-to-jump-2026-12-05).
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
     branch `review-1-security` (see above). Part 2 (data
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
[roadmap.md](roadmap.md#12--genres-game-recognition-and-cheats) (1.2).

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

### v1.0.0 release gate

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
- [x] Frame review: done 2026-09-23 (see
  [console frames](#console-frames-and-player-polish-2026-09-22--2026-09-23)).
- [x] README user guide: final rewrite with screenshots, matching the
  Phase 7 interface. Done 2026-12-11: a short README for users and the
  user guide in `guide/` (15 pages, 17 screenshots from the maintainer's
  library), checked by `tests/docs-links.test.js`.
- [x] Fix what is cheap; record the rest as known limitations in the README
  and `CHANGELOG.md`. Done 2026-12-12, with the code review.
- [x] Date the `1.0.0` entry in `CHANGELOG.md` and tag `v1.0.0`
  (2026-12-12).

## The roadmap after v1.0.0 (2026-12-13)

Decided with the maintainer the day after the release; the plan is in
[roadmap.md](roadmap.md).

- **The next release is 1.1, not 2.0.0.** 2.0.0 had been reserved for
  multiplayer because LAN access changes the security boundary. It will be
  off by default, so nothing changes for a user of 1.0. From now on: 1.0.x
  holds fixes only, 1.x.0 new features that keep existing settings and
  saves working, 2.0.0 a change that breaks them (none is planned).
- **Each big piece of work is a release of its own** (1.2 genres, 1.3
  playing together, 1.4 local scraping) instead of all in one: finished
  work does not wait for the rest.
- **Plans are named by release and topic,** not by phase number: the old
  Phase 8 is now 1.3, and numbers that do not follow the order confuse.
- **Everything that changes the look is shown as a mockup first**
  (maintainer), and may be dropped after it: the system panel's size, the
  preview's size, a plain font for descriptions, the name on the start
  screen, the system picker, the themes.
  (2026-12-19: the themes are dropped without a mockup: other colours could
  change the program's character at its root. One palette stays.)
- **Reviews by other AI tools** (the maintainer showed them 1.0.0), each
  point checked against the code and the guide:

  | Point | Result |
  |---|---|
  | First-start warnings of macOS and Windows; a "why Lobby240p" in the README; tests on GitHub | 1.0.x |
  | Battery saves live only in the browser; games must be in `games/`; updating means moving four folders | 1.1, the main topics |
  | The system panel is large and the preview small; no overview of all systems; the pixel font in long texts; the name is small on the start picture | 1.1, mockups first |
  | A moving demo in the README | a new video after 1.1's mockups |
  | A renamed game loses its history and saves | 1.2, with the game recognition |
  | Touch controls | 1.3: until other devices can connect there is nothing to touch |
  | Running without installing Node.js | unscheduled research |
  | Other interface languages | declined: English only (an earlier decision of the maintainer), and every new text would depend on translations |
  | A linter in the automatic tests | declined: it would be a dependency |
  | `start.command` not executable after download | not so: git and the ZIP keep the executable bit |

## 1.0.1 and 1.1: the plans as they were written (2026-12-13 – 2026-12-20)

Moved here from [roadmap.md](roadmap.md) on 2026-12-20, after the release of
v1.1.0, with what was decided on the way. What holds today is in the
subsystem documents.

### 1.0.x: fixes, and first-start help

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

- [x] **First-start warnings** (written 2026-12-19, for 1.1). The README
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
  - Windows 11 stays open, in the roadmap.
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

### 1.1: everyday use

In this order; the first three are the reason for the release.

#### Battery saves on disk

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

#### A library in any folder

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

#### Easier updates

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

#### The look (mockup)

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

#### Small additions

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

## 1.2: the plan as it was written (2027-01-01)

Moved here from [roadmap.md](roadmap.md) on 2027-01-01, before the release, with
what was decided on the way. What holds today is in the subsystem documents; what
is still open is in the roadmap.

### Genre collections

Planned 2026-12-05. Cards such as Fighting, Beat'em Up or Shoot'em Up across
every system, a "2+ Players" card, and a LIST genre filter with one set of
names. Gamelists cannot be the source: many libraries have none, and
scrapers name genres differently (the maintainer's ScreenScraper lists write
one genre three ways). The source is libretro-database (CC BY-SA 4.0):
`metadat/genre/` (CRC → one of about 25 genres, the same names on every
system) and `metadat/maxusers/` (players). Its limits: no sub-genres (Tennis
is Sports), and no genre files for PlayStation or arcade.

**Agreed** (maintainer, 2027-01-01)

- **Two sources.** libretro's data first; where it has no genre (arcade and
  PlayStation always), the gamelist's own genre, matched by keyword. Where
  both have one, the data wins, except where it says Action and the gamelist
  something narrower (changed 2027-01-01, once measured: the data calls Sonic
  and Street Fighter II Action). The game panel keeps the gamelist's own
  words and is filled from the data when they are missing. An arcade game
  without a gamelist has no genre.
- **One genre per game**, the most specific one.
- **Recognition in the server**, shared by the three topics of 1.2. In this
  order: the No-Intro file name (the file is not opened), the CRC stored in
  the zip, the CRC of the file itself (NES without its header). Disc images
  and `.7z` by name only. It gives the No-Intro name, CRC, size, genre and
  players. A file that a cloud folder has not downloaded is never opened
  **(verify** how Windows shows one**)**.
- The **No-Intro names** come with the data now, so that its format is
  settled once and Cheats finds them ready.
- Results are cached in `runtime/`. The fingerprints of *Games that were
  renamed* must outlive it, so that topic keeps them in `settings/`.
- **When:** in the background when a system's list first opens; with the
  genre cards on, every system in turn.
- **Cards:** about 12 main genres and 2+ PLAYERS; the other genres are in
  the LIST filter only. The list is fixed once the data is seen. One setting
  shows them all, **off by default** (13 more cards in the carousel); the
  filter always works.
- **Logos** on the cards, the theme's own, and a GENRES heading below
  COLLECTIONS in ALL SYSTEMS (chosen from the mockup, 2027-01-01).

Measured on the maintainer's library: the CRCs stored in 13,029 console zips
are read in 1.7 s; unpacking all 2,742 NES games takes 2.7 s. Its gamelists
write genres in 650 ways; 7,451 of 7,521 arcade games have one.

**Steps**

- [x] (a) **Data** (2027-01-01): `tools/build-game-data.js` turns libretro's
  files (78, about 18 MB, from a fixed commit) into `system/data/games/`: 23
  systems, 2.9 MB, about 0.8 MB compressed; see
  [library.md](library.md#game-data).
  - Tried with the maintainer's 13,964 console games: 98% recognised, 97%
    with a genre; 5,361 for two or more players.
  - NES: the genre files know only the CRCs of dumps with a header, and the
    library's headers differ. The No-Intro names join the two; the CRC
    without the header finds the game.
  - PSP genres come by serial, which a disc image's name does not give: the
    4 PSP games here were found by title only.
  - For the card list: Platform 2,304, Action 2,268, Sports 1,978, RPG 1,082,
    Racing 709, Strategy 687, Puzzle 654, Adventure 628, Shoot'em Up 453,
    Shooter 442, Board 401, Beat'em Up 336, Fighting 278, Simulation 278;
    the other 14 have under 200 each. Arcade is not in these numbers.
- [x] (b) **Recognition** (2027-01-01): `system/gameRecognition.js` and
  `POST /api/recognize`; see [library.md](library.md#which-game-a-file-is).
  Also without the header of FDS games and of SNES copiers. The cache keeps
  the files' CRCs, not the results.
  - Titles are compared loosely too, for the genre alone (2027-01-01): in the
    maintainer's whole archive, by file names only, about 89% of the console
    games have a genre without opening a file (DS left out: the source has
    genres for 3% of its games).
  - **(verify)** a OneDrive file that is not downloaded, on Windows.
- [x] (c) **Genres** (2027-01-01): the names and the gamelist keywords
  (`genres.js`), the LIST filter and the panel (`gameFacts.js`); see
  [library.md](library.md#genres). With arcade, for the card list: Platform
  3,987, Sports 2,626, Shoot'em Up 2,214, Fighting 1,533, Beat'em Up 1,240,
  Puzzle 1,193, RPG 1,173, Shooter 1,108, Racing 1,051, Action 1,019,
  Adventure 771, Strategy 722; then Board 496 and Simulation 284.
- [x] (d) **(mockup)**, then the cards and their setting.
  - [x] The cards (2027-01-01); see
    [library.md](library.md#collection-cards). With the maintainer's 21,490
    games the numbers of all 13 are there in 1 s.
  - [x] **(mockup)** The setting's row in SETTINGS → COLLECTIONS, and a 2+
    PLAYERS logo (the theme's said only PLAYERS).
- [ ] (e) The rest.
  - [x] LIBRARY HEALTH, GENRES (2027-01-01): how many games have a genre, how
    many console games are recognised (by name or CRC, not by title), and
    only the systems where most games have no genre (chosen from the mockup).
  - [x] Guide, README, CHANGELOG.
  - [x] Safari and a gamepad (maintainer, 2027-01-01).

About the size of 1.0's library work (Phase 7.2). The maintainer's library
(11 gamelists, about 21,500 games) is a local test bed only: nothing from it
is published.

### Games that were renamed

A renamed or moved file is a new game today: its Favorite, history,
collections and saves stay under the old name.

**Agreed** (maintainer, 2027-01-01)

- **Fingerprints** of the games with something to lose: a save, a Favorite, a
  history, a place in a collection or settings of their own. Size and CRC; of
  a disc image, a `.7z` and a file over 64 MB only the two ends are read.
- **Finding:** by the fingerprint first, then by the name, under every folder
  name of the same system (`segaMD` is `megadrive`). A match by name alone is
  offered and says so. Of several files that match, all are shown. A game on a
  drive that is not plugged in is not lost.
- **Joining:** the user confirms each game; there is no "all at once". If the
  new name has a history too, plays and times are added up and every save is
  kept. The old save folder goes once the new one is written and checked.
- A game without a match stays in the list; nothing deletes it.
- **Arcade:** the core knows a game by its zip's name, so only a changed folder
  is offered there, not a changed file name.
- LIBRARY HEALTH lists them as **GAMES NOT FOUND**.

Measured (2027-01-01): of about 21,500 files 34 share their fingerprint with
another; the ones looked at are copies of a game and arcade sets that are the
same. All are read in under 1 s. Of the maintainer's 104 games with a history
22 are gone, and 4 of 15 save folders.

**Steps**

- [x] (a) **Fingerprints** (2027-01-01): `system/gameFingerprints.js`, in
  `settings/fingerprints.json`; see [library.md](library.md#fingerprints).
  The maintainer's 104 games take 0.6 s the first time, 3 ms after that.
- [x] (b) **Finding** (2027-01-01): `system/lostGames.js`, `GET
  /api/lost-games`; see [library.md](library.md#games-not-found). With the
  large library 417 of 417 console games given another name are found by their
  content (2.2 s, 0.3 s the second time). Of the maintainer's 22 games 7 have
  a match, by name only. Two more are `mame` games that are in `arcade` now:
  two systems with a core each, so not offered.
- [x] (c) **Joining** (2027-01-01): `system/joinGame.js`, `POST
  /api/lost-games/join`; see [library.md](library.md#joining-a-lost-game) and
  [saves.md](saves.md#a-renamed-game). In a copy of the maintainer's data all
  7 games with a match were joined: plays, times, Favorites and every save file
  stayed the same. Tried in Safari (maintainer, 2027-01-01): a game that saves by itself,
  played, its unzipped ROM renamed, joined and played again.
- [x] (d) **The screen** (2027-01-01): `system/js/lostGamesView.js`, a section
  of its own in SETTINGS after LIBRARY HEALTH, there only while a game is lost
  (mockup approved: `system/mockups/games-not-found.html`); LIBRARY HEALTH
  counts them and names it. See [settings.md](settings.md#the-settings-screen).
- [x] (e) **Guide, CHANGELOG, tries** (2027-01-01): in a copy of the
  maintainer's data with the large library, in the built-in browser by
  keyboard: the list (22 games), a game with three files, one joined (18
  plays), the next save accepted. Safari and a gamepad:
  done (maintainer).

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

- What is in them, looked at on 2027-01-01: `cheats.zip` has 28,707 `.cht` in 51
  folders with libretro's names, one level deep. Since 2026-12-29 the arcade
  repository has MAME's `cheat.7z` in place of the `.ini` files, so the
  address above no longer gives any: INSTALL CHEATS takes the last commit that
  had them (`c72c882`, 2026-10-20, 3,418 `.ini`, 5.3 MB).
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

With the recognition (2027-01-01; 13,865 console games, by file names only):
38% have a cheat file of the same name, 3% more by the recognised name (Game
Boy Advance 15%), 23% by the title alone, 36% none. A title has 2 versions in
the median on most systems, 8 at most.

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

A screen that shows a number only when it changes hides a working cheat: put
the code in before the game starts, or compare with a run without it.

**Every system, by the game's memory** (2027-01-01; 4.2.3, headless Chrome)

A surer way than looking at the screen: the same code is switched on with two
values, and the save state is searched for a place that follows both. Then the
cheat is switched off, a state from before it is loaded, and the place must
keep its old value.

| System (core) | Code that works | Off without a restart | Still on after loading a state |
|---|---|---|---|
| SNES (snes9x) | `7E0DBE37` | yes | yes |
| NES (fceumm) | `07FA:37`; not `07FA37` | yes | yes |
| Mega Drive (genesis_plus_gx) | `FFFE20:0037` | yes | yes |
| Game Gear (genesis_plus_gx) | `00D2-4037`, `D240:37` | yes | yes |
| Game Boy (gambatte) | `013715DA`; Game Genie `371-BBF-F7E` | yes | yes |
| Game Boy Color (gambatte) | `0137C5C1`; **not** `9037C5C1`, `9137C5C1` | yes | yes |
| Game Boy Advance (mgba) | `33001C76+0037` | yes | yes |
| PlayStation (pcsx_rearmed) | `800B8B94+3737` | yes | yes |
| DS (melonds) | `022C45A4+37373737`, also with a `94…` condition | yes | **no** |
| PSP (ppsspp) | `_L 0x20227834 0x37373737`, several lines too | yes | **no** |
| Nintendo 64 (mupen64plus_next) | `8033B21E 0037`, `8033B21E+0037`, several parts too | yes | yes |
| Saturn (yabause) | `160886A8 3737`, `160886A83737`; **not** `160886A8+3737` | yes | yes |
| PC Engine (mednafen_pce) | **none**: `1F0DB4:37` and ten other forms, also from the start | – | – |
| Master System (smsplus) | **none**: `00D2-4637`, `00D24637`, `D246:37` | – | – |
| Master System (genesis_plus_gx) | `00D2-4637`, `D246:37` | yes | yes |

- "Off" stops the writing; the last value stays until the game changes it.
- **DS and PSP** lose the cheats when a state is loaded. Calling
  `updateCheatUI()` again brings them back, so the adapter does that after
  every loaded state.
- **Game Genie on Game Boy** needs the hyphens: `371+BBF+F7E`, as some files
  have it (114 codes), does nothing; the parser writes the hyphens. (The tries
  of 2026-12-19 saw no effect on Game Boy: one code was of this form, and the
  other changes a number that is only drawn again when it changes.)
- **Game Boy Color** codes that begin with `9` do nothing: 1,583 of about
  9,300. The parser leaves them out.
- **Atari 2600 and 5200** are left out without a try: their files hold
  RetroArch's memory cheats, hardly a usable code.
- **Saturn** takes only the first part of a cheat. The parser joins address and
  value and gives each part as an entry of its own (tried: both work). About
  1,400 codes in its files: 957 of one part, 118 of several, 326 with other
  kinds of lines (conditions, master codes), which cannot be split and are left
  out.
- **PC Engine:** the core's function for cheats is empty
  (`retro_cheat_set` in EmulatorJS/beetle-pce-libretro), so no code can work.
- Headings are also written as cheats that do nothing (PSP: `____[>>>General
  Cheats<<<]____` with `_L 0x00000000 0x00000000`).
- **CHEATS is shown on:** SNES, NES, Mega Drive, Game Gear, Game Boy, Color and
  Advance, Nintendo 64, PlayStation, Saturn, DS, PSP and arcade. Other systems
  show none until one of their games was tried.
- **Known limits** (maintainer, 2027-01-01; for `guide/limitations.md` with the
  feature): no cheats on **Master System** and **PC Engine**, whose cores take
  none. Master System's other core (genesis_plus_gx) would, but is not taken for
  it: whether saves made so far would go on working is not known.

The scripts of these tries and of the comparison are kept on the
maintainer's machine only (`system/mockups/cheats-probe/`, not in git).

**Steps**

- [x] (a) **The other systems first** (2027-01-01): the table above.
- [x] (b) **Mockup** (2027-01-01, approved; `system/mockups/cheats.html`):
  - CHEATS under SHADER in the pause menu, `CHEATS: 2 ON` while some are on.
    The list takes the menu's place: ALL OFF, the cheats, OTHER VERSION….
  - PgUp/PgDn (L1/R1) go to the next heading, or ten rows on where there is
    none. Over 30 cheats there is a search, `/` or R2, with the on-screen
    keyboard for a gamepad.
  - Without a file of the same name WHICH VERSION? comes first.
  - Arcade cheats with more than two choices change with ←→.
  - A yellow CHEATS label on the picture of a save card.
  - SETTINGS → CHEATS after SAVES: CHEATS FOLDER and **one** INSTALL CHEATS
    that downloads the console and the arcade cheats (maintainer: not a row for
    each). Installed, it updates and removes both.
- [x] (c) **Reading** (2027-01-01): `system/cheatFiles.js`, one reader for
  `.cht` and one for the names in `.ini`, tested with files written for it. A
  code gets through only in a form its core takes; the rest is counted.
  - More forms tried by the game's memory: several parts joined with `+` on
    SNES, Mega Drive, Game Gear, Game Boy, Nintendo 64 and PlayStation; NES
    `0007FA37` too, its parts given one by one. Mega Drive `FFFE200037` does
    nothing, so it becomes `FFFE20:0037`.
  - Run on the maintainer's files, usable: NES 43,000, SNES 67,000, Mega Drive
    37,000, Game Gear 7,100, Game Boy 16,000 and Color 6,800, Advance 6,800,
    Nintendo 64 213,000, PlayStation 17,000, Saturn 1,100, PSP 77,000, arcade
    62,000 (9,600 with more than two choices). Left out: values to fill in,
    memory cheats, encrypted PlayStation and Xploder codes. The slowest file
    takes 22 ms.
- [x] (d) **CHEATS FOLDER** (2027-01-01): the setting `cheats.folder`, SETTINGS
  → CHEATS, `system/cheatLibrary.js` and `GET /api/cheats`
  ([library.md](library.md#the-cheats-folder)). On the maintainer's folder:
  18,558 console games and versions and 3,413 arcade games, looked through in
  0.1 s, one game's cheats in 20 ms at most. INSTALL CHEATS comes into the same
  section with (g).
- [x] (e) **In the player** (2027-01-01): `system/js/playerCheats.js` and the
  adapter's two ways ([player.md](player.md#cheats)).
  - Tried in headless Chrome with real keys: Super Mario All-Stars + World,
    Super Mario Bros., Adventure Island (also with a pretended gamepad), Sonic
    Rush, Maverick Hunter X and Cadillacs and Dinosaurs. All were off at the
    next start; on SNES, DS and PSP a code was in the game's memory, also
    after a state was loaded.
  - Safari and a real gamepad: done (maintainer, 2027-01-01): the held direction, L1/R1, R2.
- [x] (f) **Saves** (2027-01-01): the CHEATS mark on save states, and no
  arcade scores from a play with a cheat
  ([saves.md](saves.md#cheats-and-saves)). Tried in headless Chrome: on Super
  Mario All-Stars + World the mark came and was passed on by CONTINUE;
  Cadillacs and Dinosaurs wrote nothing after a cheat, its copy on disk
  stayed, and the next play without one wrote again.
- [x] (g) **INSTALL CHEATS** (2027-01-01): one row for both downloads, with
  progress, cancel, update and remove (`system/cheatInstaller.js`, `cheatsView.js`;
  [library.md](library.md#installed-cheats)). The arcade cheats come from a
  fixed commit (maintainer, 2027-01-01), so no new ones arrive, and their
  contents are checked with a SHA-256. Tried in headless Chrome with the real
  files: cancelled, installed in 19 s (19,633 console games and versions, 3,418
  arcade games), cheats of Super Mario World, Adventure Island and Cadillacs
  and Dinosaurs read without a CHEATS FOLDER, one switched on in the last,
  removed.
- [x] (h) **LIBRARY HEALTH** (2027-01-01): how many games have cheats, in two
  lines (mockup approved: `system/mockups/cheats-health.html`), counted by the
  files' names ([library.md](library.md#installed-cheats)). Guide, README and
  CHANGELOG. Tried in headless Chrome on the maintainer's library.
  - Safari: done (maintainer, 2027-01-01); since then UPDATE downloads only
    newer files. A real gamepad: done.

**Decided at the start** (maintainer, 2027-01-01)

- Arcade scores made with a cheat on are not written to disk.
- Battery saves get no mark (they cannot be told apart afterwards); the guide
  says so.
- The CHEATS mark: once a cheat was on, every later save state of that session
  has it, and so has every one made after going on from a marked save.
- Cheats are in the pause menu only, not in the GAME MENU. No RESTART THE GAME
  (dropped 2027-01-01): every code tried works without it, and no file says
  which cheat would need it.
- The version the user chose for a title match is kept as a setting of the
  game. Which cheats were on is not kept.
- With both a CHEATS FOLDER and installed cheats, the user's folder wins.
- The installed ZIPs stay ZIPs: one game's file is read out of them, so that
  28,700 files are not written to disk.

### Attract mode (mockup)

Moved here from the unscheduled ideas (maintainer, 2026-12-20).

- [x] (2027-01-01, `system/js/attractMode.js`,
  [launcher.md](launcher.md#the-attract-mode)) After some time without input the launcher shows preview videos of
  random games, large, one after another, as an arcade does: a way to come
  across games one never scrolls to, with the videos the library already has.

**Decided** (maintainer, 2027-01-01)

- Enter, A or a click on the game goes to it in its system's list and does
  not start it: PLAY is one press more, so no game starts by accident. ← →
  show another game. Any other key, button or the mouse goes back to where
  the user was.
- It starts after 5 minutes without input. Setting: OFF, 2, 5 or 10 MIN.
- It ends by itself after 30 minutes, for the battery and the display's sleep.
- Games: the whole library, those with a video. A video that a cloud folder has
  not downloaded is left out: opening it would download it.
- Sound follows *Preview video sound*.
- Never while a game, a menu or a screen is open, during a download, in a hidden
  tab, or without videos. Nor while another window has the focus: the user is
  there, and sound would start behind their work.
- The look: the game's picture and facts at the left, the video at the right
  (mockup approved: `system/mockups/attract.html`).
- Tried in headless Chrome on the maintainer's library with real keys, the
  mouse and a pretended gamepad: it starts in 0.2 to 1.5 s.

The videos do not keep the display awake: in Safari on macOS, with the preview
sound off, it slept at the system's own time, 10 minutes (maintainer,
2027-01-01). Not tried with the sound on.
**Decided** (maintainer, 2027-01-01): it stays so, no Screen Wake Lock. Who has
not touched the computer for that long is probably not there, and the system's
own setting is respected.
Safari and a real gamepad: done (maintainer, 2027-01-01).
