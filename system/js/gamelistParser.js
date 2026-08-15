// Parses an EmulationStation-style gamelist.xml using the browser's native
// DOMParser — no external XML library needed.
//
// systemUrlBase: the URL path to the system's folder, e.g. "/games/roms/nes/"
// Relative paths inside gamelist.xml (./media/images/foo.png, ./romlar/foo.zip)
// are resolved against this base so <img> and <video> tags just work.

function resolveMediaPath(rawPath, systemUrlBase) {
  if (!rawPath) return null;
  let p = rawPath.trim();
  if (p.startsWith('~')) {
    // ES sometimes writes home-relative paths; we can't resolve these
    // reliably from the browser, so drop them rather than guess wrong.
    return null;
  }
  p = p.replace(/^\.\//, '');
  return systemUrlBase.replace(/\/$/, '') + '/' + p;
}

// Bir dosya sistemi yolunu (ör. içinde "%" geçen bir dosya adı) gerçek,
// geçerli bir tarayıcı URL'ine çevirir. resolveMediaPath'in döndürdüğü
// ham (encode edilmemiş) yollar hem /api/exists'e (encode edilmemiş hali
// gerekiyor) hem de <img>/<video> src'sine (encode edilmiş hali gerekiyor)
// gittiği için, encoding'i burada ayrı bir adım olarak, sadece gerçekten
// bir URL'e atanacağı yerde uyguluyoruz.
function encodeUrlPath(rawPath) {
  if (!rawPath) return rawPath;
  return rawPath.split('/').map(encodeURIComponent).join('/');
}

function textOf(node, tag) {
  const el = node.querySelector(tag);
  return el ? el.textContent.trim() : '';
}

function parseGamelist(xmlString, systemUrlBase) {
  const doc = new DOMParser().parseFromString(xmlString, 'application/xml');

  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error('gamelist.xml parse hatasi: ' + parserError.textContent);
  }

  // A 200 response containing an HTML error page or unrelated XML is not an
  // empty gamelist. Treat the expected root element as part of the data
  // contract so the launcher can offer filesystem-scan recovery instead of
  // showing a misleading empty system.
  if (!doc.documentElement || doc.documentElement.tagName !== 'gameList') {
    throw new Error('gamelist.xml beklenen <gameList> kokunu icermiyor');
  }

  const gameNodes = Array.from(doc.querySelectorAll('gameList > game'));

  return gameNodes.map((node) => {
    const rawPath = textOf(node, 'path');
    const rawImage = textOf(node, 'image');
    const rawVideo = textOf(node, 'video');
    const rawThumbnail = textOf(node, 'thumbnail');
    const rawMarquee = textOf(node, 'marquee');

    return {
      name: textOf(node, 'name') || (rawPath.split('/').pop() || 'Isimsiz Oyun'),
      desc: textOf(node, 'desc'),
      romPath: resolveMediaPath(rawPath, systemUrlBase),
      image: resolveMediaPath(rawImage, systemUrlBase),
      video: resolveMediaPath(rawVideo, systemUrlBase),
      thumbnail: resolveMediaPath(rawThumbnail, systemUrlBase),
      marquee: resolveMediaPath(rawMarquee, systemUrlBase),
      rating: parseFloat(textOf(node, 'rating')) || 0,
      releaseDate: textOf(node, 'releasedate'),
      developer: textOf(node, 'developer'),
      publisher: textOf(node, 'publisher'),
      genre: textOf(node, 'genre'),
      players: textOf(node, 'players'),
    };
  });
}
