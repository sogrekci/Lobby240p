#!/usr/bin/env node
'use strict';

// Dev-time tool: builds system/data/games/<system>.json, the games Lobby240p
// recognises with their genre and number of players, from libretro-database
// (CC BY-SA 4.0; so are the files written: docs/legal/third-party-notices.md).
//
//   node tools/build-game-data.js <commit> [folder]
//
// The .dat files of that commit (the full 40 characters) are downloaded, or
// read from `folder` when it holds them already as <kind>/<name>.dat; a
// missing one is downloaded into it. Three kinds are joined:
//   no-intro   the names, with the CRC of each dump
//   genre      CRC (PSP: serial) → genre
//   maxusers   CRC → number of players
// A game gets its genre by CRC or serial, then by its full name (the NES
// dumps with and without a header share it), then from the other versions of
// its title when they all agree. Zero dependencies; Node 18+ (global fetch).

const fs = require('fs');
const path = require('path');
const { parseRomName } = require('../system/js/romNames');

const OUTPUT_DIR = path.resolve(__dirname, '..', 'system', 'data', 'games');
const KINDS = Object.freeze(['no-intro', 'genre', 'maxusers']);
const CONCURRENCY = 4;
const MAX_DAT_BYTES = 16 * 1024 * 1024;

// The system (the first id of its definition in systemDefinitions.js) → its
// .dat files.
const SOURCES = Object.freeze({
  '3ds': ['Nintendo - Nintendo 3DS'],
  atari2600: ['Atari - 2600'],
  atari5200: ['Atari - 5200'],
  atari7800: ['Atari - 7800'],
  coleco: ['Coleco - ColecoVision'],
  fds: ['Nintendo - Family Computer Disk System'],
  gamegear: ['Sega - Game Gear'],
  gb: ['Nintendo - Game Boy', 'Nintendo - Game Boy Color'],
  gba: ['Nintendo - Game Boy Advance'],
  jaguar: ['Atari - Jaguar'],
  lynx: ['Atari - Lynx'],
  mastersystem: ['Sega - Master System - Mark III'],
  megadrive: ['Sega - Mega Drive - Genesis'],
  n64: ['Nintendo - Nintendo 64'],
  nds: ['Nintendo - Nintendo DS'],
  neogeopocket: ['SNK - Neo Geo Pocket', 'SNK - Neo Geo Pocket Color'],
  nes: ['Nintendo - Nintendo Entertainment System'],
  pcengine: ['NEC - PC Engine - TurboGrafx 16', 'NEC - PC Engine SuperGrafx'],
  psp: ['Sony - PlayStation Portable'],
  sega32x: ['Sega - 32X'],
  snes: ['Nintendo - Super Nintendo Entertainment System'],
  virtualboy: ['Nintendo - Virtual Boy'],
  wonderswan: ['Bandai - WonderSwan', 'Bandai - WonderSwan Color'],
});

// No players are published for these.
const WITHOUT_MAXUSERS = Object.freeze(['Nintendo - Nintendo 3DS', 'Nintendo - Nintendo DS', 'Sony - PlayStation Portable']);

// Stray spellings in the source, to the name it uses everywhere else; null
// says nothing about the game.
const GENRE_ALIASES = Object.freeze({ "Beat 'em up": "Beat'em Up", Music: 'Music / Dancing', Thinking: 'Puzzle', Miscellaneous: 'Various', 'N/A': null });

// The games of a clrmamepro .dat: [{ name, genre, users, dumps: [{ name, crc }],
// serials }]. Values are quoted or a single word; quotes are not escaped, so a
// quoted value ends at the last quote of its field.
function parseDat(text) {
  const games = [];
  let game = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^game \($/.test(line)) {
      game = { name: null, genre: null, users: null, dumps: [], serials: [] };
    } else if (!game) {
      continue;
    } else if (line === ')') {
      games.push(game);
      game = null;
    } else if (line.startsWith('rom (')) {
      const crc = /\bcrc ([0-9a-f]{8})\b/i.exec(line)?.[1].toUpperCase() || null;
      const name = /\bname "(.*?)" size /.exec(line)?.[1] || null;
      const serial = /\bserial "([^"]+)"/.exec(line)?.[1];
      if (serial) game.serials.push(serial);
      if (crc) game.dumps.push({ name, crc });
    } else {
      const field = /^(name|comment|genre|users|serial) (?:"(.*)"|(\S+))$/.exec(line);
      if (!field) continue;
      const value = field[2] ?? field[3];
      if (field[1] === 'name' || field[1] === 'comment') game.name = value;
      else if (field[1] === 'serial') game.serials.push(value);
      else game[field[1]] = value;
    }
  }
  return games;
}

function genreName(genre) {
  return Object.hasOwn(GENRE_ALIASES, genre) ? GENRE_ALIASES[genre] : genre || null;
}

function playerCount(users) {
  const count = Number(users);
  return Number.isInteger(count) && count > 0 && count < 100 ? count : null;
}

// Looks a fact up by CRC or serial, by full name, then by title.
function factFinder(games, valueOf) {
  const byKey = new Map();
  const byName = new Map();
  const byTitle = new Map(); // title → its value, or null when versions differ
  for (const game of games) {
    const value = valueOf(game);
    if (value === null) continue;
    for (const key of [...game.dumps.map((dump) => dump.crc), ...game.serials]) if (!byKey.has(key)) byKey.set(key, value);
    if (!game.name) continue;
    if (!byName.has(game.name)) byName.set(game.name, value);
    const title = parseRomName(game.name).key;
    if (title) byTitle.set(title, byTitle.has(title) && byTitle.get(title) !== value ? null : value);
  }
  return (entry) => {
    for (const key of [...entry.crcs, ...entry.serials]) if (byKey.has(key)) return byKey.get(key);
    return byName.get(entry.name) ?? byTitle.get(parseRomName(entry.name).key) ?? null;
  };
}

// The games of one .dat name: [{ name, crcs, genre, players }]. A dump's own
// file name is the game's name, as files and cheats are named after it. Games
// that only the other two kinds know (older dumps) are added.
function joinGames({ names, genres, users }) {
  const entries = new Map();
  const known = new Set();
  const add = (name, crc, serials) => {
    if (!name || (crc && known.has(crc))) return;
    if (crc) known.add(crc);
    const entry = entries.get(name) || { name, crcs: [], serials: [] };
    if (crc) entry.crcs.push(crc);
    entry.serials.push(...serials);
    entries.set(name, entry);
  };
  for (const game of names) {
    for (const dump of game.dumps) add(dump.name ? dump.name.replace(/\.[A-Za-z0-9]{1,5}$/, '') : game.name, dump.crc, game.serials);
  }
  const knownSerials = new Set([...entries.values()].flatMap((entry) => entry.serials));
  for (const game of [...genres, ...users]) {
    for (const dump of game.dumps) add(game.name, dump.crc, []);
    if (!game.dumps.length && game.serials.length && !game.serials.some((serial) => knownSerials.has(serial))) add(game.name, null, game.serials);
  }
  const genreOf = factFinder(genres, (game) => genreName(game.genre));
  const playersOf = factFinder(users, (game) => playerCount(game.users));
  return [...entries.values()].map((entry) => ({
    name: entry.name,
    crcs: entry.crcs,
    genre: genreOf(entry),
    players: playersOf(entry),
  }));
}

// The file of a system: a game is [name, index in genres or -1, players or 0,
// CRC …], one on each line so that an update shows what changed.
function renderGameData(commit, games) {
  const genres = [...new Set(games.map((game) => game.genre).filter(Boolean))].sort();
  const rows = games
    .map((game) => [game.name, game.genre ? genres.indexOf(game.genre) : -1, game.players || 0, ...game.crcs])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : String(a) < String(b) ? -1 : 1));
  const head = {
    version: 1,
    source: `https://github.com/libretro/libretro-database/tree/${commit}/metadat`,
    license: 'CC BY-SA 4.0',
    changes: 'Names, genres and players joined and shortened by tools/build-game-data.js of Lobby240p',
    genres,
  };
  const opening = JSON.stringify(head, null, 1).replace(/\n}$/, '');
  return `${opening},\n "games": [\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]}\n`;
}

async function readDat(commit, folder, kind, name) {
  const file = folder && path.join(folder, kind, `${name}.dat`);
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const url = `https://raw.githubusercontent.com/libretro/libretro-database/${commit}/metadat/${kind}/${encodeURIComponent(`${name}.dat`)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const text = await response.text();
  if (text.length > MAX_DAT_BYTES) throw new Error(`${url} is too large`);
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return text;
}

async function buildSystem(commit, folder, names) {
  const games = [];
  for (const name of names) {
    const [noIntro, genre, maxusers] = await Promise.all(KINDS.map(async (kind) => (
      kind === 'maxusers' && WITHOUT_MAXUSERS.includes(name) ? [] : parseDat(await readDat(commit, folder, kind, name))
    )));
    if (!noIntro.length || !genre.length) throw new Error(`${name}: no games were read`);
    games.push(...joinGames({ names: noIntro, genres: genre, users: maxusers }));
  }
  return games;
}

async function main(args) {
  const [commit, folder] = args;
  if (!/^[0-9a-f]{40}$/.test(commit || '')) {
    console.error('Usage: node tools/build-game-data.js <commit of libretro-database, 40 characters> [folder]');
    process.exitCode = 1;
    return;
  }
  const queue = Object.entries(SOURCES);
  const built = [];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const [system, names] = queue.shift();
      built.push([system, await buildSystem(commit, folder, names)]);
    }
  }));
  // Written once all were read, so a failed download leaves the old files.
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const [system, games] of built.sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const text = renderGameData(commit, games);
    fs.writeFileSync(path.join(OUTPUT_DIR, `${system}.json`), text);
    const share = (test) => `${Math.round((100 * games.filter(test).length) / games.length)}%`;
    console.log(`${system.padEnd(13)} ${String(games.length).padStart(6)} games, genre ${share((game) => game.genre)}, players ${share((game) => game.players)}, ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { SOURCES, GENRE_ALIASES, parseDat, joinGames, renderGameData };
