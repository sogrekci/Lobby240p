'use strict';

// The game data (1.2): tools/build-game-data.js joins libretro-database's
// .dat files into system/data/games/<system>.json. The .dat texts here are
// made up for the tests.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { SOURCES, GENRE_ALIASES, parseDat, joinGames, renderGameData } = require('../tools/build-game-data');
const { getSystemDefinition } = require('../system/js/systemDefinitions');

const DATA_DIR = path.resolve(__dirname, '..', 'system', 'data', 'games');

const HEADER = 'clrmamepro (\n\tname "Test"\n\tdescription "Test"\n)\n\n';
const NAMES = `${HEADER}game (
\tname "Star "X" Quest (USA)"
\tregion "USA"
\trom ( name "Star "X" Quest (USA).nes" size 40976 crc AAAA0001 md5 00 sha1 00 )
)
game (
\tname "Star "X" Quest (USA)"
\trom ( name "Star "X" Quest (USA).unh" size 40960 crc aaaa0002 md5 00 sha1 00 )
)
game (
\tname "Star "X" Quest (Europe) (Rev 1)"
\trom ( name "Star "X" Quest (Europe) (Rev 1).nes" size 1 crc AAAA0003 md5 00 sha1 00 )
)
game (
\tname "Twins (Japan)"
\trom ( name "Twins (Japan) (Unl).nes" size 1 crc AAAA0004 md5 00 sha1 00 )
)
`;
const game = (comment, field, rom) => `game (\n\tcomment "${comment}"\n\t${field}\n\trom ( ${rom} )\n)\n`;

test('a .dat is read game by game, with quotes inside a name', () => {
  const games = parseDat(NAMES);
  assert.equal(games.length, 4);
  assert.equal(games[0].name, 'Star "X" Quest (USA)');
  assert.deepEqual(games[1].dumps, [{ name: 'Star "X" Quest (USA).unh', crc: 'AAAA0002' }]);
  assert.deepEqual(parseDat(HEADER), []);
  const [one] = parseDat(game('A', 'users 2', 'serial "ULUS-1"').replace(/\n/g, '\r\n'));
  assert.deepEqual([one.users, one.serials, one.dumps], ['2', ['ULUS-1'], []]);
});

test('a game gets its facts by CRC, by name, then from its other versions', () => {
  const joined = joinGames({
    names: parseDat(NAMES),
    genres: parseDat(game('Star "X" Quest (USA)', 'genre "Platform"', 'crc AAAA0001')
      + game('Old Dump (USA)', 'genre "Beat \'em up"', 'crc BBBB0001')),
    users: parseDat(game('Anything', 'users 2', 'crc AAAA0003') + game('Twins (Japan)', 'users 0', 'crc AAAA0004')),
  });
  const byName = Object.fromEntries(joined.map((entry) => [entry.name, entry]));
  // Both dumps are one game, named after the file.
  assert.deepEqual(byName['Star "X" Quest (USA)'].crcs, ['AAAA0001', 'AAAA0002']);
  assert.ok(byName['Twins (Japan) (Unl)']);
  assert.equal(byName['Star "X" Quest (USA)'].genre, 'Platform');
  assert.equal(byName['Star "X" Quest (Europe) (Rev 1)'].genre, 'Platform', 'from the version with a genre');
  assert.equal(byName['Star "X" Quest (Europe) (Rev 1)'].players, 2);
  assert.equal(byName['Twins (Japan) (Unl)'].genre, null);
  assert.equal(byName['Twins (Japan) (Unl)'].players, null);
  // A dump only the genre file knows is kept, its genre spelled as elsewhere.
  assert.equal(byName['Old Dump (USA)'].genre, "Beat'em Up");
});

test('versions that disagree give no genre to the others', () => {
  const joined = joinGames({
    names: parseDat(NAMES),
    genres: parseDat(game('Star "X" Quest (Asia)', 'genre "Puzzle"', 'crc CCCC0001')
      + game('Star "X" Quest (Korea)', 'genre "Action"', 'crc CCCC0002')
      + game('Star "X" Quest (China)', 'genre "Action"', 'crc CCCC0003')),
    users: [],
  });
  assert.equal(joined.find((entry) => entry.name.includes('(USA)')).genre, null);
});

test('a PSP game is joined by its serial', () => {
  const names = parseDat('game (\n\tname "Ride (USA) (v1.01)"\n\tserial "ULUS-1"\n\trom ( name "Ride (USA) (v1.01).iso" size 1 crc DDDD0001 md5 0 sha1 0 serial "ULUS-1" )\n)\n');
  const joined = joinGames({ names, genres: parseDat(game('Other Name', 'genre "Racing"', 'serial "ULUS-1"')), users: [] });
  assert.deepEqual(joined.map(({ name, genre }) => [name, genre]), [['Ride (USA) (v1.01)', 'Racing']]);
});

test('the file written is the same whatever the order of the games', () => {
  const games = [
    { name: 'B', crcs: ['00000002'], genre: 'Racing', players: 4 },
    { name: 'A', crcs: [], genre: null, players: null },
  ];
  const text = renderGameData('c0', games);
  assert.equal(renderGameData('c0', [...games].reverse()), text);
  assert.deepEqual(JSON.parse(text).games, [['A', -1, 0], ['B', 0, 4, '00000002']]);
});

test('the committed game data is complete and well formed', () => {
  assert.deepEqual(fs.readdirSync(DATA_DIR).sort(), Object.keys(SOURCES).map((id) => `${id}.json`).sort());
  const sources = new Set();
  for (const id of Object.keys(SOURCES)) {
    assert.equal(getSystemDefinition(id)?.aliases[0], id, `${id} is the first id of its system`);
    const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${id}.json`), 'utf8'));
    assert.equal(data.version, 1);
    assert.equal(data.license, 'CC BY-SA 4.0');
    sources.add(data.source);
    for (const stray of Object.keys(GENRE_ALIASES)) assert.ok(!data.genres.includes(stray), `${id}: ${stray}`);
    assert.ok(data.games.length > 50, `${id} has games`);
    const wrong = data.games.find(([name, genre, players, ...crcs]) => !(
      typeof name === 'string' && name && Number.isInteger(genre) && genre >= -1 && genre < data.genres.length
      && Number.isInteger(players) && players >= 0 && crcs.every((crc) => /^[0-9A-F]{8}$/.test(crc))));
    assert.equal(wrong, undefined, `${id}: ${JSON.stringify(wrong)}`);
  }
  assert.equal(sources.size, 1, 'every file is of the same commit');
});
