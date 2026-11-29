# Maintenance

**Covers:** `tools/`, the way of working, releases, what goes into the
repository and into a user package.
**Related:** [testing.md](testing.md), [emulatorjs.md](emulatorjs.md)
(adopting a new EmulatorJS version), [roadmap.md](roadmap.md).

## Way of working

- **Plan first.** [roadmap.md](roadmap.md) is the plan. Each phase (or
  sub-phase) is discussed before coding: what, how and why. Decisions go to
  [decisions.md](decisions.md) with their date.
- **One phase at a time, one commit per step**, on a branch. `main` moves
  only by fast-forward after the maintainer's OK.
- **Tests with the change.** `node --test tests/*.test.js` passes before
  every commit; new behaviour comes with tests (see [testing.md](testing.md)).
- **Docs with the change.** A new or changed feature updates its document in
  `docs/` in the same change, and the user-facing README when users see it.
  A finished phase moves from the roadmap to the decision log.
- **English everywhere**: code, comments, messages, documentation, commits.
- **Principles** in [architecture.md](architecture.md) hold for every
  change; breaking one needs a recorded decision.

## Tools

The tools are zero-dependency Node scripts for maintainers; the
application never runs them.

### `tools/build-emulatorjs-manifest.js`

Builds `system/data/emulatorjs/<version>.json`, the file list the runtime
installer verifies against (see [emulatorjs.md](emulatorjs.md)).

```sh
node tools/build-emulatorjs-manifest.js 4.2.3 [4.2.2 …]
node tools/build-emulatorjs-manifest.js --systems-only 4.2.3
```

- It reads the version's own sources (`loader.js`, `emulator.min.js`,
  `src/emulator.js` `getCores()`, the localization folder of the GitHub
  release tag) to derive the file set, then streams every file from the
  versioned CDN and records its size and SHA-256. Nothing is stored.
- Core variants that do not exist are skipped; 4 downloads in parallel,
  3 tries each.
- `--systems-only` refreshes only the system → core table of existing
  manifests.
- Review the result (file count, new or missing cores) before committing
  it.

### `tools/frame-measure.js`

Measures frame pictures for `system/data/frames.json` and the bundled
frames in `es.css`. Coordinates are in the picture's own pixels. It reads
8-bit PNG (for a JPEG, measure its PNG original) and writes PNG.

| Command | Use |
|---|---|
| `grid <png> [x y w h] [--max 800] [--out f.png]` | a crop with a coordinate grid (red 100 px, blue 50 px, yellow 500 px) to read edges from |
| `glass <png> [--scale 4]` | semi-transparent regions: the screen glass of a ckau picture |
| `parts <png> [--scale 4]` | opaque regions: a handheld, a console, a cartridge |
| `profile <png> row\|col <at> [--band 20] [--step 10]` | brightness along a band: the glass edge of an opaque picture (the AI TV, the cabinet) |
| `check <frame-key> [--dir runtime/frames/ckau] [--out f.png]` | draws a frames.json entry on its picture: tv yellow, screen green, content cyan, occluders red, overlays magenta |
| `hash <png> …` | the `files` entries (size, SHA-256) |
| `review [keys…] [--tv nes\|mastersystem\|own] [--cell 480] [--cols 4]` | every frame drawn as the player draws it (the real layers, a test screen, the glass) in one contact sheet |

**A new console frame:** `hash` the picture into `files`; `parts` / `glass`
for rough boxes; `grid` crops at each corner for exact `tv`, `screen` and
`content`; occluder polygons with `grid`; `check` the entry; `review` it
with the shared TVs; run the tests (`frames.test.js` checks that every
frame fits its picture and names a pinned file).

**A new bundled frame** (CRT TV, cabinet): find the screen box with
`profile` and `grid`, convert it to percentages of the picture, update
`es.css`, and keep the pixel box in the CSS comment and in
[player-and-frames.md](player-and-frames.md).

### `tools/shader-previews.js`

Renders the preview pictures of the in-game shaders that the settings
screen shows (`system/img/shaders/<shader>.webp`). The shaders are
RetroArch GLSL programs that only run inside EmulatorJS while a game runs,
so their look is rendered once and committed.

```sh
node tools/shader-previews.js [--version 4.2.3] [--scale 3] [--format webp|png] [--quality 0.92] [--view x,y,w,h] [--out dir]
```

- It reads the shader presets and GLSL sources embedded in that version's
  `emulator.min.js` (the installed runtime, else the versioned CDN) and
  takes the list of shaders from `player.shader` in `settingsSchema.js`;
  a shader missing from EmulatorJS, or one with more than one pass, stops
  it.
- It then serves a page at `http://127.0.0.1:8123/`; open it in a browser
  with WebGL2. The page draws a bright 320×224 "game frame" in whole
  pixels (`drawScene`: sky bands with dithered edges, sun, clouds, hills, a
  robot sprite, a score line in a 5×7 bitmap font and eight colour bars;
  nothing from a real game, and not the demo media, which is third-party;
  until Phase 7.7c it was a crop of the darker splash picture), and draws
  it through each shader the way RetroArch does
  (unit quad with an orthographic `MVPMatrix`, top texture row v = 0,
  `TextureSize` = `InputSize`, `PARAMETER_UNIFORM` with the
  `#pragma parameter` defaults, the preset's filter, `FrameCount` 1). A
  shader is compiled as GLSL ES 3.00, or as 1.00 when that fails (several
  use `varying`, reserved in 3.00). `none.webp` is the frame enlarged with
  sharp pixels. The tool exits when the page is done.
- Defaults: 3× (960×672), shown at half size on a 2× display (one image
  pixel per screen pixel, so the scanlines show no moiré); WebP at 0.92
  keeps the ten files near 1 MB (PNG would be about 18 MB at 4×).
- Verified 2026-09-26 against EmulatorJS itself: the same raw SNES frame
  drawn by EmulatorJS and by the tool's code with `crt-geom` and
  `crt-beam` gave identical pictures (raw frame from
  `gameManager.screenshot()`, the tool's drawing laid over the paused game
  at the same device size).

Rerun it when EmulatorJS's shaders change (see the checklist in
[emulatorjs.md](emulatorjs.md)); `tests/shader-previews.test.js` checks
that every `player.shader` value has a picture.

### `tools/large-library.js`

Builds a large fake library for measuring the launcher with thousands of
games (Phase 7.3d): gamelists, artwork and empty ROM files, in a folder
outside the repository, served by a second server.

```sh
node tools/large-library.js /tmp/lobby-large [--systems nes:5000,psx:1500:noart,gba:1000:scan] [--force]
PORT=8090 LOBBY240P_TEST_ARCHIVE_ROOT=/tmp/lobby-large node system/server.js
```

- `--systems` lists `<folder>:<games>[:<kind>]`: `art` (a gamelist whose
  games all name an image, the default), `noart` (a gamelist without
  artwork) or `scan` (ROM files only). Every tenth game also gets a
  (Europe) version, for 1G1R.
- The demo pictures (`system/demo/media/`, 800×600) are copied into the folder once; every
  game's image is a hard link to one of them, so each has its own URL
  without using disk space (45,000 games: about 20 MB).
- `LOBBY240P_TEST_ARCHIVE_ROOT` points only the game content (and the
  settings, saves and runtime areas) at the folder; the application comes
  from the repository.

## Releases

- Versions follow [Semantic Versioning](https://semver.org/). Until 1.0.0
  file and API formats may change.
- **v0.9.0** (2026-09-23) is a milestone tag, not a published release.
- **v1.0.0**: Phases 3–7 and the release gate (everything except LAN and
  netplay); **v2.0.0**: Phase 8 (LAN and netplay). See
  [roadmap.md](roadmap.md).

Making a release:

1. Finish the release-gate list in [roadmap.md](roadmap.md): the manual
   smoke test, the browser and core matrices ([testing.md](testing.md)),
   known limitations recorded.
2. The README user guide is current (screenshots, controls, settings,
   troubleshooting).
3. `CHANGELOG.md`: move *Unreleased* to the new version with its date,
   grouped Added / Changed / Fixed / Known limitations.
4. All tests pass; the working tree is clean.
5. Fast-forward `main`, tag `vX.Y.Z` (annotated), push when the maintainer
   decides.

## What belongs where

### The repository

Tracked: the application (`system/`), start scripts, `tools/`, `tests/`
with its fixtures, `docs/`, the demo pack (`system/demo/`: the pool, the
media and the placeholder), README, `CHANGELOG.md`, `LICENSE`, the README
files of `settings/`, `saves/` and `runtime/`, `games/bios/readme.txt` and
`games/roms/readme.txt`. `games/roms/` holds nothing else in git: an
installed demo lives in `runtime/demo/` (Phase 7.4b), so a tracked demo
gamelist can no longer hide a user's own games.

`.gitignore` keeps out:

- personal library content (`games/roms/**`, `games/bios/*`), so a copied
  ROM or BIOS is not added by accident;
- everything Lobby240p writes to `settings/`, `saves/` and `runtime/`
  (settings, library state, saves, installed runtimes, frame pictures and
  an installed demo);
- OS and editor debris.

Tests and fixtures stay in the repository: they document the security and
lifecycle contracts. The fixtures are dummy text, never real games.

### A user package

A convenience ZIP for users may contain: `start.command`, `start.sh`, `start.bat`,
`system/` (the demo pack included), `games/` (only its readme files),
`settings/`, `saves/` and `runtime/` (each with only its README), `README.md`, `CHANGELOG.md`, `LICENSE` and
`docs/legal/`. It may omit `tests/`, `tools/` and the technical docs;
ordinary GitHub source archives include them, which is expected.

Never in any package: personal ROM, BIOS, media or save files, anything
Lobby240p wrote to the data areas (downloaded runtimes and frame pictures
included), local development artifacts.

An offline EmulatorJS or the console frame pictures are not part of any
package: users download them from SETTINGS. Bundling a runtime would need a
versioned inventory and EmulatorJS's and each core's license and source
obligations; the console pictures' license (CC BY-NC-SA 4.0) is the reason
they are downloaded on request.

## Legal upkeep

When a third-party asset is added or changed, update
[legal/third-party-notices.md](legal/third-party-notices.md) (source,
license, files), and for theme data or demo media the provenance documents
beside it. Lobby240p's own code is MIT; third-party material keeps its own
terms.
