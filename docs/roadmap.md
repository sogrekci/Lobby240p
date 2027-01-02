# Roadmap

**Covers:** what comes next: how releases are numbered, the plan for 1.1.x
and for 1.2 to 1.4, unscheduled ideas and what is out of scope.
**Related:** [decisions.md](decisions.md) (what was decided and done
before), [maintenance.md](maintenance.md) (way of working, releases).

This is the working plan, written after the release of v1.0.0 (2026-12-12);
1.2.0 was released on 2027-01-01; 1.3 is next.
Finished work moves to [decisions.md](decisions.md); its behaviour is
documented in the subsystem documents.

## Working agreement

- Releases are built in order, and the topics of a release one at a time.
- Every topic begins with a design discussion: *what* we build, *how* and
  *why*. Open questions are answered before implementation starts, and the
  answers are recorded here. What is written below is the starting point of
  that discussion, not its result.
- **Anything that changes the look is shown as a mockup first** and may be
  dropped after it (maintainer, 2026-12-13). Those items are marked
  **(mockup)**.
- Items marked **(verify)** depend on third-party behaviour (mostly
  EmulatorJS, browsers and operating systems) that must be confirmed
  before code relies on it.
- When a topic is complete: its boxes are ticked, its decisions move to
  [decisions.md](decisions.md), its behaviour is documented in `docs/`,
  user-facing changes go to the guide, the README and `CHANGELOG.md`.
- Testing: a smoke test in the in-app browser at the end of every topic; a
  small probe page in 2–3 browsers *before* a topic whose design depends
  on browser behaviour; [testing.md](testing.md)'s checks for what changed
  before a release.

**Legend:** `[ ]` not started · `[~]` in progress · `[x]` done

## Release plan

| Version | What it means | Contents |
|---|---|---|
| **1.1.x** | Fixes only | Bugs users report |
| **1.2** | New features; existing settings and saves keep working | Genres, game recognition and cheats |
| **1.3** | the same | Playing together in the home network |
| **1.4** | the same | Local scraping and gamelist editing |
| **2.0.0** | A change that breaks existing settings, saves or folders | None planned |

Why multiplayer is no longer 2.0.0, and why each big piece is a release of
its own: [decisions.md](decisions.md#the-roadmap-after-v100-2026-12-13).

Branches are named after the release and the topic (`1.2-genres`).
How a 1.1.x fix is released while 1.2 is being built is in
[maintenance.md](maintenance.md#releases).

---

## 1.1.x — Fixes

Bugs, as they are found. **1.1.0** was released on 2026-12-20; its plan, and
1.0.1's, are in
[decisions.md](decisions.md#101-and-11-the-plans-as-they-were-written-2026-12-13--2026-12-20).

Not tried yet:

- [ ] **(verify)** The first start on Windows 11, also where Smart App Control
  is on (that Unblock is enough).
- [ ] **(verify)** The one-click update on Windows, from 1.1.0 to 1.2.0 ([testing.md](testing.md#one-click-update)).
- [ ] **(verify)** A OneDrive file that is not downloaded stays so on Windows
  while games are recognised (1.2). The maintainer has no OneDrive: a user's
  report would tell.

## 1.2 — Genres, game recognition and cheats

Its parts rest on knowing which game a file is.

The code of all its topics is in `main` (2027-01-01). The plan, with what was
decided and measured on the way, is in
[decisions.md](decisions.md#12-the-plan-as-it-was-written-2027-01-01).

**Released as 1.2.0 on 2027-01-01.** What was left before it ([maintenance.md](maintenance.md#releases)):

- [x] Safari and a gamepad (maintainer, 2027-01-01), the code review and its
  fixes, the test suite on macOS, Windows and Linux.
- [x] The README and the guide.
- [x] Windows, by hand: [not waited for](testing.md#c-windows) (maintainer,
  2027-01-01).
- [x] A short try of the review's four fixes in the browser (maintainer, 2027-01-01).
- [x] New screenshots of the screens that changed, and the changelog.
- [x] The package, its signature and the release; the update from 1.1.0 on macOS.

## 1.3 — Playing together

Planned with the maintainer on 2026-12-05 as Phase 8 (its 8.1–8.4 are
1.3a–1.3d here); the why is in
[decisions.md](decisions.md#phase-8-plan--multiplayer-2026-12-05).

**The goal:** family members play **the same game together**, co-op or
versus, each with their own controller and, where they want, **on their own
screen**, inside the home network. One computer runs the Lobby240p server
(the library, the saves); the games run in browsers, as today.

**The shape:** a game runs in **one** browser (the host) and the others
join it: first as controllers (1.3b), then as screens that show the host's
picture and sound (1.3c). One game means nothing can drift apart. The other
model, every player running their own copy of the game with the inputs
kept in step (EmulatorJS's own netplay), is an experiment beside it (1.3d).

**Not part of it:** players on the same computer with one pad each (works
since 1.0); an old phone as the server (Android only, through Termux, kept
on a charger; a documentation note at most); play over the internet (only
if it can be made safe, an open question).

Order: 1.3a → 1.3b → 1.3c; 1.3d after 1.3b, when the relay exists.

### 1.3a LAN access (opt-in)

Other devices on the home network (a laptop, an iPad) open the Lobby240p on
the server computer and play there, the game running on that device; the
saves land in the server's `saves/`, so a game started on the iPad
CONTINUEs on the computer. The base for 1.3b–1.3d.

The plan was approved by the maintainer on 2027-01-01, with the answers below.

**Tried on 2027-01-01** with a throwaway page outside the repository, on
macOS, over plain HTTP at the computer's `192.168.x.x` address:

| | Chrome 159 | Firefox 157 | Safari 27.2 |
|---|---|---|---|
| Gamepad (8BitDo Arcade Stick) | yes | yes | **no** (yes at `127.0.0.1`) |
| Sound after a click | yes | yes | yes |
| WebSocket; a WebRTC data channel within one page | yes | yes | yes |
| A `SameSite=Strict` cookie | yes | yes | yes |
| `SharedArrayBuffer`, so threaded cores (PSP) | no | no | no |
| `Sec-Fetch-Site` sent | no | no | no |

Not tried: an iPad, Edge, Windows, HTTPS in any browser.

**Decided:**

- **HTTPS alone on the home network** (maintainer, 2027-01-02; it was plain HTTP,
  provisionally, until then). Lobby240p makes its own certificate, so each
  browser warns once and the user lets it pass; nothing is installed on the
  device. The computer itself stays at `http://127.0.0.1`. The reason is
  measured below: an iPhone runs plain HTTP pages without JIT.
- **No admin role over the network in 1.3a:** only the server's own browser
  (a loopback connection *and* a local Host) changes settings or installs.
- A paired device plays, makes saves and changes Favorites. It does not delete
  saves (a new one may still push out an old one) or change collections.
- The QR code carries the one-time pairing code; it can also be typed.
- LAN access stays on after a restart, with the indicator always shown.

**What the plan found:**

- Two launchers could not be used side by side: each saved the whole
  library state, so the older page stopped with OPEN IN ANOTHER TAB OR BROWSER
  (solved by the first step below).
- Without `Sec-Fetch-Site` the origin check does not catch a GET from another
  site: on the LAN the pairing cookie has to.
- Whoever stands between the two on the network can take a device's token: over
  HTTPS no longer by listening alone, but a certificate let pass by hand does
  not say whose it is. LAN access is for a home network the user trusts.
- **Plain HTTP is too slow on an iPhone.** From iOS 27 Safari runs such pages
  without its JIT compiler, on purpose
  ([WebKit 324968](https://bugs.webkit.org/show_bug.cgi?id=324968)); a private
  address is no exception. Measured on 2027-01-02, an iPhone with iOS 27 (Safari), the
  same page and a certificate of our own let pass by hand:

  | | HTTP | HTTPS |
  |---|---|---|
  | A JavaScript loop | 1012 ms | 32 ms |
  | A WebAssembly loop | 730 ms | 139 ms |
  | Secure context, `SharedArrayBuffer` | no | yes |

  Over HTTP 1942 and Final Fight crawled and took over a minute to unpack
  FBNeo's core (43 MB); over HTTPS the maintainer found the games fast.

**The steps,** a commit each:

- [~] **Try the devices.** macOS is done (above). **(verify)** An iPad: the
  gamepad, sound and touch. Not waited for (maintainer, 2027-01-02).
- [x] **Library state as changes:** the launcher sends what changed (a
  Favorite, a play, play time) and the server merges it, so several launchers
  work at once.
- [x] **A table of who may use which route:** a device gets only what is
  listed, a new route is closed to it; folder paths are left out of its
  answers.
- [x] **Pairing** (the server's side; the page comes with the screens): a short-lived one-time code with few tries, shown only on
  the server's screen; a random token in an `HttpOnly`, `SameSite=Strict`
  cookie, kept as a hash in `settings/`; devices can be removed. An unpaired
  device gets only the pairing page.
- [x] **`server.lan`, off by default:** a second listener on the home
  network's address only (never every interface), with the exact Host and
  Origin checked and limits on requests and uploads per device; it follows a
  changed address and stops when switched off. Tried on macOS at the real
  address with Chromium: paired, browsed, set a Favorite.
- [x] **The screens** (mockup approved 2027-01-02): HOME NETWORK in SETTINGS
  (QR code, code, devices), the pairing page, LAN ON at the top right of every
  screen while it is on (not in the help bar, which can be switched off).
  Tried in Chromium with a stand-in for the home address. **(verify)** The QR
  code with a real phone, the pairing page with a gamepad.
- [x] **The launcher on a device** (mockup approved 2027-01-02): without what it
  may not use. A device has settings of its own, kept in its browser; the
  computer's are not touched. Each device remembers its own place in the
  library; Favorites and history are shared. PSP and DOS games say that they
  play only on the computer (both cores need threads). A removed device gets
  the pairing page at its next request, after the game it plays. Tried in
  Chromium with a stand-in for the home address, with a demo game.
- [x] **Touch** (mockup approved 2027-01-02: Lobby240p's own buttons, pause at
  the top right): EmulatorJS's on-screen gamepad with a layout of ours for
  each system, a pause button, and the picture above the buttons when the
  device is held upright. They show on touch and go at a key or a gamepad
  button ([player.md](player.md#by-touch)). Tried in Chromium's phone and
  tablet emulation with a NES, a Super Nintendo and an arcade game.
  **(verify)** with fingers on a real phone and tablet: size and reach, two
  buttons at once, Safari; the numbers of arcade buttons in a few games; the
  Virtual Boy's right D-pad. A full touch layout for the launcher is a later,
  separate item (today PLAY has to be scrolled to on a phone).
- [x] **HTTPS** (mockup approved 2027-01-02: the device explains the warning): a
  certificate made with Node alone, its key in `settings/`, one for each address
  ([security.md](security.md#https-with-a-certificate-of-our-own)). HTTPS and
  plain HTTP share the port: the QR code opens `http://`, where a page says how
  to pass this browser's warning and goes on to `https://`.
  Tried in Chromium on this computer: that page, and what comes behind the
  warning (pairing, a paired device coming back) without the certificate; the
  certificate itself with OpenSSL and Node.
  Tried by the maintainer on an iPhone with iOS 27 (Safari): pairing and the games
  work. After the warning is passed Safari may stay on it until the page is
  reloaded; the page says so
  ([lessons-and-studies.md](lessons-and-studies.md#safari-can-stay-on-the-certificate-warning)).
  **(verify)** How long Safari remembers the exception; the words in Chrome,
  Edge, Firefox and on Android; then a gamepad in Safari, PSP and DOS on a device
  (they are no longer held back there).
- [x] **A security review** (2027-01-02, of the code and with attacks on a trial
  server): a stranger got nothing but the pairing page. Fixed: one address could
  take all 256 connections and keep the devices out; a paired device could write
  saves and Favorites for games that do not exist, without end. The rest is
  written down as known limits ([security.md](security.md#who-may-ask-for-what)).
- [x] **The guide** (plan approved 2027-01-02): a page of its own,
  [Play on other devices](../guide/devices.md), and the pages that said no other
  device can reach Lobby240p. It names what has been tried (an iPhone with iOS 27)
  and what has not (iPads, Android, PSP and DOS on a device): update it after
  the tries below. `settings/` holds a private key now and is not to be given to
  others.
- [ ] **(verify)** With real devices: CONTINUE from one device to another, the
  same game open on two, a device whose clock is wrong (times decide which
  in-game save is newer), sleep and a changed address, the firewalls of
  macOS and Windows, the 7.8 measurements on an iPad.

**Moved to the end of 1.3: a marquee on a second screen** (maintainer,
2026-12-20 and 2027-01-01):

- [ ] A page for an old phone or tablet that shows the `marquee` picture of the
  game being played, and the game's name where there is none. It only looks:
  no browsing, no input. No list of moves: gamelists have none.

### 1.3b Input from the network

Phones become controllers of a game that runs on the computer: the family
plays on one screen, each with their own phone or pad. The first half of 1.3c.

The plan was approved by the maintainer on 2027-01-02, with the answers below.

**Decided:**

- **No pairing for a controller:** the session's code on the computer's screen
  is enough (QR, or typed). A guest presses buttons and nothing else: no
  library, no saves. The session lasts until it is closed on the computer; the
  next game needs no new code.
- **The controller page may come over plain HTTP,** so that a guest scans and
  plays without a browser's warning: an exception to "HTTPS alone on the home
  network" (1.3a), for this page and its input only. The price: who listens on
  the home network can read the buttons and the session's code, and press
  buttons too. Paired devices stay on HTTPS.
- **Pause:** every player may pause and go on. Saving and leaving the game stay
  on the computer.
- **Players:** a phone takes the first free player from 2 on; player 1 can be
  chosen on the phone when the computer has no pad.

**Not part of it:** the picture on the phone (1.3c); moving in the menus and
choosing games with the phone; controllers for a game that runs on another
device; the popup player.

**What the plan found:**

- EmulatorJS 4.2.3 takes the buttons and sticks of players 1 to 4 through
  `gameManager.simulateInput(player, input, value)`, which its own touch buttons
  use for player 1. Tried on 2027-01-02 with four simulated phones in headless
  Chrome: all four move the menu of a four-player Mega Drive game, and two join
  an arcade game for two.
- **Some systems hear only two players.** In a Super Nintendo game for four, the
  start button of players 3 and 4 did nothing and player 2's did: that console needs a
  multitap, which EmulatorJS gives no way to connect (the core lists no such
  option). The PlayStation, the NES and the others are not tried.
- Safari once refused a WebSocket over a certificate let pass by hand
  ([WebKit 41419](https://bugs.webkit.org/show_bug.cgi?id=41419), an old
  report); on iOS 27 it connects (below), so 1.3c can use one too.
- Safari has no `navigator.vibrate`; a browser on Android may.

**Tried on 2027-01-02** with a throwaway page, an iPhone with iOS 27 (Safari) and
the computer in the same home network. The delay is half of the way there and
back, in ms:

| | HTTP: half / 95 % / longest | HTTPS: half / 95 % / longest |
|---|---|---|
| 150 messages, 33 ms apart | 3.5 / 4 / 9.5 | 3.5 / 4.5 / 6 |
| 8 messages, a second apart | 5.5 / – / 28 | 5.5 / – / 24.5 |
| 15 taps on a button | 5 / – / 6 | 4 / – / 20.5 |

None was lost. Encryption costs nothing here. After a quiet second single messages
took over 20 ms, so the controller sends something small all the time while a
game runs. Over plain HTTP there is no Screen Wake Lock: a phone that is not
touched for a while goes dark, and the page has to come back by itself.

**The steps,** a commit each:

- [x] **A trial outside the repository,** on an iPhone: a WebSocket over plain
  HTTP and over our certificate, and the delay. The aim was mostly under 20 ms
  from the phone to the computer, seldom over 50: met, in one network.
- [x] **Mockups** (approved 2027-01-02): CONTROLLERS in the pause menu opens a
  large panel over the paused game (QR code, code, the players, each with a light
  that shows who presses); on the phone large buttons that fill the screen, L and
  R in the upper corners. Each player has one colour on both. That a phone joined
  or dropped is said in large letters at the top, green and red. With LAN access
  off, CONTROLLERS is there all the same and offers to switch it on.
- [x] **The server** ([security.md](security.md#phones-as-controllers)): a WebSocket relay with Node built-ins (the HTTP upgrade
  and RFC 6455 framing), the session with its code, and limits. It only forwards
  input.
- [x] **Players** ([player.md](player.md#phones-as-controllers)): phones and the computer's own pads take their places without
  a clash; through `emulatorAdapter.js`. A phone that drops releases every
  button it held.
- [x] **The controller page** (the running system's touch buttons, as in 1.3a)
  **and the screens on the computer** ([player.md](player.md#phones-as-controllers)).
  Tried with an emulated phone in headless Chrome, then by the maintainer with
  an iPhone with iOS 27 (Safari): it all worked. Asked for after it: BACK in
  WHICH PLAYER ARE YOU?, and a stick in place of the cross with a switch between
  the two (mockup approved 2027-01-02: the switch is on the controller, the
  stick comes first). Both are done.
- [x] **Tries with real phones, a short security review**
  ([security.md](security.md#phones-as-controllers)) **and the guide**
  ([devices.md](../guide/devices.md#phones-as-controllers)). Tried with an iPhone with
  iOS 27; Android and a gamepad together with phones are in the (verify) batch.

### 1.3c Screen streaming

Each player sees the game on their own screen. The game still runs once,
on the host; its picture and sound go to the others, their input comes
back through 1.3b.

- [ ] **Video:** the game canvas (`captureStream`) sent over WebRTC to each
  player that joined; the 1.3b relay carries the connection setup. Inside
  the LAN no outside server is needed (no STUN or TURN).
- [ ] **Sound:** EmulatorJS plays through Web Audio; the adapter routes its
  output into the stream as well.
- [ ] The host can be one player's own computer or a browser on the server
  computer that nobody looks at.
- [ ] A **watch page** for the players who join: the picture scaled to fit
  (pixel art kept sharp where the browser allows), input from the keyboard,
  a gamepad or touch buttons as in 1.3b.
- [ ] Where the shader is drawn: on the host (it travels compressed) or on
  each screen (sharper, but each screen needs WebGL) (open question). Video
  quality and bitrate as settings, if needed.
- [ ] Only the host's game saves; the players who join cannot save or load
  states.
- [ ] **Measure** the delay from a press to the picture on a joined screen
  (the target is 100 ms or less in the home network) with the systems of
  7.8, and the load on the host computer.

### 1.3d Netplay experiment (EmulatorJS's own netplay)

Every player runs their own copy of the game; only the inputs travel.
Sharper picture and little traffic, but the copies can drift apart.
**An experiment: it stays if it does better than 1.3c for some games, or it
is dropped.**

- [x] What EmulatorJS 4.2.3 does (read from its `emulator.min.js`,
  2026-12-05): a socket.io client connects to `config.netplayUrl` (by
  default `netplay.emulatorjs.org`, which Lobby240p never uses); the room
  owner keeps the game in step, sending its state when a player joins;
  another player's input is scheduled about 10 frames ahead (about
  170 ms); a player that falls behind pauses briefly. The menus for rooms
  are EmulatorJS's own.
- [ ] A **local relay** speaking the part of the socket.io protocol
  EmulatorJS uses (Engine.IO 4 / Socket.IO 5, with Node built-ins, on the
  1.3b WebSocket), tried first as a prototype outside the repository.
- [ ] Every player needs the same ROM (a hash check, as in Phase 6) and the
  same EmulatorJS version and core (Phase 4).
- [ ] **Measure** against 1.3c with the same games: the felt delay, how often
  and how soon the copies drift apart, per core.
- [ ] Decide with the maintainer: keep it as a choice per game or system,
  or drop it; record the per-core results in [emulatorjs.md](emulatorjs.md).

**Open questions:** a gamepad on an iPad over plain HTTP (1.3a); where the shader is drawn (1.3c); whether play over the internet
is ever in scope.

## 1.4 — Local scraping and gamelist editing

Planned 2026-12-05. It reuses the game recognition and the libretro data
of 1.2.

Media made from the user's own games instead of searched on the web, and
every gamelist field editable as in RetroPie and Batocera, **without writing
to `games/`** (the maintainer weighed writing into the library for ES
compatibility and kept it read-only; see
[decisions.md](decisions.md#v1x-plans-2026-12-05)). The plan:

- **An overlay in ES layout.** Edits and captured media live in a
  Lobby240p data area that mirrors `games/` in the Batocera/RetroPie
  layout (`<system>/gamelist.xml`, `<system>/media/images/`,
  `<system>/media/videos/`); the overlay stores only the changed fields
  and new entries. Lobby240p reads the library's gamelist and applies the
  overlay over it. Not `runtime/` (safe to delete, re-downloadable) and
  not `settings/`: a new data area, through `dataStore.js` (its name is an
  open question).
- **Gamelist editor** (an EDIT section in the GAME MENU): every field of
  an entry; the known ones with fitting inputs (rating as stars, stored
  0–1; the release date as a year or a full date, stored
  `YYYYMMDDT000000`; players "1-2"; hidden, kidgame on/off), unknown ones
  as plain text; a game without an entry gets one. A field the overlay
  changes is marked, with "back to the library's value". A gamepad edits
  through the on-screen keyboard, extended with lowercase and
  punctuation.
- **Screenshot capture:** the game runs muted at unlimited fast forward
  (`setFastForwardRatio(0)` in EmulatorJS 4.2.3), shots at several moments,
  the fullest one kept (not black, not one colour). A title shot for every
  game; arcade games reach their attract mode, so in-game shots there.
- **Video capture:** after a fast forward, a real-time recording with
  sound (EmulatorJS's `MediaRecorder` capture); about 15 s per game, so
  for chosen systems or games. ES and Batocera expect MP4; Chrome may only
  record WebM **(verify per browser)**.
- **Capture runs in an open tab** (a CAPTURE screen with a small muted
  game and a progress bar, left running overnight): browsers stop drawing
  in hidden or background tabs, and a headless browser would need a
  dependency.
- **Metadata from libretro-database:** genre, year, players, developer,
  publisher proposed per game; the user confirms before they enter the
  overlay. **Descriptions: undecided** (no open, local source; discuss
  again).
- **Export:** per system or all, a folder ready to copy into an ES-DE,
  Batocera or RetroPie library: the library's `gamelist.xml` with the
  overlay merged in (every unknown field and the order kept) and the new
  media, named the way that system's gamelist already names its media.
  After the user has copied it, a clean-up drops overlay entries the
  library now holds, so they do not hide later changes.

Open questions: the data area's name; how gamelist `favorite`,
`playcount` and `lastplayed` relate to Lobby240p's own Favorites and play
history; descriptions.

---

## Unscheduled future work

- **A computer player (maintainer, 2026-12-11; will be built).** It waits
  for the maintainer's other project; if that is ready before the next
  release starts, its place is decided then. A second
  player driven by the game's memory, like the maintainer's Python project
  for RetroArch: it inserts a coin and joins, then plays from a per-game
  profile (where the game keeps positions, health, the game state, and
  what to press in which situation). In Lobby240p it would run inside the
  player page, beside EmulatorJS: read the RAM every frame, decide, and
  press player 2's buttons through `simulateInput` (several at once, e.g.
  A+B specials; no network between them). Profiles are data (JSON:
  addresses, conditions, button sequences), never code that runs. The
  profiles come from the other project, ready by then.
  - [ ] **A probe first (research, no production code):** whether the
    EmulatorJS 4.2.3 cores expose their RAM to the page (libretro's
    `retro_get_memory_data` among the core's exports, read from the
    module's heap); then, for one arcade game (FBNeo) and one console
    game, whether the addresses the other project found in RetroArch show
    the same values here (RetroArch reads through the core's memory map,
    this would read the system RAM). Write access already exists (cheats).
  - [ ] Then the plan: the profile format, where profiles live (`settings/`
    or beside the games), how a game is matched to its profile, the coin
    and join sequence for arcade games, the performance cost per frame.
  - It needs none of 1.3's network.

- **Safari and a gamepad alone (research).** Safari starts sound in
  the player page only after a click or key there, and the cores wait for
  it, so a game needs one click or key on PRESS START (a known limitation
  of v1.0.0, decided 2026-10-04). If the cores could run before the sound
  starts (RetroArch's `audio_sync = false` is the candidate; EmulatorJS
  4.2.3 does not expose RetroArch settings except a core's own
  `retroarchOpts`, so this would touch its internals), a gamepad could
  start a game silently and the first click or key would add the sound.
  Needs a test per core in Safari. Before
  that, a quick check **(verify)**: whether Safari → Settings → Websites →
  Auto-Play, set to allow all for `127.0.0.1`, lets a gamepad start a game.
  If so, a note in the guide's browser notes is enough.

- **Running without installing Node.js (research).** A real hurdle for
  players who are not technical. A package with Node.js inside, per
  system, looks simpler than a single executable (which needs a build step
  and signing for a clean first start). Both mean larger packages and a new
  release for Node.js's own security fixes.

- **Two pads of the same model** have not been tried together (none at
  hand); a known limitation until then.

- **Scene cards (a strong candidate; maintainer, 2026-12-20).** A save state
  gets a name and is pinned: a favourite boss or level becomes a card that
  starts right there. A pinned state is not overwritten or pushed out by
  later saves, and playing from it leaves it as it was. Needs a mockup.
  Known limit: a state may not load in another EmulatorJS version or core.
  Not part of it: challenges that notice a win or take the time; they need
  the game's memory, which the probe of the computer player (above) looks
  into.

- **Extra media (only on request;** taken out of 1.2 by the maintainer,
  2027-01-01**).** The gamelist's `fanart`, `boxback`, `titleshot` and `manual`
  (PDF) in the GAME MENU. One picture and one video show a game well enough;
  few libraries have more (the maintainer's 21,478 entries have none), and a
  new tab with a PDF cannot be used with a gamepad. The manual is the one with
  a real use: Chrome shows a PDF with the `sandbox` header library files get
  (tried 2027-01-01), Safari is not tried. ES-DE keeps its media apart from the
  games (`~/ES-DE/downloaded_media/<system>/`), so it would need a setting of
  its own.

- **Background music** (or never).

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
- **CDN integrity check (low value; only on reports):** Library Health
  could compare a few CDN files of the chosen version with the pinned
  manifest on request; CDN mode cannot verify the cores EmulatorJS fetches
  itself.

- **Integer scale.** Prototyped 2026-09-23 around the console frames
  (since removed, 7.9) and not implemented: no visible difference on a
  Retina display, and it helps least on 1080p where it would matter.
  Revisit only on reports of shimmer or uneven scanlines on 1080p TVs; a new
  study would start from today's plain player (the page or fullscreen).
  The old study, measurements, algorithm and test list are in
  [lessons-and-studies.md](lessons-and-studies.md).

---

## Explicitly out of scope

- Built-in online scraping of metadata/media (a separate optional CLI tool
  may be considered later).
- Accounts, cloud sync, telemetry, social feeds, stores, ROM/BIOS downloads.
- RetroArch-scale configuration breadth.
- Electron/Tauri or any framework/bundler migration.
- Writing to library content (`games/`, or a library folder elsewhere)
  under any circumstances.
- Interface languages other than English.
- Bezels or frames around the game or the previews: the console frames were
  built and removed (Phase 7.9), and "no frames anywhere" was decided
  2026-12-05.
- Sliders for scanlines, curvature and the like: choosing a shader on the
  paused game covers most of it (maintainer, 2026-12-20).
- Translating a Japanese game's screen: it needs large models to download or
  an outside service that gets the picture, against local-first and zero
  dependencies (maintainer, 2026-12-20). A phone's translation app pointed at
  the paused game does it today.
