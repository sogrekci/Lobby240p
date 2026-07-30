// Ana sayfa mantığı. index.html/app.js'nin (eski sidebar+grid arayüzü)
// yerine geçen tek ekranlı tasarım: sol lejant (logo + o sistemin oyun
// listesi) ve sağda üstte sistem paneli / altta seçili oyun paneli.
// systemMap.js ve gamelistParser.js dosyalarını olduğu gibi kullanır.

const EXISTS_CHUNK = 300;
const THEME_DATA_BASE = 'themes/default/systems_data';

const state = {
  systems: [],       // [{id, hasGamelist}]
  currentIndex: 0,
  cache: {},         // { [systemId]: { games: [...] } }
  activeGames: [],   // o an seçili sistemin TÜM oyunları (aramadan bağımsız)
  filteredGames: [], // arama kutusuna göre süzülmüş, o an listelenen oyunlar
  activeGame: null,
};

const el = {
  arrowLeft: document.getElementById('arrow-left'),
  arrowRight: document.getElementById('arrow-right'),

  sidebarTitle: document.getElementById('es-sidebar-title'),
  searchInput: document.getElementById('es-search-input'),
  sidebarList: document.getElementById('es-sidebar-list'),

  systemLogo: document.getElementById('es-system-logo'),
  systemLogoFallback: document.getElementById('es-system-logo-fallback'),

  gameMedia: document.getElementById('es-game-media'),
  gameVideo: document.getElementById('es-game-video'),
  gameTitle: document.getElementById('es-game-title'),
  gameDesc: document.getElementById('es-game-desc'),
  gameMeta: document.getElementById('es-game-meta'),
  playBtn: document.getElementById('es-play-btn'),
};

async function init() {
  const res = await fetch('/api/systems');
  const all = await res.json();
  state.systems = all.filter((s) => s.hasGames);

  if (state.systems.length === 0) {
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">No games found under games/roms/</p>';
    el.arrowLeft.disabled = true;
    el.arrowRight.disabled = true;
    return;
  }

  await loadSystemLabels(state.systems.map((s) => s.id));

  renderSystem(0);
}

function stepSystem(delta) {
  const len = state.systems.length;
  if (len === 0) return;
  renderSystem((state.currentIndex + delta + len) % len);
}
el.arrowLeft.addEventListener('click', () => stepSystem(-1));
el.arrowRight.addEventListener('click', () => stepSystem(1));
document.addEventListener('keydown', (e) => {
  // Splash / tam ekran teşviki hâlâ ekrandaysa (DOM'dan henüz kaldırılmadıysa)
  // ana uygulamanın klavye kısayolları devre dışı kalsın — sıra onlarda.
  if (document.getElementById('splash-screen') || document.getElementById('fullscreen-prompt')) return;

  const inSearch = document.activeElement === el.searchInput;

  if (e.key === '/' && !inSearch) {
    e.preventDefault();
    el.searchInput.focus();
    return;
  }

  // Sol/sağ ok: arama kutusuna yazarken imleç hareketini bozmasın diye
  // sadece odak arama kutusunda DEĞİLKEN sistem değiştirir.
  if (e.key === 'ArrowLeft' && !inSearch) { stepSystem(-1); return; }
  if (e.key === 'ArrowRight' && !inSearch) { stepSystem(1); return; }

  if (e.key === 'ArrowUp') { e.preventDefault(); moveGameSelection(-1); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); moveGameSelection(1); return; }

  if (e.key === 'Enter' && !el.playBtn.disabled) {
    el.playBtn.click();
  }
});

function moveGameSelection(delta) {
  if (state.filteredGames.length === 0) return;
  const currentIdx = state.filteredGames.indexOf(state.activeGame);
  const nextIdx = Math.max(0, Math.min(state.filteredGames.length - 1, currentIdx + delta));
  if (nextIdx === currentIdx) return;
  selectGame(state.filteredGames[nextIdx]);
  const row = el.sidebarList.children[nextIdx];
  if (row) row.scrollIntoView({ block: 'nearest' });
}

function renderSystem(index) {
  state.currentIndex = index;
  const sys = state.systems[index];
  const info = getSystemInfo(sys.id);

  // Yer tutuculara sıfırla; logo yüklenirse üzerine yazılır.
  el.systemLogo.style.backgroundImage = '';
  el.systemLogo.classList.remove('visible');
  el.systemLogoFallback.textContent = info.label;
  el.systemLogoFallback.classList.remove('hidden');

  el.sidebarTitle.textContent = '…';
  el.sidebarList.innerHTML = '<p class="es-sidebar-hint">Loading games…</p>';
  el.searchInput.value = '';
  clearGamePanel();

  applyThemeAssets(sys.id, info);

  loadSystemGames(sys.id).then(({ games }) => {
    if (state.systems[state.currentIndex].id !== sys.id) return; // kullanıcı başka sisteme geçmiş

    state.activeGames = games;
    el.sidebarTitle.textContent = `${games.length} GAMES`;
    applySearch('');
  });
}

function applySearch(query) {
  const q = query.trim().toLowerCase();
  state.filteredGames = q
    ? state.activeGames.filter((g) => g.name.toLowerCase().includes(q))
    : state.activeGames;

  el.sidebarList.innerHTML = '';
  if (state.activeGames.length === 0) {
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">No games found for this system.</p>';
    clearGamePanel();
    return;
  }
  if (state.filteredGames.length === 0) {
    el.sidebarList.innerHTML = '<p class="es-sidebar-hint">No matching games.</p>';
    clearGamePanel();
    return;
  }

  state.filteredGames.forEach((game) => {
    const row = document.createElement('div');
    row.className = 'es-game-row';
    row.textContent = game.name;
    row.addEventListener('click', () => selectGame(game));
    el.sidebarList.appendChild(row);
  });

  // Arama sırasında hâlâ listede olan bir oyun seçiliyse seçimi koru,
  // değilse (veya ilk yüklemeyse) ilk sonucu seç.
  const stillVisible = state.activeGame && state.filteredGames.includes(state.activeGame);
  selectGame(stillVisible ? state.activeGame : state.filteredGames[0]);
}

el.searchInput.addEventListener('input', (e) => applySearch(e.target.value));

// themes/default/systems_data/logo/<systemId>.svg dosyasını varsa kullanır;
// yoksa (404) sistem adı düz metin olarak kalır.
function applyThemeAssets(systemId, info) {
  const stillCurrent = () => state.systems[state.currentIndex].id === systemId;

  // Logo <img> yerine background-image kullanılıyor çünkü bazı SVG'lerin
  // iç width/height'ı yüzdelik olup viewBox fallback'i olmadığından <img>
  // olarak 0 boyutunda render olabiliyor.
  const logo = new Image();
  logo.onload = () => {
    if (!stillCurrent()) return;
    el.systemLogoFallback.classList.add('hidden');
    el.systemLogo.style.backgroundImage = `url("${logo.src}")`;
    el.systemLogo.classList.add('visible');
  };
  logo.src = `${THEME_DATA_BASE}/logo/${systemId}.svg`;
}

async function loadSystemGames(systemId) {
  if (state.cache[systemId]) return state.cache[systemId];

  const sysMeta = state.systems.find((s) => s.id === systemId);
  let games = [];

  if (sysMeta && sysMeta.hasGamelist) {
    const systemUrlBase = `/games/roms/${systemId}`;
    try {
      const xmlRes = await fetch(`${systemUrlBase}/gamelist.xml`);
      const xmlText = await xmlRes.text();
      const parsed = parseGamelist(xmlText, systemUrlBase);
      games = await filterToExistingRoms(parsed);
    } catch (e) {
      console.error('gamelist okunamadi:', e);
      games = [];
    }
  } else {
    // gamelist.xml yok — sunucu, klasörü tarayıp dosya adlarından sentetik
    // bir oyun listesi üretir (isim = dosya adı, varsa eşleşen görsel/video).
    try {
      const res = await fetch(`/api/scan-folder?system=${encodeURIComponent(systemId)}`);
      const data = await res.json();
      games = data.games || [];
    } catch (e) {
      console.error('klasor taranamadi:', e);
      games = [];
    }
  }

  const entry = { games };
  state.cache[systemId] = entry;
  return entry;
}

async function filterToExistingRoms(games) {
  const withPath = games.filter((g) => !!g.romPath);
  if (withPath.length === 0) return [];

  const paths = withPath.map((g) => g.romPath);
  const existsMap = {};

  for (let i = 0; i < paths.length; i += EXISTS_CHUNK) {
    const chunk = paths.slice(i, i + EXISTS_CHUNK);
    try {
      const res = await fetch('/api/exists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: chunk }),
      });
      Object.assign(existsMap, await res.json());
    } catch (e) {
      chunk.forEach((p) => { existsMap[p] = true; });
    }
  }

  return withPath.filter((g) => existsMap[g.romPath] === true);
}

function clearGamePanel() {
  state.activeGame = null;
  resetGameMedia();
  el.gameTitle.textContent = 'Select a game from the list';
  el.gameDesc.textContent = '';
  el.gameMeta.innerHTML = '';
  el.playBtn.disabled = true;
  el.playBtn.onclick = null;
}

// Video/görsel alanını tamamen sıfırlar: önceki oyunun video event
// handler'larını temizler, video'yu durdurup gizler, görseli de siler.
function resetGameMedia() {
  el.gameVideo.onended = null;
  el.gameVideo.onerror = null;
  el.gameVideo.pause();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  el.gameVideo.classList.remove('visible');
  el.gameMedia.style.backgroundImage = '';
  el.gameMedia.classList.remove('has-image');
  el.gameMedia.textContent = '🎮';
  window.CRTVideoEffect?.detach();
}

function showGameImage(game) {
  if (game.image) {
    el.gameMedia.style.backgroundImage = `url("${encodeUrlPath(game.image)}")`;
    el.gameMedia.textContent = '';
    el.gameMedia.classList.add('has-image');
  } else {
    el.gameMedia.style.backgroundImage = '';
    el.gameMedia.textContent = '🎮';
    el.gameMedia.classList.remove('has-image');
  }
}

function selectGame(game) {
  if (!game) { clearGamePanel(); return; }
  state.activeGame = game;
  resetGameMedia();

  const activeIdx = state.filteredGames.indexOf(game);
  Array.from(el.sidebarList.children).forEach((row, i) => {
    row.classList.toggle('active', i === activeIdx);
  });

  // Video varsa en baştan (görsel değil) doğrudan video gösterilir, bir kez
  // sonuna kadar oynar (loop yok); bittiğinde ya da yüklenemezse görsele
  // düşülür ve orada kalınır.
  if (game.video) {
    el.gameVideo.loop = false;
    el.gameVideo.onended = () => {
      window.CRTVideoEffect?.detach();
      el.gameVideo.classList.remove('visible');
      showGameImage(game);
    };
    el.gameVideo.onerror = () => {
      window.CRTVideoEffect?.detach();
      el.gameVideo.classList.remove('visible');
      showGameImage(game);
    };
    el.gameVideo.src = encodeUrlPath(game.video);
    el.gameVideo.classList.add('visible');
    el.gameVideo.play().then(() => {
      window.CRTVideoEffect?.attach(el.gameVideo);
    }).catch(() => {
      el.gameVideo.classList.remove('visible');
      showGameImage(game);
    });
  } else {
    showGameImage(game);
  }

  el.gameTitle.textContent = game.name;
  el.gameDesc.textContent = game.desc || 'No description available.';

  const info = getSystemInfo(state.systems[state.currentIndex].id);
  const items = [
    ['Rating', `<span class="stars">${ratingToStars(game.rating)}</span>`],
    ['Released', escapeHtml(formatYear(game.releaseDate))],
    ['Players', escapeHtml(game.players || '—')],
    ['Genre', escapeHtml(game.genre || '—')],
  ];
  el.gameMeta.innerHTML = items.map(([label, value]) => metaChip(label, value)).join('');

  el.playBtn.disabled = !game.romPath;
  el.playBtn.onclick = () => launchGame(game, info);
}

function metaChip(label, valueHtml) {
  return `
    <div class="meta-chip">
      <div class="meta-chip-label">${label}</div>
      <div class="meta-chip-value">${valueHtml}</div>
    </div>
  `;
}

function formatYear(rawDate) {
  if (!rawDate) return '—';
  const match = String(rawDate).match(/^(\d{4})/);
  return match ? match[1] : rawDate;
}

function ratingToStars(rating) {
  const r = Number(rating) || 0;
  const fiveScale = r <= 1 ? r * 5 : r;
  const filled = Math.max(0, Math.min(5, Math.round(fiveScale)));
  return '★'.repeat(filled) + `<span class="dim">${'★'.repeat(5 - filled)}</span>`;
}

function launchGame(game, info) {
  if (!game.romPath) return;

  suspendLauncher();

  const params = new URLSearchParams({ core: info.core, rom: game.romPath, name: game.name });
  if (info.bios) params.set('bios', `/games/bios/${info.bios.file}`);
  const features = 'width=1100,height=720,toolbar=no,location=no,menubar=no,status=no,scrollbars=no,resizable=yes';
  const playerWindow = window.open(`player.html?${params.toString()}`, 'lobby240p_player', features);

  if (!playerWindow) {
    // Popup engellenmiş olabilir — en azından launcher'ı hemen canlandır.
    resumeLauncher();
    return;
  }

  // Popup ne zaman kapanır bilemeyiz (aynı origin olsa da güvenilir bir
  // 'close' olayı yok) — .closed özelliğini yoklayarak (polling) tespit
  // ediyoruz, bu popup pencereleri için standart ve güvenilir yöntem.
  const checkClosed = setInterval(() => {
    if (playerWindow.closed) {
      clearInterval(checkClosed);
      resumeLauncher();
    }
  }, 500);
}

// CD tabanlı ağır oyunlarda EmulatorJS'in mümkün olan en fazla CPU/GPU'ya
// sahip olması için: preview videosunu durdurur, CRT shader'ı ve onun
// requestAnimationFrame döngüsünü tamamen kapatır, video elemanını
// bellekten ayırır (src="" + load()).
function suspendLauncher() {
  el.gameVideo.pause();
  window.CRTVideoEffect?.detach();
  el.gameVideo.removeAttribute('src');
  el.gameVideo.load();
  el.gameVideo.classList.remove('visible');
}

// Launcher'a geri dönüldüğünde (popup kapandığında veya sekme tekrar
// görünür olduğunda): hâlâ seçili olan oyun varsa video + CRT shader'ı
// sıfırdan yeniden oluşturur.
function resumeLauncher() {
  if (state.activeGame) selectGame(state.activeGame);
}

// Ek güvenlik ağı: kullanıcı popup'a değil de bambaşka bir sekmeye/uygulamaya
// geçse bile, launcher görünür değilken ağır işleri durdurur; geri
// dönüldüğünde tazeler.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendLauncher();
  } else {
    resumeLauncher();
  }
});

// Launcher sekmesi/penceresi tamamen kapatılırsa/yenilenirse de kaynaklar
// (WebGL context, video) temiz bir şekilde bırakılsın.
window.addEventListener('pagehide', suspendLauncher);
window.addEventListener('beforeunload', suspendLauncher);

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

init();
