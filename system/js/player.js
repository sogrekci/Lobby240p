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
const LOAD_TIMEOUT_MS = 4000;
const SOURCE_LABELS = { local: 'LOCAL RUNTIME', cdn: 'CDN' };
const loader = {
  state: 'idle', // idle/loading-cdn/loading-local/loaded/failed
  attempt: 0,
  activeScript: null,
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

if (!rom || !core || !Number.isSafeInteger(gameId) || gameId <= 0) {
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
  // EmulatorJS menus follow Lobby240p's interface language (English for now;
  // ui.language will be passed through when more languages exist) instead of
  // guessing from the OS locale, which requests missing translation files.
  window.EJS_language = 'en-US';
  window.EJS_disableAutoLang = false;

  if (bios) window.EJS_biosUrl = encodeUrlPath(bios);

  // The PSP (ppsspp) core requires EJS_threads = true, which needs
  // SharedArrayBuffer. server.js always serves player.html with COOP/COEP
  // headers, so this works for both CDN and local loading.
  if (core === 'psp' || core === 'ppsspp') window.EJS_threads = true;

  loadEmulatorJS();
}

function sourceBase(source) {
  return source === 'local' ? runtimeApi.localDataUrl(ejsVersion) : runtimeApi.cdnDataUrl(ejsVersion);
}

// Loads the chosen source; with fallback allowed, a failure or timeout moves
// on to the other source exactly once.
function loadEmulatorJS() {
  if (loader.state !== 'idle') return;
  const other = firstSource === 'local' ? 'cdn' : 'local';
  loader.plan = allowFallback ? [firstSource, other] : [firstSource];
  startLoaderAttempt(0);
}


function startLoaderAttempt(planIndex) {
  if (loader.state === 'loaded' || loader.state === 'failed') return;

  const source = loader.plan[planIndex];
  const base = sourceBase(source);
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
