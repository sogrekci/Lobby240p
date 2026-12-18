'use strict';

// What a release's ZIP (Lobby240p-X.Y.Z.zip, docs/maintenance.md) must hold.
// The maintainer's signing tool refuses to sign anything else, and the
// one-click update (appUpdater.js) to unpack anything else. Installed copies
// ask for NEEDED_FILES with the code they have, so the tool alone asks for
// more (START_SCRIPTS: an update does not use them, a first download does).

const { parseChangelog } = require('./aboutInfo');
const { listZip, readZipMember } = require('./zipReader');

const NEEDED_FILES = Object.freeze(['CHANGELOG.md', 'system/start.js', 'system/server.js', 'system/index.html']);
const START_SCRIPTS = Object.freeze(['start.command', 'start.sh', 'start.bat']);
// Far above a real package (about 760 files, 25 MB).
const MAX_FILES = 10000;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;

function packageName(version) {
  return `Lobby240p-${version}.zip`;
}

// The package's files, [{ path, member }], with paths inside its folder.
// Throws an Error that says why it is not the package of this version.
function packageFiles(version, zipFile) {
  const prefix = `Lobby240p-${version}/`;
  const members = listZip(zipFile);
  const stray = members.find((member) => !member.name.startsWith(prefix));
  if (stray) throw new Error(`${stray.name} is not in ${prefix}`);
  const files = members.filter((member) => !member.directory)
    .map((member) => ({ path: member.name.slice(prefix.length), member }));
  if (files.length > MAX_FILES || files.some(({ member }) => member.size > MAX_FILE_BYTES)
      || files.reduce((sum, { member }) => sum + member.size, 0) > MAX_TOTAL_BYTES) {
    throw new Error('it is too large');
  }
  for (const name of NEEDED_FILES) {
    if (!files.some((file) => file.path === name)) throw new Error(`${name} is missing`);
  }
  const changelog = readZipMember(zipFile, files.find((file) => file.path === 'CHANGELOG.md').member);
  const named = parseChangelog(changelog.toString('utf8')).find((release) => release.version)?.version;
  if (named !== version) throw new Error(`its CHANGELOG.md names version ${named || '(none)'}`);
  return files;
}

module.exports = { START_SCRIPTS, packageName, packageFiles };
