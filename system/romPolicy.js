'use strict';

const { SYSTEM_DEFINITIONS, getSystemDefinition } = require('./js/systemDefinitions');

// Filesystem scanning is deliberately conservative. A gamelist.xml remains
// authoritative; these rules apply only when Lobby240p has to infer games from
// filenames. Unknown system IDs accept compressed archives only, which avoids
// turning documentation, patches, checksums, and disc tracks into games.
const ARCHIVES = ['.zip', '.7z'];

const EXTENSION_GROUPS = Object.freeze({
  archive: ARCHIVES,
  nes: [...ARCHIVES, '.nes', '.fds', '.unf', '.unif'],
  snes: [...ARCHIVES, '.smc', '.sfc', '.fig', '.swc', '.bs'],
  gb: [...ARCHIVES, '.gb', '.gbc', '.dmg'],
  gba: [...ARCHIVES, '.gba'],
  n64: [...ARCHIVES, '.z64', '.n64', '.v64'],
  nds: [...ARCHIVES, '.nds'],
  vb: [...ARCHIVES, '.vb', '.vboy'],
  segaMd: [...ARCHIVES, '.md', '.gen', '.smd', '.bin'],
  sega32x: [...ARCHIVES, '.32x', '.bin'],
  segaMs: [...ARCHIVES, '.sms', '.sg'],
  segaGg: [...ARCHIVES, '.gg'],
  atari2600: [...ARCHIVES, '.a26', '.bin'],
  atari5200: [...ARCHIVES, '.a52', '.bin'],
  atari7800: [...ARCHIVES, '.a78', '.bin'],
  jaguar: [...ARCHIVES, '.j64', '.jag', '.rom'],
  lynx: [...ARCHIVES, '.lnx'],
  coleco: [...ARCHIVES, '.col', '.rom', '.bin'],
  pce: [...ARCHIVES, '.pce', '.sgx'],
  ngp: [...ARCHIVES, '.ngp', '.ngc'],
  ws: [...ARCHIVES, '.ws', '.wsc'],
  c64: [...ARCHIVES, '.d64', '.d71', '.d81', '.g64', '.t64', '.tap', '.prg', '.p00', '.crt'],
  amiga: [...ARCHIVES, '.adf', '.adz', '.dms', '.ipf', '.hdf', '.lha'],
  disc: [...ARCHIVES, '.cue', '.ccd', '.chd', '.m3u', '.iso'],
  psx: [...ARCHIVES, '.cue', '.ccd', '.chd', '.m3u', '.pbp', '.iso'],
  psp: [...ARCHIVES, '.iso', '.cso', '.pbp'],
  threeDs: [...ARCHIVES, '.3ds', '.cci', '.cxi', '.cia'],
});

// Exported for diagnostics/tests, but derived from the canonical definitions
// rather than maintained as a second alias table.
const SYSTEM_EXTENSION_GROUP = Object.freeze(Object.fromEntries(
  Object.entries(SYSTEM_DEFINITIONS).map(([id, definition]) => [id, definition.romPolicy]),
));

function normalizeRelativePath(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  const result = require('path').posix.normalize(normalized);
  if (
    result === '.' ||
    result === '..' ||
    result.startsWith('../') ||
    result.startsWith('/')
  ) return null;
  return result;
}

function getRomCandidatePolicy(systemId) {
  const normalizedSystemId = String(systemId || '').toLowerCase();
  const definition = getSystemDefinition(normalizedSystemId);
  const group = definition?.romPolicy || 'archive';
  const extensions = EXTENSION_GROUPS[group] || EXTENSION_GROUPS.archive;
  return Object.freeze({
    group,
    extensions: new Set(extensions),
    supportsPlaylists: extensions.includes('.m3u'),
    isFallback: !definition,
  });
}

function getExtension(filePath) {
  const normalized = normalizeRelativePath(filePath);
  if (!normalized) return '';
  const slash = normalized.lastIndexOf('/');
  const dot = normalized.lastIndexOf('.');
  return dot > slash ? normalized.slice(dot).toLowerCase() : '';
}

function parsePlaylistReferences(playlistPath, source) {
  const normalizedPlaylist = normalizeRelativePath(playlistPath);
  if (!normalizedPlaylist || typeof source !== 'string') return [];
  const playlistDir = require('path').posix.dirname(normalizedPlaylist);
  const references = [];

  for (const rawLine of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(line)) continue;
    const reference = normalizeRelativePath(
      require('path').posix.join(playlistDir === '.' ? '' : playlistDir, line),
    );
    if (reference) references.push(reference);
  }
  return references;
}

/**
 * Classify already-discovered relative file paths without altering the files.
 * readText(relativePath) is optional and used only to suppress launchable disc
 * entries explicitly referenced by an M3U playlist.
 */
function classifyRomFiles(systemId, filePaths, readText = null) {
  const policy = getRomCandidatePolicy(systemId);
  const candidates = [];
  const ignored = [];

  for (const filePath of filePaths) {
    const normalized = normalizeRelativePath(filePath);
    if (!normalized) {
      ignored.push({ path: String(filePath), reason: 'invalid-path' });
      continue;
    }
    if (!policy.extensions.has(getExtension(normalized))) {
      ignored.push({ path: normalized, reason: 'unsupported-extension' });
      continue;
    }
    candidates.push(normalized);
  }

  if (!policy.supportsPlaylists || typeof readText !== 'function') {
    return { romFiles: candidates, ignored, policy };
  }

  const byLowerPath = new Map();
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    const matches = byLowerPath.get(key) || [];
    matches.push(candidate);
    byLowerPath.set(key, matches);
  }

  const playlistMembers = new Set();
  for (const candidate of candidates) {
    if (getExtension(candidate) !== '.m3u') continue;
    let source;
    try {
      source = readText(candidate);
    } catch (error) {
      continue; // A broken playlist remains visible rather than hiding discs.
    }
    for (const reference of parsePlaylistReferences(candidate, source)) {
      const matches = byLowerPath.get(reference.toLowerCase());
      if (matches?.length === 1 && matches[0] !== candidate) playlistMembers.add(matches[0]);
    }
  }

  const romFiles = candidates.filter((candidate) => !playlistMembers.has(candidate));
  for (const candidate of playlistMembers) {
    ignored.push({ path: candidate, reason: 'playlist-member' });
  }
  return { romFiles, ignored, policy };
}

module.exports = {
  EXTENSION_GROUPS,
  SYSTEM_EXTENSION_GROUP,
  getRomCandidatePolicy,
  parsePlaylistReferences,
  classifyRomFiles,
};
