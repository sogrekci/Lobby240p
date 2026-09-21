// EmulatorJS runtime locations, shared by the server and the browser.
//
// Lobby240p is tested against one reference EmulatorJS version. Runtimes are
// loaded either from the versioned CDN path (never the floating "stable"
// path) or from a local copy in runtime/emulatorjs/<version>/, served by the
// Lobby240p server at /runtime/emulatorjs/<version>/.
(function exposeEmulatorJsRuntime(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyEmulatorJsRuntime = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createEmulatorJsRuntimeApi() {
  'use strict';

  const REFERENCE_VERSION = '4.2.3';
  const CDN_ORIGIN = 'https://cdn.emulatorjs.org';
  // 4.x release numbers, optionally with a pre-release suffix (4.3.0-pre).
  const VERSION_PATTERN = /^4\.\d{1,3}\.\d{1,3}(?:-[a-z0-9]{1,16})?$/;
  // EmulatorJS 4.2.3 checks this URL for updates whenever the page runs on
  // localhost/127.0.0.1. Lobby240p manages versions itself, so the player
  // answers it locally instead of contacting the CDN.
  const UPDATE_CHECK_URL = `${CDN_ORIGIN}/stable/data/version.json`;

  function isValidVersion(version) {
    return typeof version === 'string' && VERSION_PATTERN.test(version);
  }

  function assertVersion(version) {
    if (!isValidVersion(version)) throw new Error(`Invalid EmulatorJS version: ${String(version)}`);
    return version;
  }

  function cdnDataUrl(version) {
    return `${CDN_ORIGIN}/${assertVersion(version)}/data/`;
  }

  function localDataUrl(version) {
    return `/runtime/emulatorjs/${assertVersion(version)}/`;
  }

  return Object.freeze({
    REFERENCE_VERSION,
    CDN_ORIGIN,
    UPDATE_CHECK_URL,
    isValidVersion,
    cdnDataUrl,
    localDataUrl,
  });
}));
