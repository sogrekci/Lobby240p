# Independent code review

**Covers:** the review before a release: four briefs to give another tool
(Codex, Antigravity …), one at a time, and how its findings are handled.
**Related:** [maintenance.md](maintenance.md#releases), [security.md](security.md),
[testing.md](testing.md).

## How it runs

1. The maintainer opens the repository in the reviewing tool and pastes
   the common part below followed by one brief (part 1 first).
2. The tool answers with a list of findings; it changes no files.
3. The answer is given to Claude, which checks every finding against the
   code, says which are real, and fixes those on a branch with tests (one
   commit per fix). False findings are answered with the reason.
4. Re-review: Claude writes a short follow-up for the same tool (the
   fixes with their commits, the findings it rejected and why); the tool
   checks the fixes and looks again. Steps 3–4 repeat until a round finds
   nothing new.
5. Then the next part.

A part is closed when a round finds nothing of medium severity or higher.
Low findings are edge cases: they are written down as known limits (or
not at all) rather than fixed, unless a fix is needed to keep the
documentation true (maintainer, 2026-12-11).

## Common part (paste before every brief)

```text
You are reviewing Lobby240p before its first release (1.0.0). Read
CLAUDE.md, docs/README.md and docs/architecture.md first.

What it is: a local game launcher. A zero-dependency Node.js server
(system/server.js) binds to 127.0.0.1:8080 and serves a browser UI made of
ordered classic scripts sharing one global scope (system/index.html lists
the order). Games run in the browser with EmulatorJS 4.2.3. The user's
library in games/ is read-only; Lobby240p writes only to settings/, saves/
and runtime/ through system/dataStore.js. There is no build step and no
npm dependency.

Rules for this review:
- Do not change, create or delete any file. Do not start the server, run
  the start scripts or download anything. You may run the test suite:
  node --test tests/*.test.js
- Report only problems you can tie to specific code: a bug, a security
  hole, data loss, a race, a crash, a broken promise of the documentation.
  No style advice, no refactoring wishes, no "consider adding" without a
  concrete failure.
- Things the docs already record as known limitations or decisions
  (docs/decisions.md, guide/limitations.md, docs/security.md) are not
  findings, unless you show they are worse than written.
- Rate severity against the threat model in docs/security.md (one user,
  one computer). Scenarios that need files changed on disk by another
  program, an old browser, a library or file built to misbehave, or an
  unlikely coincidence are at most "low".

For each finding give:
1. Title (one line).
2. Severity: critical (data loss, code execution, reading or writing
   outside the allowed folders), high, medium, low.
3. Location: file and line(s).
4. Scenario: the concrete input or sequence of steps, and what goes
   wrong.
5. Confidence: certain (you traced it) or possible (needs checking).
6. A suggested fix in a few sentences (no patch).

End with the parts of the scope you did not have time to read.
```

## Part 1: security

```text
Scope: system/server.js, system/pathSafety.js, system/dataStore.js,
system/romPolicy.js, system/zipReader.js, system/zipWriter.js,
system/biosCheck.js, system/saveStore.js, system/runtimeInstaller.js,
system/runtimeInventory.js, system/emulatorjsReleases.js,
system/demoLibrary.js, start.sh, start.command, start.bat.
Read docs/security.md and docs/server-and-api.md first: they state the
threat model.

Look for:
- Reading or serving anything outside the static roots (/system/,
  /games/, /runtime/): path traversal, percent-encoding, Windows paths
  (backslashes, drive letters, UNC, 8.3 names, trailing dots and spaces,
  alternate data streams), case folding, symlinks, junctions, races
  between a check and the use of a path.
- Writing outside settings/, saves/ and runtime/, or ever into games/.
- API input that is not bounded or validated: sizes, types, nesting,
  numbers, ids used in file names.
- ZIP handling (BIOS ZIPs read and built in memory, runtime installs):
  zip bombs, huge entries, entry names with paths, malformed headers.
- Downloads: are pinned SHA-256 checksums always enforced before a file
  is used; can a partial or failed install be loaded.
- The known CSRF gap (docs/security.md): judge it per route. Which
  requests can a web page in the same browser send without a CORS
  preflight (simple POST with text/plain, form posts, GET with side
  effects), and what can each do (reset settings, delete saves, start
  installs)? Is the server open to DNS rebinding (is the Host header
  checked)? Say which routes, if any, make this worse than written.
- Anything a crafted gamelist.xml, file name or folder name in games/
  can make the server do.
- Crashes from bad input that stop the server.
```

## Part 2: data integrity

```text
Scope: system/dataStore.js, system/saveStore.js, and in system/js/:
settingsConf.js, settingsSchema.js, libraryState.js, customCollections.js,
libraryData.js, savesClient.js, playerSaves.js, saveViews.js, appState.js,
plus the server routes that read and write them (/api/settings,
/api/settings/reset, /api/library-state, /api/collections, /api/saves…).
Read docs/saves.md and docs/settings.md first.

Look for:
- Lost or corrupted user data: settings/lobby240p.conf, library state
  (Favorites, play history, play time), custom collections, save states,
  battery saves, screenshots.
- Writes that are not atomic, or that can interleave (two tabs, a popup
  and the launcher, a quick double action, a write during an import).
- Read errors that are treated as "empty" and then written back over the
  real file.
- Migrations of older formats (library state versions, old settings
  lines, saves from before 0.9): can one lose data or run twice?
- Export and import of library data: merge rules, malformed or hostile
  files, very large files.
- Save rotation (saves.keepStates): can it delete the wrong state?
- Per-game identity (gameIdentity.js): can two games share saves or
  history, or one game lose them?
```

## Part 3: the EmulatorJS adapter

```text
Scope: system/player.html, and in system/js/: player.js, playerHost.js,
popupMenu.js, emulatorAdapter.js, emulatorjsRuntime.js, playerSaves.js,
systemDefinitions.js, systemMap.js; system/data/emulatorjs-contract.json,
tools/check-emulatorjs.js. Read docs/emulatorjs.md and docs/player.md
first. EmulatorJS 4.2.3 itself is third-party code (runtime/ or the CDN)
and out of scope, but how Lobby240p uses it is in scope.

Look for:
- EmulatorJS globals, events and internals used without the contract
  file listing them, or used in a way that breaks if they are missing.
- Leaks or leftovers when a game exits and another starts in the same
  page: listeners, intervals, gamepad polling, audio contexts, workers,
  object URLs, fullscreen state.
- Races between starting, saving, exiting and the popup window closing
  (SAVE & EXIT while a save is running, exit during loading, closing the
  popup during a save).
- The pause menu and fullscreen: can a user end up with no way out using
  only the mouse, only the keyboard or only a gamepad?
- Gamepad index handling for players 1–4.
- Disc playlists (.m3u) and BIOS ZIPs passed to EmulatorJS.
```

## Part 4: the launcher scripts

```text
Scope: every file in system/js/ not covered by the parts above, and
system/index.html. Read docs/launcher.md and docs/architecture.md first
(the script order and the one-global-scope rule).

Look for:
- HTML injection: game names, descriptions, developers, collection names,
  file and folder names, and any text from gamelist.xml reaching innerHTML
  or an attribute without escaping.
- Async races: a slow response for an old system, game or search landing
  after the user moved on (the code uses generation counters; find the
  places that miss one).
- Top-level code that uses a declaration from a later script.
- Keyboard, mouse and gamepad parity: an action one of them cannot reach,
  focus that gets lost or trapped.
- Large libraries (tens of thousands of games, docs/launcher.md):
  quadratic work, unbounded DOM, timers that never stop.
- Settings that the UI shows but the code ignores, or the reverse.
```
