'use strict';

// Gives everything the user has of a lost game (lostGames.js) to the file it
// is now (1.2): its saves, its places in collections, its settings, and its
// play history and Favorite. The saves go first, since they can fail half-way
// (a full disk); each later part is one whole file, written at once. So after
// a failure nothing is lost or counted twice: the game is still lost with what
// is left, and joining it again goes on.

const libraryState = require('./js/libraryState');
const customCollections = require('./js/customCollections');
const settingsConf = require('./js/settingsConf');
const settingsSchema = require('./js/settingsSchema');

class JoinError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'JoinError';
    this.code = code;
  }
}

// files: the names in settings/ of { state, collections, settings }.
function createGameJoiner({ dataStore, saveStore, files }) {
  const toJson = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

  // What each document is with `from` as `to`. null: nothing to write.
  // Throws for a file that is there but cannot be used.
  function changes(from, to) {
    const result = [];
    const change = (file, parse, apply, serialize) => {
      let doc = null;
      try {
        const text = dataStore.readText('settings', file);
        if (text === null) return;
        doc = parse(text);
      } catch (error) {
        doc = null;
      }
      if (!doc) throw new JoinError('damaged', `settings/${file} cannot be read; fix or remove it first`);
      const before = serialize(doc);
      const after = serialize(apply(doc));
      if (after !== before) result.push([file, after]);
    };
    change(files.collections, (text) => customCollections.normalizeDocument(JSON.parse(text)),
      (doc) => customCollections.replaceGame(doc, [from.systemId, from.romPath], [to.systemId, to.romPath]), toJson);
    change(files.settings, settingsConf.parseConf, (model) => {
      const isOld = (scope) => scope.level === 'game' && scope.systemId === from.systemId &&
        settingsSchema.romPathFor(scope.systemId, scope.gamePath) === from.romPath;
      const gamePath = settingsSchema.gamePathFor(to.systemId, to.romPath);
      const scope = gamePath && settingsConf.gameScope(to.systemId, gamePath);
      if (!model.lines.some((line) => line.type === 'entry' && isOld(line.scope))) return model;
      if (!scope || !settingsConf.isValidScope(scope)) throw new JoinError('invalid-name', 'The file\'s name cannot have settings');
      return settingsConf.moveScope(model, isOld, scope);
    }, settingsConf.serializeConf);
    change(files.state, (text) => libraryState.normalizeStoredState(JSON.parse(text)),
      (state) => libraryState.joinGames(state, from, to), toJson);
    return result;
  }

  // from, to: { systemId, romPath }; the caller has checked that they are a
  // lost game and a file that matches it. Resolves to { saves }, how many came
  // over. Rejects with a JoinError, or the store's error.
  async function join(from, to) {
    changes(from, to); // nothing is touched when a file cannot be used
    const { saves } = await saveStore.join(from, to);
    for (const [file, text] of changes(from, to)) dataStore.writeText('settings', file, text);
    return { saves };
  }

  return Object.freeze({ join });
}

module.exports = { createGameJoiner, JoinError };
