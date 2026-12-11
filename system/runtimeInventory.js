'use strict';

// Inventory of the EmulatorJS runtimes in runtime/emulatorjs/<version>/.
//
// A version folder is recognized when its name is a supported 4.x version and
// it contains loader.js. When Lobby240p ships a manifest for that version
// (system/data/emulatorjs/<version>.json), the files present are checked
// against the manifest's SHA-256 values. The result is remembered in
// runtime/emulatorjs/<version>.verified.json (size + mtime per file), so later
// listings only re-hash files that changed.
//
// Labels:
//   reference   the reference version, every present file verified
//   verified    another version with a manifest, every present file verified
//   incomplete  manifest exists but a shared file is missing or wrong, or a
//               core is only partly present / has a wrong file
//   unverified  no manifest (installed by hand)
// A version may hold only some cores ("only my systems"); a core counts as
// installed when every file the manifest lists for it is present and valid.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const runtimeApi = require('./js/emulatorjsRuntime');
const { isPathSymlinkFree } = require('./pathSafety');

const MANIFEST_FORMAT = 1;

function createRuntimeInventory({ runtimeDir, manifestDir, dataStore, trustRoot = path.dirname(runtimeDir) }) {
  const emulatorJsDir = path.join(runtimeDir, 'emulatorjs');
  const manifestCache = new Map();

  function loadManifest(version) {
    if (!runtimeApi.isValidVersion(version)) return null;
    if (manifestCache.has(version)) return manifestCache.get(version);
    let manifest = null;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(manifestDir, `${version}.json`), 'utf8'));
      if (parsed.format === MANIFEST_FORMAT && parsed.version === version && Array.isArray(parsed.files) &&
          parsed.systems && typeof parsed.systems === 'object') {
        manifest = parsed;
      }
    } catch (error) {
      manifest = null;
    }
    manifestCache.set(version, manifest);
    return manifest;
  }

  // Versions Lobby240p can download and verify (a manifest ships for them).
  function manifestVersions() {
    let entries = [];
    try {
      entries = fs.readdirSync(manifestDir);
    } catch (error) {
      return [];
    }
    return entries
      .map((name) => name.replace(/\.json$/, ''))
      .filter((version) => loadManifest(version))
      .sort(compareVersions);
  }

  function lstatOrNull(target) {
    try {
      return fs.lstatSync(target);
    } catch (error) {
      return null;
    }
  }

  // Walks a version folder without following symlinks.
  function listFiles(versionDir) {
    const files = new Map();
    function walk(dir, prefix) {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch (error) {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, relative);
        else if (entry.isFile()) {
          const stats = fs.statSync(full);
          files.set(relative, { size: stats.size, mtimeMs: Math.trunc(stats.mtimeMs), full });
        }
      }
    }
    walk(versionDir, '');
    return files;
  }

  function hashFile(file) {
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      let read;
      while ((read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, read));
    } finally {
      fs.closeSync(fd);
    }
    return hash.digest('hex');
  }

  function readRecord(version) {
    try {
      const text = dataStore.readText('runtime', `emulatorjs/${version}.verified.json`);
      const record = text ? JSON.parse(text) : null;
      return record && record.version === version && record.files && typeof record.files === 'object' ? record : null;
    } catch (error) {
      return null;
    }
  }

  function writeRecord(version, files) {
    try {
      dataStore.writeText('runtime', `emulatorjs/${version}.verified.json`,
        `${JSON.stringify({ version, updated: new Date().toISOString(), files }, null, 1)}\n`);
    } catch (error) {
      // The record is a cache; without it the next listing hashes again.
    }
  }

  // Checks present files against the manifest, re-hashing only files whose
  // size or mtime changed since the last verification.
  function verifyAgainstManifest(version, manifest, present) {
    const record = readRecord(version);
    const nextRecord = {};
    const results = new Map(); // path -> 'ok' | 'missing' | 'wrong'
    let changed = false;
    for (const expected of manifest.files) {
      const file = present.get(expected.path);
      if (!file) {
        results.set(expected.path, 'missing');
        continue;
      }
      if (file.size !== expected.size) {
        results.set(expected.path, 'wrong');
        continue;
      }
      const remembered = record?.files?.[expected.path];
      let ok;
      if (remembered && remembered.size === file.size && remembered.mtimeMs === file.mtimeMs &&
          remembered.sha256 === expected.sha256) {
        ok = true;
      } else {
        ok = hashFile(file.full) === expected.sha256;
        changed = true;
      }
      results.set(expected.path, ok ? 'ok' : 'wrong');
      if (ok) nextRecord[expected.path] = { size: file.size, mtimeMs: file.mtimeMs, sha256: expected.sha256 };
    }
    if (changed || !record || Object.keys(record.files).length !== Object.keys(nextRecord).length) {
      writeRecord(version, nextRecord);
    }
    return results;
  }

  function describeVersion(version) {
    const versionDir = path.join(emulatorJsDir, version);
    const present = listFiles(versionDir);
    const bytes = [...present.values()].reduce((sum, file) => sum + file.size, 0);
    const manifest = loadManifest(version);

    if (!manifest) {
      const cores = [...new Set([...present.keys()]
        .map((file) => /^cores\/([a-z0-9_]+?)(?:-thread)?(?:-legacy)?-wasm\.data$/.exec(file)?.[1])
        .filter(Boolean))].sort();
      // Without a manifest the shared files cannot be checked; loader.js exists.
      return { version, label: 'unverified', bytes, sharedComplete: true, cores, issues: [] };
    }

    const results = verifyAgainstManifest(version, manifest, present);
    const issues = [];
    for (const file of manifest.files.filter((entry) => !entry.core)) {
      const status = results.get(file.path);
      if (status !== 'ok') issues.push(`${file.path}: ${status}`);
    }
    const sharedComplete = issues.length === 0;
    const cores = [];
    for (const core of manifest.cores) {
      const coreFiles = manifest.files.filter((entry) => entry.core === core);
      const statuses = coreFiles.map((entry) => results.get(entry.path));
      if (statuses.every((status) => status === 'ok')) cores.push(core);
      else if (statuses.some((status) => status !== 'missing')) {
        coreFiles.forEach((entry, index) => {
          if (statuses[index] !== 'ok') issues.push(`${entry.path}: ${statuses[index]}`);
        });
      }
    }
    const label = issues.length > 0
      ? 'incomplete'
      : version === runtimeApi.REFERENCE_VERSION ? 'reference' : 'verified';
    return { version, label, bytes, sharedComplete, cores, issues };
  }

  // Installed versions, newest first.
  function listInstalled() {
    // runtime/ and runtime/emulatorjs/ that are links are not followed, as
    // static serving refuses them (security.md).
    if (!isPathSymlinkFree(trustRoot, emulatorJsDir)) return [];
    let entries = [];
    try {
      entries = fs.readdirSync(emulatorJsDir, { withFileTypes: true });
    } catch (error) {
      return [];
    }
    return entries
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && runtimeApi.isValidVersion(entry.name))
      .filter((entry) => lstatOrNull(path.join(emulatorJsDir, entry.name, 'loader.js'))?.isFile())
      .map((entry) => describeVersion(entry.name))
      .sort((a, b) => compareVersions(b.version, a.version));
  }

  return Object.freeze({ loadManifest, manifestVersions, listInstalled, describeVersion });
}

function compareVersions(a, b) {
  const parse = (version) => {
    const [core, pre] = version.split('-');
    return { parts: core.split('.').map(Number), pre: pre || null };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    if (left.parts[i] !== right.parts[i]) return left.parts[i] - right.parts[i];
  }
  if (left.pre === right.pre) return 0;
  if (left.pre === null) return 1;
  if (right.pre === null) return -1;
  return left.pre < right.pre ? -1 : 1;
}

module.exports = { MANIFEST_FORMAT, createRuntimeInventory, compareVersions };
