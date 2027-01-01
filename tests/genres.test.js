'use strict';

// One set of genre names (1.2): system/js/genres.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { NAMES, genreFromText, chooseGenre } = require('../system/js/genres');
const DATA_DIR = path.resolve(__dirname, '..', 'system', 'data', 'games');

test("a gamelist's genre is matched by keyword, however it is written", () => {
  const cases = {
    "Shoot'em Up": ["Shoot'em Up", 'Shoot-’Em-Up', 'shoot em up', "Shoot'em Up / Vertical-Shoot'em Up", 'Shmup', 'Shooter / Space Invaders Like-Shooter'],
    "Beat'em Up": ["Beat 'em Up", "Beat'em Up-Fighting-Fighting / 2.5D", "Fighting / 2.5D-Fighting-Beat'em Up", 'Brawler'],
    Fighting: ['Fighting', 'Fighting / Versus-Fighting', 'Fighter', 'Platform-Fighting'],
    Platform: ['Platformer', 'Platform / Run & Jump-Platform', 'Platform / Fighter Scrolling-Platform', 'Action, Platform', 'Plateforme / Platform'],
    Shooter: ['Shooter', 'Shooter / Run and Gun-Shooter', 'Shooter / FPV-Shooter'],
    'Lightgun Shooter': ['Lightgun Shooter', 'Shooter-Light Gun'],
    'Role-playing (RPG)': ['Role Playing Game', 'Role-Playing', 'RPG', 'Action RPG-Role Playing Game', 'Strategy, RPG'],
    Racing: ['Racing, Driving', 'Race', 'Motorcycle race TPV-Racing, Driving'],
    Sports: ['Sports / Football (Soccer)-Sports', 'Sport', 'Sports / Fighting-Sports', 'Tennis'],
    'Sports with Animals': ['Sports with animals-Horse racing', 'Horse racing-Sports with animals'],
    Board: ['Board game', 'Mahjong-Asiatic board game'],
    Card: ['Playing cards'],
    Gambling: ['Casino / Cards-Casino'],
    'Music / Dancing': ['Music and Dancing', 'Rhythm-Various-Music and Dancing'],
    Adventure: ['Adventure', 'Action-Adventure'],
    Action: ['Action', 'Action / Labyrinth-Action'],
    Adult: ['Adults-Puzzle'],
    Simulation: ['Build And Management-Simulation'],
  };
  for (const [genre, texts] of Object.entries(cases)) {
    for (const text of texts) assert.equal(genreFromText(text), genre, text);
  }
});

test('a text that names no genre gives none', () => {
  for (const text of ['', null, undefined, '—', 'Xyzzy', 'Cardinal', 'Transport']) assert.equal(genreFromText(text), null, String(text));
});

test("the data's genre goes first, except where it only says Action", () => {
  assert.equal(chooseGenre('Sports', 'Racing'), 'Racing');
  assert.equal(chooseGenre(null, 'Racing'), 'Racing');
  assert.equal(chooseGenre('Fighting / Versus', null), 'Fighting');
  assert.equal(chooseGenre('Platform / Run & Jump', 'Action'), 'Platform');
  for (const text of ['Xyzzy', null, 'Action', 'Various']) assert.equal(chooseGenre(text, 'Action'), 'Action');
  assert.equal(chooseGenre('Action', 'Puzzle'), 'Puzzle');
  assert.equal(chooseGenre(null, null), null);
});

test('every genre of the game data is one of the names, and means itself', () => {
  for (const name of NAMES) assert.equal(genreFromText(name), name);
  for (const file of fs.readdirSync(DATA_DIR)) {
    const { genres } = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
    for (const genre of genres) assert.ok(NAMES.includes(genre), `${file}: ${genre}`);
  }
});
