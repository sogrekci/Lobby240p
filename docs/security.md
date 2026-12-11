# Security model

**Covers:** `system/server.js`, `system/pathSafety.js`, `system/dataStore.js`,
the offline Content-Security-Policy, downloads.
**Related:** [server-and-api.md](server-and-api.md).

## Threat model

Lobby240p is a single-user application on the user's own computer. What it
protects against:

- **Other machines:** the server binds to `127.0.0.1` only; nothing on the
  network can reach it.
- **Other web sites in the same browser:** a page elsewhere must not change
  or read anything through the server (see below).
- **Reading outside the allowed folders:** a crafted URL or API path must
  never read project files, `.git`, the user's home folder or the data areas.
- **Writing outside the data areas:** only `settings/`, `saves/` and
  `runtime/` are written, and never `games/`.
- **Symlink tricks:** a link inside `games/` or a data area must not lead
  elsewhere.
- **Tampered downloads:** EmulatorJS runtimes are accepted only when they
  match pinned SHA-256 checksums.
- **Crashes from bad input:** malformed URLs, `%` in file names, huge bodies.

Out of scope: other programs running as the same user (they can read the
files directly), and the content of ROMs and EmulatorJS cores (they run in
the browser's WebAssembly sandbox).

## Other sites: Host and origin checks

Since the code review of 2026-12-11 (before that, a known gap: a web page
could send simple requests, e.g. a `text/plain` POST that reset settings or
rotated save states away):

- **Host:** every request must name `127.0.0.1` or `localhost` (any port);
  anything else answers 421. A page whose own domain is made to resolve to
  127.0.0.1 (DNS rebinding) therefore cannot reach the server.
- **Origin:** every `/api/` request, and every request that is not GET or
  HEAD, is refused (403) when the browser marks it as coming from another
  site: `Sec-Fetch-Site` other than `same-origin` or `none`, or an `Origin`
  that is not this server's own (another port of localhost is another
  origin; `null` is refused too). Programs other than browsers send
  neither header and pass, as do Lobby240p's own pages.
- **Library documents:** files served from `games/` (and the demo) carry
  `Content-Security-Policy: sandbox` and `nosniff`. An HTML or SVG file in a
  game pack opened in the browser runs without this origin, so its script
  cannot call `/api/`. Pictures and videos the launcher shows are not
  affected.

The opt-in LAN work in [roadmap.md](roadmap.md) still needs real
authentication: these checks only tell this browser's pages from others.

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
- **Symlinks:** every existing component is checked with `lstat` from the
  archive root, so a served or scanned root that is itself a link
  (`games/`, `games/roms/`, `games/bios/`, `runtime/`) counts too; any
  symbolic link or junction rejects the path (static serving,
  `/api/exists`, `/api/systems`, the fallback scan, playlists read by the
  scan, BIOS checks, save files). The fallback scan also ignores symlinked
  entries.
- **Not covered:** another program running as the same user that swaps a
  file for a link between the check and the read (it could read the files
  itself), and case-sensitive folders on Windows (the check and the read
  use the same path string).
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

Downloads start only on the user's request, go to a temporary folder or
temporary files, and are moved into place only after verification. A
download is read as it streams and stopped as soon as it passes the
expected size; one that does not finish in 2 minutes is tried again. The
GitHub release check reads at most 8 MB. In AUTO, the player falls back to
the installed files only when they are complete and verified for the
game's core. See
[emulatorjs.md](emulatorjs.md).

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
- BIOS ZIPs: a central directory over 1 MB is not read, a record that runs
  past it is damaged, a deflated member is never inflated beyond its
  stated size, and every member's CRC is checked on every Node version
  (Lobby240p's own CRC32). Files read into a BIOS pack are limited to
  64 MB each, the packs kept in memory to 256 MB in all.
- Settings and library state are validated and normalized before being
  written; invalid lines in a hand-edited settings file are kept, ignored
  and reported in Library Health.
