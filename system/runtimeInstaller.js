'use strict';

// Installs an EmulatorJS version from its manifest into
// runtime/emulatorjs/<version>/, one job at a time.
//
// 1. Plan: the manifest's shared files plus the requested cores (all of them,
//    or the default core of each requested EmulatorJS system with every
//    variant and report). Files already present and verified are skipped.
// 2. Download each file from the versioned CDN into
//    runtime/emulatorjs-downloads/<version>-<job>/ and check its size and
//    SHA-256 against the manifest (retried, never trusted unverified).
// 3. Only when every file verified: move them into the version folder,
//    loader.js last, so a new version is never recognized half-installed.
//    The download folder is removed on success, failure and cancellation.

const crypto = require('crypto');
const runtimeApi = require('./js/emulatorjsRuntime');

const CONCURRENCY = 4;
const RETRIES = 3;
// A CDN file that does not finish in this time is tried again.
const DOWNLOAD_TIMEOUT_MS = 120000;

// One download attempt's signal: aborted by the job's signal or after ms.
// done() ends the attempt: it closes a body left unread (a refused answer
// is not kept open while the next attempt starts) and removes the timer and
// the listener.
function attemptSignal(signal, ms) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, ms);
  timer.unref?.();
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  return {
    signal: controller.signal,
    done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      abort();
    },
  };
}

function discardBody(response) {
  response.body?.cancel?.().catch(() => {});
}

// Fetches from a pinned HTTPS origin and follows a redirect only to the same
// origin (at most 3): a redirect elsewhere, even to a service on the user's
// network, is never requested. mayFollow(URL) can allow one more place
// (GitHub's file servers, appUpdater.js).
async function fetchPinned(fetchImpl, url, options = {}, mayFollow = () => false) {
  const origin = new URL(url).origin;
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetchImpl(current, { ...options, redirect: 'manual' });
    if (response.status < 300 || response.status > 399 || response.status === 304) return response;
    discardBody(response);
    const location = response.headers?.get?.('location');
    const next = location ? new URL(location, current) : null;
    if (!next || (next.origin !== origin && !mayFollow(next))) throw new Error(`redirect to another address (HTTP ${response.status})`);
    current = next.href;
  }
  throw new Error('too many redirects');
}

// Reads a response body, giving up as soon as it passes maxBytes: a wrong or
// endless answer is never held in memory whole. onProgress(total) is called
// as the bytes come.
async function readLimited(response, maxBytes, onProgress = () => {}) {
  // With Content-Encoding (gzip, br), Content-Length counts the compressed
  // bytes and says nothing about the file; the decoded stream is counted.
  const encoding = String(response.headers?.get?.('content-encoding') || 'identity').toLowerCase();
  const declared = encoding === 'identity' ? Number(response.headers?.get?.('content-length')) : NaN;
  if (Number.isFinite(declared) && declared > maxBytes) {
    discardBody(response);
    throw new Error(`size ${declared}, at most ${maxBytes} expected`);
  }
  if (typeof response.body?.getReader !== 'function') {
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw new Error(`size ${data.length}, at most ${maxBytes} expected`);
    return data;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      reader.cancel().catch(() => {});
      throw new Error(`more than ${maxBytes} bytes`);
    }
    chunks.push(value);
    onProgress(total);
  }
  return Buffer.concat(chunks, total);
}

class InstallError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'InstallError';
    this.code = code;
  }
}

function createRuntimeInstaller({ inventory, dataStore, fetchImpl = globalThis.fetch, cdnDataUrl = runtimeApi.cdnDataUrl }) {
  let job = null;
  let nextJobId = 1;

  // Download folders left by an interrupted process are never resumed.
  try { dataStore.removeDirectory('runtime', 'emulatorjs-downloads'); } catch (error) { /* nothing to clean */ }

  function publicJob() {
    if (!job) return null;
    const { controller, done, ...rest } = job;
    return { ...rest };
  }

  // Default core of an EmulatorJS system id (or core name) in a manifest.
  function defaultCore(manifest, ejsSystem) {
    const listed = manifest.systems[ejsSystem];
    if (Array.isArray(listed) && listed.length > 0) return listed[0];
    return Object.values(manifest.systems).some((cores) => cores.includes(ejsSystem)) ? ejsSystem : null;
  }

  function plan(version, scope, ejsSystems) {
    const manifest = inventory.loadManifest(version);
    if (!manifest) throw new InstallError('unknown-version', `No manifest for EmulatorJS ${version}`);
    let cores;
    if (scope === 'all') {
      cores = [...manifest.cores];
    } else if (scope === 'mine') {
      if (!Array.isArray(ejsSystems) || !ejsSystems.every((id) => typeof id === 'string')) {
        throw new InstallError('invalid-request', 'systems must be a list of EmulatorJS system ids');
      }
      cores = [...new Set(ejsSystems.map((id) => defaultCore(manifest, id)).filter((core) => core && manifest.cores.includes(core)))];
    } else {
      throw new InstallError('invalid-request', 'scope must be "mine" or "all"');
    }
    const wanted = manifest.files.filter((file) => !file.core || cores.includes(file.core));

    // Skip what is already installed and verified.
    const installed = inventory.listInstalled().find((entry) => entry.version === version);
    const verifiedCores = new Set(installed?.cores || []);
    const sharedOk = installed?.sharedComplete === true && installed.label !== 'unverified';
    const files = wanted.filter((file) => (file.core ? !verifiedCores.has(file.core) : !sharedOk));
    return { manifest, cores, files };
  }

  async function downloadVerified(url, file, signal) {
    for (let attempt = 1; ; attempt++) {
      const current = attemptSignal(signal, DOWNLOAD_TIMEOUT_MS);
      try {
        const response = await fetchPinned(fetchImpl, url, { signal: current.signal });
        if (!response.ok) {
          discardBody(response);
          throw new Error(`HTTP ${response.status}`);
        }
        const data = await readLimited(response, file.size);
        if (data.length !== file.size) throw new Error(`size ${data.length}, expected ${file.size}`);
        const sha256 = crypto.createHash('sha256').update(data).digest('hex');
        if (sha256 !== file.sha256) throw new Error('SHA-256 mismatch');
        return data;
      } catch (error) {
        current.done();
        if (signal.aborted) throw new InstallError('cancelled', 'Installation cancelled');
        if (attempt >= RETRIES) throw new InstallError('download-failed', `${file.path}: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      } finally {
        current.done();
      }
    }
  }

  async function run(current, planned) {
    const { version } = current;
    const base = cdnDataUrl(version);
    const downloadDir = `emulatorjs-downloads/${version}-${current.id}`;
    try {
      let next = 0;
      let firstError = null;
      const worker = async () => {
        while (next < planned.files.length && !current.controller.signal.aborted) {
          const file = planned.files[next++];
          try {
            const data = await downloadVerified(base + file.path, file, current.controller.signal);
            if (current.controller.signal.aborted) break;
            dataStore.writeFile('runtime', `${downloadDir}/${file.path}`, data);
            current.doneFiles++;
            current.doneBytes += file.size;
          } catch (error) {
            // Stop the other workers; cleanup waits until all have settled.
            firstError = firstError || error;
            current.controller.abort();
          }
        }
      };
      await Promise.allSettled(Array.from({ length: Math.min(CONCURRENCY, planned.files.length) }, worker));
      if (firstError && firstError.code !== 'cancelled') throw firstError;
      if (current.controller.signal.aborted) throw new InstallError('cancelled', 'Installation cancelled');

      current.status = 'finishing';
      const ordered = [...planned.files].sort((a, b) => (a.path === 'loader.js') - (b.path === 'loader.js'));
      for (const file of ordered) {
        dataStore.moveFile('runtime', `${downloadDir}/${file.path}`, `emulatorjs/${version}/${file.path}`);
      }
      current.status = 'done';
    } catch (error) {
      current.status = error.code === 'cancelled' ? 'cancelled' : 'failed';
      current.error = error.message;
      if (current.status === 'failed') console.error('Runtime install failed:', error);
    } finally {
      // Only one job runs at a time, so the whole downloads folder can go.
      try { dataStore.removeDirectory('runtime', 'emulatorjs-downloads'); } catch (error) { /* retried at next start */ }
      current.finishedAt = new Date().toISOString();
    }
  }

  // Starts a job and returns it; throws InstallError for bad requests or
  // while another job is running.
  function start({ version, scope, systems } = {}) {
    if (job && (job.status === 'running' || job.status === 'finishing')) {
      throw new InstallError('busy', 'Another installation is running');
    }
    if (!runtimeApi.isValidVersion(version)) throw new InstallError('invalid-request', 'Invalid version');
    const planned = plan(version, scope, systems);
    const current = {
      id: nextJobId++,
      version,
      scope,
      cores: planned.cores,
      status: 'running',
      totalFiles: planned.files.length,
      doneFiles: 0,
      totalBytes: planned.files.reduce((sum, file) => sum + file.size, 0),
      doneBytes: 0,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      controller: new AbortController(),
    };
    job = current;
    current.done = run(current, planned);
    return publicJob();
  }

  function cancel() {
    if (!job || (job.status !== 'running')) return false;
    job.controller.abort();
    return true;
  }

  // For tests: resolves when the current job has finished.
  function whenIdle() {
    return job?.done || Promise.resolve();
  }

  return Object.freeze({ plan, start, cancel, status: publicJob, whenIdle, defaultCore });
}

module.exports = { InstallError, createRuntimeInstaller, readLimited, discardBody, fetchPinned };
