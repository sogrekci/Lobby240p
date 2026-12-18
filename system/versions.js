// Versions of Lobby240p itself (1.1, one-click updates). The folder the user
// unpacked holds a version in system/; an update goes beside EmulatorJS, into
//
//   runtime/lobby240p/<version>/      system/, CHANGELOG.md, guide/ …
//   runtime/lobby240p/<version>/installed.json   written last: it is whole
//   runtime/lobby240p/current.txt     the version to start ("1.2.0")
//
// system/start.js starts the chosen version, and that version's server finds
// the data folders (games/, settings/, saves/, runtime/) in the unpacked
// folder. An update never changes the unpacked folder's own start.js, so
// these names, and the exit codes below, must stay as they are.

const fs = require('fs');
const path = require('path');
const { isPathSymlinkFree } = require('./pathSafety');
const { parseChangelog } = require('./aboutInfo');

const VERSIONS_DIR = 'lobby240p';
const CURRENT_FILE = 'current.txt';
const INSTALLED_FILE = 'installed.json';
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

// What the server's exit code asks of start.js (any other: stop).
const EXIT_RESTART = 75;
const EXIT_PORT_IN_USE = 76;

function isVersion(version) {
  return typeof version === 'string' && VERSION_PATTERN.test(version);
}

// Negative when a is older than b.
function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function versionDir(root, version) {
  return path.join(root, 'runtime', VERSIONS_DIR, version);
}

// The unpacked folder, from the folder of the running version: itself, or
// for runtime/lobby240p/<version>/ the folder that runtime/ is in.
function rootFor(appDir) {
  const versions = path.dirname(appDir);
  const runtime = path.dirname(versions);
  const root = path.dirname(runtime);
  return isVersion(path.basename(appDir)) && path.basename(versions) === VERSIONS_DIR
    && path.basename(runtime) === 'runtime' && fs.existsSync(path.join(root, 'system', 'start.js'))
    ? root : appDir;
}

function readText(file, maxBytes) {
  try {
    const stats = fs.lstatSync(file);
    return stats.isFile() && stats.size <= maxBytes ? fs.readFileSync(file, 'utf8') : null;
  } catch (error) {
    return null;
  }
}

// The version a folder's CHANGELOG.md names, or null.
function versionOf(appDir) {
  const changelog = readText(path.join(appDir, 'CHANGELOG.md'), 2 * 1024 * 1024);
  return changelog === null ? null : parseChangelog(changelog).find((release) => release.version)?.version || null;
}

// An installed version that can be started: whole, and no link on the way.
function isInstalled(root, version) {
  if (!isVersion(version)) return false;
  const dir = versionDir(root, version);
  return [INSTALLED_FILE, path.join('system', 'server.js')].every((name) => {
    const file = path.join(dir, name);
    return isPathSymlinkFree(root, file) && fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;
  });
}

// The versions in runtime/lobby240p/, oldest first: [{ version, whole }]. A
// folder that is not whole is what an interrupted update left.
function installedVersions(root) {
  const dir = path.join(root, 'runtime', VERSIONS_DIR);
  if (!isPathSymlinkFree(root, dir)) return [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    return [];
  }
  return entries.filter((entry) => entry.isDirectory() && isVersion(entry.name))
    .map((entry) => ({ version: entry.name, whole: isInstalled(root, entry.name) }))
    .sort((a, b) => compareVersions(a.version, b.version));
}

// The version to start: the chosen one, or null for the folder's own. The
// folder's own also wins when it is not older (a newer ZIP was unpacked
// since) and always in a git clone.
function chosenVersion(root) {
  if (fs.existsSync(path.join(root, '.git'))) return null;
  const file = path.join(root, 'runtime', VERSIONS_DIR, CURRENT_FILE);
  const chosen = isPathSymlinkFree(root, file) ? readText(file, 100)?.trim() : null;
  if (!isInstalled(root, chosen)) return null;
  const own = versionOf(root);
  return own && compareVersions(chosen, own) <= 0 ? null : chosen;
}

// What to start in place of a version that did not start: the newest
// installed one before it, or null for the folder's own.
function versionBefore(root, version) {
  const own = versionOf(root);
  return installedVersions(root).filter((entry) => entry.whole).map((entry) => entry.version)
    .filter((entry) => compareVersions(entry, version) < 0 && (!own || compareVersions(entry, own) > 0))
    .at(-1) || null;
}

module.exports = {
  VERSIONS_DIR,
  CURRENT_FILE,
  INSTALLED_FILE,
  EXIT_RESTART,
  EXIT_PORT_IN_USE,
  isVersion,
  compareVersions,
  versionDir,
  rootFor,
  versionOf,
  isInstalled,
  installedVersions,
  chosenVersion,
  versionBefore,
};
