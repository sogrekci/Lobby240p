// Standalone player window logic. Reads game info from the URL query
// string (set by launchGame in launcher.js) and boots EmulatorJS full-bleed.

const params = new URLSearchParams(window.location.search);
const rom = params.get('rom');
const core = params.get('core');
const name = params.get('name') || 'Game';
const bios = params.get('bios'); // /games/bios/<file name>; sent only when that system's BIOS exists
const gameId = Number(params.get('gameId'));
// Save states on disk (playerSaves.js) need the library identity of the game.
const systemId = params.get('system');
const keepStates = params.get('keep');

// Thanks to URLSearchParams, `rom`/`bios` come back exactly as the raw
// (unencoded) file path, even when it contains characters such as "%" or
// spaces. EmulatorJS uses them directly as fetch URLs, so they must be
// turned into real URLs here.
function encodeUrlPath(rawPath) {
  if (!rawPath) return rawPath;
  return rawPath.split('/').map(encodeURIComponent).join('/');
}

// Runtime selection (resolved by the launcher from the emulatorjs.* settings):
//   ejs=<version>       EmulatorJS version (default: the reference version)
//   runtime=local|cdn   where to load it from first (default: cdn)
//   fallback=1          if the first source fails, try the other one
// Offline mode is runtime=local without fallback; the server then also sends
// a Content-Security-Policy that keeps every request on this machine.
const runtimeApi = window.LobbyEmulatorJsRuntime;
const ejsVersion = params.get('ejs') || runtimeApi.REFERENCE_VERSION;
const firstSource = params.get('runtime') === 'local' ? 'local' : 'cdn';
const allowFallback = params.get('fallback') === '1';
// Presentation (resolved by the launcher from the player.* settings).
//   host=inline|popup   inline: inside the launcher's iframe
//   shader=<name>       EmulatorJS shader (EJS_defaultOptions.shader)
//   volume=0..100       starting volume
//   fullscreen=1        popup only, done by popupMenu.js; inline fullscreen is
//                       done by the launcher
//   threads=1|0         EmulatorJS's threaded core build (emulatorjs.threads);
//                       without it only PSP and DOS get threads, which they need
//   perf=1              the performance readout (player.showPerformance)
//   autosave=1          popup only: EXIT saves the autosave slot first
//                       (player.autosaveOnExit; inline, the launcher does it)
const host = params.get('host') === 'inline' ? 'inline' : 'popup';
const shader = params.get('shader');
const volume = Number(params.get('volume'));
const fullscreen = params.get('fullscreen') === '1';
// demo=1: a game of the demo library (Phase 7.4c). EmulatorJS is not loaded;
// the TV shows the game's preview video (video=<raw path>) with the CRT
// effect, or a test screen without one.
const threadsParam = params.get('threads');
const showPerformance = params.get('perf') === '1';
const demo = params.get('demo') === '1';
const demoVideo = params.get('video');
const LOAD_TIMEOUT_MS = 4000;
const SOURCE_LABELS = { local: 'LOCAL RUNTIME', cdn: 'CDN' };
const loader = {
  state: 'idle', // idle/loading-cdn/loading-local/loaded/failed
  request: null, // the AbortController of the attempt under way
  plan: [],
  failures: {},
};

function showLoadError(title, detail) {
  const surface = document.getElementById('load-error');
  document.getElementById('load-error-title').textContent = title;
  document.getElementById('load-error-detail').textContent = detail;
  surface.style.display = 'flex';
}

// EmulatorJS 4.2.3 asks the CDN for its latest version whenever the page runs
// on localhost/127.0.0.1. Lobby240p manages versions itself, so that single
// request is answered here and never reaches the network.
function installNetworkGuard() {
  const originalFetch = window.fetch;
  if (typeof originalFetch !== 'function') return;
  window.fetch = function guardedFetch(input, init) {
    const url = typeof input === 'string' ? input : input?.url;
    if (url === runtimeApi.UPDATE_CHECK_URL) {
      return Promise.resolve(new Response(null, { status: 404, statusText: 'Update check disabled by Lobby240p' }));
    }
    return originalFetch.call(this, input, init);
  };
}

// A popup has no launcher around it: its pause menu, hints and fullscreen
// are the page's own (popupMenu.js, Phase 7.9c). Installed before the game
// starts, since a demo game may start at once.
const popupMenu = host === 'popup'
  ? window.LobbyPopupMenu?.install({ win: window, doc: document, autosave: params.get('autosave') === '1', fullscreen }) || null
  : null;

// The buttons on a touch screen (touchPad.js, 1.3a). A demo game has none to
// press, but it is paused and left by touch too.
const touchLayout = demo ? null : window.LobbyTouchPad?.layoutFor(core) || null;
let touchOn = false;
const touchPad = window.LobbyTouchPad?.install({
  win: window,
  doc: document,
  layout: touchLayout,
  onChange: (on) => {
    touchOn = on;
    notifyHost('touch', on);
    renderPressStartHint();
  },
});

if (demo) {
  startDemo();
} else if (!rom || !core || !Number.isSafeInteger(gameId) || gameId <= 0) {
  showLoadError(
    'MISSING LAUNCH DATA',
    'CLOSE THIS WINDOW AND USE THE PLAY BUTTON IN LOBBY240P.'
  );
} else if (!runtimeApi.isValidVersion(ejsVersion)) {
  showLoadError('UNSUPPORTED EMULATORJS VERSION', `"${ejsVersion}" IS NOT A SUPPORTED EMULATORJS 4.X VERSION.`);
} else {
  document.title = `Lobby240p — ${name}`;
  installNetworkGuard();

  // EmulatorJS globals — see https://emulatorjs.org for full options.
  window.EJS_player = '#game';
  window.EJS_gameUrl = encodeUrlPath(rom);
  window.EJS_core = core;
  window.EJS_gameName = name;
  window.EJS_gameID = gameId;
  window.EJS_startOnLoaded = true;
  // EmulatorJS menus are in English, Lobby240p's only language, instead of
  // guessing from the OS locale, which requests missing translation files.
  window.EJS_language = 'en-US';
  window.EJS_disableAutoLang = false;
  // Defaults only: settings saved from EmulatorJS's own menu still win.
  const defaultOptions = {};
  if (shader && shader !== 'none' && /^[a-z0-9_.-]{1,40}$/.test(shader)) defaultOptions.shader = shader;
  if (Object.keys(defaultOptions).length) window.EJS_defaultOptions = defaultOptions;
  if (Number.isFinite(volume) && volume >= 0 && volume <= 100 && params.has('volume')) {
    window.EJS_volume = volume / 100;
  }
  // EmulatorJS's own Exit button ends in an "EmulatorJS has exited" page;
  // Lobby240p provides its own exit (the ✕ button, held Escape, Select+Start).
  // Its fullscreen button made only the game fullscreen, which hid the pause
  // menu; Lobby240p's fullscreen (the pause menu's FULLSCREEN) covers both.
  // (4.2.3 rejects custom toolbar buttons, so no "back" button is added.)
  window.EJS_Buttons = { exitEmulation: false, fullscreen: false };
  if (touchLayout) window.EJS_VirtualGamepadSettings = touchLayout;
  window.EJS_onGameStart = () => {
    notifyHost('started', window.LobbyTouchPad?.nameFor?.(core) || null);
    touchPad?.gameStarted();
    emulatorAdapter?.keepSavesMounted?.();
    window.LobbyPlayerSaves?.gameStarted?.();
    // Players 2-4 get player 1's pad buttons (EmulatorJS maps none for them).
    emulatorAdapter?.sharePadControls?.();
    adoptGamepads();
    setupPressStart();
    startPerformanceReadout();
  };
  // A pad that connects later gets a player from EmulatorJS itself; this
  // covers the cases its own listener misses (see emulatorAdapter.js).
  window.addEventListener('gamepadconnected', () => setTimeout(adoptGamepads, 50));
  // A window of another size leaves a paused game's picture black.
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => emulatorAdapter?.redrawPaused?.(), 150);
  });
  // "ready" comes before the game loads.
  window.EJS_ready = () => {
    emulatorAdapter?.prepareDisksMenu?.();
    emulatorAdapter?.keepCurrentDisk?.();
    emulatorAdapter?.keepSavesMounted?.();
    window.LobbyPlayerSaves?.emulatorReady?.();
  };

  if (bios) window.EJS_biosUrl = encodeUrlPath(bios);
  if (systemId && window.LobbyPlayerSaves) {
    window.LobbyPlayerSaves.install({ systemId, romPath: rom, name, keep: keepStates, ejsVersion, isMenuOpen: pauseMenuOpen });
  }
  // CONTINUE / the SAVES list: playerSaves.js loads the state once the game
  // runs (EJS_loadStateURL loads too early for some cores, e.g. PSP).
  const stateId = params.get('state');
  if (systemId && stateId && /^(autosave|\d{13}-[0-9a-f]{4})$/.test(stateId) && window.LobbyPlayerSaves?.continueFrom) {
    window.LobbyPlayerSaves.continueFrom(stateId);
  }

  // The PSP (ppsspp) and DOS (dosbox_pure) cores exist only as threaded
  // builds: EmulatorJS stops with an error unless EJS_threads is true, which
  // needs SharedArrayBuffer. server.js always serves player.html with COOP/COEP
  // headers, so this works for both CDN and local loading. threads=1|0 is
  // emulatorjs.threads (Phase 7.8b); a choice in EmulatorJS's own menu
  // (Threads) still wins.
  if (['psp', 'ppsspp', 'dos', 'dosbox_pure'].includes(core)) window.EJS_threads = true;
  else if (threadsParam === '1' || threadsParam === '0') window.EJS_threads = threadsParam === '1';

  if (/\.m3u$/i.test(rom)) loadPlaylistDiscs().then(loadEmulatorJS);
  else loadEmulatorJS();
}

// EmulatorJS 4.2.3 downloads only EJS_gameUrl, so a playlist (.m3u: a disc
// file per line, "file|label" allowed) reached the core without its discs.
// They go to EJS_externalFiles, which writes each one beside the playlist in
// the emulator's file system before the game starts. Only files in the
// playlist's folder or below it are taken (playlistReferences.js, shared
// with the scan that hides them). The player downloads them itself:
// 4.2.3 writes a file it downloads from a URL there as 0 bytes (an
// ArrayBuffer handed to FS.writeFile), but data it is given arrives whole.
function playlistDiscFiles(playlistPath, source) {
  const folder = playlistPath.slice(0, playlistPath.lastIndexOf('/') + 1);
  const files = {};
  for (const reference of window.LobbyPlaylistReferences.parse(source)) {
    files[`/${reference}`] = encodeUrlPath(folder + reference);
  }
  return files;
}

// A playlist or disc that cannot be read starts anyway: the core then
// reports the missing disc.
async function loadPlaylistDiscs() {
  try {
    const response = await window.fetch(encodeUrlPath(rom));
    if (!response.ok) return;
    const discs = {};
    for (const [path, url] of Object.entries(playlistDiscFiles(rom, await response.text()))) {
      const disc = await window.fetch(url);
      if (disc.ok) discs[path] = await disc.blob();
    }
    window.EJS_externalFiles = discs;
  } catch (error) {
    console.warn('Lobby240p: the playlist could not be read', error);
  }
}

// ---------- the demo library's games ----------

// The preview video loops with the CRT effect (crtVideoEffect.js, as in the
// launcher) under a DEMO label; without a video, or when it cannot play, a
// test screen asks for a cartridge. The host's pause menu pauses the video
// through window.LobbyDemoPlayer. Saves do not exist here.
function startDemo() {
  document.title = `Lobby240p — ${name} (demo)`;
  const screen = document.getElementById('demo-screen');
  const video = document.getElementById('demo-video');
  document.getElementById('demo-test-name').textContent = `${name.toUpperCase()} IS A DEMO GAME — ADD YOUR OWN GAMES TO PLAY`;
  screen.classList.add('visible');
  let started = false;
  const markStarted = () => {
    if (started) return;
    started = true;
    notifyHost('started');
  };
  const showTestScreen = () => {
    window.CRTVideoEffect?.detach?.();
    video.pause();
    video.removeAttribute('src');
    screen.classList.add('test');
    markStarted();
  };
  const attachCrt = () => {
    import('/system/js/crtVideoEffect.js')
      .then(() => {
        if (!video.paused) window.CRTVideoEffect?.attach(video);
      })
      .catch(() => {});
  };
  window.LobbyDemoPlayer = Object.freeze({
    pause: () => video.pause(),
    // The effect's drawing stops with the video; it restarts with it.
    resume: () => {
      if (!video.getAttribute('src')) return;
      video.play().then(attachCrt).catch(() => {});
    },
  });
  if (!demoVideo || !demoVideo.startsWith('/games/')) {
    showTestScreen();
    return;
  }
  video.addEventListener('error', showTestScreen, { once: true });
  video.addEventListener('playing', () => {
    markStarted();
    attachCrt();
  }, { once: true });
  if (Number.isFinite(volume) && volume >= 0 && volume <= 100 && params.has('volume')) video.volume = volume / 100;
  video.src = encodeUrlPath(demoVideo);
  // Sound needs a click or key of this page in some browsers: then the
  // video plays muted and PRESS START turns the sound on.
  video.play().catch(() => {
    video.muted = true;
    video.play().then(() => offerDemoSound(video)).catch(showTestScreen);
  });
}

function offerDemoSound(video) {
  showPressStart(() => {
    video.muted = false;
  });
}

// Tells the launcher (inline host) about player events. Same origin, so a
// direct call is fine; a popup has no host.
function notifyHost(event, detail = null) {
  if (event === 'started') popupMenu?.gameStarted();
  if (host !== 'inline') return;
  try {
    window.parent?.LobbyPlayerHost?.onPlayerEvent?.(event, detail);
  } catch (error) {
    // The launcher may already have removed this player.
  }
}

// The pause menu: the popup's own, or the launcher's around this page.
function pauseMenuOpen() {
  if (popupMenu) return popupMenu.isOpen();
  try {
    return host === 'inline' && !!window.parent?.LobbyPlayerHost?.isMenuOpen?.();
  } catch (error) {
    return false;
  }
}

// EmulatorJS 4.2.3 faults worked around in emulatorAdapter.js. Gamepads:
// its events look a pad up by the browser's index (broken when that is not 0
// for the first pad), and a pad already connected when it started gets no
// player. stick=dpad (from the launcher): this system has no analog stick,
// so the sticks press the D-pad too (an arcade stick's LS and RS positions).
// A game of several discs fails to start without prepareDisksMenu.
const emulatorAdapter = window.LobbyEmulatorAdapter?.create(() => window.EJS_emulator) || null;
const stickAsDpad = params.get('stick') === 'dpad';
function adoptGamepads() {
  emulatorAdapter?.alignGamepadEvents?.({ stickAsDpad });
  emulatorAdapter?.adoptGamepads?.();
}

// ---------- the performance readout (Phase 7.8a) ----------
// perf=1: once a second, the game's frame rate (frames the core ran), the
// screen's (this page's animation frames), the core, threads, the core's
// build (WebGL 2 or legacy), shader and the canvas's backing size, in the
// top left corner. Threads and build are read once, when the game starts:
// a change in EmulatorJS's own menu takes effect only at the next start,
// and the readout must show the core that runs (the maintainer's round,
// 2026-12-04). The shader changes at once and is read each time.
function startPerformanceReadout() {
  const box = document.getElementById('perf-readout');
  if (!showPerformance || !box || !emulatorAdapter || typeof requestAnimationFrame !== 'function') return;
  box.hidden = false;
  let screenFrames = 0;
  const countScreenFrame = () => {
    screenFrames++;
    requestAnimationFrame(countScreenFrame);
  };
  requestAnimationFrame(countScreenFrame);
  const atStart = emulatorAdapter.runningOptions?.() || {};
  let last = { at: performance.now(), frames: emulatorAdapter.frameCount(), screen: 0 };
  const update = () => {
    const now = performance.now();
    const frames = emulatorAdapter.frameCount();
    const seconds = Math.max(0.001, (now - last.at) / 1000);
    const gameFps = frames !== null && last.frames !== null ? (frames - last.frames) / seconds : null;
    const screenFps = (screenFrames - last.screen) / seconds;
    last = { at: now, frames, screen: screenFrames };
    box.textContent = performanceText(gameFps, screenFps, atStart);
  };
  box.textContent = performanceText(null, null, atStart);
  setInterval(update, 1000);
}

function performanceText(gameFps, screenFps, atStart) {
  const running = { ...(emulatorAdapter?.runningOptions?.() || {}), threads: atStart.threads, webgl2: atStart.webgl2 };
  const canvas = document.querySelector?.('#game canvas');
  const rate = (value) => (value === null ? '—' : value.toFixed(1));
  return [
    `GAME ${rate(gameFps)} FPS · SCREEN ${rate(screenFps)} FPS`,
    `${String(emulatorAdapter?.coreName?.() || core).toUpperCase()} · THREADS ${running.threads ? 'ON' : 'OFF'} · ${running.webgl2 ? 'WEBGL2' : 'LEGACY (WEBGL 1)'}`,
    `SHADER ${String(running.shader || 'none').replace(/\.glslp$/, '').toUpperCase()} · CANVAS ${canvas ? `${canvas.width}×${canvas.height}` : '—'}`,
  ].join('\n');
}

// ---------- PRESS START ----------
// Safari keeps sound off in this page until it receives a click or key of
// its own, and the cores wait for the sound (a NES game as much as a PSP
// one, 2026-10-04): the game does not run until then. The layer asks for a
// click or key; `unlock` turns the sound on. A gamepad press is no user
// activation, so when the host's pad polling (playerHost.js) sees A or
// Start, the layer only says that a click or key is needed (Phase 7.5d;
// 7.5a let the pad skip the layer, which left a frozen game).
const pressStart = { visible: false };

function showPressStart(unlock) {
  const layer = document.getElementById('press-start');
  if (!layer) return;
  pressStart.visible = true;
  renderPressStartHint();
  layer.classList.add('visible');
  notifyHost('press-start');
  const onInput = (event) => {
    if (event.type === 'keydown' && !['Enter', ' ', 'Spacebar'].includes(event.key)) return;
    window.removeEventListener('pointerdown', onInput, true);
    window.removeEventListener('keydown', onInput, true);
    hidePressStart();
    unlock();
    notifyHost('audio-unlocked');
  };
  window.addEventListener('pointerdown', onInput, true);
  window.addEventListener('keydown', onInput, true);
  layer.focus?.({ preventScroll: true });
}

function renderPressStartHint() {
  const hint = document.getElementById('press-start-hint');
  if (hint) hint.textContent = touchOn ? 'TAP THE SCREEN TO BEGIN' : 'CLICK OR PRESS ENTER TO BEGIN';
}

function hidePressStart() {
  pressStart.visible = false;
  document.getElementById('press-start')?.classList.remove('visible');
}

window.LobbyPressStart = Object.freeze({
  visible: () => pressStart.visible,
  // A gamepad button cannot start the game here: the layer says so.
  explainGamepad() {
    if (!pressStart.visible) return false;
    const hint = document.getElementById('press-start-hint');
    if (hint) hint.textContent = 'THIS BROWSER STARTS THE GAME ONLY AFTER A CLICK OR A KEY — A GAMEPAD BUTTON CANNOT DO IT';
    notifyHost('press-start-gamepad');
    return true;
  },
});

// Checked when the game starts, not at page load: a click given before
// EmulatorJS has created its own audio does not unlock it (Safari then waited
// on a black screen for a second click, 2026-09-22).
// Safari keeps Web Audio suspended in this page until it receives a click or
// key of its own (activation in the launcher does not count), and some cores
// (e.g. PSP) wait on a black screen until then. A test context tells whether
// this browser needs it; Chrome starts immediately and never shows the layer.
function setupPressStart() {
  const layer = document.getElementById('press-start');
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!layer || !AudioContextClass) return;
  let probe;
  try {
    probe = new AudioContextClass();
  } catch (error) {
    return;
  }
  if (probe.state !== 'suspended') {
    probe.close?.();
    return;
  }
  showPressStart(() => {
    probe.resume?.().finally(() => probe.close?.());
  });
}

function sourceBase(source) {
  return source === 'local' ? runtimeApi.localDataUrl(ejsVersion) : runtimeApi.cdnDataUrl(ejsVersion);
}

// Loads the chosen source; with fallback allowed, a failure or timeout moves
// on to the other source exactly once. loader.js is downloaded first and run
// when it is here: the browser runs a <script> that arrives late even after it
// was removed from the page, which would start EmulatorJS a second time, but a
// download can be cancelled. (It finds its files through EJS_pathtodata, not
// through its own address.)
function loadEmulatorJS() {
  if (loader.state !== 'idle') return;
  const other = firstSource === 'local' ? 'cdn' : 'local';
  loader.plan = allowFallback ? [firstSource, other] : [firstSource];
  startLoaderAttempt(0);
}

function startLoaderAttempt(planIndex) {
  const source = loader.plan[planIndex];
  const base = sourceBase(source);
  const request = new AbortController();
  loader.state = `loading-${source}`;
  loader.request = request;
  window.EJS_pathtodata = base;

  const fail = (reason) => {
    if (loader.request !== request) return;
    clearTimeout(timer);
    request.abort();
    loader.request = null;
    loader.failures[source] = reason;
    if (planIndex + 1 < loader.plan.length) {
      console.warn(`EmulatorJS ${SOURCE_LABELS[source]} failed; trying ${SOURCE_LABELS[loader.plan[planIndex + 1]]}.`);
      startLoaderAttempt(planIndex + 1);
      return;
    }

    loader.state = 'failed';
    const detail = loader.plan
      .map((planned) => `${SOURCE_LABELS[planned]} ${ejsVersion}: ${loader.failures[planned] || 'not tried'}`)
      .join('. ');
    const advice = loader.plan.includes('local') && !loader.plan.includes('cdn')
      ? 'INSTALL THIS EMULATORJS VERSION IN SETTINGS OR SWITCH THE RUNTIME TO AUTO/ONLINE.'
      : 'CHECK YOUR CONNECTION OR INSTALL EMULATORJS FOR OFFLINE USE IN SETTINGS.';
    showLoadError('EMULATORJS COULD NOT LOAD', `${detail}. ${advice}`);
    console.error('EmulatorJS loader failed from every allowed source.');
  };

  const timer = setTimeout(() => fail('timed out'), LOAD_TIMEOUT_MS);

  window.fetch(`${base}loader.js`, { signal: request.signal })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    })
    .then((code) => {
      if (loader.request !== request) return;
      clearTimeout(timer);
      loader.request = null;
      loader.state = 'loaded';
      // loader.js continues on its own (it fetches the core/wasm files
      // itself); only its own arrival is timed.
      const script = document.createElement('script');
      script.src = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      script.onload = () => URL.revokeObjectURL(script.src);
      document.body.appendChild(script);
    })
    .catch(() => fail('request failed'));
}
