'use strict';

// The only place where Lobby240p writes to disk. Writes are limited to three
// dedicated data areas at the archive root — settings/, saves/ and runtime/ —
// and never touch library content under games/.
//
// Every access:
// - accepts only a known area name and a relative path inside it;
// - rejects traversal, absolute paths, NUL bytes and hidden segments;
// - rejects any symlink component between the area root and the target
//   (missing directories are created one level at a time and re-checked);
// - bounds the content size per area; and
// - writes atomically: a hidden temp file in the target directory is written,
//   flushed and renamed over the target, so an interrupted or failed write
//   leaves the previous file intact.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isPathContained } = require('./pathSafety');

const AREA_NAMES = Object.freeze(['settings', 'saves', 'runtime']);

// Upper bounds for a single file. runtime/ holds EmulatorJS cores, which are
// the largest files Lobby240p will write (Phase 4).
const AREA_MAX_BYTES = Object.freeze({
  settings: 4 * 1024 * 1024,
  saves: 64 * 1024 * 1024,
  runtime: 128 * 1024 * 1024,
});

class DataStoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DataStoreError';
    this.code = code;
  }
}

function createDataStore(archiveRoot) {
  const root = path.resolve(archiveRoot);

  function areaRoot(area) {
    if (!AREA_NAMES.includes(area)) {
      throw new DataStoreError('invalid-area', `Unknown data area: ${String(area)}`);
    }
    return path.join(root, area);
  }

  // Splits a relative path into validated segments. Both "/" and "\" are
  // treated as separators so behavior is identical on every platform.
  function parseRelativePath(relativePath) {
    if (typeof relativePath !== 'string' || relativePath.length === 0 ||
        relativePath.length > 1024 || relativePath.includes('\0')) {
      throw new DataStoreError('invalid-path', 'Invalid data path');
    }
    if (path.isAbsolute(relativePath) || /^[a-zA-Z]:/.test(relativePath) ||
        relativePath.startsWith('/') || relativePath.startsWith('\\')) {
      throw new DataStoreError('invalid-path', 'Data paths must be relative');
    }
    const segments = relativePath.split(/[\\/]/);
    for (const segment of segments) {
      if (!segment || segment === '.' || segment === '..' || segment.startsWith('.')) {
        throw new DataStoreError('invalid-path', 'Invalid data path segment');
      }
    }
    return segments;
  }

  function lstatOrNull(targetPath) {
    try {
      return fs.lstatSync(targetPath);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  // Ensures the area root exists and is a real directory, not a symlink.
  function ensureAreaRoot(area, create) {
    const dir = areaRoot(area);
    let stats = lstatOrNull(dir);
    if (!stats) {
      if (!create) return null;
      fs.mkdirSync(dir);
      stats = fs.lstatSync(dir);
    }
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new DataStoreError('unsafe-path', `Data area is not a plain directory: ${area}`);
    }
    return dir;
  }

  // Walks from the area root to the target's parent directory, rejecting any
  // symlink or non-directory component. With create=true, missing directories
  // are created one level at a time so each new level is checked as well.
  function resolveTarget(area, relativePath, create) {
    const segments = parseRelativePath(relativePath);
    const dir = ensureAreaRoot(area, create);
    if (!dir) return null;

    let current = dir;
    for (const segment of segments.slice(0, -1)) {
      current = path.join(current, segment);
      let stats = lstatOrNull(current);
      if (!stats) {
        if (!create) return null;
        fs.mkdirSync(current);
        stats = fs.lstatSync(current);
      }
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new DataStoreError('unsafe-path', 'Data path crosses a symlink or file');
      }
    }

    const target = path.join(current, segments[segments.length - 1]);
    if (!isPathContained(dir, target)) {
      throw new DataStoreError('invalid-path', 'Data path escapes its area');
    }
    // Physical containment of the parent (covers platform-specific reparse
    // points that lstat may not report as symlinks).
    const realDir = fs.realpathSync.native(dir);
    const realParent = fs.realpathSync.native(path.dirname(target));
    if (!isPathContained(realDir, realParent)) {
      throw new DataStoreError('unsafe-path', 'Data path escapes its area');
    }

    const targetStats = lstatOrNull(target);
    if (targetStats && (targetStats.isSymbolicLink() || !targetStats.isFile())) {
      throw new DataStoreError('unsafe-path', 'Data target is not a plain file');
    }
    return target;
  }

  function toBuffer(content) {
    if (Buffer.isBuffer(content)) return content;
    if (typeof content === 'string') return Buffer.from(content, 'utf8');
    throw new DataStoreError('invalid-content', 'Content must be a string or Buffer');
  }

  // secret: only the user who runs the server may read the file (not on
  // Windows, where the folder's own rights count).
  function writeFile(area, relativePath, content, { secret = false } = {}) {
    const data = toBuffer(content);
    areaRoot(area);
    if (data.length > AREA_MAX_BYTES[area]) {
      throw new DataStoreError('too-large', `Content exceeds the ${area} size limit`);
    }

    const target = resolveTarget(area, relativePath, true);
    const tempPath = path.join(
      path.dirname(target),
      `.${path.basename(target)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
    );

    let fd = null;
    try {
      fd = fs.openSync(tempPath, 'wx', secret ? 0o600 : 0o644);
      let offset = 0;
      while (offset < data.length) {
        offset += fs.writeSync(fd, data, offset, data.length - offset);
      }
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
      fs.renameSync(tempPath, target);
    } catch (error) {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch (closeError) { /* already reporting */ }
      }
      try { fs.unlinkSync(tempPath); } catch (unlinkError) { /* may not exist */ }
      throw error;
    }
    return target;
  }

  // Returns the file content as a Buffer, or null when it does not exist.
  function readFile(area, relativePath) {
    areaRoot(area);
    const target = resolveTarget(area, relativePath, false);
    if (!target) return null;
    let stats;
    try {
      stats = fs.statSync(target);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    if (stats.size > AREA_MAX_BYTES[area]) {
      throw new DataStoreError('too-large', `File exceeds the ${area} size limit`);
    }
    return fs.readFileSync(target);
  }

  function readText(area, relativePath) {
    const data = readFile(area, relativePath);
    return data === null ? null : data.toString('utf8');
  }

  function writeText(area, relativePath, text) {
    if (typeof text !== 'string') {
      throw new DataStoreError('invalid-content', 'Text content must be a string');
    }
    return writeFile(area, relativePath, text);
  }

  // Moves a file within one area (e.g. from a download folder into place).
  // Both paths get the same checks as writes; the rename is atomic on the
  // same filesystem and replaces an existing plain file.
  function moveFile(area, fromPath, toPath) {
    areaRoot(area);
    const source = resolveTarget(area, fromPath, false);
    if (!source || !lstatOrNull(source)?.isFile()) {
      throw new DataStoreError('invalid-path', 'Source file does not exist');
    }
    const target = resolveTarget(area, toPath, true);
    fs.renameSync(source, target);
    return target;
  }

  // Deletes one plain file (same checks as writes). Returns false when it
  // does not exist.
  function removeFile(area, relativePath) {
    areaRoot(area);
    const target = resolveTarget(area, relativePath, false);
    if (!target || !lstatOrNull(target)) return false;
    fs.unlinkSync(target);
    return true;
  }

  // Deletes a directory tree inside an area. The directory itself and every
  // entry are checked with lstat; symlinks are unlinked, never followed.
  // The names of the plain folders in a folder of an area ('' is the area
  // itself), without hidden ones and links; none when it is not there.
  function listDirectories(area, relativePath = '') {
    const segments = relativePath === '' ? [] : parseRelativePath(relativePath);
    let current = ensureAreaRoot(area, false);
    if (!current) return [];
    for (const segment of segments) {
      current = path.join(current, segment);
      const stats = lstatOrNull(current);
      if (!stats) return [];
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new DataStoreError('unsafe-path', 'Not a plain directory');
      }
    }
    return fs.readdirSync(current, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name);
  }

  // Removes a folder and the folders in it as far as they are empty: no file
  // goes. Returns whether the folder is gone.
  function removeEmptyDirectories(area, relativePath) {
    for (const name of listDirectories(area, relativePath)) {
      removeEmptyDirectories(area, `${relativePath}/${name}`);
    }
    try {
      fs.rmdirSync(path.join(areaRoot(area), ...parseRelativePath(relativePath)));
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      if (['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(error.code)) return false;
      throw error;
    }
  }

  function removeDirectory(area, relativePath) {
    const segments = parseRelativePath(relativePath);
    const dir = ensureAreaRoot(area, false);
    if (!dir) return false;
    let current = dir;
    for (const segment of segments) {
      current = path.join(current, segment);
      const stats = lstatOrNull(current);
      if (!stats) return false;
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new DataStoreError('unsafe-path', 'Not a plain directory');
      }
    }
    if (!isPathContained(dir, current) || current === dir) {
      throw new DataStoreError('invalid-path', 'Refusing to remove the area itself');
    }
    fs.rmSync(current, { recursive: true, force: true });
    return true;
  }

  return Object.freeze({ root, areaRoot, readFile, readText, writeFile, writeText, moveFile, removeFile, removeDirectory, removeEmptyDirectories, listDirectories });
}

module.exports = {
  AREA_NAMES,
  AREA_MAX_BYTES,
  DataStoreError,
  createDataStore,
};
