// Browser client for the save store API (/api/saves…, server.js +
// saveStore.js), shared by the player page and the launcher. Every function
// takes the game as { systemId, romPath }; fetch can be injected for tests.
(function exposeSavesClient(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbySavesClient = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createSavesClientApi() {
  'use strict';

  function query(game, extra = {}) {
    const params = new URLSearchParams({ system: game.systemId, rom: game.romPath });
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    return params.toString();
  }

  async function readJson(response, label) {
    let body = null;
    try {
      body = await response.json();
    } catch (error) {
      // Reported below with the status.
    }
    if (!response.ok) {
      const error = new Error(`${label} failed (HTTP ${response.status})${body?.error ? `: ${body.error}` : ''}`);
      error.status = response.status;
      error.code = body?.code || null;
      throw error;
    }
    return body;
  }

  function toBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new TypeError('Expected binary data');
  }

  function create(fetchImpl = (...args) => globalThis.fetch(...args)) {
    // signal: an AbortSignal that gives the request up (battery saves).
    async function list(game, { signal } = {}) {
      return readJson(await fetchImpl(`/api/saves?${query(game)}`, { signal }), 'Save list');
    }

    // kind: 'manual' | 'autosave'; screenshot: { bytes, format } or null.
    // ejsVersion and core record what made the state (see saveStore.js);
    // cheats: one was on in this play.
    async function saveState(game, { state, screenshot = null, kind = 'manual', name = '', keep = null, ejsVersion = null, core = null, cheats = false }) {
      const stateBytes = toBytes(state);
      const shotBytes = screenshot?.bytes ? toBytes(screenshot.bytes) : null;
      const headers = { 'Content-Type': 'application/octet-stream' };
      let body = stateBytes;
      if (shotBytes && shotBytes.length > 0) {
        body = new Uint8Array(shotBytes.length + stateBytes.length);
        body.set(shotBytes, 0);
        body.set(stateBytes, shotBytes.length);
        headers['X-Screenshot-Bytes'] = String(shotBytes.length);
        headers['X-Screenshot-Type'] = screenshot.format === 'jpg' ? 'jpeg' : String(screenshot.format || 'png');
      }
      const response = await fetchImpl(`/api/saves/state?${query(game, { kind, name, keep, ejs: ejsVersion, core, cheats: cheats ? 1 : null })}`, {
        method: 'POST', headers, body,
      });
      return readJson(response, 'Save state');
    }

    function stateUrl(game, id) {
      return `/api/saves/state?${query(game, { id })}`;
    }

    function screenshotUrl(game, id) {
      return `/api/saves/screenshot?${query(game, { id })}`;
    }

    async function readState(game, id) {
      const response = await fetchImpl(stateUrl(game, id));
      if (!response.ok) await readJson(response, 'Load state');
      return new Uint8Array(await response.arrayBuffer());
    }

    async function deleteState(game, id) {
      return readJson(await fetchImpl(stateUrl(game, id), { method: 'DELETE' }), 'Delete state');
    }

    async function saveSav(game, { data, fileName = '', name = '' }) {
      const response = await fetchImpl(`/api/saves/sav?${query(game, { file: fileName, name })}`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: toBytes(data),
      });
      return readJson(response, 'Export save file');
    }

    // The newest exported save file, or null when there is none.
    async function readNewestSav(game) {
      const response = await fetchImpl(`/api/saves/sav?${query(game)}`);
      if (response.status === 404) return null;
      if (!response.ok) await readJson(response, 'Import save file');
      return new Uint8Array(await response.arrayBuffer());
    }

    // The game's own saves: files are [{ name, bytes }]. `id` replaces that
    // copy, `at` (ms) dates one that is older than the newest. The answer has
    // `existing` when a copy held these files already: `entry` is that one.
    // The list of names goes before the files: a PSP game can have hundreds,
    // too many for the address.
    async function saveBattery(game, { files, id = null, at = null, name = '', signal }) {
      const list = new TextEncoder().encode(JSON.stringify(files.map((file) => [file.name, file.bytes.length])));
      const body = new Uint8Array(files.reduce((sum, file) => sum + file.bytes.length, list.length));
      body.set(list);
      let offset = list.length;
      for (const file of files) {
        body.set(file.bytes, offset);
        offset += file.bytes.length;
      }
      const response = await fetchImpl(`/api/saves/battery?${query(game, { id, at, name })}`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-List-Bytes': String(list.length) }, body, signal,
      });
      return readJson(response, 'Copy save');
    }

    async function readBattery(game, id, file = 0, { signal } = {}) {
      const response = await fetchImpl(`/api/saves/battery?${query(game, { id, file })}`, { signal });
      if (!response.ok) await readJson(response, 'Read save');
      return new Uint8Array(await response.arrayBuffer());
    }

    // Goes back to an older copy: { battery } with that one first.
    async function useBattery(game, id) {
      return readJson(await fetchImpl(`/api/saves/battery/use?${query(game, { id })}`, { method: 'POST' }), 'Use save');
    }

    // Where arcade games keep their scores; the game's start waits for it.
    async function readHiscoreDat() {
      const response = await fetchImpl('/api/hiscore.dat', { signal: AbortSignal.timeout(5000) });
      if (!response.ok) await readJson(response, 'hiscore.dat');
      return new Uint8Array(await response.arrayBuffer());
    }

    return Object.freeze({ list, saveState, stateUrl, screenshotUrl, readState, deleteState, saveSav, readNewestSav, saveBattery, readBattery, useBattery, readHiscoreDat });
  }

  // "2026-09-23 14:05" in local time: unambiguous in every language.
  function formatSaveTime(timestamp) {
    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) return '';
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  return Object.freeze({ create, formatSaveTime });
}));
