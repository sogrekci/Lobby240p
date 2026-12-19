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
// ones replace it. What the browser held when the game started is on disk
// before this play can change it: another play's copy is never replaced. A
// failure never stops the game; a start that could not be compared turns the
// copying off for that game, so nothing is overwritten unseen.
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
    let compared = false; // this game had a copy on disk to compare with
    let copyId = null; // this play's copy on disk
    let known = null; // the files both sides have
    let running = null; // the copy on its way
    let timer = null;
    let reported = false;

    // Which copy the browser's file came from: { game, id, own }. `own`: the
    // play that made the copy was the last one here, so what it left in the
    // browser without copying it belongs into that copy. Every start ends it.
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

    const linkOf = (files) => files.map((file) => readLink(file.name)).find(Boolean) || null;

    async function upload(owner, files, options = {}) {
      const { entry } = await client.saveBattery(owner, {
        files: files.map(({ name, bytes }) => ({ name, bytes })), name: owner.name || '', ...options,
      });
      return entry.id;
    }

    function readCopy(owner, copy) {
      return Promise.all(copy.files.map(async (file, index) => (
        { name: file.name, bytes: await client.readBattery(owner, copy.id, index) })));
    }

    // Whether one of the copies holds these files; only copies of the same
    // names and sizes are read.
    async function hasCopy(owner, copies, files) {
      for (const copy of copies) {
        const alike = copy.files.length === files.length && copy.files.every((file) => (
          files.some((other) => other.name === file.name && other.bytes.length === file.bytes)));
        if (alike && sameFiles(files, await readCopy(owner, copy))) return true;
      }
      return false;
    }

    // Puts the browser's save among its game's copies, unless they have it.
    // Returns the id of its copy when it is the newest, else null.
    async function keep(owner, copies, files) {
      const newest = copies[0];
      const link = linkOf(files);
      const savedAt = Math.max(...files.map((file) => file.savedAt || 0));
      if (!newest) return upload(owner, files, { at: savedAt });
      const usedAt = newest.usedAt || 0;
      const follows = link?.id === newest.id && savedAt > usedAt;
      if (!follows && await hasCopy(owner, copies, files)) return null;
      if (expired) return null;
      if (follows || savedAt > Math.max(newest.savedAt, usedAt)) return upload(owner, files, follows && link.own ? { id: newest.id } : {});
      await upload(owner, files, { at: savedAt });
      return null;
    }

    // The browser's file is another game's (its ROM has the same name): what
    // that game had not copied yet goes to its copies before this game's save
    // takes the file. A game that is no longer in the library has none.
    async function keepForOther(link, files) {
      const cut = link.game.indexOf('|');
      const owner = { systemId: link.game.slice(0, cut), romPath: link.game.slice(cut + 1) };
      try {
        const copies = (await client.list(owner)).battery || [];
        if (!await hasCopy(owner, copies.slice(0, 1), files)) await keep(owner, copies, files);
      } catch (error) {
        if (error.status !== 404) throw error;
        console.warn('The browser\'s save belongs to a game that is not in the library any more:', link.game);
      }
    }

    async function compare() {
      const copies = (await client.list(game)).battery || [];
      const newest = copies[0];
      const found = adapter.browserSaveFiles(newest ? newest.files.map((file) => file.name) : []);
      if (!newest) return; // keepFirst() looks when the core has named its file
      const onDisk = await readCopy(game, newest);
      const inBrowser = isEmpty(found) ? [] : found;
      const same = sameFiles(inBrowser, onDisk);

      if (inBrowser.length > 0 && !same) {
        const link = linkOf(inBrowser);
        if (expired) return;
        if (link && link.game !== gameKey) await keepForOther(link, inBrowser);
        else {
          const id = await keep(game, copies, inBrowser);
          if (id) {
            writeLinks(inBrowser, id, false);
            known = inBrowser;
            compared = true;
            return;
          }
        }
      }
      if (expired) return;
      if (!same) {
        for (const file of onDisk) adapter.writeSaveFile(file.name, file.bytes);
        // A save slot or a score the copy does not have: it is in another copy.
        for (const file of found) {
          if (!onDisk.some((other) => other.name === file.name)) adapter.removeSaveFile(file.name);
        }
      }
      writeLinks(onDisk, newest.id, false);
      known = onDisk;
      compared = true;
    }

    // The first start with Lobby240p's copies: a save the browser has from
    // before goes to the disk too, as a copy of its own, before CONTINUE or
    // the game can change it. Read at once, when the game has just started.
    async function keepFirst() {
      const files = adapter.browserSaveFiles(adapter.gameSaveFiles().map((file) => file.name));
      if (isEmpty(files)) return;
      known = files;
      const link = linkOf(files);
      if (link && link.game !== gameKey) await keepForOther(link, files);
      else writeLinks(files, await keep(game, [], files), false);
    }

    // A play that copies nothing: what it leaves in the browser must not
    // replace the copy of the play before it.
    function endOwnLinks() {
      const files = adapter.gameSaveFiles();
      const link = linkOf(files);
      if (link?.own && link.game === gameKey) writeLinks(files, link.id, false);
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
      copyId = await upload(game, files, copyId ? { id: copyId } : {});
      known = files;
      writeLinks(files, copyId, true);
    }

    // Copies the save to disk if it has changed. Resolves false on failure.
    function copy() {
      return ready ? queue(copyChanges) : Promise.resolve(true);
    }

    function queue(work) {
      const run = (running || Promise.resolve()).then(work).then(() => true, (error) => {
        report(error);
        return false;
      });
      running = run;
      return run;
    }

    function gameStarted() {
      if (timer !== null) return;
      try {
        if (!ready) endOwnLinks();
        else if (!compared) {
          const kept = keepFirst(); // reads the files now, not in its turn
          kept.catch(() => { known = null; }); // the next copy takes them
          queue(() => kept);
        }
      } catch (error) {
        report(error);
      }
      if (!ready) return;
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
