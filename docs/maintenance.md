# Maintenance

**Covers:** `tools/`, the way of working, releases, what goes into the
repository and into a user package.
**Related:** [testing.md](testing.md), [emulatorjs.md](emulatorjs.md)
(adopting a new EmulatorJS version), [roadmap.md](roadmap.md).

## Way of working

- **Plan first.** [roadmap.md](roadmap.md) is the plan. Each topic of a
  release is discussed before coding: what, how and why. Decisions go to
  [decisions.md](decisions.md) with their date. A change of the look is
  shown as a mockup first.
- **One topic at a time, one commit per step**, on a branch named after the
  release and the topic (`1.1-battery-saves`). `main` moves
  only by fast-forward after the maintainer's OK.
- **Tests with the change.** `node --test tests/*.test.js` passes before
  every commit; new behaviour comes with tests (see [testing.md](testing.md)).
- **Docs with the change.** A new or changed feature updates its document in
  `docs/` in the same change, and the user-facing README when users see it.
  A finished topic moves from the roadmap to the decision log.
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
- A core's assets (`cores/<core>-assets.zip`) are found in
  `emulator.min.js` and belong to that core.
- Core variants that do not exist are skipped; 4 downloads in parallel,
  3 tries each.
- `--systems-only` refreshes only the system → core table of existing
  manifests.
- Review the result (file count, new or missing cores) before committing
  it.

### `tools/build-game-data.js`

Builds `system/data/games/<system>.json` (see
[library.md](library.md#game-data)) from libretro-database.

```sh
node tools/build-game-data.js <commit, 40 characters> [folder]
```

- It reads `metadat/no-intro/`, `metadat/genre/` and `metadat/maxusers/` of
  that commit: 78 files, about 18 MB. With a folder, outside the repository,
  the files are kept there and not downloaded again. The commit the files
  come from now is in their `source`.
- Files kept in the folder are not checked against the commit: use a new
  folder for another one.
- Nothing is written unless every file was read. It prints, per system, how
  many games have a genre and players: compare with the last run before
  committing, and look through the diff (a game is a line).

### `tools/check-emulatorjs.js`

Does an EmulatorJS version still have every name Lobby240p relies on? Step
2 of adopting a version (see [emulatorjs.md](emulatorjs.md#adopting-a-new-emulatorjs-version)).

```sh
node tools/check-emulatorjs.js 4.2.3 [4.3.0-pre …]
```

- The names are listed once in `system/data/emulatorjs-contract.json`, by
  the file they appear in: the `EJS_*` options and callbacks in
  `loader.js`; the adapter's EmulatorJS members, the gamepad labels and
  the update check URL in `emulator.min.js`.
  `tests/emulatorjs-contract.test.js` fails when the code uses a name the
  list lacks, or the list keeps one the code no longer uses.
- It reads an installed runtime (`runtime/emulatorjs/<version>/`), else
  the versioned CDN, in memory (nothing is written). It prints what is
  missing and exits 1 when anything is.
- It checks names, not behaviour: a version that has them all can still
  work differently (the rest of the checklist).

### `tools/sign-release.js`

Signs the [user package](#a-user-package) of a release, so that the
one-click update of installed copies accepts it.

```sh
node tools/sign-release.js X.Y.Z ../Lobby240p-X.Y.Z.zip
```

- It writes `Lobby240p-X.Y.Z.zip.sig` beside the ZIP: an Ed25519 signature
  (base64) of the version and the ZIP's SHA-256
  (`system/releaseSignature.js`), one line for each key.
- It refuses a file that is not that version's package (its name, its
  folder, the version its `CHANGELOG.md` names, missing start scripts or server files) and a
  key the application would not accept.
- **The private key** is `~/.config/lobby240p/release-key.pem` on the
  maintainer's computer, readable by its owner only, with a copy in the
  maintainer's password manager. It is in no repository and is never
  printed. Made once, with `--new-key` (2026-12-18); an existing key is never
  overwritten.
- **The public key** is in `PUBLIC_KEYS` in `system/releaseSignature.js`.
- **A new key** (the old one still safe): rename the old key file to
  `release-key-old.pem` in the same folder, run `--new-key` and add the new
  public key to `PUBLIC_KEYS` beside the old one. The tool then signs every
  release with both, so a copy that skipped the releases in between still
  accepts the latest. Keep the old key for as long as such copies should be
  updated with one click; without it they update by hand.
- **The key is lost, or someone else has it:** remove its public key and put
  a new one in. Installed copies then refuse the next release, so it has to
  be installed by hand from its ZIP; say so in the release notes. If someone
  else has it, also say that copies which have not been updated by hand
  still accept that key.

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

### `tools/icons.js`

Draws Lobby240p's icon, a CRT television showing a synthwave sunset
(chosen by the maintainer on 2026-12-11), and writes every size the
browser needs to `system/img/icons/`.

```sh
node tools/icons.js            # write the files
node tools/icons.js --check    # exit 1 if a committed file differs
```

- The icon is a pixel map in the tool: a 32×32 drawing and a simpler
  16×16 one for the smallest favicon (the large one, halved, blurs).
  Colours are named once at the top. The tool writes PNG and ICO itself
  with Node's `zlib`, so no image program is needed.
- Files: `favicon.ico` (16 and 48 from the small drawing, 32 from the
  large one), `apple-touch-icon.png` (180, square on the icon's
  background: iOS rounds it), `icon-192.png` and `icon-512.png` (rounded
  corners), `icon-maskable-512.png` (full background, the drawing inside
  the central circle of 80 % that launchers may cut to).
- `tests/icons.test.js` fails when a committed file is not what the tool
  draws, when a size is wrong or when the maskable drawing leaves its safe
  zone. Change the drawing, run the tool, commit the files.

### Screenshots

The pictures in `guide/img/` (the README and the guide) are 1440×810 WebP
at quality 88; the two help bar strips are the bottom 41 rows. Those of 1.1
(2026-12-19) were taken from a copy, so the real `settings/` and `saves/`
were not touched:

- a `git archive` of the repository in a temporary folder, its changelog's
  *Unreleased* renamed to the coming version (the start screen and LIBRARY
  HEALTH show it), with the installed EmulatorJS and a copy of
  `library-state.json` (without the folder names of old tries);
- the maintainer's full library as its
  LIBRARY FOLDER, read where it is, nothing copied; chosen through a link on
  a small disk image named RETRO, because LIBRARY HEALTH shows the path;
- a headless Chrome with its own profile and the sound off, driven through
  the DevTools protocol, the selected game in the middle of the list and the
  help bar on its first page;
- the folder browser on a small disk image named USB STICK, so that no
  personal path shows; the saves made by playing in the copy.

For 1.2 (2027-01-01) only the screens that had changed were taken again, the
same way, and three were added (`genre-cards`, `cheats`, `attract`): the SETTINGS
sections and the pause menu. Games of the library state whose file is gone were
left out of the copy, and the page was told that it runs on Windows, so that the
help bar names PGUP/PGDN. The scripts are on the maintainer's machine
(`system/mockups/screenshots-1.2/`).

For 1.3 (2027-01-02) two were added: `home-network`, with the demo library, a
made-up address and a code that had ended, and `touch`, a phone held sideways
(844×390 at twice the size, Chrome's phone emulation) with a small NES scene
drawn for it, because demo games have no touch buttons. Two more came with phones as
controllers: `controllers` (the game hidden behind the panel, a made-up address,
a code that had ended) and `pad` (the phone's page, taken like `touch`).
`pause-menu` is from before CONTROLLERS: take it again for the release.

When `grid.webp` changes, render the social preview below again.

### `tools/social-preview.html`

The picture GitHub shows for a link to the repository (1280×640): the
icon, the name, the tagline and the grid screenshot. Render it with a
headless Chrome allowed to read local files, and save the screenshot as
`docs/brand/social-preview.png`:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --user-data-dir="$(mktemp -d)" --allow-file-access-from-files \
  --window-size=1280,640 --hide-scrollbars \
  --screenshot=docs/brand/social-preview.png "file://$PWD/tools/social-preview.html"
```

GitHub does not read it from the repository: upload it in the
repository's Settings → General → Social preview (a release step).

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

- Versions follow [Semantic Versioning](https://semver.org/): **1.0.x**
  holds fixes only; **1.x.0** adds features, and existing settings, saves
  and folders keep working; **2.0.0** would be a change that breaks them.
  What each release holds is in [roadmap.md](roadmap.md).
- **v0.9.0** (2026-09-23) is a milestone tag, not a published release;
  **v1.0.0** (2026-12-12) is the first release; **v1.0.1** (2026-12-13)
  fixes lost in-game saves; **v1.1.0** (2026-12-20) is the everyday-use
  release; **v1.2.0** (2027-01-01) adds genres, cheats and the attract mode.
- **A fix while the next 1.x is being built:** when `main` already holds
  work of the next release, the fix is made on a branch from the last
  release's tag (`git switch -c 1.0.1 v1.0.0`), released from there, and
  brought to `main` as well (`git cherry-pick`), so unfinished work never
  reaches users. While `main` holds none, the fix goes through `main`.

Making a release:

1. Finish the release's topics in [roadmap.md](roadmap.md); then the manual
   smoke test and the parts of the browser and core matrices the release
   touches ([testing.md](testing.md)), known limitations recorded. A fix
   release (1.0.x) tests what it changed.
2. The independent code review ([code-review.md](code-review.md)): for a
   1.x.0, the parts the release touches, their real findings fixed.
3. The README and the user guide in `guide/` are current (screenshots,
   controls, settings, troubleshooting, known limitations).
4. `CHANGELOG.md`: move *Unreleased* to the new version with its date,
   grouped Added / Changed / Fixed / Known limitations. The heading
   (`## [X.Y.Z] - YYYY-MM-DD`) is also the version SETTINGS → ABOUT shows,
   and the entries its WHAT'S NEW: start each with a short bold title and a
   colon (`- **Title:** text`).
5. All tests pass; the working tree is clean.
6. Fast-forward `main` (or stay on the fix branch, see above), tag
   `vX.Y.Z` (annotated).
7. Make the [user package](#a-user-package) from the tag and try it: unpacked
   with Finder on macOS (`start.command`) and with Explorer on Windows
   (`start.bat`).
   Then sign it, as the last change to the file:

   ```sh
   node tools/sign-release.js X.Y.Z ../Lobby240p-X.Y.Z.zip
   ```
8. With the maintainer's OK: push `main` and the tag, then make the GitHub
   release with the package and its signature (its notes: the version's part of
   `CHANGELOG.md`, saved to a file):

   ```sh
   git push origin main vX.Y.Z
   gh release create vX.Y.Z ../Lobby240p-X.Y.Z.zip ../Lobby240p-X.Y.Z.zip.sig --title "Lobby240p X.Y.Z" --notes-file ../notes.md
   ```

   The README and the guide link to `releases/latest`, and name the file
   `Lobby240p-<version>.zip`.
9. Try the one-click update from the release before, on macOS and Windows
   (SETTINGS → ABOUT: CHECK FOR UPDATES, UPDATE TO, RESTART WITH, GO BACK
   TO). `X.Y.Z IS NOT SIGNED` there means the `.sig` file was not uploaded.
10. After the first push: upload `docs/brand/social-preview.png` in the
   repository's Settings → Social preview (again whenever it changes).
11. When the README video is new: the maintainer drags it into the README in
   GitHub's web editor, copies the link it gives and leaves without
   committing. The link goes into `README.md` under the grid picture, in a
   commit of its own; check on GitHub that the video plays. The file itself
   is not in git (1.1's is `system/mockups/readme-video-1.1.mp4` on the
   maintainer's machine, with the scripts that recorded it).

### What an update cannot change

An installed copy keeps the start scripts and `system/start.js` it was first
unpacked with, and checks the next release with the code it has. So, in
every later version:

- the names and codes listed in
  [architecture.md](architecture.md#which-version-starts), the package's
  name and folder and the form of its signature stay as they are;
- a higher Node.js requirement is checked at the start of `server.js`, with
  a clear message and an exit before it listens: the copy then goes back to
  the version before by itself.

## What belongs where

### The repository

Tracked: the application (`system/`), start scripts, `tools/`, `tests/`
with its fixtures, `docs/`, the demo pack (`system/demo/`: the pool, the
media and the placeholder), README, the user guide (`guide/`, with its
screenshots), `CHANGELOG.md`, `LICENSE`, the README
files of `settings/`, `saves/` and `runtime/`, `games/bios/readme.txt` and
`games/roms/readme.txt`. `games/roms/` holds nothing else in git: an
installed demo lives in `runtime/demo/` (Phase 7.4b), so a tracked demo
gamelist can no longer hide a user's own games.

`.gitignore` keeps out:

- personal library content (`games/roms/**`, `games/bios/*`), so a copied
  ROM or BIOS is not added by accident;
- everything Lobby240p writes to `settings/`, `saves/` and `runtime/`
  (settings, library state, saves, installed runtimes and an installed
  demo);
- OS and editor debris.

Tests and fixtures stay in the repository: they document the security and
lifecycle contracts. The fixtures are dummy text, never real games.

### A user package

`Lobby240p-X.Y.Z.zip`, the file users download, is made from the tag with
one command (no build step; `git archive` takes only tracked files, so
nothing personal can slip in):

```sh
git archive --format=zip --prefix=Lobby240p-X.Y.Z/ -o ../Lobby240p-X.Y.Z.zip vX.Y.Z README.md CHANGELOG.md LICENSE start.command start.sh start.bat system guide docs/legal games settings saves runtime
```

It holds the start scripts, `system/` (the demo pack included), `games/`
(only its readme files), `settings/`, `saves/` and `runtime/` (each with only
its README), the README, the user guide, the changelog, the license and
`docs/legal/`. `tests/`, `tools/` and the technical docs are left out, so the
pages in the package link to those on GitHub
(`tests/docs-links.test.js` checks it); GitHub's own source archives include
them, which is expected.

Never in any package: personal ROM, BIOS, media or save files, anything
Lobby240p wrote to the data areas (downloaded runtimes included), local
development artifacts.

An offline EmulatorJS is not part of any package: users download it from
SETTINGS. Bundling a runtime would need a versioned inventory and
EmulatorJS's and each core's license and source obligations.

## Legal upkeep

When a third-party asset is added or changed, update
[legal/third-party-notices.md](legal/third-party-notices.md) (source,
license, files), and for theme data or demo media the provenance documents
beside it. Lobby240p's own code is MIT; third-party material keeps its own
terms.
