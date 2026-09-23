'use strict';

// Installs the optional console frame pack (system/data/frames.json) into
// runtime/frames/<pack>/: console + TV photos by Ckau (ckau-book theme,
// CC BY-NC-SA 4.0) that Lobby240p draws around the game. The pictures are
// not part of Lobby240p; the user downloads them from SETTINGS. Files come
// from a pinned commit and are checked for size and SHA-256 before they are
// written (atomically, through dataStore). One job at a time. verify()
// re-checks the installed files' SHA-256; remove() deletes the pack.

const crypto = require('crypto');
const fs = require('fs');

const RETRIES = 3;

function loadFramesManifest(manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest?.version !== 1 || !manifest.pack || typeof manifest.files !== 'object') {
    throw new Error('Unsupported frames manifest');
  }
  return manifest;
}

function createFrameInstaller({ manifest, dataStore, fetchImpl = globalThis.fetch }) {
  const { pack } = manifest;
  const folder = `frames/${pack.id}`;
  let job = null;
  let nextJobId = 1;

  function fileUrl(name) {
    return `https://raw.githubusercontent.com/${pack.repo}/${pack.commit}/${pack.path}${encodeURIComponent(name)}`;
  }

  // A file counts as installed when it exists with the manifest's size (it
  // was verified by SHA-256 when it was written).
  function installedFiles() {
    const root = dataStore.areaRoot('runtime');
    return Object.entries(manifest.files).filter(([name, file]) => {
      try {
        const stats = fs.lstatSync(`${root}/${folder}/${name}`);
        return stats.isFile() && stats.size === file.size;
      } catch (error) {
        return false;
      }
    }).map(([name]) => name);
  }

  function sha256Of(name) {
    const data = dataStore.readFile('runtime', `${folder}/${name}`);
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  // Installed files whose content still matches the manifest.
  function verifiedFiles() {
    return installedFiles().filter((name) => {
      try {
        return sha256Of(name) === manifest.files[name].sha256;
      } catch (error) {
        return false;
      }
    });
  }

  // { verified, damaged, missing }: file names by state, from a full
  // SHA-256 check of runtime/frames/<pack>/.
  function verify() {
    const present = installedFiles();
    const verified = verifiedFiles();
    const names = Object.keys(manifest.files);
    return {
      verified,
      damaged: present.filter((name) => !verified.includes(name)),
      missing: names.filter((name) => !present.includes(name)),
    };
  }

  // Deletes runtime/frames/<pack>/ (not while installing).
  function remove() {
    if (job?.status === 'running') return { removed: false, reason: 'installing' };
    return { removed: dataStore.removeDirectory('runtime', folder) };
  }

  function status() {
    const installed = installedFiles();
    const names = Object.keys(manifest.files);
    const totalBytes = names.reduce((sum, name) => sum + manifest.files[name].size, 0);
    return {
      pack: { id: pack.id, name: pack.name, license: pack.license, credit: pack.credit, source: `https://github.com/${pack.repo}` },
      installed,
      complete: installed.length === names.length,
      totalFiles: names.length,
      totalBytes,
      job: job ? { ...job, controller: undefined } : null,
    };
  }

  async function download(name, file, signal) {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetchImpl(fileUrl(name), { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = Buffer.from(await response.arrayBuffer());
        if (data.length !== file.size) throw new Error(`size ${data.length}, expected ${file.size}`);
        const sha256 = crypto.createHash('sha256').update(data).digest('hex');
        if (sha256 !== file.sha256) throw new Error('checksum mismatch');
        return data;
      } catch (error) {
        if (signal.aborted || attempt >= RETRIES) throw error;
      }
    }
  }

  async function run(current, names) {
    try {
      for (const name of names) {
        if (current.controller.signal.aborted) throw new Error('cancelled');
        const data = await download(name, manifest.files[name], current.controller.signal);
        dataStore.writeFile('runtime', `${folder}/${name}`, data);
        current.doneFiles++;
        current.doneBytes += data.length;
      }
      current.status = 'done';
    } catch (error) {
      current.status = current.controller.signal.aborted ? 'cancelled' : 'failed';
      current.error = current.status === 'failed' ? String(error.message || error) : null;
    }
  }

  function install() {
    if (job?.status === 'running') return { started: false, job: status().job };
    // A damaged file (right size, wrong content) is downloaded again.
    const have = new Set(verifiedFiles());
    const names = Object.keys(manifest.files).filter((name) => !have.has(name));
    job = {
      id: nextJobId++,
      status: names.length ? 'running' : 'done',
      totalFiles: names.length,
      doneFiles: 0,
      totalBytes: names.reduce((sum, name) => sum + manifest.files[name].size, 0),
      doneBytes: 0,
      error: null,
      controller: new AbortController(),
    };
    if (names.length) run(job, names);
    return { started: true, job: status().job };
  }

  function cancel() {
    if (job?.status !== 'running') return false;
    job.controller.abort();
    return true;
  }

  return Object.freeze({ status, install, cancel, installedFiles, verify, remove });
}

module.exports = { loadFramesManifest, createFrameInstaller };
