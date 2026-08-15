// Standalone player window logic. Reads game info from the URL query
// string (set by es.js's launchGame) and boots EmulatorJS full-bleed.

const params = new URLSearchParams(window.location.search);
const rom = params.get('rom');
const core = params.get('core');
const name = params.get('name') || 'Oyun';
const bios = params.get('bios'); // /games/bios/<dosya adi> — sadece ilgili sistem için gönderilir
const gameId = Number(params.get('gameId'));

// `rom`/`bios`, URLSearchParams sayesinde ham (encode edilmemiş) dosya
// yoluyla birebir aynı şekilde geri geliyor (içinde "%" veya boşluk gibi
// karakterler olsa bile). EmulatorJS bunları doğrudan bir fetch URL'i
// olarak kullanacağı için, burada gerçek bir URL'e çevirmemiz gerekiyor.
function encodeUrlPath(rawPath) {
  if (!rawPath) return rawPath;
  return rawPath.split('/').map(encodeURIComponent).join('/');
}

const CDN_BASE = 'https://cdn.emulatorjs.org/stable/data/';
const LOCAL_BASE = './emulators/data/'; // system/emulators/data/ — kök klasör adından bağımsız, göreli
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

  // PSP (ppsspp çekirdeği) çalışabilmek için EJS_threads = true şart
  // koşuyor; bu da SharedArrayBuffer gerektiriyor. server.js artık
  // player.html'i her zaman COOP/COEP header'larıyla sunduğu için, bu
  // hem CDN'den hem yerel/offline yükte sorunsuz çalışır.
  if (core === 'psp' || core === 'ppsspp') window.EJS_threads = true;

  loadEmulatorJS();
}

// Önce CDN'i dener (internet varsa en güncel/hafif yol); belirli bir sürede
// yüklenemezse veya ağ hatası verirse otomatik olarak yerel/offline
// kopyaya (system/emulators/data/) düşer. Kullanıcı bu klasöre EmulatorJS
// dosyalarını kopyaladığı sürece, internet olmasa da oyun çalışmaya devam
// eder.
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
    // loader.js kendi içinde asenkron devam eder (core/wasm dosyalarını
    // kendisi çeker); burada sadece giriş dosyasının indiği doğrulanıyor.
  };

  document.body.appendChild(script);
}
