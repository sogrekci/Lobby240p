// Custom collections (Phase 7.2b): the schema of settings/collections.json,
// shared by the server (validation before writing) and the launcher
// (collectionCards.js, gameMenu.js). A collection is a name and a list of
// games, each game the library key [systemId, raw ROM path] the library
// state uses; nothing about a game is copied.
//
//   { "version": 1,
//     "collections": [{ "id": "k3x9a2", "name": "BEAT 'EM UPS",
//                       "games": [["snes", "/games/roms/snes/Final Fight.sfc"]] }] }
//
// Every function returns a new document; none changes its input.

(function exposeCustomCollections(root, factory) {
  'use strict';

  const libraryState = typeof module === 'object' && module.exports
    ? require('./libraryState')
    : root?.LobbyLibraryState;
  const api = factory(libraryState);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyCustomCollections = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createCustomCollectionsApi(libraryState) {
  'use strict';

  const SCHEMA_VERSION = 1;
  const MAX_COLLECTIONS = 100;
  const MAX_GAMES = 10000;
  const MAX_NAME_LENGTH = 40;
  const ID_PATTERN = /^[a-z0-9]{1,24}$/;

  function emptyDocument() {
    return { version: SCHEMA_VERSION, collections: [] };
  }

  // A name: trimmed, inner spaces collapsed, 1–40 printable characters.
  function normalizeName(value) {
    if (typeof value !== 'string') return null;
    if ([...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
    const name = value.trim().replace(/\s+/g, ' ');
    return name.length >= 1 && name.length <= MAX_NAME_LENGTH ? name : null;
  }

  function sameName(a, b) {
    return String(a).toLowerCase() === String(b).toLowerCase();
  }

  // A game: [systemId, romPath] with the library state's rules, or null.
  function normalizeGame(value) {
    if (!Array.isArray(value) || value.length !== 2) return null;
    const key = libraryState?.createGameKey?.(value[0], value[1]);
    return key ? JSON.parse(key) : null;
  }

  function normalizeCollection(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (typeof value.id !== 'string' || !ID_PATTERN.test(value.id)) return null;
    const name = normalizeName(value.name);
    if (!name || !Array.isArray(value.games)) return null;
    const seen = new Set();
    const games = [];
    for (const entry of value.games) {
      const game = normalizeGame(entry);
      if (!game) continue;
      const key = JSON.stringify(game);
      if (seen.has(key)) continue;
      seen.add(key);
      games.push(game);
      if (games.length >= MAX_GAMES) break;
    }
    return { id: value.id, name, games };
  }

  // A stored or received document, or null when it is not one. Invalid
  // collections and games are dropped; a repeated id or name keeps the first.
  function normalizeDocument(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (value.version !== SCHEMA_VERSION || !Array.isArray(value.collections)) return null;
    const collections = [];
    for (const entry of value.collections) {
      const collection = normalizeCollection(entry);
      if (!collection) continue;
      if (collections.some((other) => other.id === collection.id || sameName(other.name, collection.name))) continue;
      collections.push(collection);
      if (collections.length >= MAX_COLLECTIONS) break;
    }
    return { version: SCHEMA_VERSION, collections };
  }

  function newId(doc, random = Math.random) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const id = Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0');
      if (!doc.collections.some((collection) => collection.id === id)) return id;
    }
    return `${Date.now().toString(36)}`.slice(-12);
  }

  function findCollection(doc, id) {
    return doc?.collections?.find((collection) => collection.id === id) || null;
  }

  function nameTaken(doc, name, exceptId = null) {
    return doc.collections.some((collection) => collection.id !== exceptId && sameName(collection.name, name));
  }

  // { doc, id } or { error: 'name' | 'exists' | 'full' }.
  function createCollection(doc, name, random = Math.random) {
    const clean = normalizeName(name);
    if (!clean) return { error: 'name' };
    if (nameTaken(doc, clean)) return { error: 'exists' };
    if (doc.collections.length >= MAX_COLLECTIONS) return { error: 'full' };
    const id = newId(doc, random);
    return { doc: { ...doc, collections: [...doc.collections, { id, name: clean, games: [] }] }, id };
  }

  // { doc } or { error: 'name' | 'exists' | 'missing' }.
  function renameCollection(doc, id, name) {
    const clean = normalizeName(name);
    if (!clean) return { error: 'name' };
    if (!findCollection(doc, id)) return { error: 'missing' };
    if (nameTaken(doc, clean, id)) return { error: 'exists' };
    return {
      doc: { ...doc, collections: doc.collections.map((collection) => (collection.id === id ? { ...collection, name: clean } : collection)) },
    };
  }

  function deleteCollection(doc, id) {
    return { ...doc, collections: doc.collections.filter((collection) => collection.id !== id) };
  }

  function hasGame(collection, systemId, romPath) {
    return !!collection?.games.some(([gameSystem, gamePath]) => gameSystem === systemId && gamePath === romPath);
  }

  // Adds the game when `member` is true, removes it when false.
  function setGameMember(doc, id, systemId, romPath, member) {
    const game = normalizeGame([systemId, romPath]);
    const collection = findCollection(doc, id);
    if (!game || !collection || hasGame(collection, ...game) === member) return doc;
    if (member && collection.games.length >= MAX_GAMES) return doc;
    const games = member
      ? [...collection.games, game]
      : collection.games.filter(([gameSystem, gamePath]) => gameSystem !== game[0] || gamePath !== game[1]);
    return { ...doc, collections: doc.collections.map((entry) => (entry.id === id ? { ...entry, games } : entry)) };
  }

  // The game under its new name in every collection, in its old place; once
  // where both names were in.
  function replaceGame(doc, from, to) {
    const game = normalizeGame(to);
    const isOld = ([systemId, romPath]) => systemId === from[0] && romPath === from[1];
    if (!game || isOld(game)) return doc;
    return { ...doc, collections: doc.collections.map((collection) => {
      if (!collection.games.some(isOld)) return collection;
      const games = hasGame(collection, ...game)
        ? collection.games.filter((entry) => !isOld(entry))
        : collection.games.map((entry) => (isOld(entry) ? game : entry));
      return { ...collection, games };
    }) };
  }

  // An import: a collection with the name of an existing one adds its games
  // to it; any other is added (with a new id when the id is taken). Nothing
  // is removed.
  function mergeDocuments(current, imported, random = Math.random) {
    let doc = normalizeDocument(current) || emptyDocument();
    for (const collection of (normalizeDocument(imported) || emptyDocument()).collections) {
      const existing = doc.collections.find((entry) => sameName(entry.name, collection.name));
      if (existing) {
        for (const game of collection.games) doc = setGameMember(doc, existing.id, game[0], game[1], true);
      } else if (doc.collections.length < MAX_COLLECTIONS) {
        const id = findCollection(doc, collection.id) ? newId(doc, random) : collection.id;
        doc = { ...doc, collections: [...doc.collections, { ...collection, id }] };
      }
    }
    return doc;
  }

  return Object.freeze({
    SCHEMA_VERSION,
    MAX_COLLECTIONS,
    MAX_NAME_LENGTH,
    emptyDocument,
    normalizeName,
    normalizeDocument,
    findCollection,
    createCollection,
    renameCollection,
    deleteCollection,
    hasGame,
    setGameMember,
    replaceGame,
    mergeDocuments,
  });
}));
