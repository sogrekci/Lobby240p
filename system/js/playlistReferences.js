// The files an .m3u playlist names, read one way for both sides that need
// them: the scan (romPolicy.js), which hides the discs a playlist stands
// for, and the player (player.js), which hands those discs to EmulatorJS.
// They read it differently before the code review's part 3 ("./Disc 1.chd"
// hid the disc, and the player then refused it).
//
// One file per line, "file|label" allowed, lines starting with # ignored.
// A file is named relative to the playlist; only files in the playlist's
// folder or below it count: no URL, no absolute path, nothing reached
// through "..". "./" and "\" are accepted.
(function exposePlaylistReferences(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyPlaylistReferences = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createPlaylistReferencesApi() {
  'use strict';

  // The path without "." and ".." parts, or null when it leaves the folder.
  function insideFolder(line) {
    const parts = [];
    for (const part of line.split('/')) {
      if (part === '' || part === '.') continue;
      if (part !== '..') parts.push(part);
      else if (parts.pop() === undefined) return null;
    }
    return parts.length ? parts.join('/') : null;
  }

  // The playlist's text → the paths it names, relative to its folder.
  function parse(source) {
    if (typeof source !== 'string') return [];
    const references = [];
    for (const rawLine of source.replace(/^﻿/, '').split(/\r?\n/)) {
      const line = rawLine.split('|')[0].trim().replace(/\\/g, '/');
      if (!line || line.startsWith('#') || line.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(line)) continue;
      const reference = insideFolder(line);
      if (reference && !references.includes(reference)) references.push(reference);
    }
    return references;
  }

  return Object.freeze({ parse });
}));
