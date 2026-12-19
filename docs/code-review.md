# Independent code review

**Covers:** the review before a release: seven briefs to give another tool
(Codex, Antigravity …), one at a time, and how its findings are handled.
**Related:** [maintenance.md](maintenance.md#releases), [security.md](security.md),
[testing.md](testing.md).

## How it runs

1. The maintainer opens the repository in the reviewing tool, on the
   branch to review, and asks for one part: *Read docs/code-review.md and
   do the review it describes: the common part, then part 6 only.* (Or
   pastes the two.) 1.0.0 was reviewed in parts 1–4. 1.1 gets part 5
   (closed 2026-12-18), part 6 (closed 2026-12-19, after six rounds) and
   part 7, the rest of what it changed (closed 2026-12-20, after six
   rounds). With it the review of 1.1 is closed.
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

## Common part (goes before every brief)

```text
You are reviewing Lobby240p before a release. Read CLAUDE.md,
docs/README.md and docs/architecture.md first.

What it is: a local game launcher. A zero-dependency Node.js server
(system/server.js) binds to 127.0.0.1:8080 and serves a browser UI made of
ordered classic scripts sharing one global scope (system/index.html lists
the order). Games run in the browser with EmulatorJS 4.2.3. The user's
library, in games/ and in the folders chosen in SETTINGS, is read-only;
Lobby240p writes only to settings/, saves/ and runtime/ through
system/dataStore.js. There is no build step and no
npm dependency.

Rules for this review:
- Review the repository you were opened in. If docs/code-review.md there
  does not have the part you were asked for, stop and say so: it is an old
  copy.
- Do not change, create or delete any file. Do not start the server, run
  the start scripts or download anything. You may run the test suite:
  node --test tests/*.test.js (it uses local ports and temporary folders).
- Do not open ~/.config/lobby240p: the maintainer's private key is there.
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
  /games/, /runtime/emulatorjs/): path traversal, percent-encoding, Windows paths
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

## Part 5: one-click updates (1.1)

```text
Scope: the updates of Lobby240p itself, new in 1.1.
- Server: system/start.js, system/versions.js, system/appUpdater.js,
  system/releasePackage.js, system/releaseSignature.js,
  system/aboutInfo.js; in system/server.js the /api/about and
  /api/update… routes, restartWith, endForRestart, startServer, and how
  APP_DIR and ARCHIVE_ROOT are used; in system/runtimeInstaller.js
  fetchPinned and readLimited; what system/zipReader.js and
  system/dataStore.js do for them.
- Page: system/js/aboutView.js, and system/js/splash.js where it meets it.
- Start scripts and tool: start.sh, start.command, start.bat,
  tools/sign-release.js.
- Tests: tests/start.test.js, tests/app-updater.test.js,
  tests/release-signature.test.js.
"git diff 6b17b30...e92da21" shows the change. Read "Which version starts" and
"Updating with one click" in docs/architecture.md, "Signed releases" in
docs/security.md and "What an update cannot change" in
docs/maintenance.md first.

What makes this part different: an installed copy keeps the start scripts
and system/start.js (with the system/versions.js, aboutInfo.js and
pathSafety.js it loads) of the version first unpacked, for good, and it
checks the next release with the code it already has. A mistake there
cannot be repaired by an update. Say so for each finding it applies to,
and rate it one level higher for that.

Look for:
- Code that runs without a valid signature: any way to a version in
  runtime/lobby240p/ that was not verified, anything of a ZIP used before
  the check, a signature accepted for another version or file, an older
  release passed off as a newer one.
- Downloads: redirects to another host, limits on size and time, an
  answer from GitHub that is malformed or hostile, a cancelled or broken
  download that leaves something which starts.
- Unpacking: names that leave the version's folder (also on Windows:
  backslashes, drive letters, reserved names), the version's folder or
  current.txt being a link, a full disk, the program ending half-way.
- A copy that can no longer start, or starts the wrong version: any state
  of runtime/lobby240p/ and current.txt, a version that crashes before or
  after it listens, a restart loop, a newer ZIP unpacked by hand over or
  beside an old one, a git clone, a path with spaces or non-ASCII letters.
- Removing versions: can it delete the running version, the only one that
  works, or anything outside runtime/lobby240p/?
- The two processes: exit codes, signals and Ctrl+C, closing the window,
  a server left behind, the port still in use at the restart, on macOS,
  Linux and Windows (cmd.exe, "Terminate batch job").
- The restart and the user's data: a save, a setting or the library state
  being written when the server ends; another tab or a popup game.
- The page: waiting for the new server, the reload past the start screen,
  each step with the mouse alone, the keyboard alone and a gamepad alone,
  texts that promise what does not happen.
- Data folders: anything that reads or writes games/, settings/, saves/
  or runtime/ in the wrong place when the server runs from
  runtime/lobby240p/<version>/.
- What 1.1 fixes for good (file names, exit codes, environment variables,
  the signed message, the package's layout): something missing that a
  later version will need and could not add.
```

## Part 6: in-game saves and library folders (1.1)

```text
Scope: the two parts of 1.1 that read and write the user's files.
- In-game saves on disk: system/js/batterySaves.js, system/js/playerSaves.js,
  system/js/savesClient.js, system/js/saveViews.js and
  system/js/gameMenu.js (IN-GAME SAVES), in system/js/emulatorAdapter.js
  everything about save files, beforeStart, the arcade files and PSP,
  system/saveStore.js, and in system/server.js the /api/saves/battery…
  and /api/hiscore.dat routes.
- Library folders: system/libraryFolders.js, system/folderBrowser.js,
  system/js/libraryFoldersView.js, system/js/demoView.js,
  system/biosCheck.js, and in system/server.js mapGamesTarget and every
  route that uses it, and /api/folders.
- Tests: tests/battery-saves.test.js, tests/library-folders.test.js and
  the other tests of these files.
"git diff v1.0.1...HEAD -- <file>" shows what 1.1 changed. Read "Battery
saves on disk" in docs/saves.md, "Library folders" in docs/library.md and
"Reading: containment and the no-symlink rule" in docs/security.md first;
their "known limits" are decided. The one-click updates were reviewed in
part 5 and are out of scope.

What makes this part different: an in-game save is often weeks of play and
exists nowhere else. A way to lose one, or to replace it with an older or
another game's, is critical or high, also when it needs an unusual but
honest sequence of steps.

Look for, in the saves:
- The table in docs/saves.md against the code: each row, and the cases
  between the rows (equal times, a clock that was changed, a save of
  another size, a blank one that is not all 00 or FF, localStorage notes
  that are missing, old or from another game).
- A save put into the browser over a newer one, or a copy replaced on disk
  that was the only one of that progress. "Later changes replace the first
  copy of a play": can that remove a good save when a game writes a broken
  or empty one?
- The five-copies limit: can it remove the copy in use, or the user's
  older one, through many short plays?
- Going back to an older copy, then playing, exiting, going back again;
  the same with a save state (CONTINUE) in between.
- Leaving: exit, SAVE & EXIT, closing the window or the popup, a reload,
  a sleeping computer, the 3 s and 5 s limits; a game that exits while
  the minute's comparison runs; the next game started at once.
- Arcade: closeArcadeGame runs the core again to make it write; what if it
  fails, runs twice or is too slow. PSP: several files are one copy; a
  copy that is only partly written, slots of another game removed.
- The files on disk: the index and the copies out of step after a crash or
  a full disk, two windows, file names from the browser used in a path,
  limits on size and number.

Look for, in the library folders:
- Reading outside the chosen folders or Lobby240p's own: links, "..",
  Windows drive letters, UNC paths, 8.3 names, letter case, a folder
  changed between the check and the use.
- Writing: anything that writes to, or leaves something in, a chosen
  folder.
- /api/folders: what another web site, or a page in another tab, can learn
  or cause; a folder with very many entries, one that cannot be read, a
  network drive that does not answer.
- A stick pulled out or plugged in at any moment (during a list, a start,
  a game, LOOK AGAIN): Favorites, history, collections or saves changed or
  forgotten, an empty list kept, the demo offered by mistake.
- The wrong folder used: precedence of a system's own folder, the library
  folder and games/roms/; system ids that are aliases; two settings lines
  for one system; names with spaces, "#", "%", quotes or non-ASCII letters
  in the settings file and in URLs.
- Choosing folders with the mouse alone, the keyboard alone and a gamepad
  alone.
```

## Part 7: the new look and the shader strip (1.1)

```text
Scope: what 1.1 changed on the screen after the one-click updates.
- The layout: system/css/es.css, system/index.html,
  system/js/gamePanel.js (the picture's shape, the title's size),
  system/js/listView.js, system/js/screenHost.js, system/js/systemView.js.
- The system picker: system/js/systemPicker.js, and where
  system/js/input.js, system/js/helpBar.js and system/js/appState.js meet
  it.
- The shader strip in the pause menu: system/js/playerHost.js,
  system/js/player.js, and in system/js/emulatorAdapter.js showShader,
  shaderInUse, forgetSavedShader, redrawPaused and runningOptions.
- Tests of these files, and tests/helpers/.
"git diff e92da21...HEAD -- system tests" shows the change. Read "Screen",
"The system picker" and "Input" in docs/launcher.md and "The shader strip"
in docs/player.md first. How it looks is decided by the maintainer: report
only what is broken, not what could be prettier.

Look for:
- The pause menu and the strip: a way to get stuck, or to leave the strip
  with the game still paused, running unseen or on the wrong shader. Esc
  (which also leaves fullscreen), B, Select + Start, a click outside, a
  gamepad pulled out, the window resized or hidden while the strip is
  open; the popup window as well as the page.
- redrawPaused runs a paused game for one frame: several quick steps,
  RESUME, EXIT or SAVE & EXIT at the same moment, a frame that never
  comes; can the game run on while the menu says it is paused, or stay
  stopped after RESUME? Can it change the battery save or the save state
  that SAVE & EXIT makes?
- Keeping a shader: the THIS GAME line is written, or removed when it is
  the inherited value; a settings file that cannot be read or was changed
  elsewhere; EmulatorJS's own saved choice cleared although the write
  failed; a shader that this EmulatorJS version does not have.
- EmulatorJS internals used here: listed in
  system/data/emulatorjs-contract.json, and harmless when missing
  (4.2.0 to 4.2.3).
- The system picker: opened while a list loads, a search is typed, a
  screen or the keyboard is open, a game starts; a slow count arriving
  after it closed or after the library was read again; focus and the key
  that opened it; a library of 20,000 games and more (memory, requests).
- The two ResizeObservers (fitPreviewVideo, fitGameTitle): an endless
  loop, work for a hidden panel, a preview of the game before.
- The layout at small, very wide and zoomed windows: a control that cannot
  be reached or text that cannot be read, also in Safari.
- Input: every new function with the mouse alone, the keyboard alone and a
  gamepad alone; a new key that now does two things (B, ← →).
- Names of systems, collections and shaders reaching innerHTML or an
  attribute without escaping.
```
