// Lobby240p portable server
// Zero npm dependencies — only Node's built-in modules.
// This file lives in <project root>/system/. It serves the whole project
// root folder (system/ + games/) as static web root, and exposes a tiny
// JSON API so the frontend can discover which systems exist under
// games/roms without ever needing a database. The root folder can be
// renamed/moved freely — nothing here refers to it by name.
//
// Run with:  node server.js
// Then open: http://localhost:8080/

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;

// server.js lives in <project root>/system/, so the project root
// (containing both system/ and games/) is one level up — computed
// relative to this file, never hardcoded by name.
const ARCHIVE_ROOT = path.resolve(__dirname, '..');
const ROMS_DIR = path.join(ARCHIVE_ROOT, 'games', 'roms');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed',
};

// Gerçek HTTP istek URL'leri (req.url) tarayıcı tarafından yüzde-kodlanmış
// olur, bu yüzden çözülmeleri gerekir. Ama /api/exists'e POST edilen yollar
// (gamelist.xml'den gelen düz dosya adları) hiç URL-encode edilmemiştir —
// içlerinde tek başına bir "%" (ör. "100% Complete Hack.zip") geçtiğinde
// decodeURIComponent bunu geçersiz bir kaçış dizisi sanıp hata fırlatır.
// Bu yüzden iki ayrı fonksiyon var: biri decode eder (safeJoin), diğeri
// etmez (safeJoinRaw). safeJoin ayrıca kendi decode hatasını da yutar ki
// hatalı/beklenmedik bir istek asla tüm sunucuyu çökertmesin.
function safeJoin(root, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath.split('?')[0]);
  } catch (e) {
    return null; // hatalı yüzde-kodlama — 403/404 dönülsün, çökme
  }
  const target = path.normalize(path.join(root, decoded));
  if (!target.startsWith(root)) return null; // path traversal engeli
  return target;
}

function safeJoinRaw(root, rawPath) {
  const target = path.normalize(path.join(root, String(rawPath || '')));
  if (!target.startsWith(root)) return null; // path traversal engeli
  return target;
}

// gamelist.xml'i olmayan sistemler için: dosya sistemini tarayarak "sentetik"
// bir oyun listesi oluşturuyoruz. Bir klasör adının sadece [a-zA-Z0-9_.-]
// içermesini şart koşuyoruz (query param olarak geldiği için ekstra temkinli).
const SAFE_SYSTEM_ID = /^[a-zA-Z0-9_.-]+$/;

// media/ klasörünü atlayarak bir sistem klasörünü (ve içindeki alt
// klasörleri, ör. "romlar/" veya "roms/") sınırlı bir derinliğe kadar tarar,
// gamelist.xml dışındaki tüm dosyaları ROM adayı olarak toplar.
function findRomFiles(dir, maxDepth = 4) {
  const results = [];
  function walk(currentDir, relPrefix, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (entry.name.toLowerCase() === 'media') continue;
        walk(path.join(currentDir, entry.name), relPrefix + entry.name + '/', depth + 1);
      } else if (entry.isFile()) {
        if (entry.name.toLowerCase() === 'gamelist.xml') continue;
        results.push(relPrefix + entry.name);
      }
    }
  }
  walk(dir, '', 0);
  return results;
}

// media/images ve media/videos altındaki dosyaları, uzantısız dosya adına
// (küçük harfe çevrilmiş) göre eşleyen birer sözlük döner.
function buildMediaIndex(systemDir) {
  const index = { images: {}, videos: {} };
  for (const [key, folder] of [['images', 'images'], ['videos', 'videos']]) {
    const dirPath = path.join(systemDir, 'media', folder);
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch (e) {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const base = path.parse(entry.name).name.toLowerCase();
      index[key][base] = entry.name;
    }
  }
  return index;
}

function scanFolder(req, res, systemId) {
  if (!SAFE_SYSTEM_ID.test(systemId)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'gecersiz sistem id' }));
  }

  const systemDir = path.join(ROMS_DIR, systemId);
  if (!fs.existsSync(systemDir) || !fs.statSync(systemDir).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'sistem klasoru bulunamadi' }));
  }

  const romFiles = findRomFiles(systemDir);
  const media = buildMediaIndex(systemDir);

  const games = romFiles.map((relPath) => {
    const baseName = path.parse(relPath).name;
    const baseKey = baseName.toLowerCase();
    const image = media.images[baseKey]
      ? `/games/roms/${systemId}/media/images/${media.images[baseKey]}`
      : null;
    const video = media.videos[baseKey]
      ? `/games/roms/${systemId}/media/videos/${media.videos[baseKey]}`
      : null;

    return {
      name: baseName,
      romPath: `/games/roms/${systemId}/${relPath}`,
      image,
      video,
      desc: null,
      rating: null,
      releaseDate: null,
      developer: null,
      publisher: null,
      genre: null,
      players: null,
    };
  });

  games.sort((a, b) => a.name.localeCompare(b.name));

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ games }));
}

function listSystems(req, res) {
  fs.readdir(ROMS_DIR, { withFileTypes: true }, (err, entries) => {
    if (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([]));
    }
    const systems = entries
      .filter((e) => e.isDirectory())
      .map((e) => {
        const systemDir = path.join(ROMS_DIR, e.name);
        const gamelistPath = path.join(systemDir, 'gamelist.xml');
        const hasGamelist = fs.existsSync(gamelistPath);
        // gamelist.xml yoksa, en azından bir ROM dosyası var mı diye hızlıca
        // bak — bu sistemin listede hiç görünmeyeceği yerine, dosya adından
        // türetilmiş bir listeyle gösterilmesini sağlar.
        const hasGames = hasGamelist || findRomFiles(systemDir).length > 0;
        return { id: e.name, hasGamelist, hasGames };
      });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(systems));
  });
}

function serveStatic(req, res, filePath) {
  fs.stat(filePath, (err, stats) => {
    try {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('404 Not Found: ' + req.url);
      }

      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME[ext] || 'application/octet-stream';
      const range = req.headers.range;

      // player.html: SharedArrayBuffer (ve dolayısıyla EJS_threads, ör.
      // PSP çekirdeği için gerekli) için Cross-Origin-Opener-Policy /
      // Cross-Origin-Embedder-Policy header'ları şart. Sadece bu sayfada
      // gönderiyoruz — index.html'in buna ihtiyacı yok, gereksiz yere
      // tüm siteyi kısıtlamayalım.
      const isPlayerPage = path.basename(filePath).toLowerCase() === 'player.html';
      const crossOriginHeaders = isPlayerPage
        ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
        : {};

      // Range support matters for smooth video preview scrubbing.
      if (range && (ext === '.mp4' || ext === '.webm')) {
        const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
        const start = parseInt(startStr, 10);
        const end = endStr ? parseInt(endStr, 10) : stats.size - 1;
        const chunkSize = end - start + 1;

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stats.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': mime,
          ...crossOriginHeaders,
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stats.size,
        'Accept-Ranges': 'bytes',
        ...crossOriginHeaders,
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (e) {
      console.error('Statik dosya sunumu hatasi:', e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('500 Internal Server Error');
    }
  });
}

function checkExists(req, res) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    try {
      let paths = [];
      try {
        paths = JSON.parse(body).paths || [];
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'gecersiz JSON govde' }));
      }

      const result = {};
      for (const p of paths) {
        const filePath = safeJoinRaw(ARCHIVE_ROOT, p);
        result[p] = !!(filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile());
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch (err) {
      console.error('/api/exists hatasi:', err);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'sunucu hatasi' }));
    }
  });
}

const server = http.createServer((req, res) => {
  try {
    if (req.url === '/' || req.url === '') {
      res.writeHead(302, { Location: '/system/' });
      return res.end();
    }

    if (req.url === '/api/systems') {
      return listSystems(req, res);
    }

    // Minimal test arşivleri için: gamelist.xml'deki her girdinin ROM dosyası
    // diskte gerçekten var mı diye toplu kontrol. Client, bulunamayanları
    // sessizce listeden eler.
    if (req.url === '/api/exists' && req.method === 'POST') {
      return checkExists(req, res);
    }

    // gamelist.xml'i olmayan sistemler için: klasörü tarayarak dosya
    // adlarından sentetik bir oyun listesi üretir.
    if (req.url.startsWith('/api/scan-folder')) {
      const params = new URLSearchParams(req.url.split('?')[1] || '');
      return scanFolder(req, res, params.get('system') || '');
    }

    let urlPath = req.url;
    if (urlPath.endsWith('/')) urlPath += 'index.html';

    const filePath = safeJoin(ARCHIVE_ROOT, urlPath);
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('403 Forbidden');
    }

    serveStatic(req, res, filePath);
  } catch (err) {
    console.error('Istek isleme hatasi (sunucu calismaya devam ediyor):', err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('500 Internal Server Error');
  }
});

// Son çare güvenlik ağı: başka hiçbir try/catch'in yakalayamadığı bir hata
// (ör. bir async callback içinde) olursa bile süreç tamamen çökmesin —
// sadece logla ve sunucuyu ayakta tut.
process.on('uncaughtException', (err) => {
  console.error('Beklenmeyen hata (sunucu calismaya devam ediyor):', err);
});

server.listen(PORT, () => {
  console.log(`Lobby240p sunucusu calisiyor: http://localhost:${PORT}/`);
  console.log(`Arsiv koku: ${ARCHIVE_ROOT}`);
});
