// Standalone player window logic. Reads game info from the URL query
// string (set by es.js's launchGame) and boots EmulatorJS full-bleed.

const params = new URLSearchParams(window.location.search);
const rom = params.get('rom');
const core = params.get('core');
const name = params.get('name') || 'Oyun';
const bios = params.get('bios'); // /games/bios/<dosya adi> — sadece ilgili sistem için gönderilir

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

if (!rom || !core) {
  document.getElementById('load-error').style.display = 'flex';
} else {
  document.title = `Lobby240p — ${name}`;

  // EmulatorJS globals — see https://emulatorjs.org for full options.
  window.EJS_player = '#game';
  window.EJS_gameUrl = encodeUrlPath(rom);
  window.EJS_core = core;
  window.EJS_gameName = name;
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
  tryLoadFrom(CDN_BASE, () => {
    console.warn('EmulatorJS CDN\'den yüklenemedi, yerel/offline kopyaya geçiliyor…');
    tryLoadFrom(LOCAL_BASE, () => {
      console.error(
        'EmulatorJS ne CDN\'den ne de yerel kopyadan (system/emulators/data/) yüklenemedi. ' +
        'Offline çalışmak için EmulatorJS dosyalarını bu klasöre kopyalamış olman gerekiyor.'
      );
    });
  });
}

function tryLoadFrom(base, onFail) {
  window.EJS_pathtodata = base;

  const script = document.createElement('script');
  script.src = base + 'loader.js';
  let settled = false;

  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    script.remove();
    onFail();
  }, LOAD_TIMEOUT_MS);

  script.onerror = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    script.remove();
    onFail();
  };

  script.onload = () => {
    settled = true;
    clearTimeout(timer);
    // loader.js kendi içinde asenkron devam eder (core/wasm dosyalarını
    // kendisi çeker); burada sadece giriş dosyasının indiği doğrulanıyor.
  };

  document.body.appendChild(script);
}
