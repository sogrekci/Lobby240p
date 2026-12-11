'use strict';

// Path-safety helpers shared by the HTTP server and the data store. Lexical
// containment (isPathContained / safeJoin / safeJoinRaw) and physical
// containment (isPathSymlinkFree) are separate boundaries; both are needed.

const fs = require('fs');
const path = require('path');

// Real HTTP request URLs (req.url) are percent-encoded by the browser, so
// they must be decoded. Paths POSTed to /api/exists (plain file names taken
// from gamelist.xml) were never URL-encoded — a lone "%" in them (e.g.
// "100% Complete Hack.zip") makes decodeURIComponent throw on what it thinks
// is an invalid escape sequence. That is why there are two helpers: one
// decodes (safeJoin), the other does not (safeJoinRaw). safeJoin also
// swallows its own decode error so a malformed request can never crash the
// whole server.
function isPathContained(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

// path.relative ignores case on Windows, where a folder can still be made
// case-sensitive: "games" and "GAMES" may then be two folders. A joined path
// must therefore also start with the root exactly as written.
function keepsRootSpelling(root, target) {
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target === root || target.startsWith(prefix);
}

function safeJoin(root, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath.split('?')[0]);
  } catch (e) {
    return null; // malformed percent-encoding: answer 404, never crash
  }
  const target = path.normalize(path.join(root, decoded));
  if (!isPathContained(root, target) || !keepsRootSpelling(root, target)) return null; // blocks path traversal
  return target;
}

function safeJoinRaw(root, rawPath) {
  const target = path.normalize(path.join(root, String(rawPath || '')));
  if (!isPathContained(root, target) || !keepsRootSpelling(root, target)) return null; // blocks path traversal
  return target;
}

// Lexical containment and physical containment are separate boundaries.
// Lobby240p deliberately rejects every symlink component below a served or
// scanned root. This is simpler than following links, prevents outside-root
// targets and loops, and behaves consistently for files and directories.
function isPathSymlinkFree(root, target) {
  if (!isPathContained(root, target)) return false;
  const relative = path.relative(root, target);
  if (relative === '') return true;

  let current = root;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    let stats;
    try {
      stats = fs.lstatSync(current);
    } catch (error) {
      return false;
    }
    if (stats.isSymbolicLink()) return false;
  }

  // realpath adds a portable physical-containment check for platforms where
  // reparse-point details may differ from ordinary POSIX symlinks.
  try {
    const realRoot = fs.realpathSync.native(root);
    const realTarget = fs.realpathSync.native(target);
    return isPathContained(realRoot, realTarget);
  } catch (error) {
    return false;
  }
}

function hasHiddenPathSegment(root, target) {
  const relative = path.relative(root, target);
  return relative.split(path.sep).some((segment) => segment.startsWith('.'));
}

module.exports = {
  isPathContained,
  safeJoin,
  safeJoinRaw,
  isPathSymlinkFree,
  hasHiddenPathSegment,
  keepsRootSpelling,
};
