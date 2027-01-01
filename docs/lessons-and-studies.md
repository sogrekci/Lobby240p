# Lessons and studies

**Covers:** browser and EmulatorJS behaviour that cost time to find, and
studies that ended without an implementation. Read this before changing
the areas they name, so nobody rediscovers them the hard way.
**Related:** [decisions.md](decisions.md).

Each lesson: the symptom, the cause, the rule that follows. Dates matter
because browsers and EmulatorJS change.

## CSS and the DOM

### `[hidden]` loses to a class rule

**Symptom:** an element with the `hidden` attribute stayed visible (it
happened three times: a modal, a view toggle, the CRT source canvas).
**Cause:** the browser's `[hidden] { display: none }` is a user-agent rule;
any author rule that sets `display` on the element (`.modal { display:
flex }`) wins over it.
**Rule:** every element that is hidden with the attribute and has a
`display` rule also gets `.its-class[hidden] { display: none; }`. Check it
for every new toggleable element.

### `textContent` deletes children

**Symptom:** the preview video never appeared.
**Cause:** the `<video>` was a child of the media box whose `textContent`
is set to a placeholder on every selection; setting `textContent` removes
all children, the video included.
**Rule:** the video is a sibling of the media box in a shared wrapper.
Never put elements inside a node whose text is replaced.

### Releasing Space clicks the focused button

**Symptom** (in the Phase 7.0 mockup): holding Space to open a picker, then
releasing it, closed the picker again.
**Cause:** browsers click a focused `<button>` on Space **keyup**.
**Rule:** a key handler that acts on Space also prevents the default on
keyup, and navigation buttons that should not take focus get
`tabIndex = -1`. Done for every screen in `screenHost.js` (Phase 7.0).

## Paths and URLs

### `safeJoin` vs `safeJoinRaw`: the server crash

**Symptom:** the whole server process exited when a ROM name contained a
`%` not followed by two hex digits (`100% Hack.zip`).
**Cause:** `decodeURIComponent` throws `URIError`. The server decoded paths
from a **JSON body** (`/api/exists`), which were never URL-encoded.
**Rule:** two helpers: `safeJoin` decodes real HTTP paths (inside
`try/catch`: a malformed URL is a 404); `safeJoinRaw` joins raw paths from
bodies and query strings without decoding. Every handler also runs inside
`try/catch`, so one bad request can never stop the server.

### Raw paths vs browser URLs

A path exists in two forms (see [library.md](library.md)). **Raw**
(`Game 100%.zip`) for APIs and comparisons; **URL** (each segment
percent-encoded with `encodeUrlPath`) only at the moment it is assigned to
`img.src`, `video.src`, a CSS `url()` or `EJS_gameUrl`. Encoding earlier
makes the server look for a file literally named `Game%20100%25.zip`.

## Browsers

### Mismatched COOP broke popup-close detection

**Symptom:** after PLAY in popup mode, the launcher resumed its preview
within a second although the game window was still open.
**Cause:** `player.html` had `Cross-Origin-Opener-Policy: same-origin` (for
`SharedArrayBuffer`) and `index.html` had none. A COOP mismatch severs the
opener relationship, and `playerWindow.closed` then reads `true` for good.
**Rule:** `index.html` and `player.html` get the **same** COOP and COEP
headers. (Requiring two `closed` readings 500 ms apart did not help,
because the false reading is permanent; the check stays as harmless
insurance.)

### Safari can stay on the certificate warning

**Symptom:** on an iPhone (Safari 27.2), Visit Website on the warning about our
own certificate does nothing; reloading the page opens it.
**Measured (2027-01-02):** four pages, each with a warning of its own, with and
without our redirect and COOP/COEP headers. The first one hung, the other three
opened at once. While it hung, the server got no request at all, so nothing in
our answers causes it. It was the first warning passed in that session; whether
that is the reason was not tried.
**What we do:** the last step on `warning.html` says to reload.
**Beware:** the page opened by the reload reports its navigation type as
`navigate`, not `reload`; ask the person, or look at when the request came.

### Safari keeps audio suspended per page

**Symptom:** in Safari, PSP games stayed on a black screen.
**Cause:** Safari keeps Web Audio suspended in a page until that page gets
a click or key of its own; activation in the launcher does not count for
the player's iframe, and some cores wait for audio before running.
EmulatorJS handles this only on mobile Safari. A click given **before**
EmulatorJS created its audio does not unlock it either.
**Rule:** when the game starts, a test `AudioContext` shows whether the
browser needs a gesture; if so the player shows PRESS START (Enter, Space
or a click). Chrome never needs it. Gamepad input is not a user activation,
so gamepad-only Safari users press one key or click per launch.

### Preview sound and autoplay

Browsers refuse unmuted autoplay without a user gesture. The preview
retries muted and the next click or key turns the sound on (CLICK FOR
SOUND). Separately, Safari plays MP4 videos whose audio is MP3 **silently**
(common in scraped media; three of the demo videos); converting the audio to
AAC fixes it (the README shows the FFmpeg command). A Library Health check
for it was declined (2026-09-22).

### Gamepads and user activation

A gamepad press is not a user activation: it cannot open a popup, request
fullscreen or unlock audio. Hence: gamepad PLAY in popup mode asks for a
key or click; fullscreen from a gamepad fills the window instead; Safari's
PRESS START needs a key or click.

### Fullscreen quirks

- Safari refuses a nested fullscreen request while the page is already
  fullscreen (after GO FULLSCREEN on the start screen). The player then
  fills the window with CSS, which looks the same.
- In fullscreen, the first Escape leaves fullscreen (a browser rule, the
  page cannot prevent it); holding Escape to exit works after that.
- Safari's native fullscreen (green button, measured 2026-09-22) keeps the
  toolbar and the notch strip, so the page is not `fullscreenElement`: the
  start screen treats a window of full screen width within 48 px of its
  height as fullscreen.
- A held Escape repeats; the pause menu ignores key repeat, or the hold
  that opened it would close it at once.

### The in-app test browser pauses hidden tabs

The Claude Code in-app browser delays timers, key events and
`requestAnimationFrame` while its pane is hidden. Hold timers, gamepad
polling and animation look broken there. Test timing with the pane
visible, or in a real browser.

## EmulatorJS (4.2.3)

### A BIOS URL that fails stops the game

Reading `emulator.js`: an empty or undefined `EJS_biosUrl` is skipped, but
a URL that fails (404) calls `startGameError("Network Error")` and the
start sequence never continues, even when the ROM downloaded and the game
could run without the BIOS (several PlayStation games do). Older code hung
silently; 4.2.3 shows the error.
**Rule:** pass `bios` only when the server's BIOS check found the file.

### `EJS_loadStateURL` is too early for PSP

It loads the state 10 ms after the game starts, before the first frame;
PSP ignores it (a load at frame 12 works, probe 2026-09-22).
**Rule:** CONTINUE downloads the state during boot and loads it through
the adapter after 30 frames (see [saves.md](saves.md)).

### Other findings

- `EJS_onSaveState` receives the state but an undefined screenshot
  (`takeScreenshot` resolves `{ blob, format }`, the caller reads
  `screenshot`). The adapter takes its own screenshot.
- 4.2.3 asks `stable/data/version.json` for updates on localhost, even with
  a local runtime; the player answers it locally so offline mode makes no
  request.
- With WebGL2 available, 4.2.3 still loaded `fceumm-legacy-wasm.data`: an
  offline install needs every existing variant of a core. Not every
  variant exists (`ppsspp` has only `-thread`).
- Custom `EJS_Buttons` entries are rejected; only built-in buttons can be
  hidden. EmulatorJS's own exit ends on an "exited" page, so it is hidden.
- Objects passed from the launcher into the iframe must be created there:
  EmulatorJS checks `instanceof File`, which fails across windows. The
  player passes URLs only.
- The Wake Lock request is refused while the page is hidden; a harmless
  unhandled rejection.
- The CDN sends `Cross-Origin-Resource-Policy: cross-origin`, so it loads
  under COEP `require-corp`.

## CRTFilterWebGL (the preview effect)

Verified from its source, not its README:

- The constructor copies the source canvas size **once**; the effect is
  created after the canvas has the video's size and rebuilt rather than
  resized.
- `start()` swaps the source canvas for its own WebGL canvas and runs its
  own animation loop; `stop()` swaps back and really cancels the loop. The
  launcher also calls `WEBGL_lose_context` on the WebGL canvas as
  insurance.
- It reads the source pixels every frame with `getImageData`, hence
  Chrome's harmless `willReadFrequently` advisory. Do not chase it.

## Frames

The frames were removed in Phase 7.9 (see
[decisions.md](decisions.md#phase-79--a-player-without-frames-2026-12-04));
what they taught is kept here.

- **Even-odd masks:** overlapping holes in one SVG path with `evenodd`
  cancel each other, and a cut-out cartridge strip reappeared. Holes are
  now drawn black in an inner `<mask>` (a union).
- **Anti-aliased edges:** the frame's own TV is cut 3 px wider than its box,
  or a thin line of it shows inside the enlarged screen.
- **Borrowed TVs expose holes:** whatever stands in front of a TV is cut out
  of it; a TV borrowed by other systems must come from a picture where
  nothing covers it (`tvAlias`: the NES TV from the Famicom picture).
- **Dark marks under the shared TV** were its own feet, not an artefact.

## Process

- **Stale files cause phantom bugs.** Two reported bugs were an old
  `index.html` paired with newer scripts. When resuming work, check the
  actual files rather than assuming they are in sync.
- **Probe first.** Each risky phase began with a short probe in real
  browsers (the runtime under COEP, the iframe player, save states); the
  findings changed the plans every time.

---

## Study: integer scaling (2026-09-23, not implemented)

Prototyped on a throw-away branch (deleted) and deliberately not
implemented. Everything needed to pick it up again is here.

### How the game is scaled today

- The game runs in the iframe that fills the frame's screen box
  (`.es-player-screen`). EmulatorJS sizes its canvas backing store to the
  iframe's CSS size × `devicePixelRatio` (measured: 487×367 CSS at dpr 2 →
  974×733). Before the game starts the canvas is the default 300×150.
- RetroArch draws the core's picture into that canvas keeping the core's
  aspect ratio (4:3 for most consoles) and letterboxes the rest. Nothing is
  stretched; the measured glass boxes differ from the ideal ratio only by a
  few pixels (NES 1.33, GB 1.09 vs 10:9, GBA 1.48 vs 3:2, PSP 1.76 vs 16:9).
- EmulatorJS writes `retroarch.cfg` itself (`getRetroArchCfg`:
  `video_smooth = false`) and appends only the core's own options.
  `video_scale_integer` cannot be set from Lobby240p; integer scaling can
  only be done by sizing the iframe.
- The scale is therefore arbitrary (e.g. 2.26×). Without a shader pixels
  get uneven widths (shimmer when scrolling); with `crt-geom` scanlines get
  uneven spacing (moiré). This matters at 2–3 device pixels per line (1080p
  at dpr 1) and hardly at all from about 4 up.

### Why plain integer scaling does not fit framed play

Rounding down leaves a thick black border inside the TV glass (at 2× a NES
picture fills about 73 % of it); enlarging the frame to the multiple above
crops it (+11 % to +46 % at 1080p). In FULL SCENE the glass is a small
share of the window height (console frames 46.8 %, CRT TV 58.2 %, cabinet
51.7 %), so at 1080p the game is 2–3×, where one integer step is 33–50 %:

| Window | Frame | 224 lines: today → 3× / 2× | 240 lines: today → 3× / 2× |
|---|---|---|---|
| 1080p | console | 2.26×: hides 33 % / border 11 % | 2.11×: hides 43 % / border 5 % |
| 1080p | CRT TV | 2.81×: hides 7 % / border 29 % | 2.62×: hides 15 % / border 24 % |
| 1080p | cabinet | 2.49×: hides 20 % / border 20 % | 2.33×: hides 29 % / border 14 % |

(1440p and 4K scale these by 4/3 and 2; the next multiples are then 25 %
and 20 % apart or less.)

### The prototype: "smart" snapping

The frame keeps at least its size; the game snaps only when it is cheap:

1. Lines = the core's height, or its width for a rotated arcade game
   (`aspect < 1 && width > height`; FBNeo *1942* reports 256×224 with
   aspect 0.75).
2. `fit = min(boxH, boxW / aspect) × dpr / lines` with the frame at its
   normal size; `up = ceil(fit)`, `down = max(1, floor(fit))`.
3. Up when `up / fit − 1 ≤ 1.06 × 1.08 − 1`: the frame grows by up to 6 %
   (the stage's spare room, nothing cropped) and the rest, at most 8 %, is
   hidden behind the glass as CRT overscan. Down when the border is at most
   8 %. Otherwise today's scaling.
4. LCD handhelds never overscan (down with a border, or up only by growing
   the frame). The DS, frame `none` and GAME fullscreen are left alone.
5. Applying it: the iframe gets `position: absolute` and
   `factor × lines / dpr` CSS px of height × aspect, centred in the screen
   box (which clips, under the glass); the frame grows through an inline
   `width` on `.es-player-frame`. Re-applied every 500 ms and on resize
   (resolution changes such as PS1 menus or SNES interlace), after the
   game started.

Results (✓ = snapped):

| Window | Console frame, 224 / 240 | CRT TV, 224 / 240 | Cabinet, 224 / 240 |
|---|---|---|---|
| 1080p | today / ✓2× border 5 % | ✓3× frame +6 %, 1 % hidden / today | today / today |
| 1440p | ✓3× border 1.6 % / ✓3× +6 %, 1 % | ✓4× +6 %, 1 % / today | today / ✓3× border 3 % |
| 4K | ✓5× +6 %, 5 % / ✓4× border 5 % | ✓6× +6 %, 1 % / ✓5× border 5 % | ✓5× exact / ✓5× +6 %, 1 % |

Verified in the browser (dpr 2): SNES at 1440p became exactly 3× (iframe
448×336 CSS, canvas 896×672 = 3 × 224 lines); the CRT TV at 1080p grew
the frame 6 % and hid 0.9 %.

### Why it was not implemented

On a Retina MacBook Air (dpr 2) no difference was visible with the
prototype on or off: at 4–6 device pixels per line an uneven line is one
pixel in five or six, and `crt-geom` draws soft scanlines that hide it.
The benefit is expected on 1080p displays at dpr 1, which is exactly where
the policy snaps least, while the cost is real: the frame changes size
during play, part of the picture may be hidden, one more EmulatorJS
internal is read, and resolution changes, rotated arcade games and the DS
need care. Decision (2026-09-23): not now.

### Picking it up again

Reasons to revisit: reports of shimmer or uneven scanlines on 1080p TVs, or
a request for classic integer scaling (black borders, no frame) in GAME
fullscreen and frame `none`, where it is simple. Then:

- read width, height and aspect through `emulatorAdapter.js` (today only
  `videoAspect()`);
- a setting such as `player.integerScale` = AUTO (the policy above with a
  frame, classic integer scaling without one) / OFF;
- test PS1 (resolution changes), SNES interlace, rotated arcade games, the
  panel layout, fractional dpr (Windows 125 %), browser zoom, and a real
  1080p display at dpr 1, where the difference should be visible.
