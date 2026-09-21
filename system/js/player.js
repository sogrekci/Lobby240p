// Standalone player window logic. Reads game info from the URL query
// string (set by launchGame in launcher.js) and boots EmulatorJS full-bleed.

const params = new URLSearchParams(window.location.search);
const rom = params.get('rom');
const core = params.get('core');
const name = params.get('name') || 'Game';
const bios = params.get('bios'); // /games/bios/<file name>; sent only when that system's BIOS exists
const gameId = Number(params.get('gameId'));

// Thanks to URLSearchParams, `rom`/`bios` come back exactly as the raw
// (unencoded) file path, even when it contains characters such as "%" or
// spaces. EmulatorJS uses them directly as fetch URLs, so they must be
// turned into real URLs here.
function encodeUrlPath(rawPath) {
  if (!rawPath) return rawPath;
  return rawPath.split('/').map(encodeURIComponent).join('/');
}

const CDN_BASE = 'https://cdn.emulatorjs.org/stable/data/';
const LOCAL_BASE = './emulators/data/'; // system/emulators/data/; relative, independent of the root folder name
const LOAD_TIMEOUT_MS = 4000;
const loader = {
  state: 'idle', // idle/loading-cdn/loading-local/loaded/failed
  attempt: 0,
  activeScript: null,
  failures: { cdn: null, local: null },
};

function showLoadError(title, detail) {
  const surface = document.getElementById('load-error');
  document.getElementById('load-error-title').textContent = title;
  document.getElementById('load-error-detail').textContent = detail;
  surface.style.display = 'flex';
}

if (!rom || !core || !Number.isSafeInteger(gameId) || gameId <= 0) {
  showLoadError(
    'MISSING LAUNCH DATA',
    'CLOSE THIS WINDOW AND USE THE PLAY BUTTON IN LOBBY240P.'
  );
} else {
  document.title = `Lobby240p — ${name}`;

  // EmulatorJS globals — see https://emulatorjs.org for full options.
  window.EJS_player = '#game';
  window.EJS_gameUrl = encodeUrlPath(rom);
  window.EJS_core = core;
  window.EJS_gameName = name;
  window.EJS_gameID = gameId;
  window.EJS_startOnLoaded = true;

  if (bios) window.EJS_biosUrl = encodeUrlPath(bios);

  // The PSP (ppsspp) core requires EJS_threads = true, which needs
  // SharedArrayBuffer. server.js always serves player.html with COOP/COEP
  // headers, so this works for both CDN and local/offline loading.
  if (core === 'psp' || core === 'ppsspp') window.EJS_threads = true;

  loadEmulatorJS();
}

// Tries the CDN first (the lightest path when online). If it cannot load
// within the timeout or fails with a network error, it automatically falls
// back to the local/offline copy (system/emulators/data/). As long as the
// user has copied the EmulatorJS files there, games keep working without an
// internet connection.
function loadEmulatorJS() {
  if (loader.state !== 'idle') return;
  startLoaderAttempt('cdn', CDN_BASE);
}

function startLoaderAttempt(source, base) {
  if (loader.state === 'loaded' || loader.state === 'failed') return;

  const expectedState = `loading-${source}`;
  const attempt = ++loader.attempt;
  loader.state = expectedState;
  window.EJS_pathtodata = base;

  const script = document.createElement('script');
  script.src = base + 'loader.js';
  script.dataset.lobbyLoaderSource = source;
  loader.activeScript = script;
  let settled = false;

  const ownsAttempt = () => (
    attempt === loader.attempt &&
    loader.state === expectedState &&
    loader.activeScript === script
  );

  const fail = (reason) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    script.remove();
    if (!ownsAttempt()) return;

    loader.activeScript = null;
    loader.failures[source] = reason;
    if (source === 'cdn') {
      console.warn('EmulatorJS CDN failed; trying the local copy.');
      startLoaderAttempt('local', LOCAL_BASE);
      return;
    }

    loader.state = 'failed';
    const cdnReason = loader.failures.cdn || 'unknown failure';
    const localReason = loader.failures.local || reason;
    showLoadError(
      'EMULATORJS COULD NOT LOAD',
      `CDN: ${cdnReason}. LOCAL: ${localReason}. CHECK YOUR CONNECTION OR INSTALL THE OFFLINE EMULATORJS DATA FILES.`
    );
    console.error('EmulatorJS loader failed from both CDN and local sources.');
  };

  const timer = setTimeout(() => fail('timed out'), LOAD_TIMEOUT_MS);

  script.onerror = () => fail('request failed');

  script.onload = () => {
    if (settled || !ownsAttempt()) {
      script.remove();
      return;
    }
    settled = true;
    clearTimeout(timer);
    loader.state = 'loaded';
    loader.activeScript = null;
    // loader.js continues asynchronously on its own (it fetches the core/wasm
    // files itself); here we only confirm that the entry file loaded.
  };

  document.body.appendChild(script);
}
