# Security model

**Covers:** `system/server.js`, `system/pathSafety.js`, `system/dataStore.js`,
the offline Content-Security-Policy, downloads.
**Related:** [server-and-api.md](server-and-api.md).

## Threat model

Lobby240p is a single-user application on the user's own computer. What it
protects against:

- **Other machines:** the server binds to `127.0.0.1` only, and nothing on the
  network can reach it. With LAN access switched on (1.3), nobody on the home
  network gets further than the pairing page without a code from the owner's
  screen, and a paired device never does what only the owner may
  ([below](#who-may-ask-for-what)).
- **Other web sites in the same browser:** a page elsewhere must not change
  or read anything through the server (see below).
- **Reading outside the allowed folders:** a crafted URL or API path must
  never read project files, `.git`, the user's home folder or the data areas.
- **Writing outside the data areas:** only `settings/`, `saves/` and
  `runtime/` are written, and never `games/`.
- **Symlink tricks:** a link inside `games/` or a data area must not lead
  elsewhere.
- **Tampered downloads:** EmulatorJS runtimes are accepted only when they
  match pinned SHA-256 checksums; a new version of Lobby240p only when it is
  signed with the maintainer's key ([below](#signed-releases)).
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
- **Origin:** every `/api/` request, every request served by `player.html`
  (judged by the file on disk, however the URL spells it: a link on
  another site may not open the player with parameters of its choosing),
  and every request that is not GET or HEAD, is refused (403) when the browser marks it as coming from another
  site: `Sec-Fetch-Site` other than `same-origin` or `none`, or an `Origin`
  that is not this server's own (another port of localhost is another
  origin; `null` is refused too). Programs other than browsers send
  neither header and pass, as do Lobby240p's own pages.
- **Library documents:** files served from `games/` (and the demo) carry
  `Content-Security-Policy: sandbox`, `nosniff` and
  `Cross-Origin-Resource-Policy: same-origin`. An HTML or SVG file in a
  game pack opened in the browser runs without this origin, so its script
  cannot call `/api/`; another site cannot load a library picture (to learn
  from its loading or failing which games are here). Pictures and videos
  the launcher shows are not affected.
- **Frames:** `index.html` may not be framed at all (`frame-ancestors
  'none'`, `X-Frame-Options: DENY`), `player.html` only by this origin
  (`'self'`, `SAMEORIGIN`), so another site cannot show the launcher in a
  frame and make the user click in it unknowingly.

These checks only tell this browser's pages from others. Requests from the
home network are authenticated as well ([pairing](#pairing)).

## Who may ask for what

(1.3, `system/accessPolicy.js`. Without LAN access every request is the
owner's.)

- **The owner** is the browser on the server's own computer: everything, as
  before. **A device** is a paired one on the home network. Everyone else is a
  **visitor**, who gets the page that pairs a device (`pair.html`, at the
  launcher's addresses, with the few files it needs: `VISITOR_FILES`) and may
  send a code; 401 with `code` `not-paired` for the rest. `handleRequest` in `server.js`
  is told the role by the listener a request came to; a request from the
  network is never the owner's (`networkRole`). One in **plain HTTP**, from a
  paired device too, gets only the page that explains the browser's warning
  (`warning.html`, `PLAIN_FILES`): no code, token or game goes over it.
- **A list of what is allowed, not of what is forbidden:** a device gets the
  API routes and methods in `DEVICE_API`, else 403 with `code` `owner-only`. A
  new route is closed to devices, and a test fails until it is decided.
- **A device may** browse the library, load its files (games and BIOS
  included: they run in its browser), see a game's cheats, make save states
  and saves, go back to an older in-game save, record plays and change
  Favorites.
- **Only the owner** changes settings and collections, deletes save states,
  installs and updates, uses the folder browser, GAMES NOT FOUND and the demo,
  imports, and sees the reports of LIBRARY HEALTH.
- **Nothing tells a device where things are on the computer:** the settings that
  hold a folder, ignored lines of the settings file, the path of a folder that
  may not be read and the names of folders without games are left out.
- **Saves of a device** push out older states only as `saves.keepStates` says; the
  number in its request is not used. A request to remove a game's history, and
  the device's last selection, are left out of its library state changes.
- **A device writes only for games it can have from here:** one that is in the
  library under its own system, or one that is known already (in the library
  state, or with saves: its drive may be out). Other games in its library state
  changes are left out, its saves for them answer 404
  (`createDeviceGameCheck`). It cannot grow the library state beyond 3 MB of
  the 4 MB the file may have, so the owner can always add to it.
- **Known limits:** a paired device is trusted not to be hostile. It can load
  any file in a game or BIOS folder whose name it knows, games or not (nothing
  lists the others), and take much disk space with saves of games that exist.
- **The launcher leaves out** what a device is refused
  ([launcher.md](launcher.md#the-launcher-on-a-device)); that is for the eye, the
  server's list is what protects.

### Pairing

(1.3, `system/pairing.js`.)

- **The code** has six digits and is made when the owner asks for it, to be
  shown on the server's own screen. It works for one device, for 5 minutes and
  until the fifth wrong try, from all devices together; a new one ends the one
  before. So a guess has a chance of 5 in 1,000,000 per code. Without a code
  asked for there is nothing to guess. Somebody on the network can use up the
  tries: then the owner asks for another code.
- **The token** is 32 random bytes, told once, in a cookie that scripts cannot
  read, that goes over HTTPS only and that no other site's request carries
  (`HttpOnly`, `Secure`, `SameSite=Strict`, 400 days). A browser takes the
  `http://` page for another site, so a paired device that comes from there
  gets the pairing page first; that page asks for itself and opens the launcher. `settings/devices.json` holds only its SHA-256.
- **The QR code** holds the address with the code in its fragment, which a
  browser does not send to a server; the page takes it out of the address and
  sends it as if it had been typed. It is drawn in the launcher
  (`qrCode.js`), by no service.
- **Removing a device** counts from its next request. A `devices.json` that
  cannot be read lets no device in and is not overwritten. At most 20 devices.
- **Known limits:** whoever can put themselves between the device and the
  computer can show a certificate of their own when the warning is passed for
  the first time, and read the code and the token
  ([below](#https-with-a-certificate-of-our-own)). A cookie belongs
  to an address, not to a port: another web server on the same computer that
  the device opens gets it too.

### HTTPS with a certificate of our own

(1.3, `system/certificate.js`.)

- **Why HTTPS:** from iOS 27 Safari runs pages in plain HTTP without its JIT
  compiler, which makes games unplayable; threads and, in Safari, gamepads also
  need a secure page (measured: [roadmap.md](roadmap.md), 1.3a).
- **Why our own:** no authority vouches for an address in a home network. Every
  browser therefore warns once per address. The `http://` address, which the QR
  code holds, shows a page with the browser's own words for going on.
- **The certificate** is for one IPv4 address, signed by its own key (ECDSA,
  P-256), for a web server only, and may not sign others. It is good for 800
  days (Apple takes at most 825) and replaced when fewer than 30 are left. Node
  has no function for it, so `certificate.js` writes the DER itself.
- **Kept** in `settings/certificates.json` with its private key, readable only
  by the user who runs the server (on Windows the folder's rights decide). One
  for each of the last 10 addresses, so a laptop that comes home causes no new
  warning. A file that cannot be read is replaced: nothing in it is the user's.
- **No `Strict-Transport-Security`:** with it a browser would not let the
  warning pass.
- **Known limit:** a certificate passed by hand encrypts, but does not say whose
  it is. It keeps out who only listens (the code is not sent in plain HTTP), not
  who stands in between: they could also change the page that comes in plain HTTP
  and read the code there.

### The listener on the home network

(1.3, `system/lanListener.js`, `system/requestLimits.js`; the setting
`server.lan`, off by default.)

- **A second listener,** at the same port, on this computer's private IPv4
  address (192.168…, 10…, 172.16–31…) and on no other: never on `0.0.0.0`, a
  public address, or the interface of a VPN, a virtual machine or a container
  (told by its name). With several, the one the system's own route uses; that
  is looked up without sending anything.
- **One port for both protocols:** the first byte of a connection tells HTTPS
  from plain HTTP. One that sends nothing is closed after 10 seconds; an answer
  in plain HTTP ends its connection.
- **It follows the setting** at once: switched off, its connections are cut. A
  settings file that cannot be read means off. It looks every 10 seconds whether the
  address changed or the port became free. It is on again after a restart.
- **Host:** a request must name exactly that address and port, else 421
  (so no DNS rebinding, and no way to pass for `localhost`). Origin as above.
- **Limits,** so that one device cannot hold up the others: 3000 requests at
  once and 300 a second for a device, 60 and 5 for a visitor (counted by
  address), 3 bodies over 1 MB under way for a device and 6 in all; beyond that
  429 with `code` `too-many`. At most 256 connections, 48
  from one address. The owner has no limits.
- **Known limits:** nothing tells a home network from a café's: whoever takes
  the computer there with LAN access on is reachable there too (a visitor can
  still only try a code). Only one network at a time, and no IPv6.

### Phones as controllers

(1.3b, `system/controllerSession.js`, `system/webSocket.js`.)

A phone that is only a controller is not paired. It reaches one WebSocket,
`/pad/socket`, in **plain HTTP**, so that a guest gets no browser's warning; the
page that runs the game has its own, `/api/controllers`, on `127.0.0.1` only.
Both check the Host and demand the Origin of their own address; every other
address answers 404 to an upgrade (`mayConnect` in `accessPolicy.js`). The page
is `/pad`, with only the files it needs (`PLAIN_FILES`); asked for over
https:// it leads to http://.

- **What a phone can do:** press the buttons of one player, choose a free player,
  pause and go on (not while it waits for a free player). It learns which system's buttons to show and which players
  are taken, not the game's name; nothing is read or written for it.
- **The session** is opened on the computer and only with LAN access on. Its
  code has six digits and holds until it is closed there, LAN access is switched
  off, or no page of the computer is connected for 10 minutes. Five wrong codes
  a minute from one address; after 50 in all there is a new code, and those who
  play go on. A phone that joined has a random key of its own, which brings it
  back to its place for a minute after it dropped.
- **Limits:** 8 phones, 24 connections (4 from one address), messages of 1 KB,
  400 a second. What is no message of ours ends the connection. One that says
  nothing for 4 seconds, or does not join within 10, is cut off.
- **Known limit:** who listens on the home network can read the code and the
  buttons, join, and press buttons. That disturbs a game; it opens nothing else.
  Someone in the network can also take up the connections or use up codes, so that
  nobody new gets in until they stop; those who play go on.
- **Reviewed 2027-01-02** against a trial server: foreign, missing and https
  Origins, foreign Hosts, each socket at the other's door, broken, unmasked and
  oversized messages, wrong types, guessing, and idle and many connections were
  all refused. Found and fixed: a phone that waited for a place could pause.

## Reading: containment and the no-symlink rule

- **Static roots:** only `/system/`, `/games/` and `/runtime/emulatorjs/`
  are served (and the demo, under `/games/demo/`).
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
  (`games/`, `games/roms/`, `games/bios/`, `runtime/`,
  `runtime/emulatorjs/`) counts too; any symbolic link or junction rejects
  the path (static serving, `/api/exists`, `/api/systems` and its
  gamelist check, the fallback scan, playlists read by the scan, BIOS
  checks, the EmulatorJS inventory, save files). The fallback scan also
  ignores symlinked entries.
- **Case:** a joined path must also start with its root exactly as
  written (`keepsRootSpelling`). Windows compares paths without case, but a
  folder there can be made case-sensitive, and then `games` and `GAMES`
  are two folders.
- **`/api/recognize`** opens files to read their CRC, only regular files under
  `/games/roms/` found with the check of `/api/exists`; what it gives out is
  Lobby240p's own game data, never a file's content. A zip's member is
  unpacked up to its stated size, at most 64 MB.
- **`/api/lost-games`** reads library files only to compare their fingerprints,
  found with the check of `/api/exists`; it gives out their paths, not content.
  `/api/lost-games/join` writes only in `settings/` and `saves/`, and only for a
  match that the server finds itself.
- **The CHEATS FOLDER (1.2,** `cheats.folder`**):** only regular `.cht` and
  `.ini` files of at most 8 MB are read from it, no link below it is followed,
  and a folder in Lobby240p's own data is refused (`games/` is fine). Below the
  chosen folder only folders with libretro's names, or whose name speaks of
  cheats, are entered. A game's file is found in the list of names: nothing
  from a request or from an `.ini`'s `include` becomes a path. The files are
  text that is parsed, never run. The same holds for the installed cheats: they
  stay in their ZIPs, nothing is unpacked, and only members with a known folder
  and name are read.
- **`/api/exists`** answers true only for regular files under `/games/`.
- **Library folders (1.1):** the folders the user names with
  `library.folder` are read too, under `/games/roms/<system>/` only, with the
  same rules: no hidden segments, no link below the chosen folder (a link on
  the way to it is resolved once); a library folder's `bios/` likewise under
  `/games/bios/`. A folder inside Lobby240p's own data is
  refused, and Lobby240p's folder is never a system, a library's `roms/` or
  its `bios/`
  ([library.md](library.md#library-folders)). A library folder without
  `roms/` gives only its folders named after a system Lobby240p knows: the
  home folder chosen by mistake does not serve `Documents/`. Reviewed as a
  whole on 2026-12-18. Known limits: a hidden folder
  written into the settings file by hand is used (the folder browser never
  offers one); a library on a drive whose letter changes on Windows is NOT
  CONNECTED until it is chosen again.
- **The folder browser (1.1):** `GET /api/folders` lists the folders
  inside any folder the user's account may read, by name only (no files,
  no hidden folders, no contents), for SETTINGS → LIBRARY FOLDERS. It reads
  nothing else and writes nothing; like every `/api/` route it answers only
  to requests for 127.0.0.1 or localhost that the browser does not mark as
  coming from another site (Host and Origin above), and another site cannot
  read an answer anyway. A program on the same computer can ask it, as it
  could list the folders itself. Folder names can be private (a project's,
  a person's), so the list is made only when that section is open
  ([library.md](library.md#choosing-a-folder-in-settings)).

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
their raw path; a save state or exported save file is accepted only for a
game that exists in the library. The copy of a game's own save is taken for
any path of a system's folder (`/games/roms/<system>/…`, read as the file
check reads it: never outside `games/`, no hidden segments), there or not: its drive may be out while the browser holds its only copy. It
goes to `saves/` under a name made from the path, five copies at most.

## Downloads

| What | From | Verified by |
|---|---|---|
| EmulatorJS runtime files | `https://cdn.emulatorjs.org/<version>/data/…` (versioned path, never `stable`) | size + SHA-256 from `system/data/emulatorjs/<version>.json`; installed files are re-verified and remembered |
| A new version of Lobby240p | `https://github.com/sogrekci/Lobby240p/releases/download/vX.Y.Z/…`, an address made in the code | the maintainer's signature ([below](#signed-releases)) |
| Console cheats (1.2) | `https://buildbot.libretro.com/assets/frontend/cheats.zip` | nothing fixed (rebuilt every day): HTTPS, at most 120 MB, a whole ZIP with folders Lobby240p knows; each file's CRC when it is read |
| Arcade cheats (1.2) | `https://github.com/finalburnneo/FBNeo-cheats/archive/c72c882746580b38d8e93da27bbc41999024c08f.zip`, a fixed commit | SHA-256 over the `.ini` files' names and contents (GitHub may pack them differently) |

Downloads start only on the user's request, go to a temporary folder or
temporary files, and are moved into place only after verification. A
download is read as it streams and stopped as soon as it passes the
expected size; one that does not finish in 2 minutes is tried again. The
GitHub release check reads at most 8 MB. Size limits count the decoded
bytes (a gzip answer's `Content-Length` counts the compressed ones). A
redirect is followed only within the same HTTPS origin (at most 3), never
to another address; only a release of Lobby240p may also come from
`https://*.githubusercontent.com`, where GitHub keeps release files, and the
arcade cheats from `https://codeload.github.com`, where it packs a commit. A release
package is at most 128 MB, and no larger than GitHub's answer said. An answer refused for its size or status is closed
before the next attempt. In AUTO, the player falls back to
the installed files only when the launcher knows them to be complete and
verified for the game's core; a failed refresh of `/api/runtime` forgets
the earlier answer (AUTO uses the CDN alone, OFFLINE blocks PLAY). See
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

## Signed releases

(1.1, `system/releaseSignature.js`.) A one-click update runs downloaded code,
so it is accepted only with a valid Ed25519 signature by a key in
`PUBLIC_KEYS`. The private key is on the maintainer's computer and in no
repository or service, so access to the GitHub account alone is not enough
to make an update. The signature is over the version and the ZIP's SHA-256:
an older signed package cannot be offered as a newer one. It is checked
before anything in the ZIP is read; after it, each file's path goes through
`dataStore.js`, so nothing is written outside `runtime/`. Of GitHub's
answer only the version, date and sizes are used, never its text or links.
The signature does not
protect a first download, or an update made by hand from a ZIP: those rest
on GitHub and HTTPS. ABOUT therefore never sends the user to download a
release by hand when its signature is missing or wrong.

Reviewed 2026-12-18, the whole update path (check, download, signature,
unpacking, restart, what a page may ask for). Two changes came of it: the
point above (a release without a signature had been offered for installing by
hand), and a version that does not start now gives way to the one before it.
The independent review of the same day ([code-review.md](code-review.md),
part 5, three rounds) found no way past the signature; from it, a version that hangs
gives way too, and the `.sig` file may hold a signature by each of several
keys ([maintenance.md](maintenance.md), `tools/sign-release.js`). Left as
they are:

- **An account thief can hold updates back,** or offer genuine older
  releases that are still newer than the installed one; neither runs code
  the maintainer did not sign.
- **Installed versions are not checked again** when they start: who can
  change `runtime/lobby240p/` can change `system/` too.
- **Code in the player page** (EmulatorJS, same origin) could ask for a
  check, an update or a restart. It gets only signed versions, and no API
  writes into `runtime/lobby240p/`.
- **A popup game opened from another tab** does not hold back a restart.
  The server is away for about a second: a save that meets it says SAVE
  FAILED and can be repeated, and the game's own save is also in the
  browser, from where the next start copies it to disk.
- **Two versions in a row that hang:** each gets its minute, the page stops
  waiting after 75 seconds and says so; reloading it is enough.
- **The computer stops between choosing a new version and removing one
  that was never started** (milliseconds): that one, not the version that
  ran before, may then be the one GO BACK TO names.
- **Two servers on one folder** (two ports): one may remove a version or a
  download the other uses. Not a supported use.

## Known limits

Checked and left as they are (code review, 2026-12-11), because each needs
something the threat model trusts or a library built to misbehave:

- **Races with another program:** a program running as the same user that
  swaps a file for a link between Lobby240p's check and its read. It
  could read the files itself.
- **A player address typed by hand:** the launcher decides whether the
  player may use the local EmulatorJS files (`runtime=local`,
  `fallback=1`; OFFLINE is blocked while the inventory could not be read).
  `player.html` typed or bookmarked with those parameters loads whatever
  is in `runtime/emulatorjs/<version>/`, verified or not; a link from
  another site is refused. The files there are ones Lobby240p verified
  when it installed them, or ones the user put there.
- **Browsers without Fetch Metadata** (Safari before 16.4, March 2023): a
  link from another site that opens `player.html`, or an API address
  opened as a page (a GET such as `/api/runtime`, which only reads and
  checks), carries neither `Sec-Fetch-Site` nor `Origin`, so it cannot be
  told from a bookmark. Writes are still refused (they carry `Origin`).
- **Windows short names (8.3):** on a volume that keeps them, a file in
  `games/` whose name starts with a dot may be served under its short name
  (`SECRET~1`), which has none. Nothing outside `games/` is reachable this
  way.
- **A BIOS ZIP built to be slow:** member sizes and the central directory
  are limited, but a ZIP with hundreds of large members that are not the
  expected BIOS makes the BIOS check hash them all (seconds to minutes,
  once per change of the file). Nothing is written and nothing leaves the
  machine.
- **A game file whose name holds `\` (Linux, macOS):** the scan reads it as
  a folder path; such a game may not be listed or may not start.
- **The memory of several large save uploads at once** is not bounded in
  total; only Lobby240p's own pages can send them.

## Robustness

- Request handlers run inside `try/catch`; an error answers 500 and the
  server keeps running.
- Request bodies are limited before they are parsed (see the limits in
  [server-and-api.md](server-and-api.md)).
- BIOS ZIPs: a central directory over 1 MB is not read, a record that runs
  past it is damaged, a local header must agree with its central record
  (name, method, encryption, the data-descriptor flag, and CRC and sizes;
  ZIP64 sizes in the local header, as Info-ZIP writes from a pipe, are
  read), a data descriptor (signed or not, as macOS's Compress writes it)
  must repeat the central CRC and sizes, a deflated member is never inflated beyond its
  stated size, and every member's CRC is checked on every Node version
  (Lobby240p's own CRC32). Files read into a BIOS pack are limited to
  64 MB each, the packs kept in memory to 256 MB in all.
- Settings and library state are validated and normalized before being
  written; invalid lines in a hand-edited settings file are kept, ignored
  and reported in Library Health.
