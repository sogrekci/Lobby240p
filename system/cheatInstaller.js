'use strict';

// INSTALL CHEATS (1.2): downloads the cheat files when the user asks, in one
// job, into runtime/cheats/:
//
//   console.zip   libretro's .cht files, rebuilt by them every day: there is
//                 no checksum to compare, so it is only read as text, and has
//                 to hold system folders that Lobby240p knows
//   arcade.zip    FBNeo's .ini files, from the last commit that had them (on
//                 2026-12-29 MAME's cheat.7z took their place). Fixed, so
//                 their SHA-256 is checked
//   install.json  written last: when, what, and the server's ETags: an update
//                 downloads only what has another one now
//
// The ZIPs stay ZIPs (cheatLibrary.js reads one game's file out of them). Both
// are downloaded and checked before the first takes its place, so a failure
// or a cancelled update leaves what was installed.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readLimited, discardBody, fetchPinned } = require('./runtimeInstaller');
const { readZipMember } = require('./zipReader');
const { zipSources } = require('./cheatLibrary');

const ARCADE_COMMIT = 'c72c882746580b38d8e93da27bbc41999024c08f';
// bytes: about, for the progress where the server names no size.
const SOURCES = Object.freeze({
  console: Object.freeze({
    url: 'https://buildbot.libretro.com/assets/frontend/cheats.zip',
    bytes: 39434814,
    maxBytes: 120 * 1024 * 1024,
  }),
  arcade: Object.freeze({
    url: `https://github.com/finalburnneo/FBNeo-cheats/archive/${ARCADE_COMMIT}.zip`,
    // GitHub packs a commit on a server of its own.
    from: 'https://codeload.github.com',
    bytes: 5316667,
    maxBytes: 32 * 1024 * 1024,
    version: ARCADE_COMMIT,
    sha256: '69970b29d7841550b0c96ef2a78120c3d54bca32d027906ebcaec28babc7f9c7',
  }),
});
const DIR = 'cheats';
const DOWNLOADS_DIR = 'cheats-downloads';
const STALL_TIMEOUT_MS = 30000;
const INSTALL_VERSION = 1;

class CheatInstallError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CheatInstallError';
    this.code = code;
  }
}

// Over the files' names and contents: GitHub may pack the same commit into
// other bytes tomorrow.
function contentsSha256(files) {
  const hash = crypto.createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    const { zip, member } = files.get(name);
    hash.update(`${name}\0${crypto.createHash('sha256').update(readZipMember(zip, member, { maxBytes: 8 * 1024 * 1024 })).digest('hex')}\n`);
  }
  return hash.digest('hex');
}

function createCheatInstaller({ dataStore, fetchImpl = (...args) => globalThis.fetch(...args), sources = SOURCES, stallTimeoutMs = STALL_TIMEOUT_MS }) {
  let job = null;

  // Left by an interrupted process.
  try { dataStore.removeDirectory('runtime', DOWNLOADS_DIR); } catch (error) { /* nothing to clean */ }

  const isBusy = () => job?.status === 'running' || job?.status === 'checking';

  function readInstall() {
    try {
      const install = JSON.parse(dataStore.readText('runtime', `${DIR}/install.json`));
      return install?.version === INSTALL_VERSION && Number.isSafeInteger(install.installedAt) ? install : null;
    } catch (error) {
      return null;
    }
  }

  // The installed ZIPs by name; {} when none are.
  function files() {
    if (!readInstall()) return {};
    return Object.fromEntries(Object.keys(sources).flatMap((name) => {
      const file = path.join(dataStore.areaRoot('runtime'), DIR, `${name}.zip`);
      return fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ? [[name, file]] : [];
    }));
  }

  // What an install downloads: a fixed source that is there already stays.
  function wanted() {
    const install = readInstall();
    const there = files();
    return Object.keys(sources).filter((name) => !there[name] || !sources[name].version || install.sources?.[name] !== sources[name].version);
  }

  function status() {
    const install = readInstall();
    let current = null;
    if (job) {
      const { controller, done, ...rest } = job;
      current = rest;
    }
    return {
      installed: install && { installedAt: install.installedAt },
      job: current,
      downloadBytes: wanted().reduce((sum, name) => sum + sources[name].bytes, 0),
    };
  }

  // Null when the server says that the installed file is its newest.
  async function download(name, current, etag) {
    const { url, from, maxBytes } = sources[name];
    const { controller } = current;
    let timer = null;
    let stalled = false;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { stalled = true; controller.abort(); }, stallTimeoutMs);
    };
    alive();
    try {
      const response = await fetchPinned(fetchImpl, url, {
        headers: { 'User-Agent': 'Lobby240p', 'Accept-Encoding': 'identity', ...(etag ? { 'If-None-Match': etag } : {}) },
        signal: controller.signal,
      }, (next) => next.origin === from);
      if (etag && response.status === 304) {
        discardBody(response);
        current.sizes[name] = 0;
        return null;
      }
      if (!response.ok) {
        discardBody(response);
        throw new CheatInstallError('download-failed', `${new URL(url).hostname} answered HTTP ${response.status}`);
      }
      const size = Number(response.headers?.get?.('content-length'));
      if (size > 0 && size <= maxBytes) current.sizes[name] = size;
      const before = current.doneBytes;
      const data = await readLimited(response, maxBytes, (bytes) => {
        alive();
        current.doneBytes = before + bytes;
        current.totalBytes = Math.max(current.doneBytes, Object.values(current.sizes).reduce((sum, bytesOf) => sum + bytesOf, 0));
      });
      current.sizes[name] = data.length;
      const tag = response.headers?.get?.('etag');
      return { data, etag: typeof tag === 'string' && tag.length <= 200 ? tag : null };
    } catch (error) {
      if (stalled) throw new CheatInstallError('download-failed', 'the download stood still');
      if (controller.signal.aborted) throw new CheatInstallError('cancelled', 'cancelled');
      if (error instanceof CheatInstallError) throw error;
      console.error('Cheats download failed:', error);
      throw new CheatInstallError('download-failed', 'the download broke off');
    } finally {
      clearTimeout(timer);
    }
  }

  function check(name, file) {
    let found;
    let sha256 = null;
    try {
      found = zipSources({ [name]: file });
      if (sources[name].sha256 && found.arcade) sha256 = contentsSha256(found.arcade.files);
    } catch (error) {
      throw new CheatInstallError('not-cheats', `the ${name} cheats came damaged: ${error.message}`);
    }
    if (name === 'console' ? !found.systems.size : !found.arcade) {
      throw new CheatInstallError('not-cheats', `the ${name} download holds no cheats that Lobby240p can read`);
    }
    if (sources[name].sha256 && sha256 !== sources[name].sha256) {
      throw new CheatInstallError('not-cheats', `the ${name} cheats are not the ones expected (SHA-256)`);
    }
  }

  async function run(current, names) {
    try {
      const there = files();
      const etags = { ...readInstall()?.etags };
      const changed = [];
      for (const name of names) {
        const answer = await download(name, current, there[name] && etags[name]);
        if (!answer) continue;
        current.status = 'checking';
        // Progress is asked for before the event loop is held.
        await new Promise((resolve) => setImmediate(resolve));
        check(name, dataStore.writeFile('runtime', `${DOWNLOADS_DIR}/${name}.zip`, answer.data));
        if (current.controller.signal.aborted) throw new CheatInstallError('cancelled', 'cancelled');
        current.status = 'running';
        etags[name] = answer.etag;
        changed.push(name);
      }
      if (changed.length === 0) {
        current.unchanged = true;
        current.status = 'done';
        return;
      }
      for (const name of changed) dataStore.moveFile('runtime', `${DOWNLOADS_DIR}/${name}.zip`, `${DIR}/${name}.zip`);
      dataStore.writeText('runtime', `${DIR}/install.json`, `${JSON.stringify({
        version: INSTALL_VERSION,
        installedAt: Date.now(),
        sources: Object.fromEntries(Object.entries(sources).map(([name, { url, version }]) => [name, version || url])),
        etags,
      }, null, 2)}\n`);
      current.status = 'done';
    } catch (error) {
      current.status = error.code === 'cancelled' ? 'cancelled' : 'failed';
      current.error = error instanceof CheatInstallError ? error.message : 'the files could not be written';
      if (!(error instanceof CheatInstallError)) console.error('Cheats install failed:', error);
    } finally {
      try { dataStore.removeDirectory('runtime', DOWNLOADS_DIR); } catch (error) { /* retried at next start */ }
    }
  }

  function start() {
    if (isBusy()) throw new CheatInstallError('busy', 'The cheats are being installed');
    const names = wanted();
    const sizes = Object.fromEntries(names.map((name) => [name, sources[name].bytes]));
    job = {
      status: 'running', // checking, then done, failed or cancelled
      doneBytes: 0,
      totalBytes: Object.values(sizes).reduce((sum, bytes) => sum + bytes, 0),
      sizes,
      error: null,
      controller: new AbortController(),
    };
    job.done = run(job, names);
  }

  function cancel() {
    if (isBusy()) job.controller.abort();
  }

  function remove() {
    if (isBusy()) throw new CheatInstallError('busy', 'The cheats are being installed');
    dataStore.removeDirectory('runtime', DIR);
    job = null;
  }

  return Object.freeze({ files, status, start, cancel, remove, isBusy, whenIdle: () => job?.done || Promise.resolve() });
}

module.exports = { createCheatInstaller, CheatInstallError, contentsSha256, SOURCES };
