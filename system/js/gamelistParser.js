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

// Turns a filesystem path (e.g. a file name containing "%") into a real,
// valid browser URL. The raw (unencoded) paths returned by resolveMediaPath
// go both to /api/exists (which needs them unencoded) and to <img>/<video>
// src (which needs them encoded), so encoding is a separate step applied
// only where a path is actually assigned to a URL.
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
    throw new Error('gamelist.xml parse error: ' + parserError.textContent);
  }

  // A 200 response containing an HTML error page or unrelated XML is not an
  // empty gamelist. Treat the expected root element as part of the data
  // contract so the launcher can offer filesystem-scan recovery instead of
  // showing a misleading empty system.
  if (!doc.documentElement || doc.documentElement.tagName !== 'gameList') {
    throw new Error('gamelist.xml does not contain the expected <gameList> root');
  }

  const gameNodes = Array.from(doc.querySelectorAll('gameList > game'));

  return gameNodes.map((node) => {
    const rawPath = textOf(node, 'path');
    const rawImage = textOf(node, 'image');
    const rawVideo = textOf(node, 'video');
    const rawThumbnail = textOf(node, 'thumbnail');
    const rawMarquee = textOf(node, 'marquee');

    return {
      name: textOf(node, 'name') || (rawPath.split('/').pop() || 'Untitled Game'),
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
