'use strict';

// CHECK FOR NEW VERSIONS (SETTINGS → EMULATORJS): on request only, reads the
// release list of EmulatorJS/EmulatorJS on GitHub and keeps the stable
// releases newer than the reference version in
// runtime/emulatorjs-releases.json. Lobby240p never checks in the
// background. Drafts and pre-releases (4.3.0-pre) are left out; tags carry
// a "v" (v4.2.3). A version found here has no manifest: it plays from the
// versioned CDN, and its offline install is manual (docs/emulatorjs.md).

const runtimeApi = require('./js/emulatorjsRuntime');
const { compareVersions } = require('./runtimeInventory');
const { readLimited, discardBody, fetchPinned } = require('./runtimeInstaller');

const MAX_RELEASES_BYTES = 8 * 1024 * 1024;
const RELEASES_URL = 'https://api.github.com/repos/EmulatorJS/EmulatorJS/releases?per_page=30';
const RELEASES_FILE = 'emulatorjs-releases.json';
const TIMEOUT_MS = 15000;
const MAX_VERSIONS = 20;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

class ReleaseCheckError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReleaseCheckError';
  }
}

// The stable versions newer than `reference` in a GitHub release list,
// newest first: [{ version, publishedAt }].
function parseReleases(list, reference) {
  if (!Array.isArray(list)) throw new ReleaseCheckError('unexpected answer from GitHub');
  const found = new Map();
  for (const release of list) {
    if (!release || typeof release !== 'object' || release.draft !== false || release.prerelease !== false) continue;
    if (typeof release.tag_name !== 'string') continue;
    const version = release.tag_name.replace(/^v/, '');
    if (!runtimeApi.isValidVersion(version) || version.includes('-')) continue;
    if (compareVersions(version, reference) <= 0 || found.has(version)) continue;
    const publishedAt = typeof release.published_at === 'string' && DATE_PATTERN.test(release.published_at)
      ? release.published_at : null;
    found.set(version, { version, publishedAt });
  }
  return [...found.values()].sort((a, b) => compareVersions(b.version, a.version)).slice(0, MAX_VERSIONS);
}

// The kept answer, cleaned again on reading (the file is in runtime/, which
// the user may edit).
function sanitizeStored(value, reference) {
  const empty = { checkedAt: null, versions: [] };
  if (!value || typeof value !== 'object' || !Array.isArray(value.versions)) return empty;
  const checkedAt = typeof value.checkedAt === 'string' && DATE_PATTERN.test(value.checkedAt) ? value.checkedAt : null;
  if (!checkedAt) return empty;
  const versions = parseReleases(value.versions.map((entry) => ({
    tag_name: entry?.version, published_at: entry?.publishedAt, draft: false, prerelease: false,
  })), reference);
  return { checkedAt, versions };
}

function createReleaseChecker({
  dataStore,
  reference = runtimeApi.REFERENCE_VERSION,
  fetchImpl = globalThis.fetch,
  url = RELEASES_URL,
  timeoutMs = TIMEOUT_MS,
  now = () => new Date(),
}) {
  let pending = null;

  function stored() {
    let text;
    try {
      text = dataStore.readText('runtime', RELEASES_FILE);
    } catch (error) {
      return { checkedAt: null, versions: [] };
    }
    if (text === null) return { checkedAt: null, versions: [] };
    try {
      return sanitizeStored(JSON.parse(text), reference);
    } catch (error) {
      return { checkedAt: null, versions: [] };
    }
  }

  async function fetchReleases() {
    let response;
    try {
      response = await fetchPinned(fetchImpl, url, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Lobby240p' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ReleaseCheckError(error?.name === 'TimeoutError' ? 'GitHub did not answer in time' : 'could not reach GitHub');
    }
    if (!response.ok) {
      discardBody(response);
      throw new ReleaseCheckError(`GitHub answered HTTP ${response.status}`);
    }
    let list;
    try {
      // 30 releases with their notes are far below this.
      list = JSON.parse((await readLimited(response, MAX_RELEASES_BYTES)).toString('utf8'));
    } catch (error) {
      throw new ReleaseCheckError('unexpected answer from GitHub');
    }
    const result = { checkedAt: now().toISOString(), versions: parseReleases(list, reference) };
    dataStore.writeText('runtime', RELEASES_FILE, `${JSON.stringify(result, null, 2)}\n`);
    return result;
  }

  // One check at a time; a second request shares the running one. A failed
  // check keeps the last answer.
  function check() {
    if (!pending) pending = fetchReleases().finally(() => { pending = null; });
    return pending;
  }

  return Object.freeze({ stored, check });
}

module.exports = { RELEASES_URL, RELEASES_FILE, ReleaseCheckError, parseReleases, createReleaseChecker };
