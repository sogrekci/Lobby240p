# Security model

**Covers:** `system/server.js`, `system/pathSafety.js`, `system/dataStore.js`,
the offline Content-Security-Policy, downloads.
**Related:** [server-and-api.md](server-and-api.md).

## Threat model

Lobby240p is a single-user application on the user's own computer. What it
protects against:

- **Other machines:** the server binds to `127.0.0.1` only; nothing on the
  network can reach it.
- **Reading outside the allowed folders:** a crafted URL or API path must
  never read project files, `.git`, the user's home folder or the data areas.
- **Writing outside the data areas:** only `settings/`, `saves/` and
  `runtime/` are written, and never `games/`.
- **Symlink tricks:** a link inside `games/` or a data area must not lead
  elsewhere.
- **Tampered downloads:** EmulatorJS runtimes and frame pictures are
  accepted only when they match pinned SHA-256 checksums.
- **Crashes from bad input:** malformed URLs, `%` in file names, huge bodies.

Out of scope: other programs running as the same user (they can read the
files directly), and the content of ROMs and EmulatorJS cores (they run in
the browser's WebAssembly sandbox).

A known gap: there is no CSRF protection. A web page open in the same
browser could send requests to `127.0.0.1:8080` (for example start a
runtime or frame download, or change a setting). The impact is limited
(downloads come only from the pinned sources and are verified; nothing
leaves the machine), and it is recorded for the opt-in LAN work in
[roadmap.md](roadmap.md), which must add authentication anyway.

## Reading: containment and the no-symlink rule

- **Static roots:** only `/system/`, `/games/` and `/runtime/` are served.
  `settings/` and `saves/` are never static.
- **Two join helpers** in `pathSafety.js`:
  - `safeJoin(root, urlPath)` decodes a percent-encoded HTTP path (inside
    `try/catch`: a malformed escape is a 404, not a crash) and keeps the
    result inside `root`.
  - `safeJoinRaw(root, rawPath)` does the same for raw paths from JSON
    bodies and query strings, **without decoding** them. Decoding a raw path
    such as `Game 100%.zip` would throw or change it.
- **Hidden segments** (starting with `.`) are rejected everywhere.
- **Symlinks:** every existing component below the root is checked with
  `lstat`; any symbolic link rejects the path (static serving,
  `/api/exists`, the fallback scan, BIOS checks, save files). The fallback
  scan also ignores symlinked entries.
- **`/api/exists`** answers true only for regular files under `/games/`.

## Writing: the data areas

All writes go through `system/dataStore.js`:

- An area is `settings`, `saves` or `runtime`, beside `games/` under the
  data archive root.
- The relative path may not be empty, absolute, contain `..`, empty or
  hidden segments; every existing component must be a real directory (or
  the target a real file): symlinks anywhere are rejected with
  `unsafe-path`.
- Missing directories are created one level at a time, each checked again.
- A write goes to a hidden temporary file in the same directory, is
  fsynced and then renamed over the target; on failure the temporary file
  is removed and the old file stays intact.
- Per-file size limits: `settings` 4 MB, `saves` 64 MB, `runtime` 128 MB.
- A file that exists but is unsafe or unreadable (settings, library state,
  a damaged save index) is reported and **never overwritten**.

## Library content is read-only

Nothing writes to `games/`. Save states and settings refer to games by
their raw path; a save state or save file is accepted only for a game that
exists in the library.

## Downloads

| What | From | Verified by |
|---|---|---|
| EmulatorJS runtime files | `https://cdn.emulatorjs.org/<version>/data/…` (versioned path, never `stable`) | size + SHA-256 from `system/data/emulatorjs/<version>.json`; installed files are re-verified and remembered |
| Console frame pictures | `raw.githubusercontent.com/…/<pinned commit>/…` | size + SHA-256 from `system/data/frames.json`; `GET /api/frames/verify` re-checks |

Downloads start only on the user's request, go to a temporary folder or
temporary files, and are moved into place only after verification. See
[emulatorjs.md](emulatorjs.md) and [player-and-frames.md](player-and-frames.md).

## The player page

- `index.html` and `player.html` are served with COOP `same-origin` and
  COEP `require-corp`. This isolates the pages and enables
  `SharedArrayBuffer` for threaded cores. The EmulatorJS CDN sends
  `Cross-Origin-Resource-Policy: cross-origin`, so it loads under COEP.
- **Offline mode** (`runtime=local` without `fallback`) adds a CSP that
  allows only this origin plus `blob:` and `data:`: the browser blocks every
  request leaving the machine, including anything EmulatorJS might try.
- EmulatorJS's own update check (a request to the CDN's `stable` path) is
  answered locally by `player.js` and never reaches the network.
- The in-page player is a same-origin iframe; the launcher reads its keys
  (to exit and pause) but the game receives every other key.

## Robustness

- Request handlers run inside `try/catch`; an error answers 500 and the
  server keeps running.
- Request bodies are limited before they are parsed (see the limits in
  [server-and-api.md](server-and-api.md)).
- Settings and library state are validated and normalized before being
  written; invalid lines in a hand-edited settings file are kept, ignored
  and reported in Library Health.
