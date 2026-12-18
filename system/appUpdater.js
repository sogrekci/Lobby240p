'use strict';

// One-click updates of Lobby240p itself (1.1; SETTINGS → ABOUT). On request
// only:
//
// - check(): asks GitHub for the latest release. Only its version, date and
//   the size of its package are kept, for as long as the server runs; its
//   text and links are never used.
// - install(version): downloads that release's ZIP and its signature from
//   addresses made here, checks the signature (releaseSignature.js) before
//   anything of the ZIP is read, and unpacks it into
//   runtime/lobby240p/<version>/. installed.json, written last, marks it as
//   whole; current.txt then names it as the version to start next
//   (versions.js). The running version is not touched.
//
// A git clone is updated with git pull, never here.

const crypto = require('crypto');
const versions = require('./versions');
const { PUBLIC_KEYS, verifyRelease } = require('./releaseSignature');
const { packageName, packageFiles } = require('./releasePackage');
const { readLimited, discardBody, fetchPinned } = require('./runtimeInstaller');
const { readZipMember } = require('./zipReader');

const RELEASE_URL = 'https://api.github.com/repos/sogrekci/Lobby240p/releases/latest';
const DOWNLOAD_URL = 'https://github.com/sogrekci/Lobby240p/releases/download';
const CHECK_TIMEOUT_MS = 15000;
// The download may take long on a slow connection, but not stand still.
const STALL_TIMEOUT_MS = 30000;
const MAX_RELEASE_BYTES = 2 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 128 * 1024 * 1024;
const MAX_SIGNATURE_BYTES = 1024;
const DOWNLOADS_DIR = 'lobby240p-downloads';
// Of the package, these stay behind: the unpacked folder has its own.
const NOT_UNPACKED = /^(?:(?:games|settings|saves|runtime)\/|start\.(?:command|sh|bat)$)/;

class UpdateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'UpdateError';
    this.code = code;
  }
}

// GitHub serves a release's files from its own file servers.
function isGitHubFileServer(url) {
  return url.protocol === 'https:' && url.port === '' && url.hostname.endsWith('.githubusercontent.com');
}

// What is used of GitHub's answer: { version, date, size, oneClick }.
// oneClick: the package and its signature are both there.
function parseRelease(release) {
  const version = typeof release?.tag_name === 'string' ? release.tag_name.replace(/^v/, '') : null;
  if (!versions.isVersion(version) || release.draft !== false || release.prerelease !== false) {
    throw new UpdateError('check-failed', 'unexpected answer from GitHub');
  }
  const date = /^(\d{4}-\d{2}-\d{2})T/.exec(release.published_at)?.[1] || null;
  const asset = (name) => (Array.isArray(release.assets) ? release.assets : [])
    .find((entry) => entry?.name === name && entry.state === 'uploaded');
  const size = asset(packageName(version))?.size;
  const sized = Number.isSafeInteger(size) && size > 0 && size <= MAX_PACKAGE_BYTES;
  return { version, date, size: sized ? size : null, oneClick: sized && !!asset(`${packageName(version)}.sig`) };
}

function createAppUpdater({
  dataStore,
  root,
  about, // () => { version, git }: the running version
  fetchImpl = globalThis.fetch,
  publicKeys = PUBLIC_KEYS,
  releaseUrl = RELEASE_URL,
  downloadUrl = DOWNLOAD_URL,
  mayFollow = isGitHubFileServer,
  checkTimeoutMs = CHECK_TIMEOUT_MS,
  stallTimeoutMs = STALL_TIMEOUT_MS,
}) {
  let latest = null;
  let checking = null;
  let job = null;

  // A download left by an interrupted process is never resumed.
  try { dataStore.removeDirectory('runtime', DOWNLOADS_DIR); } catch (error) { /* nothing to clean */ }

  function jobActive() {
    return !!job && ['downloading', 'verifying', 'unpacking'].includes(job.status);
  }

  // The version that starts next time, when it is newer than the running one.
  function readyVersion() {
    const { version } = about();
    const chosen = version ? versions.chosenVersion(root) : null;
    return chosen && versions.compareVersions(chosen, version) > 0 ? chosen : null;
  }

  function status() {
    const { version, git } = about();
    let publicJob = null;
    if (job) {
      const { controller, done, ...rest } = job;
      publicJob = { ...rest };
    }
    return {
      version,
      git,
      latest: latest && { ...latest, newer: !!version && versions.compareVersions(latest.version, version) > 0 },
      ready: jobActive() ? null : readyVersion(),
      job: publicJob,
    };
  }

  // ---------- check ----------

  async function askGitHub() {
    let response;
    try {
      response = await fetchPinned(fetchImpl, releaseUrl, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Lobby240p' },
        signal: AbortSignal.timeout(checkTimeoutMs),
      });
    } catch (error) {
      throw new UpdateError('check-failed', error?.name === 'TimeoutError' ? 'GitHub did not answer in time' : 'could not reach GitHub');
    }
    if (!response.ok) {
      discardBody(response);
      throw new UpdateError('check-failed', `GitHub answered HTTP ${response.status}`);
    }
    let release;
    try {
      release = JSON.parse((await readLimited(response, MAX_RELEASE_BYTES)).toString('utf8'));
    } catch (error) {
      throw new UpdateError('check-failed', 'unexpected answer from GitHub');
    }
    latest = parseRelease(release);
  }

  function refuseHere() {
    const { version, git } = about();
    if (git) throw new UpdateError('git-clone', 'this is a git clone: git pull updates it');
    if (!version) throw new UpdateError('unknown-version', 'CHANGELOG.md names no version');
  }

  // One check at a time; a failed one keeps the last answer.
  async function check() {
    refuseHere();
    checking ||= askGitHub().finally(() => { checking = null; });
    await checking;
    return status();
  }

  // ---------- install ----------

  async function download(url, maxBytes, controller, onProgress) {
    let timer = null;
    let stalled = false;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { stalled = true; controller.abort(); }, stallTimeoutMs);
    };
    alive();
    try {
      const response = await fetchPinned(fetchImpl, url, {
        headers: { 'User-Agent': 'Lobby240p', 'Accept-Encoding': 'identity' },
        signal: controller.signal,
      }, mayFollow);
      if (!response.ok) {
        discardBody(response);
        throw new UpdateError('download-failed', `GitHub answered HTTP ${response.status}`);
      }
      return await readLimited(response, maxBytes, (bytes) => {
        alive();
        onProgress?.(bytes);
      });
    } catch (error) {
      if (stalled) throw new UpdateError('download-failed', 'the download stood still');
      if (controller.signal.aborted) throw new UpdateError('cancelled', 'the update was cancelled');
      if (error instanceof UpdateError) throw error;
      console.error('Update download failed:', error);
      throw new UpdateError('download-failed', 'the download broke off');
    } finally {
      clearTimeout(timer);
    }
  }

  // Writes the verified package's files; the event loop runs between them,
  // so Lobby240p goes on answering.
  async function unpack(current, data) {
    const { version } = current;
    const target = `${versions.VERSIONS_DIR}/${version}`;
    const zipFile = dataStore.writeFile('runtime', `${DOWNLOADS_DIR}/${packageName(version)}`, data);
    let files;
    try {
      files = packageFiles(version, zipFile).filter((file) => !NOT_UNPACKED.test(file.path));
    } catch (error) {
      throw new UpdateError('not-the-package', `this is not the package of ${version}: ${error.message}`);
    }
    dataStore.removeDirectory('runtime', target);
    current.totalFiles = files.length;
    for (const file of files) {
      dataStore.writeFile('runtime', `${target}/${file.path}`, readZipMember(zipFile, file.member));
      current.doneFiles += 1;
      await new Promise((resolve) => { setImmediate(resolve); });
    }
    dataStore.writeText('runtime', `${target}/${versions.INSTALLED_FILE}`, `${JSON.stringify({
      version, sha256: current.sha256, installedAt: new Date().toISOString(),
    }, null, 2)}\n`);
    dataStore.writeText('runtime', `${versions.VERSIONS_DIR}/${versions.CURRENT_FILE}`, `${version}\n`);
  }

  async function run(current) {
    const { version, controller } = current;
    let unpacking = false;
    try {
      const url = `${downloadUrl}/v${version}/${packageName(version)}`;
      // The signature first: without one there is nothing to download.
      const signature = (await download(`${url}.sig`, MAX_SIGNATURE_BYTES, controller)).toString('latin1');
      const data = await download(url, current.totalBytes, controller, (bytes) => { current.doneBytes = bytes; });
      current.status = 'verifying';
      current.sha256 = crypto.createHash('sha256').update(data).digest('hex');
      if (!verifyRelease({ version, sha256: current.sha256, signature }, publicKeys)) {
        throw new UpdateError('bad-signature', 'the signature is not valid, so it was not installed');
      }
      current.status = 'unpacking';
      unpacking = true;
      await unpack(current, data);
      current.status = 'done';
    } catch (error) {
      if (!(error instanceof UpdateError)) console.error('Update failed:', error);
      if (unpacking) {
        try { dataStore.removeDirectory('runtime', `${versions.VERSIONS_DIR}/${version}`); } catch (cleanError) { /* not whole: never started */ }
      }
      current.error = error instanceof UpdateError ? error.message
        : error.code === 'ENOSPC' ? 'the disk is full' : 'it could not be unpacked';
      current.status = error.code === 'cancelled' ? 'cancelled' : 'failed';
    } finally {
      try { dataStore.removeDirectory('runtime', DOWNLOADS_DIR); } catch (error) { /* retried at next start */ }
    }
  }

  // Starts the update to the release the last check found.
  function install(version) {
    refuseHere();
    if (jobActive()) throw new UpdateError('busy', 'an update is being downloaded');
    const found = status().latest;
    if (!found || found.version !== version || !found.newer) throw new UpdateError('not-found', 'check for updates first');
    if (!found.oneClick) throw new UpdateError('not-found', 'this release has no signed package');
    job = {
      version,
      status: 'downloading',
      doneBytes: 0,
      totalBytes: found.size,
      doneFiles: 0,
      totalFiles: 0,
      sha256: null,
      error: null,
      controller: new AbortController(),
    };
    job.done = run(job);
    return status();
  }

  function cancel() {
    if (job?.status === 'downloading') job.controller.abort();
    return status();
  }

  // For tests: resolves when the current job has finished.
  function whenIdle() {
    return job?.done || Promise.resolve();
  }

  return Object.freeze({ status, check, install, cancel, whenIdle });
}

module.exports = { RELEASE_URL, DOWNLOAD_URL, UpdateError, parseRelease, isGitHubFileServer, createAppUpdater };
