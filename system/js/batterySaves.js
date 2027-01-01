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
// failure never stops the game, and is tried again: also after a start that
// could not be compared, what the browser held goes to disk first and the play
// makes a copy of its own.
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
  // A copy made while the game runs: long for a slow disk (a PSP game can have
  // 512 files), then it is given up and tried again.
  const COPY_TIMEOUT_MS = 20000;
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

  const keyOf = (game) => `${game.systemId}|${game.romPath}`;

  function gameOfKey(key) {
    const cut = key.indexOf('|');
    return { systemId: key.slice(0, cut), romPath: key.slice(cut + 1) };
  }

  // A game as a message names it: its ROM's name.
  const titleOf = (key) => gameOfKey(key).romPath.split('/').pop().replace(/\.[^.]+$/, '');

  const timeOf = (files) => Math.max(0, ...files.map((file) => file.savedAt || 0));

  // Tells whether files are still the ones a note was written for (two
  // 32-bit hashes over names, sizes and bytes; no protection is needed).
  function checksum(files) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    const add = (value) => {
      a = Math.imul(a ^ value, 2654435761);
      b = Math.imul(b ^ value, 1597334677);
      a ^= a >>> 15;
      b ^= b >>> 13;
    };
    for (const { name, bytes } of [...files].sort((x, y) => (x.name < y.name ? -1 : 1))) {
      for (let i = 0; i < name.length; i++) add(name.charCodeAt(i));
      add(bytes.length);
      for (let i = 0; i < bytes.length; i++) add(bytes[i]);
    }
    return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
  }

  // game: { systemId, romPath, name }; client: savesClient.js; adapter:
  // emulatorAdapter.js; storage: localStorage (it goes when the browser's
  // saves go); onError(error, other) tells the player once that this game's
  // save, or that of the game named `other`, could not be copied.
  function create({ game, client, adapter, storage = null, onError = () => {}, timers = globalThis, copyTimeoutMs = COPY_TIMEOUT_MS }) {
    const gameKey = keyOf(game);
    const ownKeys = new Set([gameKey]); // also the names it had before (joined)
    const giveUp = new AbortController(); // the game does not wait any longer
    let started = false;
    let copyId = null; // this play's copy on disk
    let known = null; // the files both sides have
    let original = null; // what the browser held at the start, not on disk yet
    let running = null; // the copy on its way
    let runningOther = null; // the same for another game's save
    let timer = null;
    let waitingFor = null; // the other game whose save the start is storing
    let left = null; // what the last leave() could not store
    const reported = new Set();

    // A note per file says what the browser has: { game, id, used, own, time,
    // sum, before }. The file belongs to `game` and follows its copy `id` (as
    // chosen at `used`); `own`: the last play here made that copy, so what it
    // left without copying it belongs into it. `time` and `sum` are the
    // files' when the note was written. A start writes a new note before the
    // game can write the file; until it does (the same `sum`), the note
    // `before` is the true one.
    function readNote(name) {
      try {
        const note = JSON.parse(storage.getItem(LINK_PREFIX + name));
        return note && typeof note === 'object' && typeof note.game === 'string' ? note : null;
      } catch (error) {
        return null;
      }
    }

    function writeNotes(names, files, { id = null, used = 0, own = false, time = timeOf(files), before }) {
      try {
        const note = JSON.stringify({ game: gameKey, id, used, own, time, sum: checksum(files), before });
        for (const name of new Set(names)) storage.setItem(LINK_PREFIX + name, note);
      } catch (error) {
        // Without it the times decide at the next start.
      }
    }

    // The browser's files with their note and the time they were saved (the
    // core writes the same save again every minute: the note knows better).
    function look(files) {
      const note = files.map((file) => readNote(file.name)).find(Boolean) || null;
      const unchanged = !!note && note.sum === checksum(files);
      const { before = null, ...own } = note || {};
      return {
        files,
        note: !note ? null : unchanged && before ? before : own,
        savedAt: unchanged && note.time ? note.time : timeOf(files),
      };
    }

    // Nothing that a start asked for is used once the game runs without it.
    async function wait(promise, signal) {
      const result = await promise;
      if (signal?.aborted) throw new Error('The saves on disk did not answer in time');
      return result;
    }

    async function upload(owner, files, options = {}) {
      const { entry, existing = false } = await client.saveBattery(owner, {
        files: files.map(({ name, bytes }) => ({ name, bytes })), name: owner.name || '', ...options,
      });
      return { id: entry.id, used: entry.usedAt || 0, existing };
    }

    // Puts the browser's save among its game's copies (the server makes no
    // second one of a save that a copy holds). Returns its copy when the game
    // goes on from it, null when another copy is newer. It is newer than the
    // newest copy when it was played on from it here, as the note says with
    // the browser's own times, or by its time.
    async function keep(owner, { files, note, savedAt }, copies, signal) {
      const newest = copies[0];
      const send = (options) => wait(upload(owner, files, { signal, ...options }), signal);
      if (!newest) return send({ at: savedAt });
      const isOwners = note && (owner === game ? ownKeys.has(note.game) : note.game === keyOf(owner));
      const follows = isOwners && note.id === newest.id &&
        (note.used || 0) === (newest.usedAt || 0) && savedAt >= note.time;
      if (follows) return send(note.own ? { id: newest.id } : {});
      if (savedAt > Math.max(newest.savedAt, newest.usedAt || 0)) return send({});
      await send({ at: savedAt });
      return null;
    }

    const isOther = (found) => !!found?.note && !ownKeys.has(found.note.game);

    // The same for the game the files belong to: another one when its ROM has
    // the same name, also when that one is not in the library now (its drive
    // is out). Returns the copy only when it is this game's.
    async function store(found, { copies = null, signal } = {}) {
      const other = isOther(found);
      const owner = other ? gameOfKey(found.note.game) : game;
      try {
        const list = other || !copies ? (await wait(client.list(owner, { signal }), signal)).battery || [] : copies;
        const copy = await keep(owner, found, list, signal);
        return other ? null : copy;
      } catch (error) {
        throw other ? Object.assign(new Error(`The save of ${found.note.game} could not be copied`, { cause: error }), { other: titleOf(found.note.game) }) : error;
      }
    }

    async function compare(signal) {
      const { battery: copies = [], joined = [] } = await wait(client.list(game, { signal }), signal);
      for (const [systemId, romPath] of joined) ownKeys.add(keyOf({ systemId, romPath }));
      const newest = copies[0];
      // A copy from before the ROM was renamed: the core looks for the new name.
      const nameOf = (file) => (newest.moved && newest.files.length === 1 ? adapter.renamedSaveFile(file.name) : file.name);
      const names = newest ? newest.files.map(nameOf) : [];
      const found = adapter.browserSaveFiles(names);
      if (!newest) return; // gameStarted() looks when the core has named its file
      const onDisk = await wait(Promise.all(newest.files.map(async (file, index) => (
        { name: nameOf(file), bytes: await client.readBattery(game, newest.id, index, { signal }) }))), signal);
      const same = sameFiles(found, onDisk);

      if (!same && !isEmpty(found)) {
        const held = look(found);
        waitingFor = isOther(held) ? titleOf(held.note.game) : null;
        const copy = await store(held, { copies, signal });
        if (copy) {
          writeNotes(found.map((file) => file.name), found, { ...copy, time: held.savedAt });
          known = found;
          return;
        }
      }
      if (!same) {
        for (const file of onDisk) adapter.writeSaveFile(file.name, file.bytes);
        // A save slot or a score the copy does not have: it is in another copy.
        for (const file of found) {
          if (!names.includes(file.name)) adapter.removeSaveFile(file.name);
        }
      }
      writeNotes([...names, ...found.map((file) => file.name)], same ? found : adapter.browserSaveFiles(names),
        { id: newest.id, used: newest.usedAt });
      known = onDisk;
    }

    // As the game starts, before it or a state can write its files: what the
    // browser holds that is not known to be on disk (a game without a copy,
    // another core's file, a start that could not be compared) is held here
    // until it is, and from now on the files are this game's.
    function holdOriginal() {
      const files = adapter.browserSaveFiles(adapter.gameSaveFiles().map((file) => file.name));
      if (known && sameFiles(files, known)) return;
      const found = look(files);
      const mine = found.note && !isOther(found) ? found.note : null;
      writeNotes([...adapter.saveFileNames(), ...files.map((file) => file.name)], files,
        { id: mine?.id, used: mine?.used, time: found.savedAt, before: found.note || undefined });
      if (isEmpty(files)) return;
      known = files;
      original = found;
    }

    async function storeOriginal(signal) {
      if (!original) return;
      const copy = await store(original, { signal });
      const { files, savedAt } = original;
      original = null;
      if (copy) writeNotes(files.map((file) => file.name), files, { ...copy, time: savedAt });
    }

    // Before a state is loaded: it brings the in-game save of its time, which
    // must not take the only other one away. Resolves whether that one is on
    // disk.
    function beforeStateLoad({ timeoutMs = START_TIMEOUT_MS } = {}) {
      if (!original) return Promise.resolve(true);
      return within(isOther(original) ? storeOther() : queue(storeOriginal), timeoutMs);
    }

    // Before the game loads its save; never longer than the time limit.
    async function beforeStart({ timeoutMs = START_TIMEOUT_MS } = {}) {
      if (!adapter.capabilities().gameSaves) return;
      let limit = null;
      try {
        await Promise.race([
          compare(giveUp.signal),
          new Promise((resolve, reject) => {
            limit = timers.setTimeout(() => reject(Object.assign(new Error('The saves on disk did not answer in time'), { other: waitingFor })), timeoutMs);
          }),
        ]);
      } catch (error) {
        giveUp.abort();
        known = null;
        report(error);
      } finally {
        timers.clearTimeout(limit);
      }
    }

    function report(error) {
      console.error('Copying the game\'s own save failed:', error);
      const other = error?.other || null;
      if (!reported.has(other)) onError(error, other);
      reported.add(other);
    }

    // What the browser held goes first, also after it failed. Another game's
    // has copies of its own (storeOther) and is not waited for.
    async function copyChanges(signal) {
      if (!isOther(original)) await storeOriginal(signal);
      const files = adapter.gameSaveFiles();
      if (isEmpty(files) || sameFiles(files, known)) return;
      const copy = await wait(upload(game, files, { signal, ...(copyId ? { id: copyId } : {}) }), signal);
      // Back to what an older copy holds: that one is not this play's, whose
      // own stays to take what comes next.
      if (!copy.existing) copyId = copy.id;
      known = files;
      writeNotes(files.map((file) => file.name), files, { ...copy, own: !copy.existing });
    }

    // Copies the save to disk if it has changed. Resolves false on failure.
    function copy() {
      return started ? queue(copyChanges) : Promise.resolve(true);
    }

    // The save of another game, held since the start: beside the queue, so
    // that an answer that does not come holds up nothing of this game.
    function storeOther() {
      if (!isOther(original)) return Promise.resolve(true);
      runningOther = runningOther || attempt(storeOriginal).finally(() => { runningOther = null; });
      return runningOther;
    }

    function queue(work) {
      running = (running || Promise.resolve()).then(() => attempt(work));
      return running;
    }

    // Does work(signal), given up after copyTimeoutMs. Resolves whether it
    // was done.
    async function attempt(work) {
      const controller = new AbortController();
      let limit = null;
      try {
        await Promise.race([
          work(controller.signal),
          new Promise((resolve, reject) => {
            limit = timers.setTimeout(() => {
              controller.abort();
              reject(Object.assign(new Error('The saves on disk did not answer in time'), work === storeOriginal ? { other: heldOther() } : {}));
            }, copyTimeoutMs);
          }),
        ]);
        return true;
      } catch (error) {
        report(error);
        return false;
      } finally {
        timers.clearTimeout(limit);
      }
    }

    // false when the work takes longer (it goes on).
    async function within(work, ms) {
      let limit = null;
      const done = await Promise.race([
        work,
        new Promise((resolve) => { limit = timers.setTimeout(() => resolve(false), ms); }),
      ]);
      timers.clearTimeout(limit);
      return done;
    }

    function gameStarted() {
      if (started || !adapter.capabilities().gameSaves) return;
      started = true;
      try {
        holdOriginal();
      } catch (error) {
        report(error);
      }
      if (isOther(original)) storeOther();
      else queue(storeOriginal);
      timer = timers.setInterval(() => {
        try {
          adapter.flushSaveFiles();
        } catch (error) {
          report(error);
          return;
        }
        copy();
        storeOther();
      }, CHECK_MS);
    }

    // Before the player closes: to the browser's storage, then to disk. A
    // promise of whether both worked, or null when no game runs.
    function leave() {
      const storing = adapter.storeSaveFiles();
      if (!storing) return null;
      return storing.then(async (stored) => {
        const other = heldOther();
        const [copied, copiedOther] = await Promise.all([within(copy(), EXIT_TIMEOUT_MS), within(storeOther(), EXIT_TIMEOUT_MS)]);
        left = { own: !(stored && copied), other: copiedOther ? null : other };
        return !left.own && !left.other;
      });
    }

    // What the last leave() could not store: { own, other }, other by its name
    // or null. heldOther(): the game whose save is still held, or null.
    const unstored = () => left;
    const heldOther = () => (isOther(original) ? titleOf(original.note.game) : null);

    return Object.freeze({ beforeStart, gameStarted, beforeStateLoad, leave, unstored, heldOther });
  }

  return Object.freeze({ create, CHECK_MS });
}));
