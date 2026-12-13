// What a game saves by itself (battery memory, memory cards), copied between
// the browser's storage, where EmulatorJS keeps it, and saves/ on disk
// (1.1). docs/saves.md#battery-saves-on-disk has the rules; in short:
//
//   before the game starts  only one side has a save: it is used. Both, and
//                           different: the newer wins, the other is kept as
//                           an older copy. A copy the user went back to
//                           (GAME MENU) wins over every save before that
//   while it runs           once a minute, when the save has changed
//   on exit                 before the player closes
//
// One copy per time the game was played: the first change makes it, later
// ones replace it. A failure never stops the game; a start that could not be
// compared turns the copying off for that game, so nothing is overwritten
// unseen.
(function exposeBatterySaves(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyBatterySaves = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createBatterySavesApi() {
  'use strict';

  const CHECK_MS = 60000;
  const START_TIMEOUT_MS = 5000;
  const EXIT_TIMEOUT_MS = 3000;
  const LINK_PREFIX = 'lobby240p.battery.';

  const sameBytes = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);

  // Memory the game has not written to yet (all 00 or all FF).
  const isBlank = (bytes) => bytes.length === 0 || (
    (bytes[0] === 0x00 || bytes[0] === 0xff) && bytes.every((value) => value === bytes[0]));

  // No save: no file, or only blank ones.
  const isEmpty = (files) => files.every((file) => isBlank(file.bytes));

  function sameFiles(a, b) {
    return !!a && !!b && a.length === b.length &&
      a.every((file) => b.some((other) => other.name === file.name && sameBytes(other.bytes, file.bytes)));
  }

  // game: { systemId, romPath, name }; client: savesClient.js; adapter:
  // emulatorAdapter.js; storage: localStorage (it goes when the browser's
  // saves go); onError(error) tells the player once.
  function create({ game, client, adapter, storage = null, onError = () => {}, timers = globalThis }) {
    const gameKey = `${game.systemId}|${game.romPath}`;
    let ready = false; // the start was compared: copying is safe
    let expired = false; // the game did not wait for it any longer
    let copyId = null; // this play's copy on disk
    let known = null; // the files both sides have
    let running = null; // the copy on its way
    let timer = null;
    let reported = false;

    // Which copy the browser's file came from: { game, id, own }. `own`: this
    // browser made the copy, so a later change of it replaces it.
    function readLink(name) {
      try {
        const link = JSON.parse(storage.getItem(LINK_PREFIX + name));
        return link && typeof link === 'object' ? link : null;
      } catch (error) {
        return null;
      }
    }

    function writeLinks(files, id, own) {
      try {
        for (const file of files) storage.setItem(LINK_PREFIX + file.name, JSON.stringify({ game: gameKey, id, own }));
      } catch (error) {
        // Without it the times decide at the next start.
      }
    }

    async function upload(files, options = {}) {
      const { entry } = await client.saveBattery(game, { files, name: game.name, ...options });
      return entry.id;
    }

    function readCopy(copy) {
      return Promise.all(copy.files.map(async (file, index) => (
        { name: file.name, bytes: await client.readBattery(game, copy.id, index) })));
    }

    async function compare() {
      const copies = (await client.list(game)).battery || [];
      const newest = copies[0];
      const found = adapter.browserSaveFiles(newest ? newest.files.map((file) => file.name) : []);
      if (!newest) return;
      const onDisk = await readCopy(newest);
      const inBrowser = isEmpty(found) ? [] : found;

      if (inBrowser.length > 0 && !sameFiles(inBrowser, onDisk)) {
        const link = inBrowser.map((file) => readLink(file.name)).find(Boolean) || null;
        const savedAt = Math.max(...inBrowser.map((file) => file.savedAt || 0));
        const files = inBrowser.map(({ name, bytes }) => ({ name, bytes }));
        // Another game with the same ROM name wrote the browser's file: it is
        // not this game's save.
        const foreign = !!link && link.game !== gameKey;
        const usedAt = newest.usedAt || 0;
        const follows = !!link && !foreign && link.id === newest.id && savedAt > usedAt;
        if (follows || (!foreign && savedAt > Math.max(newest.savedAt, usedAt))) {
          const id = await upload(files, follows && link.own ? { id: newest.id } : {});
          writeLinks(files, id, true);
          known = files;
          return;
        }
        // Kept as an older copy, unless the disk has it already.
        const origin = foreign ? null : copies.find((copy) => copy.id === link?.id);
        if (!foreign && !(origin && sameFiles(files, await readCopy(origin)))) await upload(files, { at: savedAt });
      }
      if (expired) return;
      if (!sameFiles(inBrowser, onDisk)) {
        for (const file of onDisk) adapter.writeSaveFile(file.name, file.bytes);
        // A save slot the copy does not have (PSP): it is in another copy.
        for (const file of found) {
          if (!onDisk.some((other) => other.name === file.name)) adapter.removeSaveFile(file.name);
        }
        writeLinks(onDisk, newest.id, false);
      }
      known = onDisk;
    }

    // Before the game loads its save; never longer than the time limit.
    async function beforeStart({ timeoutMs = START_TIMEOUT_MS } = {}) {
      if (!adapter.capabilities().gameSaves) return;
      let limit = null;
      try {
        await Promise.race([
          compare(),
          new Promise((resolve, reject) => {
            limit = timers.setTimeout(() => reject(new Error('The saves on disk did not answer in time')), timeoutMs);
          }),
        ]);
        ready = true;
      } catch (error) {
        expired = true;
        report(error);
      } finally {
        timers.clearTimeout(limit);
      }
    }

    function report(error) {
      console.error('Copying the game\'s own save failed:', error);
      if (!reported) onError(error);
      reported = true;
    }

    async function copyChanges() {
      const files = adapter.gameSaveFiles();
      if (isEmpty(files) || sameFiles(files, known)) return;
      copyId = await upload(files, copyId ? { id: copyId } : {});
      known = files;
      writeLinks(files, copyId, true);
    }

    // Copies the save to disk if it has changed. Resolves false on failure.
    function copy() {
      if (!ready) return Promise.resolve(true);
      const run = (running || Promise.resolve()).then(copyChanges).then(() => true, (error) => {
        report(error);
        return false;
      });
      running = run;
      return run;
    }

    function gameStarted() {
      if (!ready || timer !== null) return;
      timer = timers.setInterval(() => {
        try {
          adapter.flushSaveFiles();
        } catch (error) {
          report(error);
          return;
        }
        copy();
      }, CHECK_MS);
    }

    // Before the player closes: to the browser's storage, then to disk. A
    // promise of whether both worked, or null when no game runs.
    function leave() {
      const storing = adapter.storeSaveFiles();
      if (!storing) return null;
      return storing.then(async (stored) => {
        let limit = null;
        const copied = await Promise.race([
          copy(),
          new Promise((resolve) => { limit = timers.setTimeout(() => resolve(false), EXIT_TIMEOUT_MS); }),
        ]);
        timers.clearTimeout(limit);
        return stored && copied;
      });
    }

    return Object.freeze({ beforeStart, gameStarted, copy, leave });
  }

  return Object.freeze({ create, CHECK_MS });
}));
